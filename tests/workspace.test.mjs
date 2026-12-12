import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openStore } from '../server/store.mjs'
import { makeService } from '../server/service.mjs'
import { readConfig } from '../server/config.mjs'
import { startSandbox } from '../scripts/sandbox.mjs'
import { issueVoucher } from '../server/team.mjs'
import { dailyRates } from '../server/commerce.mjs'
import { start } from '../server/http.mjs'
import { transport } from '../src/transport.mjs'
import { snapshot, restore } from '../scripts/backup.mjs'
import { unitForQuantity } from '../src/domain.mjs'
import { setTimeout as wait } from 'node:timers/promises'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

const reject = (p, code) => assert.rejects(p, (e) => e.publicCode === code || e.code === code)
const config = () => readConfig('config.example.json')
const item = {
  source: '1688',
  name: 'Basket',
  price: '10',
  currency: 'CNY',
  sourceId: 'A13',
  spec: 'red',
  gallery: ['https://example.org/a.jpg', 'javascript:evil'],
  tiers: [
    { min: 5, price: 18 },
    { min: 20, price: 10 },
  ],
}
const shop = { op: 'shop', name: 'Riyadh', platform: 'Noon', code: 'RUH', currency: 'SAR' }
function fixture(t, options = {}, file = ':memory:') {
  const s = openStore(file)
  t.after(() => s.db.close())
  const svc = makeService(s, { ...config(), ...options })
  async function account(n) {
    const auth = await svc.call({
      action: 'register',
      data: { email: n + '@marsa.test', password: randomUUID() },
    })
    const call = (action, data) => svc.call({ action, data, token: auth.token })
    return {
      id: auth.user.id,
      call,
      state: () => call('state'),
      team: (op, args = {}) => call('team', { op, ...args }),
      erp: (d) => call('commerce', d),
    }
  }
  return { s, account }
}
test('Team boundaries, invitation rotation, read-only role, optimistic concurrency, removal and plan expiry', async (t) => {
  const { account, s } = fixture(t)
  const [a, b, c] = await Promise.all(['owner', 'member', 'viewer'].map(account))
  const team = await a.team('create', { title: 'اختبار' })
  const inv = () => a.team('invite', { team, role: 'viewer' })
  const old = await inv(),
    active = await inv()
  await reject(b.team('join', old), 'badInvite')
  await b.team('join', active)
  await reject(c.team('join', active), 'badInvite')
  await reject(b.team('invite', { team, role: 'editor' }), 'forbidden')
  await a.call('examples')
  const p = (await a.state()).products[0]
  const id = await a.team('share', { team, product: p.id })
  await reject(a.team('share', { team, product: p.id }), 'duplicate')
  const state = await b.state()
  assert.equal(state.products.length, 0)
  assert.equal(state.shipments.length, 0)
  assert.equal(state.team.cards.length, 1)
  assert.equal(state.team.cards[0].product.id, undefined)
  assert.equal((await c.state()).team, null)
  await reject(b.call('detail', { kind: 'product', id: p.id }), 'forbidden')
  const edit = { team, id, stage: 'checking', assignee: b.id, rev: 1, note: 'Verify packaging' }
  await reject(b.team('update', edit), 'forbidden')
  await b.team('bring', { team, id })
  const copy = (await b.state()).products[0]
  assert.ok(copy.saved && copy.sample && copy.id !== p.id)
  await a.team('role', { team, uid: b.id, role: 'editor' })
  await reject(b.team('update', { ...edit, assignee: c.id }), 'forbidden')
  await b.team('update', edit)
  await reject(a.team('update', edit), 'conflict')
  await reject(b.team('withdraw', { team, id, rev: 2 }), 'forbidden')
  assert.equal((await a.state()).team.cards[0].note, edit.note)
  await c.team('join', await inv())
  await reject(inv(), 'overPlan')
  const code = issueVoucher(s, 30)
  await reject(b.team('redeem', { team, code }), 'forbidden')
  await a.team('redeem', { team, code })
  await reject(a.team('redeem', { team, code }), 'badInvite')
  assert.equal((await b.state()).plan.seats, 20)
  s.run('UPDATE teams SET until_ms=? WHERE id=?', Date.now() - 1, team)
  assert.equal((await a.state()).plan.seats, 3)
  await a.team('kick', { team, uid: b.id })
  assert.equal((await b.state()).team, null)
  await reject(b.team('update', { ...edit, rev: 3 }), 'forbidden')
  assert.equal((await a.state()).team.cards[0].assignee, null)
  await a.team('withdraw', { team, id, rev: 3 })
  assert.equal((await c.state()).team.cards.length, 0)
  await c.team('leave', { team })
  const revoked = await inv()
  await a.team('revoke', { team })
  await reject(c.team('join', revoked), 'badInvite')
})
test('SKU gallery, price breaks and export preserve minimum order quantities', async (t) => {
  const a = await fixture(t).account('buyer')
  await a.call('capture', { items: [item, item] })
  const p = (await a.state()).products[0]
  assert.deepEqual(p.gallery, [item.gallery[0]])
  assert.equal(unitForQuantity(p, 5), 18)
  assert.equal(unitForQuantity(p, 19), 18)
  assert.equal(unitForQuantity(p, 20), 10)
  assert.equal(unitForQuantity(p, '٣٠'), 10)
  assert.equal(unitForQuantity(p, 1), null)
  assert.match(await a.call('export', { kind: 'product' }), /tiers/)
  await reject(a.call('import', { items: [{ ...item, tiers: item.tiers.toReversed() }] }), 'invalidRow')
})
test('Five local gateway contracts, two shops, account isolation, ERP confirmation, concurrent duplicate prevention', async (t) => {
  const lab = await startSandbox({ port: 0 })
  t.after(() => lab.stop())
  const { account } = fixture(t, lab.endpoints)
  const a = await account('a'),
    b = await account('b')
  await wait(120)
  await a.call('refresh', { name: 'supply' })
  await a.call('refresh', { name: 'hot' })
  const p = (await a.state()).products.find((p) => p.source === '1688')
  assert.equal(p.tiers.length, 2)
  assert.equal((await a.call('quote', { from: 'CNY', to: 'SAR' })).provider, 'SANDBOX')
  const [shipping] = await a.call('shipment', {
    items: [{ order: 'QA', tracking: 'QA-12345', carrier: 'SF', warehouse: 'RUH', qty: 1 }],
  })
  const [synced] = await a.call('sync', { ids: [shipping.id] })
  assert.match(synced.receipt, /^SANDBOX-WAREHOUSE/)
  const first = await a.erp(shop)
  await reject(a.erp(shop), 'duplicate')
  await a.erp({ ...shop, code: 'JED' })
  await reject(a.erp({ ...shop, code: 'DAC' }), 'overPlan')
  const draft = { op: 'draft', shop: first.id, product: p.id, price: '49.5', stock: 23 }
  await reject(b.erp(draft), 'forbidden')
  const row = await a.erp(draft)
  const send = { op: 'send', id: row.id, rev: row.rev, local: false, confirm: true }
  await reject(b.erp(send), 'forbidden')
  await reject(a.erp({ ...send, confirm: false }), 'invalid')
  const res = await Promise.allSettled([a.erp(send), a.erp(send)])
  assert.equal(res.filter((x) => x.status === 'fulfilled').length, 1)
  assert.equal(lab.db.prepare('SELECT COUNT(*) n FROM actions').get().n, 2)
  assert.match((await a.state()).listings[0].receipt, /^SANDBOX-ERP/)
  assert.equal((await b.state()).listings.length, 0)
  await a.call('examples')
  const product = (await a.state()).products.find((p) => p.sample).id
  const sample = await a.erp({ ...draft, product })
  await reject(a.erp({ ...send, id: sample.id }), 'changedTarget')
  assert.match((await a.erp({ ...send, id: sample.id, local: true })).receipt, /^TEST-/)
  assert.equal(lab.db.prepare('SELECT COUNT(*) n FROM actions').get().n, 2)
})
test('Cloud enrollment, origin allowlist, encrypted remote session and no config secret in state', async (t) => {
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'marsa-host-')),
    signup = randomUUID(),
    publicOrigin = 'https://marsa.example'
  const app = await start({ port: 0, dir, config: { ...config(), publicOrigin, signup }, schedule: false })
  t.after(async () => {
    await app.stop()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  const check = (origin) => fetch(app.base + '/key', { headers: { Origin: origin } }).then((r) => r.status)
  assert.equal(await check(publicOrigin), 200)
  assert.equal(await check('https://other.example'), 403)
  const rpc = transport(app.base, { pin: () => null })
  const data = { email: 'cloud@qa.test', password: randomUUID() }
  await reject(rpc('register', data), 'badSignup')
  const session = await rpc('register', { ...data, signup })
  const state = await rpc('state', {}, session.token)
  assert.ok(state.cfg.hosted)
  assert.ok(!JSON.stringify(state).includes(signup))
})
test('Reference rates cache a base only once, enforce currency and freshness', async () => {
  let n = 0
  const provider = dailyRates(async (url, init) => {
    n++
    assert.equal(url, 'https://open.er-api.com/v6/latest/CNY')
    assert.equal(init.headers, undefined)
    return Response.json({
      result: 'success',
      base_code: 'CNY',
      time_last_update_unix: Math.floor(Date.now() / 1000),
      rates: { SAR: 0.5, USD: 0.14 },
    })
  })
  const [x, y] = await Promise.all([provider('CNY', 'SAR'), provider('CNY', 'USD')])
  assert.equal(x.rate, 0.5)
  assert.equal(y.rate, 0.14)
  assert.equal(n, 1)
  await reject(provider('CNY', 'JPY'), 'badResponse')
  await reject(
    dailyRates(async () =>
      Response.json({ base_code: 'CNY', result: 'success', time_last_update_unix: 1 }),
    )('CNY', 'SAR'),
    'staleRate',
  )
})
test('Restore V1-compatible backup with V2 board and draft records, excluding active sessions', async (t) => {
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'marsa-restore-'))
  const dest = path.join(dir, 'restored')
  t.after(() => fs.rmSync(dir, { force: true, recursive: true }))
  const file = path.join(dir, 'marsa.sqlite')
  const s = openStore(file)
  const svc = makeService(s, config()),
    data = { email: 'import@local.test', password: randomUUID() }
  const { token } = await svc.call({ action: 'register', data })
  const run = (action, data) => svc.call({ token, action, data })
  const team = await run('team', { op: 'create', title: 'Marsa' })
  await run('examples')
  const product = (await run('state')).products[0].id
  await run('team', { op: 'share', team, product })
  const info = await run('commerce', shop)
  await run('commerce', { op: 'draft', shop: info.id, product, stock: 3, price: 59 })
  const snap = await snapshot(dir)
  s.db.close()
  await restore(dest, snap)
  const db = openStore(path.join(dest, 'marsa.sqlite'))
  const next = makeService(db, config())
  await reject(next.call({ action: 'state', token }), 'unauthorized')
  const auth = await next.call({ action: 'login', data })
  const state = await next.call({ action: 'state', token: auth.token })
  assert.equal(state.team.cards.length, 1)
  assert.equal(state.listings.length, 1)
  db.db.close()
})

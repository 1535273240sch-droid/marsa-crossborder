import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { start } from '../server/http.mjs'
import { noonOAuthConfig } from '../server/noon-oauth-config.mjs'
import { snapshot } from '../scripts/backup.mjs'
import { local } from './meta-fixture.mjs'
import { fixture } from './noon-connect-fixture.mjs'

const reject = (p, key) => assert.rejects(p, (e) => e.publicCode === key)
const period = { from: '2026-01-01', to: '2026-01-07', code: 'qa.finance' }
async function setup(t) {
  const f = fixture(),
    { config, target, info, oauth } = f,
    dir = mkdtempSync(join(tmpdir(), 'marsa-connect-'))
  const boot = () => start({ config, dir, port: 0, schedule: false })
  let app = await boot()
  t.after(async () => {
    await app.stop()
    rmSync(dir, { recursive: true, force: true })
    assert.deepEqual(info.errors, [])
  })
  const register = () =>
    app.service.call({
      action: 'register',
      data: { email: randomUUID() + '@qa.test', password: randomUUID() },
    })
  const user = await register()
  const call = (action, data) => app.service.call({ action, data, token: user.token })
  const run = (op = 'status', args = {}) => call('noonConnect', { op, confirm: true, ...args })
  const owner = (target.owner = user.user.id)
  const sync = async (step, args = {}) => run('sync', { step, rev: (await run()).rev, ...args })
  const bridge = (ticket, origin = oauth.origin) =>
    local(app, '/noon-auth/connect', {
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({ ticket }),
    })
  async function begin() {
    const { ticket } = await run('begin', { rev: (await run()).rev })
    const r = await bridge(ticket)
    assert.equal(r.code, 200)
    const url = new URL(JSON.parse(r.body).url),
      q = url.searchParams
    assert.equal(url.origin, 'https://oauth.noon.partners')
    assert.equal(q.get('code_challenge_method'), 'S256')
    assert.equal(q.get('redirect_uri'), oauth.origin + '/noon-auth/callback')
    info.challenge = q.get('code_challenge')
    const cookie = r.headers['set-cookie'][0].split(';')[0]
    assert.match(r.headers['set-cookie'][0], /Secure; HttpOnly; SameSite=Lax/)
    const callback = (extra = '&code=synthetic-code', c = cookie) =>
      local(app, '/noon-auth/callback?state=' + q.get('state') + extra, { headers: { cookie: c } })
    return { callback, ticket }
  }
  async function connect() {
    const { callback } = await begin()
    const r = await callback('&code=synthetic-code&iss=https%3A%2F%2Foauth.noon.partners&other=ignored')
    const status = await run()
    assert.equal(r.headers.location, '/noon-auth/complete', status.outcome)
    return status
  }
  return {
    ...f,
    owner,
    call,
    run,
    begin,
    connect,
    bridge,
    sync,
    dir,
    register,
    get app() {
      return app
    },
    async restart() {
      await app.stop()
      app = await boot()
    },
  }
}
test('NOON OAuth 01 · one-use flow, session cookie, PKCE, encrypted restart, backup, unlink', async (t) => {
  const f = await setup(t)
  const { callback, ticket } = await f.begin()
  assert.equal((await f.bridge(ticket)).code, 403)
  assert.equal((await callback(undefined, '')).headers.location, '/noon-auth/failed')
  assert.equal((await callback()).headers.location, '/noon-auth/complete')
  assert.equal((await callback()).headers.location, '/noon-auth/failed')
  const r = await f.run()
  assert.equal(r.status, 'bound')
  assert.equal(f.info.calls.filter((x) => x.endsWith('/exchange')).length, 1)
  const state = await f.call('state', {})
  assert.equal(state.shops.length, 1)
  assert.equal(state.shops[0].noonLinked, true)
  const db = f.app.store
  const content = JSON.stringify([
    r,
    state,
    db.rows('SELECT * FROM audit'),
    db.rows('SELECT * FROM noon_grants'),
  ])
  assert.doesNotMatch(
    content,
    /PRIVATE KEY|seller-key|synthetic-grant|synthetic-code|test-application-only/,
  )
  const backup = new DatabaseSync(await snapshot(f.dir))
  assert.equal(backup.prepare("SELECT name FROM sqlite_master WHERE name='noon_grants'").get(), undefined)
  backup.close()
  await f.restart()
  assert.equal((await f.run()).shop, r.shop)
  await f.sync('orders')
  await reject(f.run('disconnect', { rev: 'stale' }), 'conflict')
  await f.run('disconnect', { rev: r.rev })
  assert.equal((await f.run()).status, 'disconnected')
  await reject(
    f.call('fulfillment', { op: 'read', channel: 'official', scope: 1, shop: r.shop }),
    'notConfigured',
  )
  assert.equal((await f.connect()).shop, r.shop)
})
test('NOON OAuth 02 · multi-page FBPI, automatic SKU lookup, partial errors, independent file/demo and official books', async (t) => {
  const f = await setup(t),
    { shop } = await f.connect()
  await reject(f.sync('stocks'), 'oauthSku')
  assert.equal((await f.sync('orders')).receipts.orders.ok, 2)
  assert.equal((await f.sync('stocks')).receipts.stocks.ok, 2)
  f.info.badSku = 'SKU-01'
  assert.equal((await f.sync('stocks')).receipts.stocks.failed, 1)
  const q = { shop, scope: 1, op: 'read', channel: 'official' }
  const d = await f.call('fulfillment', q)
  assert.equal(d.orders.length, 2)
  assert.deepEqual(d.writes, [])
  await reject(f.call('fulfillment', { ...q, op: 'stock', rev: d.rev, confirm: true }), 'forbidden')
  for (const channel of ['demo', 'file'])
    assert.equal((await f.call('fulfillment', { ...q, channel })).orders.length, 0)
  f.info.orderStore = 'WRONG'
  await reject(f.sync('orders'), 'nScope')
  assert.equal((await f.run()).receipts.orders.error, 'nScope')
  assert.equal((await f.call('fulfillment', q)).orders.length, 2)
})
test('NOON OAuth 03 · catalog, export, pending, verify and import exactly once, reject file injection', async (t) => {
  const f = await setup(t),
    { shop } = await f.connect()
  assert.equal((await f.sync('catalog')).receipts.catalog.matched, 1)
  const queue = await f.sync('report', period)
  assert.equal(queue.rows, 0)
  const link = f.info.link
  f.info.link = ''
  const pending = await f.sync('checkReport', { job: queue.job.id })
  assert.equal(pending.job.complete, false)
  f.info.link = link
  f.app.store.run(
    "UPDATE records SET content=json_remove(content,'$.jobs[0].checked') WHERE kind='finance'",
  )
  await f.app.service.poll()
  const r = await f.run()
  assert.equal(r.job.imported, 1)
  const q = { shop, scope: 1, op: 'read', demo: false }
  const b = await f.call('finance', { ...q, official: true })
  assert.equal(b.batches[0].origin, 'official')
  assert.doesNotMatch(JSON.stringify([b, r]), /signature=|download\.example/)
  await reject(
    f.call('finance', { ...q, official: true, op: 'commit', confirm: true, rev: b.rev }),
    'locked',
  )
  for (const demo of [true, false])
    assert.equal((await f.call('finance', { ...q, demo })).batches.length, 0)
  const second = await f.sync('report', period)
  const again = await f.sync('checkReport', { job: second.job.id })
  assert.equal(again.rows, 1)
  assert.equal(again.job.duplicate, 1)
})
test('NOON OAuth 04 · invalid issuer, denial, timeout, unapproved project, logout stop before grant', async (t) => {
  const f = await setup(t)
  for (const [extra, error] of [
    ['&code=synthetic-code&iss=https://wrong.invalid', 'oauthIssuer'],
    ['&error=denied', 'oauthDenied'],
    ['&code=a&code=b', 'invalid'],
  ]) {
    const { callback } = await f.begin()
    assert.equal((await callback(extra)).headers.location, '/noon-auth/failed')
    assert.equal((await f.run()).outcome, error)
  }
  const timer = await f.begin()
  f.info.time += 601000
  assert.equal((await timer.callback()).headers.location, '/noon-auth/failed')
  assert.equal((await f.run()).outcome, 'oauthTimeout')
  assert.equal(f.info.calls.length, 0)
  f.info.project = 'wrong'
  await (await f.begin()).callback()
  assert.equal((await f.run()).outcome, 'nScope')
  const late = await f.begin()
  await f.call('logout', {})
  assert.equal((await late.callback()).headers.location, '/noon-auth/failed')
  assert.ok(!f.info.calls.some((x) => x.endsWith('/exchange')))
})
test('NOON OAuth 05 · discovery retries without exchange and only verified choices can bind', async (t) => {
  const f = await setup(t)
  const wh = f.info.wh[0]
  f.info.wh = []
  const g = await f.connect()
  assert.equal(g.status, 'authorized')
  assert.equal(g.error, 'fWarehouse')
  f.info.wh = [wh, { ...wh, warehouse_code: 'WH2' }]
  f.oauth.stores.push({ ...f.target, warehouse: 'WH2', store: 'DEMO2' })
  const v = await f.run('discover', { rev: g.rev })
  assert.equal(v.choices.length, 2)
  await reject(f.run('discover', { rev: g.rev, choice: 'forged' }), 'nScope')
  const r = await f.run('discover', { rev: g.rev, choice: v.choices[1].id })
  assert.equal(r.target.store, 'DEMO2')
  assert.equal(f.info.calls.filter((x) => x.endsWith('/exchange')).length, 1)
})

test('NOON OAuth 06 · no cross-owner calls, exact host, origin, sandbox and disabled fail closed', async (t) => {
  const f = await setup(t)
  const user = await f.register()
  const req = (op) =>
    f.app.service.call({ token: user.token, action: 'noonConnect', data: { op, confirm: true } })
  assert.equal((await req('status')).status, 'forbidden')
  await reject(req('begin'), 'forbidden')
  const { ticket } = await f.run('begin')
  assert.equal((await f.bridge(ticket, 'https://wrong.invalid')).code, 403)
  assert.equal((await local(f.app, '/noon-auth/login', { host: 'wrong.invalid' })).code, 404)
  assert.equal((await local(f.app, '/noon-auth/login')).headers['referrer-policy'], 'no-referrer')
  f.config.sandbox = true
  await f.restart()
  assert.equal((await f.run()).status, 'sandbox')
  await reject(f.run('begin'), 'notConfigured')
  assert.equal((await local(f.app, '/noon-auth/login')).code, 404)
  f.config.sandbox = false
  f.config.noonOAuth = null
  await f.restart()
  assert.equal((await f.run()).status, 'disabled')
  assert.equal((await local(f.app, '/noon-auth/callback?code=unused')).code, 404)
  assert.deepEqual(f.info.calls, [])
})
test('NOON OAuth 07 · revocation, new consent, tamper detection and local removal', async (t) => {
  const f = await setup(t)
  await f.connect()
  f.info.override = (path) => (path.endsWith('/api/login') ? new Response(null, { status: 401 }) : null)
  await reject(f.sync('orders'), 'fAuth')
  assert.equal((await f.run()).status, 'expired')
  f.info.override = null
  assert.equal((await f.connect()).status, 'bound')
  f.app.store.run("UPDATE noon_grants SET sealed='AAAA'||substr(sealed,5)")
  await f.restart()
  const d = await f.run()
  assert.equal(d.error, 'oauthVault')
  assert.equal((await f.call('state', {})).shops[0].noonLinked, undefined)
  await f.run('disconnect', { rev: d.rev })
  assert.equal((await f.run()).status, 'disconnected')
})
test('NOON OAuth 08 · cross-store, wrong dates, malformed file, URL and duplicate conflicts never post partial finance', async (t) => {
  const f = await setup(t)
  await f.connect()
  const { csv, link } = f.info
  const check = async (code) => {
    const j = (await f.sync('report', period)).job
    await reject(f.sync('checkReport', { job: j.id }), code)
    const current = await f.run()
    assert.equal(current.job.error, code)
    assert.equal(current.job.complete, true)
    assert.equal(current.rows, 0)
  }
  f.info.link = 'https://other.example.invalid/report'
  await check('nScope')
  assert.ok(!f.info.calls.includes('/report'))
  f.info.link = link
  f.info.csv = csv + csv.split('\n')[1].replace('DEMO-STORE', 'OTHER')
  await check('nScope')
  f.info.csv = csv.replace('2026-01-05', '2025-12-20')
  await check('nScope')
  f.info.csv = csv.replace('store,', 'nickname,')
  await check('nHeader')
  f.info.csv = csv + csv.split('\n')[1].replace('100,-10,90', '200,-10,190')
  await check('mConflict')
})
test('NOON OAuth 09 · approved project only, no blind retry of exchange, DirectShip file isolated', async (t) => {
  const f = await setup(t)
  f.info.override = (path) => (path.endsWith('/exchange') ? new Response(null, { status: 503 }) : null)
  await (await f.begin()).callback()
  assert.equal((await f.run()).outcome, 'fRemote')
  assert.equal(f.info.calls.filter((p) => p.endsWith('/exchange')).length, 1)
  f.info.override = null
  f.target.system = f.info.wh[0].fulfillment_system_code = 'DirectShip'
  const { shop } = await f.connect()
  await reject(f.sync('orders'), 'oauthOrders')
  assert.ok(!f.info.calls.some((p) => p.includes('fbpi-orders')))
  assert.equal((await f.sync('stocks', { skus: ['SKU-01'] })).receipts.stocks.ok, 1)
  await reject(f.call('fulfillment', { op: 'import', channel: 'official', shop, scope: 1 }), 'forbidden')
})
test('NOON OAuth 10 · active config validates URLs, distinct projects, key source, scoped finance and secret redaction', async (t) => {
  const f = await setup(t)
  const path = join(f.dir, 'qa-only.json')
  const { integrator, secret, clientId, origin, stores, vault } = f.oauth
  writeFileSync(
    path,
    JSON.stringify({
      key_id: integrator.keyId,
      private_key: integrator.privateKey.export({ format: 'pem', type: 'pkcs8' }),
      project_code: integrator.project,
    }),
  )
  process.env.QA27_PATH = path
  process.env.QA27_SECRET = secret
  process.env.QA27_VAULT = vault.toString('base64')
  t.after(() => {
    for (const k of ['QA27_PATH', 'QA27_SECRET', 'QA27_VAULT']) delete process.env[k]
  })
  const raw = {
    clientId,
    origin,
    stores,
    integratorFileEnv: 'QA27_PATH',
    secretEnv: 'QA27_SECRET',
    vaultEnv: 'QA27_VAULT',
  }
  const c = noonOAuthConfig(raw)
  assert.equal(c.integrator.project, integrator.project)
  assert.ok(!JSON.stringify(c).includes(secret))
  assert.ok(!JSON.stringify(c).includes(process.env.QA27_VAULT))
  assert.equal(noonOAuthConfig(raw, true), null)
  for (const url of [
    'http://service.example.org',
    'https://127.0.0.1',
    'https://localhost',
    'https://shop.ngrok-free.app',
    'https://site.example.com/path',
  ])
    assert.throws(() => noonOAuthConfig({ ...raw, origin: url }))
  for (const entry of [{ ...f.target, owner: randomUUID() }, { ...f.target, writes: ['stock'] }, f.target])
    assert.throws(() => noonOAuthConfig({ ...raw, stores: [f.target, entry] }))
  process.env.QA27_VAULT = 'invalid'
  assert.throws(() => noonOAuthConfig(raw), /Invalid noonOAuth/)
})
test('NOON OAuth 11 · lost session and overlapping authorization cannot attach credentials', async (t) => {
  const f = await setup(t)
  const { callback } = await f.begin()
  let release, entered
  const block = new Promise((resolve) => (release = resolve))
  const start = new Promise((resolve) => (entered = resolve))
  f.info.override = async (path) => {
    if (path.endsWith('/token/create')) {
      entered()
      await block
    }
  }
  const done = callback()
  await start
  try {
    await reject(f.run('begin'), 'fBusy')
    await f.call('logout', {})
  } finally {
    release()
  }
  assert.equal((await done).headers.location, '/noon-auth/failed')
  assert.ok(!f.info.calls.some((p) => p.endsWith('/exchange')))
  assert.equal(f.app.store.rows('SELECT * FROM noon_grants').length, 0)
})
test('NOON OAuth 12 · 403 at a specific endpoint is not a fake success or a global credential expiry', async (t) => {
  const f = await setup(t)
  await f.connect()
  f.info.override = (path) => (path.endsWith('/stock-list') ? new Response(null, { status: 403 }) : null)
  await reject(f.sync('stocks', { skus: ['S'] }), 'fAuth')
  const r = await f.sync('orders')
  assert.equal(r.status, 'bound')
  assert.equal(r.receipts.stocks.error, 'fAuth')
  assert.equal(r.receipts.orders.ok, 2)
  assert.equal(r.lastStock, undefined)
})

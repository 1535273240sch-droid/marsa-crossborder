import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { start } from '../server/http.mjs'
import { readConfig } from '../server/config.mjs'
import { transport } from '../src/transport.mjs'
import { setTimeout as delay } from 'node:timers/promises'
import { starting } from '../src/domain.mjs'
test('F3 · authenticated channel, independent accounts, exports and images', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'marsa-accounts-'))
  const app = await start({
    port: 0,
    dir,
    schedule: false,
    config: readConfig('config.example.json', { isolated: true }),
  })
  t.after(async () => {
    await app.stop()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  let pin
  const call = transport(app.base, { pin: (v) => (v ? (pin = v) : pin) })
  const credentials = { email: 'a@qa.test', password: 'safe-password-1!' }
  const a = await call('register', credentials)
  const b = await call('register', { ...credentials, email: 'b@qa.test', lang: 'ar' })
  const A = (action, data) => call(action, data, a.token)
  const B = (action, data) => call(action, data, b.token)
  const assertCode = (promise, code) => assert.rejects(promise, (e) => e.code === code)
  const cross = (p) => assertCode(p, 'forbidden')
  await t.test('anonymous requests and plaintext rejected', async () => {
    for (const key of [
      'state',
      'export',
      'sync',
      'detail',
      'media',
      'log',
      'prefs',
      'image',
      'badge',
      'mark',
      'remove',
      'list',
      'import',
      'capture',
      'quote',
      'refresh',
    ])
      await assertCode(call(key), 'unauthorized')
    assert.equal((await fetch(app.base + '/action', { method: 'POST', body: '{}' })).status, 400)
    assert.equal(
      (await fetch(app.base + '/key', { headers: { Origin: 'https://third-party.example' } })).status,
      403,
    )
    const other = transport(app.base, { pin: () => 'wrong key' })
    await assertCode(other('state', {}, a.token), 'changedKey')
  })
  await A('examples')
  const product = (await A('state')).products[0]
  const row = (
    await A('shipment', {
      items: [
        { tracking: 'QA-2026319', order: 'QA-ORDER-9', carrier: 'Test', warehouse: 'RUH-01', qty: 3 },
      ],
    })
  )[0]
  const sheet = await A('saveSheet', {
    ...starting,
    price: 12,
    weight: 1,
    length: 3,
    width: 5,
    height: 10,
    rate: 0.5,
    perKg: 19,
    name: 'QA-SECRET-PLAN',
  })
  const job = await A('image', { type: 'white', files: [{ example: 'bottle' }] })
  await t.test('lists, search, detail, write, export, audit by record', async () => {
    for (const [kind, obj, q] of [
      ['shipment', row, 'QA-ORDER'],
      ['product', product, product.sourceId],
      ['sheet', sheet, 'QA-SECRET'],
      ['job', job, job.id],
    ]) {
      const id = obj.id
      assert.equal((await A('list', { kind, query: q })).length, 1)
      assert.deepEqual(await B('list', { kind, query: q }), [])
      await cross(B('detail', { kind, id }))
      await cross(B('remove', { kind, id }))
      if (kind !== 'job') {
        assert.ok(!(await B('export', { kind })).includes(q))
        await cross(B('export', { kind, ids: [id] }))
      }
      assert.equal((await A('detail', { kind, id })).id, id)
      assert.ok((await B('log', { query: id })).every((r) => r.action === 'denied'))
    }
    await cross(B('sync', { ids: [row.id] }))
    await cross(B('mark', { id: product.id, saved: true }))
    await cross(B('saveSheet', sheet))
    await cross(B('retry', { id: job.id }))
    assert.ok((await B('state')).logs.filter((x) => x.action === 'denied').length >= 15)
    assert.equal((await A('me')).prefs.lang, 'zh')
    assert.equal((await B('me')).prefs.lang, 'ar')
  })
  await t.test('private original, thumbnail, final image and source reuse', async () => {
    let j
    for (let i = 0; i < 100; i++) {
      j = await A('detail', { kind: 'job', id: job.id })
      if (j.status === 'done' || j.status === 'failed') break
      await delay(100)
    }
    assert.equal(j.status, 'done', j.error)
    for (const id of [j.inputs[0], j.preview, j.output]) {
      await cross(B('media', { id }))
      await assertCode(call('media', { id }), 'unauthorized')
      assert.match(await A('media', { id }), /^data:/)
      assert.equal((await fetch(app.base + '/media/' + id)).status, 404)
    }
    await cross(B('image', { type: 'white', files: [{ media: j.output }] }))
  })
  await t.test('logout, session invalidation, one-time password recovery and hashing', async () => {
    await B('logout')
    await assertCode(B('state'), 'unauthorized')
    const u = app.store.first('SELECT * FROM users WHERE id=?', a.user.id)
    assert.ok(!JSON.stringify(u).includes(credentials.password))
    assert.ok(!JSON.stringify(u).includes(a.recoveryCode))
    const recovery = { ...credentials, password: 'This-is-a-new-test-password', recovery: a.recoveryCode }
    const changed = await call('recover', recovery)
    assert.notEqual(changed.recoveryCode, a.recoveryCode)
    await assertCode(A('state'), 'unauthorized')
    await assertCode(call('recover', recovery), 'invalidRecovery')
    await assertCode(call('login', credentials), 'invalidLogin')
    assert.equal((await call('login', recovery)).user.id, a.user.id)
  })
})

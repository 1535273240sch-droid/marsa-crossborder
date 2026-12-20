import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { start } from '../server/http.mjs'
import { readConfig, unpackedId } from '../server/config.mjs'
import { transport } from '../src/transport.mjs'

test('device workspace shares only the local owner between its unpacked extension and loopback browser', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'marsa-device-'))
  const config = { ...readConfig('config.example.json', { isolated: true }), localExtension: unpackedId() }
  const real = globalThis.fetch
  const ap = await start({ dir, port: 0, config, schedule: false })
  t.after(async () => {
    globalThis.fetch = real
    await ap.stop()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  const ext = 'chrome-extension://' + config.localExtension
  let origin = ap.base,
    extra = {}
  globalThis.fetch = (url, opt) => {
    assert.ok(url.startsWith(ap.base + '/'))
    return real(url, { ...opt, headers: { ...opt.headers, ...(origin ? { origin } : {}), ...extra } })
  }
  const call = transport(ap.base, { pin: async () => null })
  const legacy = 'legacy-account'
  ap.store.run(
    'INSERT INTO users VALUES(?,?,?,?,?,?)',
    legacy,
    'existing@example.invalid',
    'disabled',
    'disabled',
    '{}',
    new Date().toISOString(),
  )
  const a = await call('localWorkspace', { lang: 'zh', owner: legacy })
  const first = await call('me', {}, a.token)
  assert.equal(first.local, true)
  assert.equal(first.role, 'user')
  for (const op of ['login', 'register', 'recover']) {
    await assert.rejects(call(op, {}), { code: 'forbidden' })
  }
  assert.notEqual(first.id, legacy)
  assert.equal((await call('localWorkspace', {}, a.token)).token, a.token)
  origin = ext
  const b = await call('localWorkspace', { lang: 'ar' })
  assert.equal((await call('state', { mode: 'workbench', popup: true }, b.token)).user.id, first.id)
  const value = {
    view: 'store',
    store: 'STR123456-NAE',
    project: 'PRJ112233',
    metrics: { sales: 0, pending: 5 },
  }
  const at = Date.now()
  await assert.rejects(call('noonBrowser', { at, value: { ...value, extra: 'unsupported' } }, b.token), {
    code: 'invalid',
  })
  await assert.rejects(call('noonBrowser', { at: at - 100000, value }, b.token), { code: 'invalid' })
  const orders = { at, status: 'ready', rows: [{ order: 'TEST-1', status: 'Packed', qty: 1 }] }
  const withLists = { ...value, modules: { orders } }
  await assert.rejects(
    call(
      'noonBrowser',
      {
        at,
        value: {
          ...value,
          modules: { orders: { ...orders, rows: [{ order: 'TEST-1', customer: 'hidden' }] } },
        },
      },
      b.token,
    ),
    { code: 'invalid' },
  )
  assert.equal(await call('noonBrowser', { at, value: withLists }, b.token), true)
  origin = ap.base
  assert.deepEqual(await call('noonVisible', {}, a.token), { at, value: withLists })
  origin = ext
  assert.equal(await call('noonBrowser', { at, value }, b.token), true)
  assert.equal(await call('noonBrowser', { at: at - 5, value: null }, b.token), false)
  origin = ap.base
  assert.deepEqual(await call('noonVisible', {}, a.token), { at, value })
  await assert.rejects(call('noonBrowser', { at, value, fromExtension: true }, a.token), {
    code: 'forbidden',
  })
  await assert.rejects(call('noonPrepare', { store: 'STR123456-NSA', project: value.project }, a.token), {
    code: 'nScope',
  })
  const prepared = await call('noonPrepare', value, a.token)
  assert.equal(prepared.code, value.store)
  assert.equal(prepared.currency, 'AED')
  assert.equal(prepared.noon, undefined)
  assert.equal(prepared.noonLinked, undefined)
  assert.equal((await call('noonPrepare', value, a.token)).id, prepared.id)
  origin = ext
  await call('noonBrowser', { at: Date.now(), value: null }, b.token)
  assert.equal(await call('noonVisible', {}, b.token), null)
  await assert.rejects(call('noonPrepare', value, b.token), { code: 'nScope' })
  assert.equal(ap.store.first('select count(*) n from users').n, 2)
  assert.equal(ap.store.first("select count(*) n from users where pass='' and recovery=''").n, 1)
  await assert.rejects(call('state', {}), { code: 'unauthorized' })
  for (origin of [null, 'chrome-extension://' + 'b'.repeat(32)]) {
    await assert.rejects(call('localWorkspace', { localRequest: true }), { code: 'forbidden' })
    await assert.rejects(call('me', {}, b.token), { code: 'unauthorized' })
  }
  origin = ap.base
  extra = { 'x-forwarded-for': '127.0.0.1' }
  await assert.rejects(call('localWorkspace'), { code: 'forbidden' })
  extra = {}
  await assert.rejects(ap.service.call({ action: 'localWorkspace', localRequest: true }), {
    publicCode: 'forbidden',
  })
  ap.store.run('UPDATE sessions SET expires=1')
  const fresh = await call('localWorkspace', {}, a.token)
  assert.notEqual(fresh.token, a.token)
  assert.equal((await call('me', {}, fresh.token)).id, first.id)
  for (const key of ['publicOrigin', 'sandbox']) {
    config[key] = key === 'sandbox' ? true : 'https://workspace.example.invalid'
    assert.equal((await ap.service.call({ action: 'localWorkspace' }, true)).local, false)
    await assert.rejects(ap.service.call({ action: 'me', token: fresh.token }, true), {
      publicCode: 'unauthorized',
    })
    delete config[key]
  }
})

test('device mode is unavailable to isolated and configured servers unless explicitly enabled locally', () => {
  assert.equal(readConfig('config.example.json', { isolated: true }).localExtension, undefined)
  assert.equal(readConfig('config.example.json').localExtension, undefined)
  assert.match(unpackedId(), /^[a-p]{32}$/)
})

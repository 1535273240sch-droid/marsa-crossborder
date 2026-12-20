import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { start } from '../server/http.mjs'
import { snapshot } from '../scripts/backup.mjs'
import { metaConfig } from '../server/meta-graph.mjs'
import { transport } from '../src/transport.mjs'
import { metaFixture, local, sign } from './meta-fixture.mjs'

async function fixture(t) {
  const f = metaFixture(),
    { config, meta, info } = f
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'marsa-meta-test-'))
  let app = await start({ config, dir, port: 0, schedule: false })
  t.after(async () => {
    await app.stop()
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
    assert.deepEqual(info.problems, [])
  })
  const rpc = transport(app.base, { pin: async () => null })
  async function register() {
    const result = await rpc('register', {
      email: randomUUID() + '@example.invalid',
      password: 'Synthetic-only-qa-1',
    })
    const {
      token,
      user: { id },
    } = result
    meta.owners.push(id)
    return {
      id,
      token,
      call: (op = 'status', d = {}) =>
        app.service.call({ token, action: 'meta', data: { op, confirm: true, demo: false, ...d } }),
    }
  }
  const user = await register()
  const call = user.call
  const route = (p, opt) => local(app, p, opt)
  const launch = (ticket) =>
    route('/meta/connect', {
      body: JSON.stringify({ ticket }),
      headers: { origin: meta.origin, 'content-type': 'application/json' },
    })
  async function begin(client = call) {
    const { ticket } = await client('begin')
    const res = await launch(ticket)
    assert.equal(res.code, 200)
    const url = new URL(JSON.parse(res.body).url)
    assert.equal(url.origin, 'https://www.facebook.com')
    assert.equal(url.searchParams.get('response_type'), 'code')
    assert.equal(url.searchParams.get('redirect_uri'), meta.origin + '/meta/callback')
    assert.ok(!url.href.includes(meta.secret))
    const value = res.headers['set-cookie'][0]
    for (const attr of ['Secure', 'HttpOnly', 'SameSite=Lax']) assert.ok(value.includes(attr))
    const state = url.searchParams.get('state'),
      cookie = value.split(';')[0]
    const finish = (suffix = '&code=synthetic-code', cookieValue = cookie) =>
      route('/meta/callback?state=' + state + suffix, { headers: { cookie: cookieValue } })
    return { ticket, finish, url }
  }
  async function connect(client = call) {
    const { finish } = await begin(client)
    const result = await finish()
    assert.equal(result.headers.location, '/meta/complete')
    const pending = await client()
    assert.equal(pending.phase, 'select')
    return client('select', { selection: pending.selection, page: info.page })
  }
  const webhook = async (payload = f.events(), raw = JSON.stringify(payload), sig = sign(meta, raw)) =>
    route('/meta/webhook', {
      body: raw,
      headers: { 'content-type': 'application/json', 'x-hub-signature-256': 'sha256=' + sig },
    })
  const sub = async () => {
    const { rev } = await connect()
    return call('subscribe', { rev, fields: ['messages', 'leadgen'] })
  }
  function signed(d, where = 'delete', bad = false) {
    const p = Buffer.from(
      JSON.stringify({
        algorithm: 'HMAC-SHA256',
        issued_at: Math.floor(info.time / 1000),
        user_id: info.uid,
        ...d,
      }),
    ).toString('base64url')
    const sig = bad ? 'bad' : sign(meta, p, 'base64url')
    return route('/meta/' + where, {
      body: 'signed_request=' + sig + '.' + p,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
    })
  }
  return {
    ...f,
    dir,
    user,
    call,
    route,
    register,
    launch,
    begin,
    connect,
    webhook,
    sub,
    signed,
    get app() {
      return app
    },
    restart: async () => {
      await app.stop()
      app = await start({ config, dir, port: 0, schedule: false })
    },
  }
}
const err = (publicCode) => ({ publicCode })
test('Meta 01 · disabled by default, external secrets only, sandbox exclusion', () => {
  assert.equal(metaConfig(), undefined)
  const input = {
    ...metaFixture().meta,
    enabled: true,
    owners: [randomUUID()],
    appSecretEnv: 'TEST_FB_APP',
    vaultKeyEnv: 'TEST_FB_KEY',
    verifyTokenEnv: 'TEST_FB_VERIFY',
  }
  assert.equal(metaConfig(input, null, true), undefined)
  assert.throws(() => metaConfig(input))
  delete input.secret
  delete input.verify
  delete input.key
  assert.throws(() => metaConfig(input))
  process.env.TEST_FB_APP = 'mock-app-not-for-real-use'
  process.env.TEST_FB_KEY = Buffer.alloc(32, 7).toString('base64')
  process.env.TEST_FB_VERIFY = 'mock-verify-not-for-real-use'
  try {
    const cfg = metaConfig(input)
    assert.ok(!JSON.stringify(cfg).includes('mock-'))
    for (const extra of [
      { owners: [] },
      { features: ['unknown'] },
      { version: 'latest' },
      { origin: 'http://marsa.test' },
      { origin: 'https://example.org/?a=1' },
      { allowPublish: 'true' },
      { appSecret: 'private' },
    ])
      assert.throws(() => metaConfig({ ...input, ...extra }))
  } finally {
    delete process.env.TEST_FB_APP
    delete process.env.TEST_FB_KEY
    delete process.env.TEST_FB_VERIFY
  }
})
test('Meta 02 · cookie, state, origin, consent, one use, cancellation, expiry and session invalidation', async (t) => {
  const { begin, route, call, launch, meta, info, user, app } = await fixture(t)
  assert.equal((await route('/meta/login', { host: 'bad.invalid' })).code, 404)
  assert.equal(
    (
      await route('/meta/connect', {
        body: '{}',
        headers: { origin: 'https://bad.invalid', 'content-type': 'application/json' },
      })
    ).code,
    403,
  )
  await assert.rejects(call('begin', { demo: true }), err('forbidden'))
  await assert.rejects(call('begin', { confirm: false }), err('metaConfirm'))
  const b = await begin()
  assert.match(b.url.searchParams.get('scope'), /pages_messaging/)
  assert.equal((await launch(b.ticket)).code, 403)
  assert.equal((await b.finish('&code=x', '')).headers.location, '/meta/failed')
  assert.equal((await b.finish('&state=collision&code=x')).headers.location, '/meta/failed')
  assert.equal((await b.finish('&error=access_denied')).headers.location, '/meta/failed')
  assert.equal((await call()).outcome, 'metaDenied')
  assert.equal((await b.finish()).headers.location, '/meta/failed')
  meta.configId = '999'
  const c = await begin()
  assert.equal(c.url.searchParams.get('config_id'), '999')
  assert.ok(!c.url.searchParams.has('scope'))
  info.time += 600001
  assert.equal((await call()).outcome, 'metaTimeout')
  assert.equal((await c.finish()).headers.location, '/meta/failed')
  const d = await begin()
  await app.service.call({ action: 'logout', token: user.token, data: {} })
  assert.equal((await d.finish()).headers.location, '/meta/failed')
  assert.equal(info.calls.length, 0)
})
test('Meta 03 · app and identity validation, page-granular permissions, viewer and duplicate page isolation', async (t) => {
  const { info, call, begin, connect, register, app, user, meta } = await fixture(t)
  info.debug = { app_id: '777' }
  assert.equal((await (await begin()).finish()).headers.location, '/meta/failed')
  info.debug = null
  info.granular = [{ scope: 'pages_manage_posts', target_ids: ['999'] }]
  info.tasks = info.tasks.filter((v) => !v.includes('MESSAGING'))
  const result = await connect(),
    rev = result.rev
  assert.ok(result.page.missing.posts.includes('pages_manage_posts'))
  assert.ok(result.page.missing.messages.includes('MESSAGE'))
  assert.doesNotMatch(JSON.stringify(result), /synthetic-|access_token|userToken/)
  await assert.rejects(call('post', { rev }), err('metaPermission'))
  const other = await register()
  await assert.rejects(connect(other.call), err('metaInUse'))
  assert.equal((await other.call()).status, 'disconnected')
  await assert.rejects(other.call('disconnect', { rev }), err('metaChanged'))
  meta.owners.splice(1)
  assert.equal((await other.call()).status, 'forbidden')
  app.store.run("INSERT INTO teams(id,owner,title) VALUES('test',?,'QA')", other.id)
  app.store.run("INSERT INTO membership VALUES(?, 'test', 'viewer')", user.id)
  assert.equal((await call()).status, 'forbidden')
  await assert.rejects(call('begin'), err('forbidden'))
})
test('Meta 04 · verification challenge, raw signature, events, replay, persistence, PII filtering and backup exclusion', async (t) => {
  const f = await fixture(t),
    { meta, call, sub, route, webhook, events, info } = f
  const { rev } = await sub()
  const url = '/meta/webhook?hub.mode=subscribe&hub.challenge=00001&hub.verify_token='
  assert.equal((await route(url + 'wrong')).code, 403)
  assert.equal((await route(url + meta.verify)).body, '00001')
  const raw = JSON.stringify(events(), null, 2)
  assert.equal((await webhook(null, raw, sign(meta, raw.trim() + ' '))).code, 403)
  assert.equal((await webhook(null, raw)).code, 200)
  assert.equal((await webhook()).code, 200)
  const wrong = events()
  wrong.entry[0].messaging[0].message = { mid: 'm2', is_echo: true, text: 'Ignore' }
  wrong.entry[0].changes[0].value.page_id = '909'
  await webhook(wrong)
  assert.equal((await call()).leads[0].state, 'pending')
  await f.restart()
  await f.app.service.pollMeta()
  const state = await call()
  assert.equal(state.messages.length, 1)
  assert.equal(state.leads.length, 1)
  assert.equal(state.leads[0].email, 'visitor@example.invalid')
  assert.doesNotMatch(JSON.stringify(state), /EXCLUDE_THIS|synthetic-|sender/)
  assert.equal(info.calls.filter((c) => c.path === '802').length, 1)
  const backup = new DatabaseSync(await snapshot(f.dir), { readOnly: true })
  assert.equal(
    backup.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE 'meta_%'").get().n,
    0,
  )
  backup.close()
  for (const table of ['meta_accounts', 'meta_events', 'audit']) {
    const rows = f.app.store.rows('SELECT * FROM ' + table)
    for (const row of rows)
      for (const value of Object.values(row)) {
        assert.doesNotMatch(
          value instanceof Uint8Array ? Buffer.from(value).toString() : String(value),
          /synthetic-|visitor@example|Hello from mock/,
        )
      }
  }
  const gone = await call('disconnect', { rev })
  assert.equal(gone.status, 'disconnected')
  assert.equal(f.app.store.rows('SELECT * FROM meta_events').length, 0)
})
test('Meta 05 · writes guarded by config, confirmation, request reservation and signed inbound messages within 24 hours', async (t) => {
  const { info, meta, sub, call, webhook, app } = await fixture(t)
  const { rev } = await sub()
  const d = { rev, text: 'test', requestId: randomUUID() }
  meta.allowPublish = false
  await assert.rejects(call('post', d), err('metaReadOnly'))
  meta.allowPublish = true
  await assert.rejects(call('post', { ...d, confirm: false }), err('metaConfirm'))
  await assert.rejects(call('post', { ...d, rev: 'wrong' }), err('metaChanged'))
  await Promise.all([call('post', d), assert.rejects(call('post', d), err('locked'))])
  await assert.rejects(call('post', d), err('metaDuplicate'))
  assert.equal(info.calls.filter((x) => x.path === '401/feed').length, 1)
  await webhook()
  const messageId = (await call()).messages[0].id
  const rep = { rev, messageId, requestId: randomUUID(), recipient: '999', text: 'Reply' }
  await assert.rejects(call('reply', { ...rep, messageId: 'not-authorized' }), err('forbidden'))
  await call('reply', rep)
  assert.deepEqual(info.calls.find((x) => x.path === '401/messages').payload, {
    recipient: { id: '901' },
    messaging_type: 'RESPONSE',
    message: { text: 'Reply' },
  })
  info.override = async (p) => {
    if (p.endsWith('/feed')) throw Error('fake provider detail')
  }
  const timed = { ...d, requestId: randomUUID(), text: 'second' }
  await assert.rejects(call('post', timed), err('metaUncertain'))
  await assert.rejects(call('post', timed), err('metaDuplicate'))
  info.override = null
  info.time += 86400000
  // Simulate a new active MARSA session after the 24h window.
  app.store.run('UPDATE sessions SET expires=?', info.time + 3600000)
  info.fields = []
  const fresh = await sub()
  await assert.rejects(call('reply', { ...rep, rev: fresh.rev }), err('metaWindow'))
})
test('Meta 06 · retry with backoff, permission failures, revoked token and delayed responses after disconnect', async (t) => {
  const f = await fixture(t)
  const { rev } = await f.sub()
  await f.webhook()
  const errResponse = (code) =>
    Response.json({ error: { code, message: 'sensitive string' } }, { status: 400 })
  f.info.override = (p) => (p === '802' ? errResponse(4) : undefined)
  await f.app.service.pollMeta()
  await f.app.service.pollMeta()
  assert.equal(f.info.calls.filter((v) => v.path === '802').length, 1)
  f.info.time += 60000
  f.info.override = (p) => (p === '802' ? errResponse(200) : undefined)
  await f.app.service.pollMeta()
  const bad = (await f.call()).leads[0]
  assert.equal(bad.state, 'failed')
  assert.equal(bad.problem, 'metaPermission')
  f.info.override = null
  assert.equal((await f.call('retry', { rev, leadId: bad.id })).leads[0].state, 'ready')
  f.info.override = () => errResponse(190)
  await assert.rejects(f.call('check', { rev }), err('metaExpired'))
  assert.equal((await f.call()).status, 'expired')
  assert.equal(f.app.store.first('SELECT sealed FROM meta_accounts').sealed, null)
  f.info.override = null
  const fresh = await f.connect()
  let resume
  const hold = new Promise((resolve) => {
    resume = resolve
  })
  f.info.override = () => hold
  const checking = f.call('check', { rev: fresh.rev })
  await f.call('disconnect', { rev: fresh.rev })
  resume()
  await assert.rejects(checking, err('metaChanged'))
  assert.equal((await f.call()).status, 'disconnected')
})
test('Meta 07 · signed deauthorization and deletion requests, unsubscribe and remote revoke', async (t) => {
  const { call, signed, route, webhook, app, sub, info } = await fixture(t)
  const { rev } = await sub()
  await webhook()
  assert.equal((await signed({}, 'delete', true)).code, 403)
  assert.equal((await signed({ algorithm: 'invalid' })).code, 403)
  assert.equal((await signed({ issued_at: 1 })).code, 403)
  await call('subscribe', { rev, fields: [] })
  assert.deepEqual(info.fields, [])
  const receipt = JSON.parse((await signed({})).body)
  assert.ok(receipt.url.includes(receipt.confirmation_code))
  assert.equal((await route(receipt.url.slice('https://callback.example.invalid'.length))).code, 200)
  assert.equal(app.store.rows('SELECT * FROM meta_events').length, 0)
  await sub()
  await signed({})
  assert.equal((await call()).status, 'active')
  info.time += 2000
  assert.equal((await signed({}, 'deauthorize')).code, 200)
  assert.equal((await call()).status, 'disconnected')
  const a = await sub()
  await call('revoke', { rev: a.rev })
  assert.equal((await call()).status, 'disconnected')
  assert.equal(info.calls.at(-1).method, 'DELETE')
})

test('Meta 08 · preserve numeric webhook IDs beyond 53 bits, match form, delete PII and block redelivery', async (t) => {
  const f = await fixture(t)
  const { rev } = await f.sub()
  const raw =
    '{"object":"page","entry":[{"id":401,"changes":[{"field":"leadgen","value":{"created_time":' +
    Math.floor(f.info.time / 1000) +
    ',"page_id":401,"leadgen_id":9876543210987654321,"form_id":803}}]}]}'
  f.info.override = (path, opt, url) => {
    if (path !== '9876543210987654321') return
    assert.equal(url.searchParams.get('fields'), 'id,created_time,form_id,field_data')
    return new Response(
      '{"id":9876543210987654321,"form_id":803,"field_data":[{"name":"email","values":["local@example.invalid"]}]}',
    )
  }
  assert.equal((await f.webhook(null, raw)).code, 200)
  await f.app.service.pollMeta()
  const { leads } = await f.call()
  assert.equal(leads[0].email, 'local@example.invalid')
  await f.call('forget', { eventKind: 'lead', eventId: leads[0].id, rev })
  await f.webhook(null, raw)
  assert.deepEqual((await f.call()).leads, [])
  await f.webhook()
  f.info.override = (p) =>
    p === '802'
      ? Response.json({
          id: '802',
          form_id: '999',
          field_data: [{ name: 'email', values: ['wrong@example.invalid'] }],
        })
      : undefined
  await f.app.service.pollMeta()
  const bad = await f.call()
  assert.equal(bad.leads[0].state, 'failed')
  assert.ok(!JSON.stringify(bad).includes('wrong@example.invalid'))
  await f.call('forget', { eventKind: 'inbox', eventId: bad.messages[0].id, rev })
  await f.webhook()
  assert.equal((await f.call()).messages.length, 0)
  f.info.time += 31 * 86400000
  await f.app.service.pollMeta()
  assert.equal(f.app.store.first('SELECT COUNT(*) n FROM meta_events').n, 0)
})
test('Meta 09 · short data access expiry, no stale tokens, tamper detection and local removal without a key', async (t) => {
  const f = await fixture(t)
  f.info.debug = { data_access_expires_at: Math.floor(f.info.time / 1000) + 90 }
  const a = await f.connect()
  assert.equal(a.expires, f.info.debug.data_access_expires_at * 1000)
  f.info.time += 91000
  await f.app.service.pollMeta()
  assert.equal((await f.call()).status, 'expired')
  assert.equal(f.app.store.first('SELECT sealed FROM meta_accounts').sealed, null)
  f.info.debug = null
  const next = await f.connect()
  assert.notEqual(next.rev, a.rev)
  f.app.store.run('UPDATE meta_accounts SET sealed=zeroblob(50)')
  assert.equal((await f.call()).status, 'vault')
  await assert.rejects(f.call('check', { rev: next.rev }), err('metaVault'))
  await f.call('disconnect', { rev: next.rev })
  assert.equal((await f.call()).status, 'disconnected')
})
test('Meta 10 · reject unrelated app fields, page disappearance, stale selection and external paging URLs', async (t) => {
  const f = await fixture(t)
  f.info.override = (p, opt, url) => {
    if (p === 'me/accounts' && !url.searchParams.has('after')) {
      return Response.json({
        data: [],
        paging: { next: 'https://other.example.invalid/not-followed', cursors: { after: 'safe' } },
      })
    }
  }
  await (await f.begin()).finish()
  const a = await f.call()
  assert.equal(a.pages.length, 1)
  await assert.rejects(f.call('select', { page: '402', selection: a.selection }), err('forbidden'))
  await f.call('cancel')
  await assert.rejects(f.call('select', { page: '401', selection: a.selection }), err('metaTimeout'))
  const { rev } = await f.connect()
  f.info.fields = ['feed']
  await assert.rejects(f.call('subscribe', { rev, fields: ['messages'] }), err('metaShared'))
  assert.ok(!f.info.calls.some((x) => x.path.endsWith('subscribed_apps') && x.method !== 'GET'))
  f.info.page = '403'
  await assert.rejects(f.call('check', { rev }), err('metaExpired'))
  assert.equal((await f.call()).status, 'expired')
})
test('Meta 11 · disconnect during subscription preflight prevents later writes, deauth cancels pending selection', async (t) => {
  const f = await fixture(t)
  const { rev } = await f.connect()
  let resume
  const pending = new Promise((resolve) => {
    resume = resolve
  })
  f.info.override = (p) => (p.endsWith('/subscribed_apps') ? pending : undefined)
  const changing = f.call('subscribe', { rev, fields: ['messages'] })
  await f.call('disconnect', { rev })
  resume()
  await assert.rejects(changing, err('metaChanged'))
  assert.ok(!f.info.calls.some((x) => x.path.endsWith('subscribed_apps') && x.method !== 'GET'))
  await (await f.begin()).finish()
  const { selection } = await f.call()
  await f.signed({}, 'deauthorize')
  await assert.rejects(f.call('select', { selection, page: f.info.page }), err('metaTimeout'))
})

test('Meta 12 · disabled and sandbox servers expose no login, callback, Webhook or Graph access', async (t) => {
  const f = await fixture(t)
  for (const sandbox of [false, true]) {
    f.config.sandbox = sandbox
    f.config.meta = sandbox ? f.meta : undefined
    await f.restart()
    assert.deepEqual(await f.call(), { status: 'disabled' })
    await assert.rejects(f.call('begin'), err('metaDisabled'))
    for (const path of ['login', 'callback', 'webhook']) {
      assert.equal((await f.route('/meta/' + path)).code, 404)
    }
    assert.equal((await f.webhook()).code, 404)
    await f.app.service.pollMeta()
    assert.deepEqual(f.info.calls, [])
  }
})

test('Meta 13 · guard writes before pagination, narrow capabilities on restart and recheck new permissions', async (t) => {
  const f = await fixture(t)
  const { rev } = await f.sub()
  const count = f.info.calls.length
  await assert.rejects(
    f.call('post', { rev, offset: -1, text: 'no delivery', requestId: randomUUID() }),
    err('invalid'),
  )
  assert.equal(f.info.calls.length, count)
  f.meta.features = ['messages']
  await f.restart()
  assert.deepEqual((await f.call()).fields, ['messages'])
  await assert.rejects(f.call('post', { rev, text: 'off', requestId: randomUUID() }), err('metaPermission'))
  await f.call('check', { rev })
  f.meta.features = ['posts', 'messages', 'leads']
  await f.restart()
  const stale = await f.call()
  assert.equal(stale.page.missing.posts, undefined)
  await assert.rejects(
    f.call('post', { rev, text: 'verify first', requestId: randomUUID() }),
    err('metaPermission'),
  )
  const checked = await f.call('check', { rev })
  assert.deepEqual(checked.page.missing.posts, [])
  assert.deepEqual(checked.fields, ['messages'])
})

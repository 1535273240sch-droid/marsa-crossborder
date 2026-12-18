import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { request } from 'node:http'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { desktopAuth, windowsVault } from '../server/market-oauth.mjs'
import { permissions } from '../server/market-live.mjs'

const adsScope = 'https://www.googleapis.com/auth/adwords'
const owner = randomUUID()
const synthetic = () => ({
  owners: [owner],
  customerId: '0000000001',
  clientId: 'qa-client.example.invalid',
  clientSecret: 'qa-client-secret',
})
// Only the application's ephemeral loopback listener is contacted. The provider
// exchange and vault are in-memory fixtures except in the Windows-only test.
function fixture(t, response = async () => ({ refresh_token: 'qa-refresh', scope: adsScope })) {
  const g = synthetic()
  const cfg = { market: { googleAds: g } }
  const calls = []
  const saved = []
  const session = desktopAuth(cfg, {
    vault: () => ({
      read: () => saved.at(-1),
      save: (value) => saved.push(value),
      clear: () => {
        saved.length = 0
      },
    }),
    exchange: async (settings, args) => {
      assert.equal(settings, g)
      calls.push(args)
      return response()
    },
  })
  t.after(() => session.shutdown())
  const start = async () => {
    const url = new URL(await session.start(owner))
    assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth')
    assert.ok(!url.toString().includes(g.clientSecret))
    const params = Object.fromEntries(url.searchParams)
    const redirect = new URL(params.redirect_uri)
    assert.equal(redirect.protocol, 'http:')
    assert.equal(redirect.hostname, '127.0.0.1')
    assert.equal(redirect.pathname, '/')
    assert.ok(redirect.port)
    return { params, redirect }
  }
  return { g, cfg, calls, saved, start, session }
}

function callback({ redirect, params }, values = {}, options = {}) {
  const url = new URL(redirect)
  url.searchParams.set('state', params.state)
  url.searchParams.set('code', 'qa-code')
  for (const [key, value] of Object.entries(values)) {
    if (value === null) url.searchParams.delete(key)
    else if (Array.isArray(value)) value.forEach((v) => url.searchParams.append(key, v))
    else url.searchParams.set(key, value)
  }
  return new Promise((resolve, reject) => {
    const req = request(url, { ...options, agent: false, signal: AbortSignal.timeout(5000) }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (s) => {
        body += s
      })
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }))
    })
    req.on('error', reject)
    req.end()
  })
}

test('Desktop OAuth · validates owner, state, host and PKCE before saving only the refresh token', async (t) => {
  const { g, cfg, start, session, calls, saved } = fixture(t)
  await assert.rejects(session.start('other'), { publicCode: 'forbidden' })
  assert.equal(permissions(cfg, owner).suggest, false)
  const attempt = await start()
  const { params } = attempt
  assert.equal(params.response_type, 'code')
  assert.equal(params.client_id, g.clientId)
  assert.equal(params.scope, adsScope)
  assert.equal(params.access_type, 'offline')
  assert.equal(params.code_challenge_method, 'S256')
  assert.match(params.state, /^[\w-]{32,}$/)
  const refused = await Promise.all([
    callback(attempt, { state: null }),
    callback(attempt, { state: 'invalid' }),
    callback(attempt, { state: [params.state] }),
    callback(attempt, {}, { method: 'POST' }),
    callback(attempt, {}, { headers: { host: 'invalid.example' } }),
  ])
  for (const response of refused) assert.equal(response.status, 400)
  assert.deepEqual(calls, [])
  assert.deepEqual(saved, [])
  const r = await callback(attempt)
  assert.equal(r.status, 200)
  assert.equal(r.headers['cache-control'], 'no-store')
  assert.equal(r.headers['referrer-policy'], 'no-referrer')
  assert.match(r.headers['content-security-policy'], /default-src 'none'/)
  assert.doesNotMatch(r.body, /qa-code|qa-refresh|qa-client-secret/)
  assert.equal(calls.length, 1)
  const [call] = calls
  assert.equal(call.code, 'qa-code')
  assert.equal(call.grant_type, 'authorization_code')
  assert.equal(call.redirect_uri, params.redirect_uri)
  assert.equal(createHash('sha256').update(call.code_verifier).digest('base64url'), params.code_challenge)
  assert.deepEqual(saved, ['qa-refresh'])
  assert.equal(g.refreshToken, 'qa-refresh')
  assert.equal(permissions(cfg, owner).suggest, true)
  assert.throws(() => session.disconnect('other'), { publicCode: 'forbidden' })
  assert.equal(g.refreshToken, 'qa-refresh')
  session.disconnect(owner)
  assert.equal(g.refreshToken, undefined)
  assert.equal(permissions(cfg, owner).suggest, false)
  assert.deepEqual(saved, [])
})

test('Desktop OAuth · cancelled, malformed and unscoped exchanges cannot store credentials', async (t) => {
  for (const [values, result, expected] of [
    [{ code: null }, {}, 0],
    [{ code: ['second'] }, {}, 0],
    [{ error: 'access_denied' }, {}, 0],
    [{}, { access_token: 'qa-access' }, 1],
    [{}, { refresh_token: 'qa-refresh', scope: 'profile' }, 1],
    [{}, new Error('qa-secret'), 1],
  ]) {
    const { start, calls, saved, g } = fixture(t, async () => {
      if (result instanceof Error) throw result
      return result
    })
    const r = await callback(await start(), values)
    assert.equal(r.status, 400)
    assert.doesNotMatch(r.body, /qa-|access_denied/)
    assert.equal(calls.length, expected)
    assert.deepEqual(saved, [])
    assert.equal(g.refreshToken, undefined)
  }
})

test('Desktop OAuth · rejects a replay during exchange and discards an in-flight result after disconnect', async (t) => {
  const started = Promise.withResolvers(),
    release = Promise.withResolvers()
  const { start, calls, saved, g, session } = fixture(t, async () => {
    started.resolve()
    return release.promise
  })
  const first = await start()
  const current = await start()
  assert.notEqual(current.params.state, first.params.state)
  assert.notEqual(current.params.code_challenge, first.params.code_challenge)
  assert.equal((await callback(current, { state: first.params.state })).status, 400)
  const pending = callback(current).catch((error) => error)
  assert.equal(await Promise.race([started.promise, pending]), undefined)
  assert.equal((await callback(current)).status, 400)
  assert.equal(calls.length, 1)
  session.disconnect(owner)
  release.resolve({ refresh_token: 'qa-late' })
  await pending
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(saved, [])
  assert.equal(g.refreshToken, undefined)
})

test('Desktop OAuth · hosted, multi-owner, sandbox and environment credentials disable the desktop vault', () => {
  for (const settings of [
    { publicOrigin: 'https://example.invalid' },
    { sandbox: true },
    { owners: [owner, randomUUID()] },
    { refreshTokenEnv: 'QA_REFRESH' },
  ]) {
    const { publicOrigin, sandbox, ...options } = settings
    const cfg = { publicOrigin, sandbox, market: { googleAds: { ...synthetic(), ...options } } }
    const session = desktopAuth(cfg, { vault: () => assert.fail('unexpected vault access') })
    assert.equal(session.start, undefined)
    assert.equal(permissions(cfg, owner).oauth, false)
    session.shutdown()
  }
})

test(
  'Desktop OAuth · Windows DPAPI persists across sessions, separates owners, replaces and clears data',
  {
    skip: process.platform !== 'win32' && 'Requires Windows DPAPI',
  },
  (t) => {
    const prior = process.env.LOCALAPPDATA
    const base = mkdtempSync(join(tmpdir(), 'marsa-oauth-qa-'))
    process.env.LOCALAPPDATA = base
    t.after(() => {
      if (prior === undefined) delete process.env.LOCALAPPDATA
      else process.env.LOCALAPPDATA = prior
      rmSync(base, { recursive: true, force: true, maxRetries: 3 })
    })
    const g = synthetic()
    const token = 'qa-only-' + randomUUID()
    const vault = windowsVault(g)
    assert.equal(vault.read(), undefined)
    vault.save(token)
    const dir = join(base, 'Marsa', 'OAuth')
    const files = readdirSync(dir)
    assert.equal(files.length, 1)
    assert.match(files[0], /^[a-f0-9]{64}\.bin$/)
    assert.ok(!readFileSync(join(dir, files[0])).includes(Buffer.from(token)))
    for (const overrides of [
      { owners: [randomUUID()] },
      { customerId: '0000000002' },
      { clientId: 'different' },
    ])
      assert.equal(windowsVault({ ...g, ...overrides }).read(), undefined)
    const session = desktopAuth({ market: { googleAds: g } })
    t.after(() => session.shutdown())
    assert.equal(g.refreshToken, token)
    // A truncated or corrupt DPAPI blob must never become a usable token.
    writeFileSync(join(dir, files[0]), Buffer.from('invalid-test-data'))
    assert.throws(() => windowsVault(g).read(), { publicCode: 'upstreamAuth' })
    vault.save(token + '-replacement')
    assert.equal(windowsVault(g).read(), token + '-replacement')
    assert.deepEqual(readdirSync(dir), files)
    session.disconnect(owner)
    assert.equal(g.refreshToken, undefined)
    assert.equal(vault.read(), undefined)
    assert.deepEqual(readdirSync(dir), [])
  },
)

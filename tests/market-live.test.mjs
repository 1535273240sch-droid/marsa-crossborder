import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import {
  marketConfig,
  permissions,
  pullSource,
  googleRequest,
  googleToken,
  keywordIdeas,
} from '../server/market-live.mjs'

const owner = randomUUID(),
  other = randomUUID()
const disabled = { google: false, feed: false, suggest: false, oauth: false }
const tokenUrl = 'https://oauth2.googleapis.com/token'
const seed = 'desk lamp'
const credentials = {
  customerId: '0123456789',
  managerId: '9876543210',
  developerToken: 'test-developer',
  clientId: 'test-client',
  clientSecret: 'test-secret',
  refreshToken: 'test-refresh',
}

function settings(t, url = 'https://gateway.example.invalid/keywords') {
  const envName = (key, value) => {
    const name = 'MARSA_TEST_' + key + '_' + randomUUID().replaceAll('-', '')
    process.env[name] = value
    t.after(() => {
      delete process.env[name]
    })
    return name
  }
  const { customerId, managerId, developerToken, clientId, clientSecret, refreshToken } = credentials
  return {
    keywordFeed: { url, owners: [owner], tokenEnv: envName('FEED', 'test-feed') },
    googleAds: {
      owners: [owner],
      customerId,
      managerId,
      developerTokenEnv: envName('DEV', developerToken),
      clientIdEnv: envName('ID', clientId),
      clientSecretEnv: envName('SECRET', clientSecret),
      refreshTokenEnv: envName('REFRESH', refreshToken),
    },
  }
}

test('market settings resolve environment variables and keep secrets out of permission flags', (t) => {
  assert.deepEqual(marketConfig(), { googleTrends: true })
  assert.deepEqual(marketConfig({ unknown: true }, false, true), { googleTrends: false })
  const input = settings(t)
  const market = marketConfig(input, true)
  assert.equal(market.keywordFeed.token, 'test-feed')
  assert.equal(market.googleAds.refreshToken, 'test-refresh')
  assert.equal(input.googleAds.refreshToken, undefined)
  assert.deepEqual(permissions({ market }, owner), {
    google: true,
    feed: true,
    suggest: true,
    oauth: false,
  })
  assert.deepEqual(permissions({ market }, other), { ...disabled, google: true })
  assert.deepEqual(permissions({ market, sandbox: true }, owner), disabled)
  assert.deepEqual(permissions({}, owner), disabled)
  delete input.googleAds.refreshTokenEnv
  const local = marketConfig(input, false)
  assert.deepEqual(permissions({ market: local }, owner), {
    google: true,
    feed: true,
    suggest: false,
    oauth: true,
  })
  local.googleAds.refreshToken = 'local-fixture'
  assert.deepEqual(permissions({ market: local }, owner), {
    google: true,
    feed: true,
    suggest: true,
    oauth: true,
  })
  local.googleAds.noDesktop = true
  assert.equal(permissions({ market: local }, owner).oauth, false)
  assert.throws(() => marketConfig(input, true), /single local owner/)
  input.googleAds.owners.push(other)
  assert.throws(() => marketConfig(input, false), /single local owner/)
})

test('market settings reject credentials in config, malformed identifiers and untrusted URLs', (t) => {
  const { keywordFeed, googleAds } = settings(t)
  for (const url of [
    'http://gateway.example.invalid/',
    'http://localhost:8000/',
    'ftp://127.0.0.1/',
    'https://example.invalid/?token=abc',
    'https://example.invalid/#x',
    'https://auth:secret@example.invalid/',
  ])
    assert.throws(
      () => marketConfig({ keywordFeed: { ...keywordFeed, url } }, false),
      /Invalid keyword feed endpoint/,
    )
  assert.throws(() =>
    marketConfig({ keywordFeed: { ...keywordFeed, url: 'http://127.0.0.1:1234/' } }, true),
  )
  for (const patch of [
    { customerId: '123-45' },
    { managerId: 123 },
    { owners: [] },
    { owners: ['owner'] },
    { developerToken: 'x' },
    { refreshTokenEnv: 'not valid' },
  ])
    assert.throws(() => marketConfig({ googleAds: { ...googleAds, ...patch } }))
  assert.throws(() => marketConfig({ keywordFeed: { ...keywordFeed, token: 'unsafe' } }))
  assert.throws(() => marketConfig({ googleTrends: 'false' }))
  process.env[keywordFeed.tokenEnv] = 'test\nvalue'
  assert.throws(() => marketConfig({ keywordFeed }), /invalid market credential/)
  delete process.env[keywordFeed.tokenEnv]
  assert.throws(() => marketConfig({ keywordFeed }), /invalid market credential/)
})

test('authorized gateway posts only the requested market and receives a dated, normalized report', async (t) => {
  const requests = []
  const report = {
    country: 'SA',
    source: 'noon_search',
    from: '2026-01-01',
    to: '2026-01-07',
    matrix: [
      ['Search Query', 'Search Query Volume', 'Country'],
      ['مصباح', '200', 'SA'],
    ],
  }
  let reply = report,
    status = 200
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const part of req) body += part
    requests.push({ method: req.method, headers: req.headers, url: req.url, body })
    res.writeHead(status, {
      'content-type': 'application/json',
      ...(status === 307 ? { location: '/unexpected' } : {}),
    })
    res.end(JSON.stringify(reply))
  })
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const cfg = {
    timeout: 3000,
    market: marketConfig(
      { ...settings(t, 'http://127.0.0.1:' + server.address().port + '/query'), googleTrends: false },
      false,
    ),
  }
  for (const op of ['feed', 'suggest', 'collect', 'other']) {
    await assert.rejects(pullSource(cfg, other, 'SA', op, seed), { publicCode: 'notConfigured' })
    await assert.rejects(pullSource({ ...cfg, sandbox: true }, owner, 'SA', op, seed), {
      publicCode: 'notConfigured',
    })
  }
  await assert.rejects(pullSource(cfg, owner, 'US', 'feed'), { publicCode: 'insightCountry' })
  assert.equal(requests.length, 0)
  const result = await pullSource(cfg, owner, 'SA', 'feed', 'not transmitted')
  assert.deepEqual(result, {
    source: 'noon_search',
    from: report.from,
    to: report.to,
    rows: [
      {
        source: 'noon_search',
        country: 'SA',
        term: 'مصباح',
        unit: 'count',
        volume: 200,
        from: report.from,
        to: report.to,
      },
    ],
  })
  assert.equal(requests.length, 1)
  const [req] = requests
  assert.equal(req.method, 'POST')
  assert.equal(req.url, '/query')
  assert.equal(req.headers.authorization, 'Bearer test-feed')
  assert.equal(req.headers['x-marsa-user'], owner)
  assert.equal(req.headers['content-type'], 'application/json')
  assert.deepEqual(JSON.parse(req.body), { country: 'SA', limit: 5000 })
  for (const [patch, message] of [
    [{ country: 'AE' }, 'badResponse'],
    [{ from: null }, 'badResponse'],
    [{ source: 'google_rss' }, 'insightHeader'],
    [{ to: '2025-12-31' }, 'insightDate'],
    [
      {
        matrix: [
          ['Query', 'Volume'],
          ['private', '-1'],
        ],
      },
      'insightRow:2',
    ],
  ]) {
    reply = { ...report, ...patch }
    await assert.rejects(pullSource(cfg, owner, 'SA', 'feed'), { message })
  }
  for (const [code, publicCode] of [
    [401, 'upstreamAuth'],
    [429, 'rateLimited'],
    [503, 'upstreamError'],
    [307, 'offline'],
  ]) {
    status = code
    await assert.rejects(pullSource(cfg, owner, 'SA', 'feed'), { publicCode })
  }
  assert.ok(requests.every((r) => r.url === '/query'))
})

test('Google OAuth and Keyword Planner use separate credentials, language, region, and network', async () => {
  for (const [country, term, geo, language, managerId] of [
    ['SA', 'مصباح مكتب', '2682', '1019', credentials.managerId],
    ['AE', seed, '2784', '1000', undefined],
  ]) {
    const calls = []
    const fetchImpl = (url, options) => {
      calls.push({ url, ...options })
      return Response.json(
        url === tokenUrl
          ? { access_token: 'test-access' }
          : {
              results: [
                { text: ' desk lamp ', keywordIdeaMetrics: { avgMonthlySearches: '1200' } },
                { text: 'zero', keywordIdeaMetrics: { avgMonthlySearches: 0 } },
                { text: 'unknown', keywordIdeaMetrics: {} },
              ],
            },
      )
    }
    const result = await keywordIdeas({ ...credentials, managerId }, country, term, fetchImpl)
    assert.equal(calls.length, 2)
    const [auth, ideas] = calls
    for (const call of calls) {
      assert.equal(call.method, 'POST')
      assert.equal(call.redirect, 'error')
      assert.ok(call.signal instanceof AbortSignal)
    }
    assert.equal(auth.url, tokenUrl)
    assert.ok(auth.body instanceof URLSearchParams)
    assert.deepEqual(Object.fromEntries(auth.body), {
      client_id: 'test-client',
      client_secret: 'test-secret',
      grant_type: 'refresh_token',
      refresh_token: 'test-refresh',
    })
    assert.equal(
      ideas.url,
      'https://googleads.googleapis.com/v26/customers/0123456789:generateKeywordIdeas',
    )
    assert.deepEqual(ideas.headers, {
      'content-type': 'application/json',
      authorization: 'Bearer test-access',
      'developer-token': 'test-developer',
      ...(managerId ? { 'login-customer-id': managerId } : {}),
    })
    assert.deepEqual(JSON.parse(ideas.body), {
      language: 'languageConstants/' + language,
      geoTargetConstants: ['geoTargetConstants/' + geo],
      keywordPlanNetwork: 'GOOGLE_SEARCH',
      keywordSeed: { keywords: [term] },
      includeAdultKeywords: false,
      pageSize: 100,
    })
    const { observedAt } = result.rows[0]
    assert.equal(new Date(observedAt).toISOString(), observedAt)
    assert.deepEqual(result, {
      source: 'google_ads',
      label: term,
      rows: [
        { term: 'desk lamp', country, source: 'google_ads', unit: 'count', volume: 1200, observedAt },
        { term: 'zero', country, source: 'google_ads', unit: 'count', volume: 0, observedAt },
      ],
    })
  }
})

test('Google requests reject malformed and oversized responses without reflecting tokens or provider messages', async () => {
  const slow = (_url, { signal }) =>
    new Promise((_, reject) => {
      const timer = setTimeout(() => reject(Error('expected cancellation')), 500)
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer)
          reject(signal.reason)
        },
        { once: true },
      )
    })
  await assert.rejects(googleRequest(tokenUrl, {}, 15, slow), { publicCode: 'timeout' })
  const run = (fetchImpl, url = tokenUrl) => googleRequest(url, {}, 1000, fetchImpl)
  for (const [status, publicCode] of [
    [400, 'upstreamAuth'],
    [401, 'upstreamAuth'],
    [403, 'upstreamAuth'],
    [429, 'rateLimited'],
    [503, 'upstreamError'],
  ]) {
    await assert.rejects(
      run(() => new Response('test-secret', { status })),
      (e) => e.publicCode === publicCode && !JSON.stringify(e).includes('test-secret'),
    )
  }
  await assert.rejects(
    run(() => new Response('private', { status: 400 }), 'https://googleads.googleapis.com/'),
    { publicCode: 'upstreamError' },
  )
  await assert.rejects(
    run(() => new Response('bad json')),
    { publicCode: 'badResponse' },
  )
  await assert.rejects(
    run(() => new Response(' '.repeat(2 * 1024 * 1024) + '{}')),
    { publicCode: 'badResponse' },
  )
  await assert.rejects(
    run(() => {
      throw Error('test-secret')
    }),
    { publicCode: 'offline', message: 'offline' },
  )
  await assert.rejects(
    googleToken(credentials, {}, () => Response.json({ access_token: '' })),
    { publicCode: 'upstreamAuth' },
  )
})

test('invalid or sensitive seeds cause no requests and invalid Google metrics never become valid counts', async () => {
  let called = false
  const never = () => {
    called = true
  }
  for (const invalid of [
    '',
    'x'.repeat(61),
    'account@example.invalid',
    '1234567',
    'bad\nterm',
    '<bad>',
    'https://example.invalid',
  ])
    await assert.rejects(keywordIdeas(credentials, 'AE', invalid, never))
  await assert.rejects(keywordIdeas(credentials, 'US', seed, never))
  await assert.rejects(keywordIdeas({ ...credentials, refreshToken: undefined }, 'SA', seed, never), {
    publicCode: 'notConfigured',
  })
  assert.equal(called, false)
  for (const [results, publicCode] of [
    [null, 'badResponse'],
    [new Array(101).fill({}), 'badResponse'],
    [[], 'insightEmpty'],
    [[{ text: 'none' }], 'insightEmpty'],
    ...['-1', '2.2', 'NaN', '9007199254740992', ['1']].map((value) => [
      [{ text: seed, keywordIdeaMetrics: { avgMonthlySearches: value } }],
      'badResponse',
    ]),
    ...['', '<tag>', 'unsafe\ntext'].map((text) => [
      [{ text, keywordIdeaMetrics: { avgMonthlySearches: 1 } }],
      'badResponse',
    ]),
  ]) {
    const fake = (url) => Response.json(url === tokenUrl ? { access_token: 'fixture' } : { results })
    await assert.rejects(keywordIdeas(credentials, 'AE', seed, fake), { publicCode })
  }
})

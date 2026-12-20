import { z } from 'zod'
import { fail, strict, now } from './store.mjs'
import { request } from './connectors.mjs'
import { parseInsightTable, fetchTrends } from './insight-sources.mjs'

const env = z.string().regex(/^[A-Za-z_][A-Za-z_0-9]{0,120}$/)
const owners = z.array(z.uuid()).min(1).max(100)
const account = z.string().regex(/^\d{10}$/)
const configSchema = z
  .object({
    publicSources: z.boolean().optional(),
    googleTrends: z.boolean().default(true),
    socialFeed: z.object({ url: z.url(), tokenEnv: env, owners }).strict().optional(),
    keywordFeed: z.object({ url: z.url(), tokenEnv: env, owners }).strict().optional(),
    googleAds: z
      .object({
        owners,
        customerId: account,
        managerId: account.optional(),
        developerTokenEnv: env,
        clientIdEnv: env,
        clientSecretEnv: env,
        refreshTokenEnv: env.optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
function secret(name) {
  const value = process.env[name]
  if (!value?.trim() || /[\r\n]/.test(value)) throw Error('Missing or invalid market credential: ' + name)
  return value
}
export function marketConfig(input = {}, hosted, isolated = false) {
  if (isolated) return { googleTrends: false }
  const cfg = configSchema.parse(input)
  const feed = cfg.keywordFeed
  if (feed) {
    const u = new URL(feed.url)
    if (
      u.username ||
      u.password ||
      u.search ||
      u.hash ||
      !(u.protocol === 'https:' || (!hosted && u.protocol === 'http:' && u.hostname === '127.0.0.1'))
    )
      throw Error('Invalid keyword feed endpoint')
    feed.token = secret(feed.tokenEnv)
  }
  const social = cfg.socialFeed
  if (social) {
    const dest = new URL(social.url)
    if (dest.protocol !== 'https:' || dest.username || dest.password || dest.hash || dest.search)
      throw Error('Invalid discussion feed endpoint')
    Object.defineProperty(social, 'token', { value: secret(social.tokenEnv) })
  }
  const ads = cfg.googleAds
  if (ads) {
    ads.developerToken = secret(ads.developerTokenEnv)
    ads.clientId = secret(ads.clientIdEnv)
    ads.clientSecret = secret(ads.clientSecretEnv)
    if (ads.refreshTokenEnv) ads.refreshToken = secret(ads.refreshTokenEnv)
    if (!ads.refreshToken && (hosted || ads.owners.length !== 1))
      throw Error('Desktop OAuth requires a single local owner')
  }
  return cfg
}
export function permissions(cfg, owner) {
  const m = cfg.sandbox ? {} : cfg.market || {}
  const can = m.googleAds?.owners.includes(owner) === true
  return {
    ...(m.socialFeed?.owners.includes(owner) ? { social: true } : {}),
    google: m.googleTrends === true,
    feed: m.keywordFeed?.owners.includes(owner) === true,
    suggest: can && !!m.googleAds.refreshToken,
    oauth: can && !m.googleAds.refreshTokenEnv && !m.googleAds.noDesktop,
  }
}
export async function googleRequest(url, options, timeout = 15000, fetchImpl = fetch) {
  const signal = AbortSignal.timeout(timeout)
  try {
    const r = await fetchImpl(url, { ...options, method: 'POST', redirect: 'error', signal })
    if (!r.ok) {
      await r.body?.cancel()
      if ([401, 403].includes(r.status) || (r.status === 400 && url.includes('oauth2.googleapis.com')))
        fail('upstreamAuth')
      if (r.status === 429) fail('rateLimited')
      fail('upstreamError', { status: r.status })
    }
    let n = 0
    const data = []
    for await (const b of r.body) {
      n += b.length
      strict(n <= 2 * 1024 * 1024, 'badResponse')
      data.push(b)
    }
    return JSON.parse(Buffer.concat(data).toString('utf8'))
  } catch (e) {
    if (e.publicCode) throw e
    fail(signal.aborted ? 'timeout' : e instanceof SyntaxError ? 'badResponse' : 'offline')
  }
}
export async function googleToken(g, params, fetchImpl) {
  const auth = await googleRequest(
    'https://oauth2.googleapis.com/token',
    {
      body: new URLSearchParams({ client_id: g.clientId, client_secret: g.clientSecret, ...params }),
    },
    15000,
    fetchImpl,
  )
  strict(typeof auth?.access_token === 'string' && auth.access_token.length > 0, 'upstreamAuth')
  return auth
}
export async function keywordIdeas(g, country, seed, fetchImpl) {
  strict(
    ['SA', 'AE'].includes(country) &&
      typeof seed === 'string' &&
      /^[\p{L}\p{N}][\p{L}\p{N}\p{M} &-]{0,59}$/u.test(seed) &&
      !/\d{7}/.test(seed),
  )
  strict(g.refreshToken, 'notConfigured')
  const auth = await googleToken(
    g,
    { grant_type: 'refresh_token', refresh_token: g.refreshToken },
    fetchImpl,
  )
  const data = await googleRequest(
    'https://googleads.googleapis.com/v26/customers/' + g.customerId + ':generateKeywordIdeas',
    {
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer ' + auth.access_token,
        'developer-token': g.developerToken,
        ...(g.managerId ? { 'login-customer-id': g.managerId } : {}),
      },
      body: JSON.stringify({
        language: 'languageConstants/' + (/\p{Script=Arabic}/u.test(seed) ? 1019 : 1000),
        geoTargetConstants: ['geoTargetConstants/' + (country === 'SA' ? 2682 : 2784)],
        keywordPlanNetwork: 'GOOGLE_SEARCH',
        keywordSeed: { keywords: [seed] },
        includeAdultKeywords: false,
        pageSize: 100,
      }),
    },
    20000,
    fetchImpl,
  )
  strict(Array.isArray(data?.results) && data.results.length <= 100, 'badResponse')
  const observedAt = now(),
    rows = []
  for (const r of data.results) {
    const n = r?.keywordIdeaMetrics?.avgMonthlySearches
    if (n == null) continue
    strict(
      typeof r.text === 'string' &&
        r.text.trim() &&
        r.text.length <= 200 &&
        !/[\p{Cc}\p{Cf}<>]/u.test(r.text) &&
        ['number', 'string'].includes(typeof n) &&
        /^\d+$/.test(String(n)) &&
        Number.isSafeInteger(+n),
      'badResponse',
    )
    rows.push({
      country,
      source: 'google_ads',
      term: r.text.trim(),
      unit: 'count',
      volume: Number(n),
      observedAt,
    })
  }
  strict(rows.length, 'insightEmpty')
  return { source: 'google_ads', rows, label: seed }
}
export async function pullSource(cfg, owner, country, op, seed) {
  strict(['SA', 'AE'].includes(country), 'insightCountry')
  const permit = permissions(cfg, owner)
  if (op === 'socialFeed') {
    strict(permit.social, 'notConfigured')
    const data = await request(
      { timeout: cfg.timeout, socialFeed: cfg.market.socialFeed },
      'socialFeed',
      owner,
      { country, from: seed.from, to: seed.to, limit: 2000, format: 'discussion-v1' },
    )
    strict(
      data?.country === country && data.format === 'discussion-v1' && Array.isArray(data.matrix),
      'badResponse',
    )
    return data.matrix
  }
  if (op === 'collect') {
    strict(permit.google, 'notConfigured')
    const feed = await fetchTrends(country)
    const now = Date.now()
    const offset = (country === 'SA' ? 3 : 4) * 3600000
    const year = new Date(now + offset).getUTCFullYear()
    const rows = feed.rows.filter((r) => {
      const ms = Date.parse(r.observedAt)
      return (
        year >= 2026 && ms <= now && ms >= now - 86400000 && new Date(ms + offset).getUTCFullYear() === year
      )
    })
    strict(rows.length > 0, 'insightDate')
    return { ...feed, rows, source: 'google_rss' }
  }
  if (op === 'suggest') {
    strict(permit.suggest, 'notConfigured')
    return keywordIdeas(cfg.market.googleAds, country, seed)
  }
  strict(op === 'feed' && permit.feed, 'notConfigured')
  const data = await request(
    { timeout: cfg.timeout, keywordFeed: cfg.market.keywordFeed },
    'keywordFeed',
    owner,
    { country, limit: 5000 },
  )
  strict(
    data?.country === country && typeof data.from === 'string' && typeof data.to === 'string',
    'badResponse',
  )
  const { source, from, to, matrix } = data
  return { source, from, to, rows: parseInsightTable(matrix, { source, country, from, to }) }
}

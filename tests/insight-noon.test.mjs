import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, randomUUID } from 'node:crypto'
import { openStore } from '../server/store.mjs'
import { makeService } from '../server/service.mjs'
import { readConfig } from '../server/config.mjs'

const profile = {
  country: 'SA',
  store: 'TEST-SHOP',
  project: 'PRJ-MARKET',
  partner: '00781',
  warehouse: 'WH-MARKET',
  fulfillment: 'FBP',
  model: 'noon',
}
const report = {
  code: 'TEST-SEARCH',
  source: 'noon_search',
  params: { from: '$from', to: '$to' },
  hosts: ['market.example.invalid'],
}
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const today = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10)
const day = (delta) => new Date(Date.parse(today) + delta * 86400000).toISOString().slice(0, 10)
const url = 'https://market.example.invalid/export/queries.csv?sig=synthetic-signature'
const csv =
  '\uFEFFSearch Query,Search Query Volume,Previous Volume,Country,Ignored\r\n' +
  'power bank,715,550,SA,ignored-value\r\nباور بنك,120,100,SA,ignored-value\r\n'
const code = report.code
const task = { export_code: 'QA-EXPORT', export_category_code: code, project_code: profile.project }
const hidden = /synthetic-signature|qa-noon-cookie|ignored-value|privateKey/
const denied = (promise, publicCode = 'forbidden') => assert.rejects(promise, { publicCode })

async function fixture(t) {
  const s = openStore(':memory:')
  const accounts = [],
    calls = [],
    downloads = []
  const reply = {
    status: { ...task, export_status: 'done', download_url: url },
    body: csv,
    type: 'text/csv; charset=utf-8',
  }
  const noonFetch = async (address, init = {}) => {
    const u = new URL(address)
    const headers = new Headers(init.headers)
    if (u.origin !== 'https://noon-api-gateway.noon.partners') {
      downloads.push({
        address: u.href,
        headers,
        redirect: init.redirect,
        credentials: init.credentials,
        method: init.method ?? 'GET',
      })
      return new Response(reply.body, { headers: { 'Content-Type': reply.type } })
    }
    const body = init.body ? JSON.parse(init.body) : null
    calls.push({ path: u.pathname, body, headers })
    if (u.pathname.endsWith('/login'))
      return new Response('{}', { headers: { 'Set-Cookie': 'merchant=qa-noon-cookie; Path=/; Secure' } })
    if (u.pathname === '/impex/v1/export/category/list')
      return Response.json({ export_categories: reply.categories ?? [{ export_category_code: code }] })
    if (u.pathname === '/impex/v1/export/create') return Response.json({ export_code: task.export_code })
    if (u.pathname === '/impex/v1/export/status') return Response.json(reply.status)
    throw Error('unexpected route')
  }
  const cfg = {
    ...readConfig('config.example.json', { isolated: true }),
    noonAccounts: accounts,
    noonFetch,
  }
  const service = makeService(s, cfg)
  t.after(() => {
    service.shutdown()
    s.db.close()
  })
  const register = () =>
    service.call({ action: 'register', data: { email: randomUUID() + '@qa.test', password: randomUUID() } })
  const auth = await register()
  const call = (action, data, token = auth.token) => service.call({ action, data, token })
  const shop = await call('commerce', {
    op: 'shop',
    name: 'QA Market',
    platform: 'Noon',
    code: 'SA-QA',
    currency: 'SAR',
  })
  await call('noon', { op: 'bind', shop: shop.id, rev: 0, profile })
  const account = {
    owner: auth.user.id,
    shop: shop.id,
    ...profile,
    privateKey,
    keyId: 'qa-key',
    marketReports: [{ ...report }],
  }
  accounts.push(account)
  const range = { shop: shop.id, code, from: day(-6), to: day(-1), confirm: true }
  const act = (op, data = {}, token) => call('insights', { op, country: 'SA', demo: false, ...data }, token)
  const collect = (data = {}, token) => act('noon', { ...range, ...data }, token)
  return { s, shop, account, range, act, collect, register, calls, downloads, reply, call, service }
}

test('Market Impex · one export, scoped polling, signed CSV download without merchant credentials and repeat import', async (t) => {
  const { s, shop, range, act, collect, calls, downloads, reply } = await fixture(t)
  const sources = (await act('read')).sources.noon
  assert.deepEqual(sources, [{ shop: shop.id, name: shop.name, code, source: 'noon_search' }])
  const pending = await collect()
  assert.equal(pending.exportPending, true)
  assert.equal(pending.stats.signals, 0)
  assert.deepEqual(calls.at(-1).body, {
    export_category_code: code,
    params: { from: range.from, to: range.to },
  })
  assert.equal(calls.at(-1).headers.get('cookie'), 'merchant=qa-noon-cookie')
  assert.equal(downloads.length, 0)
  reply.status = { ...task, export_status: 'processing' }
  assert.equal((await collect()).exportPending, true)
  assert.deepEqual(calls.at(-1).body, { export_code: task.export_code })
  assert.equal(downloads.length, 0)
  reply.status = { ...task, export_status: 'done', download_url: url }
  const result = await collect()
  assert.equal(result.imported, 2)
  assert.deepEqual(result.stats, { signals: 2, topics: 1, recommended: 1, matched: 0 })
  const [topic] = result.topics
  assert.equal(topic.growth, 30)
  assert.equal(topic.volume, 715)
  assert.deepEqual(topic.sources, ['noon_search'])
  assert.equal(topic.category, 'electronics')
  assert.equal(topic.status, 'opportunity')
  for (const row of topic.signals) {
    assert.equal(row.batchId, result.batches[0].id)
    assert.equal(row.country, 'SA')
    assert.deepEqual([row.from, row.to], [range.from, range.to])
  }
  assert.equal(downloads.length, 1)
  const repeat = await collect()
  assert.equal(repeat.duplicate, true)
  assert.equal(repeat.batches.length, 1)
  assert.equal(downloads.length, 1)
  assert.equal(calls.filter((c) => c.path.endsWith('/create')).length, 1)
  for (const download of downloads) {
    assert.equal(download.address, url)
    assert.equal(download.method, 'GET')
    assert.equal(download.credentials, 'omit')
    assert.equal(download.redirect, 'error')
    for (const name of ['cookie', 'authorization', 'proxy-authorization'])
      assert.equal(download.headers.has(name), false)
  }
  assert.doesNotMatch(
    JSON.stringify([
      pending,
      result,
      repeat,
      s.rows('SELECT content FROM records'),
      s.rows('SELECT * FROM audit'),
    ]),
    hidden,
  )
})

test('Market Impex · rejects invalid dates, market, account, scope and consent before any request', async (t) => {
  const { register, act, collect, account, calls, downloads, call, s } = await fixture(t)
  const other = await register()
  assert.deepEqual((await act('read', {}, other.token)).sources.noon, [])
  assert.deepEqual((await act('read', { country: 'AE' })).sources.noon, [])
  await denied(collect({}, other.token))
  for (const invalid of [{ confirm: false }, { demo: true }]) await denied(collect(invalid), 'invalid')
  for (const invalid of [{ country: 'AE' }, { shop: randomUUID() }, { code: 'UNCONFIGURED' }])
    await denied(collect(invalid))
  for (const invalid of [
    { from: today, to: day(-1) },
    { from: '2026-02-31' },
    { from: day(-366) },
    { to: day(1) },
  ])
    await denied(collect(invalid), 'insightDate')
  account.project = 'WRONG-PROJECT'
  assert.deepEqual((await act('read')).sources.noon, [])
  await denied(collect())
  account.project = profile.project
  await call('team', { op: 'create', title: 'QA team' })
  s.run("UPDATE membership SET role='viewer' WHERE user_id=?", account.owner)
  await denied(collect())
  assert.deepEqual(calls, [])
  assert.deepEqual(downloads, [])
})

test('Market Impex · rejects mismatched status and non-allowlisted download destinations', async (t) => {
  const { act, collect, downloads, reply } = await fixture(t)
  const invalid = [
    { project_code: 'WRONG' },
    { export_category_code: 'TEST-OTHER' },
    { export_code: 'OTHER-EXPORT' },
    { download_url: 'https://market.example.invalid.other.invalid/file.csv' },
    { download_url: 'http://market.example.invalid/file.csv' },
    { download_url: 'https://market.example.invalid:8443/file.csv' },
    { download_url: 'https://qa@market.example.invalid/file.csv' },
    { download_url: 'https://market.example.invalid/file.csv#section' },
  ]
  for (const [index, change] of invalid.entries()) {
    const period = { from: day(-7 - index) }
    assert.equal((await collect(period)).exportPending, true)
    reply.status = { ...task, export_status: 'done', download_url: url, ...change }
    await denied(collect(period), 'nScope')
  }
  assert.deepEqual(downloads, [])
  assert.deepEqual((await act('read')).batches, [])
})

test('Market Impex · rejects non-CSV and cross-country content without partial imports', async (t) => {
  const { act, collect, downloads, reply } = await fixture(t)
  const invalid = [
    ['text/html', '<html>Login</html>', 'badResponse'],
    ['application/zip', 'PK\u0003\u0004binary report', 'badResponse'],
    ['application/octet-stream', 'PK\u0003\u0004binary report', 'badResponse'],
    ['text/csv', '<html>Login</html>', 'badResponse'],
    ['text/csv', csv + 'air fryer,300,120,AE,ignored-value\r\n', 'insightCountry'],
    ['text/csv', csv + 'charger,not-a-number,120,SA,ignored-value\r\n', 'insightRow'],
    ['text/csv', csv + 'x'.repeat(4 * 1024 * 1024), 'fileSize'],
  ]
  for (const [index, [type, body, reason]] of invalid.entries()) {
    const period = { from: day(-7 - index) }
    Object.assign(reply, { type, body })
    assert.equal((await collect(period)).exportPending, true)
    await denied(collect(period), reason)
    const r = await act('read')
    assert.equal(r.stats.signals, 0)
    assert.deepEqual(r.batches, [])
  }
  assert.equal(downloads.length, invalid.length)
})

test('Market Impex · daily export requests yesterday in SA and dispatches once after the two-minute retry', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(today + 'T06:00:00Z') })
  const { account, service, act, calls, downloads } = await fixture(t)
  assert.equal((await act('read')).sources.noonDaily, false)
  account.marketReports[0].daily = true
  const sub = await act('schedule', { enabled: true, confirm: true, refresh: true, hour: 9 })
  assert.equal(sub.sources.noonDaily, true)
  await service.poll()
  const first = await act('read')
  assert.equal(first.inbox.length, 0)
  assert.equal(first.schedule.warning, 'insightPending')
  assert.equal(first.schedule.retryAt, Date.now() + 120000)
  assert.deepEqual(calls.at(-1).body.params, { from: day(-1), to: day(-1) })
  t.mock.timers.tick(119999)
  await service.poll()
  assert.equal(calls.filter((c) => c.path.endsWith('/status')).length, 0)
  t.mock.timers.tick(1)
  await service.poll()
  await service.poll()
  const result = await act('read')
  assert.equal(downloads.length, 1)
  assert.equal(result.inbox.length, 1)
  assert.equal(result.inbox[0].scheduled, true)
  assert.equal(result.stats.signals, 2)
  assert.equal(result.schedule.status, 'sent')
  assert.equal(calls.filter((c) => c.path.endsWith('/create')).length, 1)
})

test('Market Impex · require the category in the remote catalog and recreate an expired job', async (t) => {
  const { reply, calls, collect, downloads } = await fixture(t)
  reply.categories = [{ export_category_code: 'OTHER' }]
  await denied(collect(), 'notConfigured')
  assert.equal(calls.filter((c) => c.path.endsWith('/create')).length, 0)
  reply.categories = [{ export_category_code: code }]
  const [one, two] = await Promise.allSettled([collect(), collect()])
  assert.equal(one.value?.exportPending, true)
  assert.equal(two.reason?.publicCode, 'locked')
  reply.status = { ...task, export_status: 'expired', download_url: url }
  await denied(collect(), 'fRemote')
  assert.equal(downloads.length, 0)
  assert.equal((await collect()).exportPending, true)
  assert.equal(calls.filter((c) => c.path.endsWith('/create')).length, 2)
  reply.status = { ...task, export_status: 'done', download_url: url }
  assert.equal((await collect()).imported, 2)
})

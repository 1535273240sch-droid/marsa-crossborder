import test from 'node:test'
import assert from 'node:assert/strict'
import { openStore } from '../server/store.mjs'
import { makeCatalog } from '../server/connectors.mjs'
import { teamService } from '../server/team.mjs'
import { insightService } from '../server/insights.mjs'
import { sampleNetwork } from './public-market-fixture.mjs'
import { makeOpenReader } from '../server/public-market.mjs'

function fixture(t) {
  const s = openStore(':memory:'),
    owner = 'offline',
    other = 'another'
  let now = Date.parse('2026-12-12T16:30:00Z')
  for (const id of [owner, other])
    s.run(
      "INSERT INTO users VALUES(?,?,'unused','unused','{}',?)",
      id,
      id + '@qa.invalid',
      new Date(now).toISOString(),
    )
  const { fetchImpl, calls, bad } = sampleNetwork(now)
  const cfg = { market: { publicSources: true, googleTrends: true }, openFetch: fetchImpl }
  const catalog = makeCatalog(s, cfg)
  teamService(s, catalog)
  const svc = insightService(s, cfg, catalog, { options: () => [] }, { clock: () => now })
  const run = (op, opts = {}, id = owner) =>
    svc.run(id, { op, country: 'AE', confirm: true, source: 'all', ...opts })
  t.after(() => {
    svc.shutdown()
    s.db.close()
  })
  return { svc, run, cfg, calls, bad, advance: (n) => (now += n), s, owner, other }
}
test('Public 1 · product join, stock, currency, price, no private content or fabricated orders', async (t) => {
  const { run, calls, s, owner } = fixture(t)
  const r = await run('publicRead')
  assert.deepEqual(r.publicRead, { ok: 5, total: 5 })
  assert.equal(r.openGroups.length, 1)
  const g = r.openGroups[0]
  assert.deepEqual(
    [g.label, g.mentions, g.buy, g.complaint, g.listings, g.available, g.low, g.high, g.noon],
    ['充电宝', 2, 1, 1, 3, 2, 34.99, 34.99, false],
  )
  assert.equal(r.stats.signals, 1)
  assert.equal(r.topics[0].volume, 500)
  assert.ok(!r.topics[0].orders)
  assert.equal(r.discussions.items.length, 0)
  assert.equal(calls.length, 7)
  for (const { url, options } of calls) {
    assert.equal(options.redirect, 'error')
    assert.equal(options.credentials, 'omit')
    assert.doesNotMatch(JSON.stringify([url, options]), /Authorization|offline|Bearer|Cookie/i)
  }
  assert.doesNotMatch(
    JSON.stringify([r, s.list(owner, 'insightOpen'), s.rows('SELECT * FROM audit')]),
    /private-|expensive in Dubai|Where can I|Tokyo|bad\.invalid/,
  )
  assert.match((await run('push')).report.summary, /公开来源/)
  await run('publicRead')
  assert.equal(calls.length, 7)
  assert.equal((await run('read')).batches.length, 1)
  assert.equal((await run('push')).pushed, false)
})
test('Public 2 · permissions, isolation, URL injection and recovery', async (t) => {
  const { run, cfg, calls, bad, advance, s, other, owner } = fixture(t)
  for (const args of [
    { demo: true },
    { confirm: false },
    { source: 'https://example.invalid' },
    { source: 'daily' },
  ])
    await assert.rejects(run('publicRead', args))
  cfg.sandbox = true
  await assert.rejects(run('publicRead'))
  cfg.sandbox = false
  cfg.market.publicSources = false
  await assert.rejects(run('publicRead'))
  cfg.market.publicSources = true
  assert.equal(calls.length, 0)
  bad.add('amblytrading.ae')
  const partial = await run('publicRead')
  assert.equal(partial.publicRead.ok, 4)
  assert.equal(partial.openData.offers.error, 'rateLimited')
  assert.equal(partial.openGroups[0].low, null)
  assert.doesNotMatch(JSON.stringify(partial), /private upstream/)
  assert.deepEqual((await run('read', { country: 'SA' })).openData, {})
  assert.deepEqual((await run('read', { demo: true })).openData, {})
  assert.deepEqual((await run('read', {}, other)).openData, {})
  bad.clear()
  advance(601000)
  const next = await run('publicRead', { source: 'offers' })
  assert.equal(next.openGroups[0].low, 34.99)
  assert.equal(calls.length, 8)
  await run('remove', { id: next.batches[0].id })
  assert.equal((await run('read')).openData.trends, undefined)
  advance(86400000)
  assert.equal((await run('read')).openGroups.length, 0)
  assert.deepEqual((await run('publicClear')).openData, {})
  s.run("INSERT INTO teams (id,owner,title) VALUES('qa',?,'QA')", other)
  s.run("INSERT INTO membership VALUES(?,'qa','viewer')", owner)
  await assert.rejects(run('publicRead'))
  assert.equal(calls.length, 8)
})
test('Public 3 · explicit daily refresh and no old subscription side effect', async (t) => {
  const { run, svc, calls } = fixture(t)
  await run('schedule', { enabled: true, hour: 9 })
  await svc.poll()
  assert.equal(calls.length, 0)
  await run('schedule', { enabled: true, hour: 9, publicRefresh: true })
  await svc.poll()
  await svc.poll()
  assert.equal(calls.length, 6)
  const result = await run('read')
  assert.equal(result.inbox.length, 1)
  assert.equal(result.schedule.status, 'sent')
})
test('Public 5 · global lookup never enters the regional data or model', async (t) => {
  const { run, calls, s, owner } = fixture(t)
  const x = await run('publicFocus', { source: 'power' })
  assert.equal(x.focus.scope, 'global')
  assert.equal(x.focus.accepted, 2)
  assert.equal(x.openGroups.length, 0)
  assert.equal(s.list(owner, 'insightOpen').length, 0)
  assert.equal((await run('read')).focus, undefined)
  await assert.rejects(run('publicFocus', { source: 'other' }))
  await assert.rejects(run('publicFocus', { source: 'power', demo: true }))
  assert.equal(calls.length, 1)
})
test('Public 6 · store-specified decimal scale and valid zero minor units', async () => {
  const read = makeOpenReader({
    fetchImpl: async () =>
      Response.json(
        [0, 2, 3].map((n, i) => ({
          name: 'Camera Lens',
          is_in_stock: true,
          permalink: 'https://amblytrading.ae/product/lens-' + i,
          prices: { price: '1299', currency_code: 'AED', currency_minor_unit: n },
        })),
      ),
  })
  assert.deepEqual(
    (await read('AE', 'offers', Date.now())).items.map((x) => x.price),
    [1299, 12.99, 1.299],
  )
})
test('Public 4 · concurrent calls coalesce, invalid MIME, redirect, large data, malformed replies', async () => {
  for (const respond of [
    () => new Response('<html>oops</html>'),
    () => Response.redirect('https://example.invalid'),
    () => Response.json({ bad: 'upstream' }),
    () => Response.json(['x'.repeat(2100000)]),
  ]) {
    let calls = 0
    const read = makeOpenReader({
      fetchImpl: async () => {
        calls++
        return respond()
      },
    })
    const batch = await Promise.all([1, 2, 3].map(() => read('AE', 'posts', Date.now())))
    assert.equal(calls, 2) // two fixed geographic searches shared by concurrent callers
    assert.ok(batch.every((x) => x.error && !x.items))
  }
})

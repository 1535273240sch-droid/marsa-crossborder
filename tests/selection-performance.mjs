// Deterministic, synthetic workload. Measures the SQLite/service path only.
// It never connects to the installed instance, a seller account or a remote source.
import assert from 'node:assert/strict'
import { openStore } from '../server/store.mjs'
import { makeCatalog } from '../server/connectors.mjs'
import { teamService } from '../server/team.mjs'
import { insightService } from '../server/insights.mjs'
const s = openStore(':memory:')
const owner = 'selection-load-fixture'
const day = '2026-12-12'
const clock = () => Date.parse(day + 'T06:00:00Z')
const catalog = makeCatalog(s, {})
teamService(s, catalog)
s.run(
  "INSERT INTO users VALUES(?,?,'disabled','disabled','{}',?)",
  owner,
  'selection-load@example.invalid',
  new Date(clock()).toISOString(),
)
const svc = insightService(s, {}, catalog, { options: () => [] }, { clock })
const run = (op, args = {}) => svc.run(owner, { op, country: 'AE', confirm: true, ...args })
const products = 5000
const signals = 5000
const periods = 12
const name = (i) => (i % 200 === 0 ? 'power bank ' + i : 'workshop fixture ' + i)
const product = (i) => ({
  name: name(i),
  sourceId: 'Q-' + i,
  sku: 'Q-' + i,
  source: 'test',
  sourceTime: day + 'T03:00:00Z',
  category: 'electronics',
  score: 60,
  market: { country: 'AE', buyCNY: 15, fx: 0.5, sell: 40, shipping: 2, extra: 2, feePct: 10 },
})
const timings = []
try {
  s.transaction(() => {
    for (let i = 0; i < products; i++) s.save(owner, 'product', product(i))
  })
  const matrix = [['Search Query', 'Search Query Volume', 'Previous Volume', 'Country']]
  for (let i = 0; i < signals; i++) matrix.push([name(i), String(1000 + i), String(450 + i), 'AE'])
  const start = performance.now()
  await run('import', { from: day, to: day, source: 'noon_search', matrix })
  const ingestMs = Math.round(performance.now() - start)
  // Invalidate any projection created by import to exercise one genuinely cold read.
  s.run('UPDATE users SET prefs=prefs WHERE id=?', owner)
  let result
  for (let n = 0; n < periods; n++) {
    const start = performance.now()
    result = await run('read')
    timings.push(Math.round(performance.now() - start))
    assert.equal(result.stats.signals, signals)
    assert.ok(result.selection.rows.length > 0)
    assert.ok(result.topics.length <= 200)
  }
  const stamp = performance.now()
  const [first, ...rest] = await Promise.all(Array.from({ length: 24 }, () => run('read')))
  const parallelMs = Math.round(performance.now() - stamp)
  assert.ok(rest.every((r) => r.selection.rows[0].version === first.selection.rows[0].version))
  const sorted = timings.slice(1).sort((a, b) => a - b)
  const info = {
    products,
    signals,
    topics: result.stats.topics,
    displayed: result.topics.length,
    ingestMs,
    firstMs: timings[0],
    warmMedianMs: sorted[Math.floor(sorted.length / 2)],
    warmMaxMs: sorted.at(-1),
    parallelReads: 24,
    parallelMs,
    responseBytes: Buffer.byteLength(JSON.stringify(result)),
    peakProcessMiB: Math.round(process.resourceUsage().maxRSS / 1024),
  }
  console.log(JSON.stringify(info))
  const original = result.selection.rows.find((r) => r.product)
  assert.ok(original)
  const item = s.get(owner, 'product', original.product.id)
  s.save(owner, 'product', { ...item, takenDown: true })
  const changed = (await run('read')).selection.rows.find((r) => r.key === original.key)
  assert.notEqual(changed?.product?.id, item.id, 'a delisted product must invalidate cached results')
  assert.equal(s.first('PRAGMA integrity_check').integrity_check, 'ok')
  console.log('PASS selection workload, bounded response, delisting invalidation and integrity')
} finally {
  svc.shutdown()
  s.db.close()
}

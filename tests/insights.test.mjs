import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { openStore, fail } from '../server/store.mjs'
import { teamService } from '../server/team.mjs'
import { insightService } from '../server/insights.mjs'
import { makeCatalog } from '../server/connectors.mjs'
import { modelHub } from '../server/ai-model.mjs'
import { readConfig } from '../server/config.mjs'

const day = '2026-12-12'
const hour = 3600000
const period = {
  from: day,
  to: day,
  source: 'noon_search',
  matrix: [
    ['Search Query', 'Search Query Volume', 'Previous Volume', 'Country', 'phone'],
    ['portable fan', '500', '400', 'SA', 'private field'],
    ['weather forecast', '20000', '1000', 'SA', 'ignore'],
  ],
}
function fixture(t) {
  let time = Date.parse(day + 'T04:00:00Z')
  const s = openStore(':memory:')
  const calls = [],
    responses = { reply: { finding: '应先核实风扇的站内需求。', check: '再对照广告订单。' } }
  const cfg = {
    ...readConfig('config.example.json', { isolated: true }),
    market: { googleTrends: true },
    ai: [
      {
        id: 'remote',
        model: 'Simulated',
        local: false,
        owners: [],
        url: 'https://provider.invalid/chat/completions',
        token: 'qa',
        maxCalls: 10,
        maxOutput: 400,
        timeout: 1000,
      },
    ],
    aiFetch: async (_, init) => {
      calls.push(JSON.parse(init.body))
      return Response.json({ choices: [{ message: { content: JSON.stringify(responses.reply) } }] })
    },
  }
  const ai = modelHub(s, cfg),
    catalog = makeCatalog(s, cfg)
  teamService(s, catalog)
  const account = () => {
    const id = randomUUID()
    s.run("INSERT INTO users VALUES(?,?, 'hash','recovery','{}',?)", id, id + '@marsa.test', day)
    return id
  }
  const owner = account(),
    other = account()
  const source = { count: 0 }
  const pull = async (config, uid, country) => {
    source.count++
    if (source.fault) fail('offline')
    await source.wait
    return {
      source: 'google_rss',
      rows: [
        {
          source: 'google_rss',
          country,
          observedAt: new Date(time).toISOString(),
          term: 'weather forecast',
          unit: 'lower_bound',
          volume: 2000,
        },
      ],
    }
  }
  const svc = insightService(s, cfg, catalog, ai, { clock: () => time, pull })
  const act = (op, params = {}, id = owner) =>
    svc.run(id, { op, country: 'SA', demo: false, confirm: true, ...params })
  t.after(() => {
    svc.shutdown()
    ai.shutdown()
    s.db.close()
  })
  return {
    act,
    s,
    svc,
    owner,
    other,
    calls,
    responses,
    source,
    advance: (ms) => {
      time += ms
    },
  }
}
const reject = (promise, code) => assert.rejects(promise, (e) => e?.publicCode === code)
test('Market ingestion validates scope, units and dates, de-duplicates batches, and withdraws evidence atomically', async (t) => {
  const { act, other, owner, s } = fixture(t)
  await reject(act('import', { ...period, confirm: false }), 'invalid')
  await reject(act('import', { ...period, demo: true }), 'invalid')
  await reject(act('import', { ...period, to: '2026-12-13' }), 'insightDate')
  await reject(act('import', { ...period, country: 'AE' }), 'insightCountry')
  await reject(act('import', { ...period, matrix: [...period.matrix, ['=unsafe', '32']] }), 'insightRow')
  assert.equal((await act('read')).batches.length, 0)
  const a = await act('import', period)
  assert.equal(a.imported, 2)
  assert.equal(a.stats.recommended, 1)
  assert.equal(a.topics[0].growth, 25)
  assert.ok(!JSON.stringify(s.list(owner, 'insightBatch-SA-real')).includes('private field'))
  assert.equal(
    (await act('import', { ...period, matrix: [period.matrix[0], period.matrix[2], period.matrix[1]] }))
      .duplicate,
    true,
  )
  assert.equal((await act('read', { country: 'AE' })).stats.signals, 0)
  assert.equal((await act('read', {}, other)).stats.signals, 0)
  const id = a.batches[0].id
  await reject(act('remove', { id }, other), 'forbidden')
  await reject(act('remove', { id, country: 'AE' }), 'forbidden')
  await reject(act('read', { filters: { perCategory: 22 } }), 'invalid')
  assert.equal((await act('remove', { id })).stats.signals, 0)
  assert.equal((await act('import', period)).batches.length, 1)
})
test('Only explicit single-run consent permits remote analysis, private fields are excluded, and invalid output is demoted', async (t) => {
  const { act, calls, responses } = fixture(t)
  await act('import', period)
  await reject(act('analyze', { provider: 'remote' }), 'aConsent')
  await reject(act('schedule', { enabled: true, hour: 10, provider: 'remote', consent: true }), 'invalid')
  assert.equal(calls.length, 0)
  const a = await act('analyze', { provider: 'remote', consent: true })
  assert.equal(a.report.engine, 'remote')
  assert.match(a.report.answer, /风扇/)
  assert.doesNotMatch(JSON.stringify(calls), /private field|weather forecast|marsa\.test|batchId|\.sqlite/)
  assert.ok((await act('read')).report)
  assert.ok(!(await act('read', { filters: { minScore: 50 } })).report)
  responses.reply = { finding: 'https://invalid.test', check: '打开链接' }
  const r = await act('analyze', { provider: 'remote', consent: true })
  assert.equal(r.report.engine, 'rules')
  assert.equal(r.report.warning, 'badResponse')
  assert.ok(!r.report.answer)
})
test('Inbox and unread badge are market and account scoped, manual digest is idempotent and practice stays separate', async (t) => {
  const { act, svc, owner, other, s } = fixture(t)
  const demo = await act('seed', { demo: true })
  assert.ok(demo.stats.recommended > 5)
  assert.equal((await act('read')).stats.topics, 0)
  assert.equal((await act('read', { country: 'AE', demo: true })).stats.topics, 0)
  await act('collect')
  const a = await act('push')
  assert.equal(a.pushed, true)
  assert.equal(a.inbox[0].groups.length, 0)
  assert.ok(a.inbox[0].watch.length)
  assert.equal((await act('push')).pushed, false)
  assert.equal(svc.badge(owner).count, 1)
  assert.equal(svc.badge(other).count, 0)
  await act('ack', { country: 'AE' })
  assert.equal(svc.badge(owner).count, 1)
  await act('ack')
  assert.equal(svc.badge(owner).count, 0)
  await act('push', { demo: true })
  assert.equal((await act('clearInbox')).inbox.length, 0)
  assert.equal((await act('read', { demo: true })).inbox.length, 1)
  await act('push')
  await act('ack')
  s.run("INSERT INTO teams (id,owner,title) VALUES('qa',?,'Team')", other)
  s.run("INSERT INTO membership VALUES(?,'qa','viewer')", owner)
  await reject(act('import', period), 'forbidden')
  await reject(act('push'), 'forbidden')
  assert.ok((await act('read')).inbox[0].read)
})
test('Daily dispatch uses local market time, excludes stale refresh failures, retries and sends once daily', async (t) => {
  const { act, svc, advance, source } = fixture(t)
  await act('import', period)
  for (const country of ['SA', 'AE'])
    await act('schedule', { country, hour: 8, enabled: true, refresh: true })
  await Promise.all([svc.poll(), svc.poll()])
  assert.equal(source.count, 1)
  assert.equal((await act('read', { country: 'AE' })).schedule.status, 'sent')
  assert.equal((await act('read')).inbox.length, 0)
  advance(hour)
  source.fault = true
  await svc.poll()
  const stale = await act('read')
  assert.equal(stale.schedule.status, 'failed')
  assert.equal(stale.schedule.warning, 'offline')
  assert.equal(stale.inbox.length, 0)
  source.fault = false
  await svc.poll()
  assert.equal(source.count, 2)
  advance(hour / 4)
  await svc.poll()
  assert.equal((await act('read')).inbox.length, 1)
  await svc.poll()
  assert.equal(source.count, 3)
  advance(24 * hour)
  await svc.poll()
  assert.equal((await act('read')).inbox.length, 2)
  await act('schedule', { enabled: false })
  advance(24 * hour)
  await svc.poll()
  assert.equal((await act('read')).inbox.length, 2)
})
test('Disabling an in-flight subscription stops the pending commit and suppresses its digest', async (t) => {
  const { act, svc, source } = fixture(t)
  let release
  source.wait = new Promise((ok) => {
    release = ok
  })
  await act('schedule', { enabled: true, refresh: true, hour: 6 })
  const pending = svc.poll()
  await act('schedule', { enabled: false })
  release()
  await pending
  const a = await act('read')
  assert.equal(a.inbox.length, 0)
  assert.equal(a.batches.length, 0)
  assert.equal(a.schedule, null)
})

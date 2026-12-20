import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { openStore } from '../server/store.mjs'
import { teamService } from '../server/team.mjs'
import { makeCatalog } from '../server/connectors.mjs'
import { insightService } from '../server/insights.mjs'
import { discussionBatch, examples } from '../server/discussion-source.mjs'
import { discussionHeaders as header, shiftDay, summarizeDiscussions } from '../src/discussions.mjs'
import { marketConfig, pullSource, permissions } from '../server/market-live.mjs'

const day = '2026-12-12'
const row = (text, age = 0, platform = 'forum') => ['SA', platform, shiftDay(day, -age), text]
const matrix = [
  header,
  row('Where to buy a portable fan for travelling?'),
  row('I love my mini fan'),
  row('كم سعر مروحة محمولة'),
  row('手持风扇在哪里买'),
  row('mini fan recommendations please'),
]
const period = {
  source: 'noon_search',
  from: day,
  to: day,
  matrix: [
    ['Search Query', 'Search Query Volume', 'Country'],
    ['portable fan', '150', 'SA'],
    ['power bank', '900', 'SA'],
  ],
}
const reject = (task, code) => assert.rejects(task, (e) => e.publicCode === code)
function fixture(t, supply = () => matrix) {
  const s = openStore(':memory:')
  const account = () => {
    const id = randomUUID()
    s.run("INSERT INTO users VALUES(?,?,'unused','unused','{}',?)", id, id + '@qa.invalid', day)
    return id
  }
  const owner = account(),
    other = account()
  const cfg = { market: { googleTrends: false, socialFeed: { owners: [owner] } } }
  const catalog = makeCatalog(s, cfg)
  teamService(s, catalog)
  const asks = [],
    polls = []
  const model = {
    options: () => [{ id: 'qa', local: false }],
    async ask(...args) {
      asks.push(args[4])
      return { model: 'fake', value: { finding: '风扇讨论包含询价。', check: '先核对站内的成交。' } }
    },
  }
  let ms = Date.parse(day + 'T10:00:00Z')
  const pull = async (c, id, country, op, range) => {
    assert.equal(id, owner)
    assert.equal(country, 'SA')
    assert.equal(op, 'socialFeed')
    polls.push(range)
    return supply(range)
  }
  const service = insightService(s, cfg, catalog, model, { clock: () => ms, pull })
  const run = (op, opts = {}, id = owner) =>
    service.run(id, { country: 'SA', demo: false, confirm: true, op, ...opts })
  t.after(() => {
    service.shutdown()
    s.db.close()
  })
  return { run, owner, other, s, cfg, asks, polls, service, setTime: (t) => (ms = Date.parse(t)) }
}
test('Discussions 12 · failed feed cannot silently publish a stale daily result, retries after recovery', async (t) => {
  let broken = true
  const { run, setTime, polls, service } = fixture(t, () => {
    if (broken) throw Object.assign(new Error('untrusted upstream details'), { publicCode: 'upstreamAuth' })
    return matrix
  })
  await run('import', period)
  await run('schedule', { hour: 9, enabled: true, socialRefresh: true })
  await service.poll()
  const state = await run('read')
  assert.equal(state.schedule.status, 'failed')
  assert.equal(state.schedule.warning, 'upstreamAuth')
  assert.doesNotMatch(JSON.stringify(state), /untrusted upstream details/)
  assert.equal(state.inbox.length, 0)
  await service.poll()
  assert.equal(polls.length, 1)
  broken = false
  setTime('2026-12-12T10:16:00Z')
  await service.poll()
  const ok = await run('read')
  assert.equal(ok.schedule.status, 'sent')
  assert.equal(ok.inbox.length, 1)
  assert.equal(ok.inbox[0].discussionItems[0].buy, 3)
})
test('Discussions 11 · thirty daily refreshes expire automatic batches only, keep manual evidence', async (t) => {
  const { run, setTime } = fixture(t, ({ to }) => [
    header,
    ['SA', 'forum', to, 'Where to buy a portable fan?'],
  ])
  await run('socialImport', { matrix })
  await run('import', period)
  for (let n = 0; n < 30; n++) {
    setTime(shiftDay(day, n) + 'T10:00:00Z')
    await run('socialFeed')
  }
  const r = await run('read')
  assert.equal(r.batches.filter((b) => b.source === 'social_feed').length, 14)
  assert.equal(r.batches.filter((b) => b.source === 'social_file').length, 1)
  assert.equal(r.batches.filter((b) => b.source === 'noon_search').length, 1)
  assert.equal(r.discussions.items[0].mentions, 7)
  assert.equal(r.discussions.items[0].previous, 7)
})
test('Discussions 10 · strip prices and identifiers from labels while retaining phone models', () => {
  const a = discussionBatch('qa', 'SA', day, 'social_file', [
    header,
    row('I love my portable fan 99SAR order 123abc'),
    row('Where to buy iPhone 15 pro case for 90 AED?'),
  ])
  assert.deepEqual(
    a.rows.map((r) => r.label),
    ['便携风扇', '手机壳 15 pro'],
  )
  assert.doesNotMatch(JSON.stringify(a.rows), /99sar|123abc|90 aed/i)
})
test('Discussions 01 · multilingual classification, complaint guard, sample growth, noise and repeated text', () => {
  const a = discussionBatch('qa', 'SA', day, 'social_demo', examples('SA', day))
  assert.deepEqual(a.summary, { input: 28, accepted: 25, duplicates: 1, ads: 1, unmatched: 1 })
  const { items, duplicates } = summarizeDiscussions([a, a], day)
  assert.equal(duplicates, 25)
  const [fan, power] = items
  assert.deepEqual(
    [fan.label, fan.mentions, fan.buy, fan.praise, fan.previous, fan.change, fan.verdict],
    ['便携风扇', 9, 4, 3, 3, 200, 'interest'],
  )
  assert.equal(fan.pains.noise, 1)
  assert.deepEqual([power.label, power.complaint, power.verdict, power.change], ['充电宝', 5, 'risk', null])
  assert.ok(items.every((g) => g.mentions === g.buy + g.praise + g.complaint + g.neutral))
})
test('Discussions 02 · social-only has no fake search volume, orders, or product recommendations; digest works', async (t) => {
  const { run } = fixture(t)
  const result = await run('socialImport', { matrix })
  assert.equal(result.stats.signals, 0)
  assert.equal(result.discussions.items[0].buy, 3)
  assert.equal(result.groups.length, 0)
  const sent = await run('push')
  assert.equal(sent.inbox[0].discussionItems.length, 1)
  assert.match(sent.report.summary, /求购/)
  assert.equal((await run('push')).pushed, false)
  assert.equal((await run('read', { country: 'AE' })).discussions.items.length, 0)
})
test('Discussions 03 · NOON corroboration bonus and downgrade are reversible without overwriting original metrics', async (t) => {
  const { run } = fixture(t)
  const old = await run('import', period)
  const g = await run('socialImport', { matrix: examples('SA', day) })
  const fan = g.topics.find((x) => x.label === '便携风扇'),
    power = g.topics.find((x) => x.label === '充电宝')
  assert.equal(fan.discussionBonus, 4)
  assert.equal(fan.score, old.topics.find((x) => x.label === '便携风扇').score + 4)
  assert.equal(fan.volume, 150)
  assert.equal(power.volume, 900)
  assert.equal(power.status, 'watch')
  assert.ok(power.reasons.includes('discussionRisk'))
  assert.equal(g.groups.flatMap((x) => x.items).length, 1)
  const removed = await run('remove', { id: g.batches.find((b) => b.social).id })
  assert.deepEqual(removed.topics, old.topics)
})
test('Discussions 04 · reject sensitive or out-of-scope material atomically and suppress negated intent', async (t) => {
  const { run } = fixture(t)
  for (const [extra, code] of [
    [row('Power bank @someone'), 'socialSensitive'],
    [row('power bank ٠٥٥١٢٣٤٥٦٧'), 'socialSensitive'],
    [row('power bank https://example.org'), 'socialSensitive'],
    [row('mini fan', 14), 'socialDate'],
    [row('mini fan', -1), 'socialDate'],
    [['SA', 'x', '2026-02-30', 'portable fan'], 'socialDate'],
    [['AE', 'x', day, 'portable fan'], 'socialRow'],
    [row('portable fan', 1, 'private_chat'), 'socialRow'],
  ]) {
    await reject(run('socialImport', { matrix: [...matrix, extra] }), code)
  }
  await reject(
    run('socialImport', { matrix: [[...header, 'author'], row('portable fan')] }),
    'socialHeader',
  )
  await reject(run('socialImport', { matrix: [header, row('weather forecast')] }), 'socialEmpty')
  assert.equal((await run('read')).batches.length, 0)
  const r = await run('socialImport', {
    matrix: [
      header,
      row('I do not want to buy a mini fan'),
      row('不想买便携风扇'),
      row('لا اريد اشتري مروحة محمولة'),
    ],
  })
  assert.equal(r.discussions.items[0].buy, 0)
})
test('Discussions 05 · redacted storage and model payload, explicit consent for remote analysis', async (t) => {
  const { run, s, owner, asks } = fixture(t)
  await run('socialImport', { matrix })
  await reject(run('analyze', { provider: 'qa' }), 'aConsent')
  assert.equal(asks.length, 0)
  const r = await run('analyze', { provider: 'qa', consent: true })
  assert.equal(r.report.engine, 'qa')
  assert.equal(asks[0]['近七天讨论样本'][0].buy, 3)
  const view = JSON.stringify([
    s.list(owner, 'insightBatch-SA-real'),
    s.rows('SELECT * FROM audit'),
    r,
    asks,
  ])
  assert.doesNotMatch(view, /travelling|recommendations please|كم سعر|在哪里买|I love/)
  assert.doesNotMatch(JSON.stringify([r, asks]), /[a-f0-9]{64}/)
})
test('Discussions 06 · duplicate and overlapping batches, retention window, local calendar, isolation', async (t) => {
  const { run, other, setTime } = fixture(t)
  await run('socialImport', { matrix })
  assert.equal(
    (await run('socialImport', { matrix: [header, ...matrix.slice(1).reverse()] })).duplicate,
    true,
  )
  const x = await run('socialImport', { matrix: [header, matrix[1], row('my portable fan is good')] })
  assert.equal(x.discussions.items[0].mentions, 6)
  assert.equal(x.discussions.duplicates, 1)
  assert.equal((await run('read', {}, other)).discussions.items.length, 0)
  assert.equal((await run('read', { demo: true })).discussions.items.length, 0)
  setTime('2026-12-12T20:30:00Z')
  assert.equal((await run('read')).discussions.end, day)
  assert.equal((await run('read', { country: 'AE' })).discussions.end, '2026-12-13')
  setTime('2026-12-19T12:30:00Z')
  assert.equal((await run('read')).discussions.items.length, 0)
})
test('Discussions 07 · consent, user role, sandbox and demo restrictions before any pull', async (t) => {
  const { run, s, owner, other, cfg, polls } = fixture(t)
  await reject(run('socialFeed', { confirm: false }), 'forbidden')
  await reject(run('socialFeed', { demo: true }), 'forbidden')
  await reject(run('socialImport', { matrix, demo: true }), 'forbidden')
  await reject(run('socialFeed', {}, other), 'notConfigured')
  cfg.sandbox = true
  await reject(run('socialFeed'), 'notConfigured')
  cfg.sandbox = false
  s.run("INSERT INTO teams (id,owner,title) VALUES('qa',?,'QA')", other)
  s.run("INSERT INTO membership VALUES(?,'qa','viewer')", owner)
  await reject(run('socialFeed'), 'forbidden')
  await reject(run('socialImport', { matrix }), 'forbidden')
  assert.equal(polls.length, 0)
})
test('Discussions 08 · separate opt-in, scheduled feed and one digest per market day', async (t) => {
  const { run, service, polls } = fixture(t)
  await run('schedule', { hour: 9, enabled: true, refresh: false })
  await service.poll()
  assert.equal(polls.length, 0)
  await run('schedule', { hour: 9, enabled: true, socialRefresh: true })
  await service.poll()
  await service.poll()
  assert.deepEqual(polls, [{ from: '2026-11-29', to: day }])
  const { inbox } = await run('read')
  assert.equal(inbox.length, 1)
  assert.equal(inbox[0].discussionItems[0].mentions, 5)
  assert.equal(inbox[0].scheduled, true)
})
test('Discussions 09 · only a configured HTTPS feed can supply discussion-v1, no live network', async (t) => {
  const owner = randomUUID()
  const config = {
    socialFeed: {
      url: 'https://licensed.example.invalid/discussions',
      owners: [owner],
      tokenEnv: 'MARSA_DISCUSSION_TEST_ONLY',
    },
  }
  process.env.MARSA_DISCUSSION_TEST_ONLY = 'synthetic-marker-not-usable'
  t.after(() => {
    delete process.env.MARSA_DISCUSSION_TEST_ONLY
  })
  const market = marketConfig(config)
  assert.ok(!JSON.stringify(market).includes('synthetic-marker'))
  assert.equal(permissions({ market }, owner).social, true)
  assert.equal(permissions({ market, sandbox: true }, owner).social, undefined)
  for (const url of [
    'https://host.invalid/?secret=bad',
    'http://host.invalid/',
    'https://user@host.invalid/',
  ])
    assert.throws(() => marketConfig({ socialFeed: { ...config.socialFeed, url } }))
  let response = { format: 'discussion-v1', country: 'SA', matrix }
  t.mock.method(globalThis, 'fetch', async (url, args) => {
    assert.equal(url, config.socialFeed.url)
    assert.equal(args.redirect, 'error')
    assert.equal(args.headers.Authorization, 'Bearer synthetic-marker-not-usable')
    assert.equal(args.headers['X-Marsa-User'], owner)
    assert.deepEqual(JSON.parse(args.body), {
      country: 'SA',
      from: '2026-11-29',
      to: day,
      format: 'discussion-v1',
      limit: 2000,
    })
    return Response.json(response)
  })
  const pull = () =>
    pullSource({ market, timeout: 500 }, owner, 'SA', 'socialFeed', { from: '2026-11-29', to: day })
  assert.deepEqual(await pull(), matrix)
  response = { ...response, country: 'AE' }
  await reject(pull(), 'badResponse')
})

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { snapshot, restore } from '../scripts/backup.mjs'
import { openStore } from '../server/store.mjs'
import { makeCatalog } from '../server/connectors.mjs'
import { teamService } from '../server/team.mjs'
import { insightService } from '../server/insights.mjs'
import { adEconomics, economics, decide, matchSelection } from '../src/selection.mjs'
import { quoteHeader, quoteFields, checkQuotes } from '../src/selection-quotes.mjs'
import { briefModel } from '../src/selection-brief.mjs'
import { completePlan, selectionNetwork, adRows, searchRows } from './selection-fixture.mjs'

const day = '2026-12-12'
function harness(t, file = ':memory:') {
  let time = Date.parse(day + 'T05:35:00Z')
  const s = openStore(file),
    owner = 'local-synthetic',
    other = 'second-synthetic'
  for (const id of [owner, other])
    s.run(
      "INSERT OR IGNORE INTO users VALUES(?,?,'unused','unused','{}',?)",
      id,
      id + '@example.invalid',
      new Date(time).toISOString(),
    )
  const clock = () => time
  const network = selectionNetwork(clock)
  const cfg = { market: { publicSources: true, googleTrends: true }, openFetch: network.fetchImpl }
  const catalog = makeCatalog(s, cfg)
  teamService(s, catalog)
  const modelPayloads = []
  const svc = insightService(
    s,
    cfg,
    catalog,
    {
      options: () => [{ id: 'remote', local: false }],
      ask: async (...args) => {
        modelPayloads.push(args[4])
        return { model: 'qa', value: { finding: '应先核实购买证据。', check: '查阅站内订单。' } }
      },
    },
    { clock },
  )
  const run = (op, args = {}, id = owner) => svc.run(id, { op, country: 'AE', confirm: true, ...args })
  const refresh = () => run('publicRead', { source: 'all', expanded: true })
  const ads = () => run('import', { from: day, to: day, source: 'noon_ads', matrix: adRows })
  const search = () => run('import', { from: day, to: day, source: 'noon_search', matrix: searchRows })
  t.after(() => {
    svc.shutdown()
    s.db.close()
  })
  return {
    s,
    owner,
    other,
    run,
    refresh,
    ads,
    search,
    network,
    svc,
    modelPayloads,
    tick: (ms) => {
      time += ms
    },
  }
}
const by = (response, name = '充电宝') => response.selection.rows.find((r) => r.label === name)
const request = (row, plan = completePlan) => ({ key: row.key, version: row.version, plan })
const denied = (p, code) => assert.rejects(p, (e) => e.publicCode === code)
test('Selection · a management brief contains only scoped figures and catalog names with missing data and demo markers', async (t) => {
  const { run, ads, refresh } = harness(t)
  const c = { country: 'AE', currency: 'AED', lang: 'zh', i: (x) => x, num: String, demo: false }
  const a = await ads()
  const b = await run('planSave', request(by(a), { ...completePlan, note: '私密跟进信息' }))
  const only = briefModel({ ...c, data: b }, [by(b)])
  assert.deepEqual(
    only.metrics.map(([, v]) => v),
    ['—', '—', '1', '0'],
  )
  assert.doesNotMatch(JSON.stringify(only), /P-20|私密跟进信息|USB C 20W|104|利润率|https?:|@/)
  const data = await refresh()
  const item = by(data, '婴儿餐椅')
  const view = briefModel({ ...c, data }, [item])
  assert.equal(view.details.length, 1)
  assert.equal(view.details[0].median, '249')
  assert.equal(view.details[0].orders, '—')
  assert.equal(view.metrics[0][1], '1')
  assert.equal(view.metrics[1][1], '0')
  assert.equal(view.metrics[2][1], '0')
  const fake = {
    ...item,
    label: 'SECRET free text AB12',
    metricSku: 'SECRET SKU',
    ar: 'SECRET text',
    term: 'SECRET',
  }
  const preview = briefModel({ ...c, data, lang: 'ar', demo: true }, [fake])
  assert.doesNotMatch(JSON.stringify(preview), /SECRET/)
  assert.match(preview.text, /تدريب/)
  const paused = briefModel({ ...c, data }, [{ ...item, plan: { stage: 'paused' }, decision: 'risk' }])
  assert.equal(paused.details.length, 0)
  assert.equal(paused.metrics[3][1], '1')
})
test('Selection · cost inversion handles VAT, gross fees, explicit zero, unknowns, ceilings and price cuts', () => {
  const r = economics(completePlan)
  // 115 / 1.15 - 11.50 - 8.50 - 5 - (115 * 20%) = 52 AED, i.e. 104 CNY at 0.5 AED/CNY.
  assert.deepEqual(
    [r.landed, r.profit, r.margin, r.downside, r.ceiling, r.breakEven, r.targetPrice, r.passes],
    [33.5, 55, 47.83, 46.15, 104, 43.54, 58.82, true],
  )
  const ceiling = economics({ ...completePlan, purchase: null })
  assert.equal(ceiling.ceiling, 104)
  assert.equal(ceiling.profit, undefined)
  assert.equal(economics({ ...completePlan, price: null }).targetPrice, r.targetPrice)
  assert.equal(economics({ ...completePlan, fee: null }).ready, false)
  assert.equal(economics({ ...completePlan, fee: 0 }).profit, 66.5)
  assert.equal(economics({ ...completePlan, vat: 0, fee: 100 }).breakEven, null)
  assert.equal(economics({ ...completePlan, fx: 0 }).invalid, 'fx')
  assert.equal(economics({ ...completePlan, fx: 0.51234567 }).invalid, 'fx')
  assert.equal(economics({ ...completePlan, purchase: 104 }).passes, true)
  assert.equal(economics({ ...completePlan, purchase: 104.01 }).passes, false)
})
test('Selection · Arabic and English regional sources, year and host controls, repeated tags do not double count', async (t) => {
  const { run, refresh, network } = harness(t)
  const r = await refresh()
  assert.deepEqual(r.publicRead, { ok: 6, total: 6 })
  assert.equal(r.listings.length, 4)
  assert.equal(by(r, '婴儿餐椅').category, 'baby')
  assert.equal(by(r, '婴儿餐椅').decision, 'quote')
  assert.deepEqual(
    [by(r).decision, by(r).public.median, by(r).public.buy, by(r).orders],
    ['check', 34.99, 3, null],
  )
  assert.equal(r.openData.posts.tags.length, 4)
  assert.equal(network.incoming.length, 10)
  assert.doesNotMatch(
    JSON.stringify(r),
    /private-author|وين احصل|product\/old|product\/future|product\/secret|product\/invalid/,
  )
  await refresh()
  assert.equal(network.incoming.length, 10)
  await denied(run('publicRead', { source: 'adwa', expanded: true }), 'forbidden')
  await denied(run('publicRead', { source: 'kidilo' }), 'notConfigured')
  const sa = await run('publicRead', { country: 'SA', source: 'adwa', expanded: true })
  assert.equal(by(sa, '眉笔').category, 'beauty')
  assert.equal(sa.openData.adwa.currency, 'SAR')
  for (const { url, opts } of network.incoming) {
    assert.equal(opts.credentials, 'omit')
    assert.equal(opts.redirect, 'error')
    if (url.includes('store/v1/products')) assert.match(url, /after=2026-01-01/)
  }
})
test('Selection · product reports, complaints, weak signals and margin safeguards change the next step', async (t) => {
  const { run, search, ads, refresh } = harness(t)
  await refresh()
  const active = await search()
  assert.equal(by(active, '婴儿推车').decision, 'check')
  assert.ok(!active.selection.rows.find((x) => /weather/.test(x.label)))
  const sold = await ads()
  assert.equal(by(sold).decision, 'cost')
  assert.equal(by(sold, '耳机').decision, 'risk')
  const trial = await run('planSave', request(by(sold)))
  assert.equal(by(trial).decision, 'trial')
  assert.equal(by(trial).metricSource, 'noon_ads')
  assert.equal(by(trial).calc.ceiling, 104)
  assert.equal(by(trial).orders, 6)
  assert.equal(matchSelection(by(trial), { category: 'electronics', stage: 'saved', query: '20w' }), true)
  const loss = await run('planSave', request(by(trial), { ...completePlan, purchase: 123 }))
  assert.equal(by(loss).decision, 'risk')
  assert.ok(by(loss).reasons.includes('lowMargin'))
  assert.equal(decide({ ...by(trial), licensed: { verdict: 'risk' } }).decision, 'risk')
  const paused = await run('planSave', request(by(loss), { ...completePlan, stage: 'paused' }))
  assert.equal(by(paused).decision, 'risk')
  const mail = await run('push')
  assert.ok(!mail.inbox[0].selection.items.find((i) => i.label === '充电宝'))
  const unlinked = await run('planSave', request(by(paused), { ...completePlan, confirmed: false }))
  assert.equal(by(unlinked).decision, 'check')
  const withdrawn = await run('remove', { id: unlinked.batches.find((b) => b.source === 'noon_ads').id })
  assert.equal(by(withdrawn).decision, 'check')
})
test('Selection · plan version, owner, demo, country, input validation and removal are enforced on the service', async (t) => {
  const { run, ads, other, s, owner } = harness(t)
  const row = by(await ads())
  const data = request(row)
  for (const item of [
    { price: -4 },
    { fx: 0 },
    { vat: 120 },
    { target: 100 },
    { spec: '' },
    { note: '@private' },
    { owner: 'other' },
    { stage: 'auto' },
  ])
    await denied(run('planSave', request(row, { ...completePlan, ...item })), 'selectionInvalid')
  await denied(run('planSave', { ...data, confirm: false }), 'selectionConflict')
  await denied(run('planSave', data, other), 'selectionConflict')
  await denied(run('planSave', { ...data, country: 'SA' }), 'selectionConflict')
  await denied(run('planSave', { ...data, demo: true }), 'selectionConflict')
  const saved = by(await run('planSave', data))
  await denied(run('planSave', data), 'selectionConflict')
  await denied(run('planRemove', data), 'selectionConflict')
  const next = await run('read')
  assert.equal(by(next).plan.stage, 'quote')
  assert.equal((await run('read', {}, other)).selection.rows.length, 0)
  assert.equal((await run('read', { demo: true })).selection.rows.length, 0)
  assert.equal(by(await run('planRemove', request(saved))).plan, null)
  assert.equal(
    s.rows("SELECT record FROM audit WHERE owner=? AND action='selectionSaved'", owner).length,
    1,
  )
})
test('Selection · ad ratios are for a single report row, preserve zero and block unsustainable spend', async (t) => {
  assert.deepEqual(adEconomics({ orders: 6, clicks: 35, spend: 45, revenue: 360 }), {
    spend: 45,
    revenue: 360,
    costPerOrder: 7.5,
    conversion: 17.14,
    roas: 8,
    acos: 12.5,
    noRoom: false,
  })
  assert.deepEqual(adEconomics({ orders: 0, clicks: 12, spend: 0 }), {
    spend: 0,
    revenue: null,
    costPerOrder: null,
    conversion: 0,
    roas: null,
    acos: null,
    noRoom: false,
  })
  assert.equal(adEconomics({ spend: 32, revenue: 0 }).noRoom, true)
  assert.equal(adEconomics({ spend: 32, revenue: 32 }).noRoom, true)
  assert.equal(adEconomics({ spend: 32 }).noRoom, false)
  assert.equal(adEconomics({ orders: 4, clicks: 0 }).conversion, null)
  const { run } = harness(t)
  const matrix = structuredClone(adRows)
  matrix[1][7] = '480'
  const data = await run('import', { from: day, to: day, source: 'noon_ads', matrix })
  const reviewed = by(await run('planSave', request(by(data))))
  assert.equal(reviewed.ad.costPerOrder, 80)
  assert.equal(reviewed.calc.profit, 55)
  assert.equal(reviewed.decision, 'risk')
  assert.ok(reviewed.reasons.includes('adDeficit'))
})
test('Selection · confirmation belongs to the reviewed item, never a different SKU in the same topic', async (t) => {
  const { run, ads, tick } = harness(t)
  const trial = await run('planSave', request(by(await ads())))
  assert.equal(by(trial).decision, 'trial')
  assert.equal(by(trial).metricSku, 'P-20')
  const replace = async (data, sku, orders) => {
    await run('remove', { id: data.batches.find((b) => b.source === 'noon_ads').id })
    tick(1000)
    const matrix = structuredClone(adRows)
    matrix[1][1] = sku
    matrix[1][5] = orders
    return run('import', { from: day, to: day, source: 'noon_ads', matrix })
  }
  const newer = await replace(trial, 'P-20', '7')
  assert.equal(by(newer).decision, 'trial')
  const changed = by(await replace(newer, 'P-80', '8'))
  assert.equal(changed.metricSku, 'P-80')
  assert.equal(changed.decision, 'risk')
  assert.ok(changed.reasons.includes('itemChanged'))
  await denied(run('planSave', request(changed)), 'selectionConflict')
  const letter = (await run('push')).inbox[0]
  assert.equal(letter.selection.items.find((x) => x.label === '充电宝').decision, 'risk')
  const reviewed = by(await run('planSave', { ...request(changed), reviewed: true }))
  assert.equal(reviewed.decision, 'trial')
  assert.equal(matchSelection(reviewed, { query: 'p-80' }), true)
})
test('Selection · a supplier confirmed before ad import still needs an attribution check', async (t) => {
  const { run, ads, search } = harness(t)
  const row = by(await search())
  await run('planSave', request(row))
  const changed = by(await ads())
  assert.equal(changed.itemChanged, true)
  assert.equal(changed.decision, 'risk')
  await denied(run('planSave', request(changed)), 'selectionConflict')
  const pending = by(await run('planSave', request(changed, { ...completePlan, confirmed: false })))
  assert.equal(pending.decision, 'check')
  assert.equal(by(await run('planSave', request(pending))).decision, 'trial')
})
test('Selection · one offer price history per day, stale plans survive without stale demand, outage visible', async (t) => {
  const { refresh, run, tick, network } = harness(t)
  const row = by(await refresh(), '婴儿餐椅')
  await run('planSave', request(row, { ...completePlan, offer: row.offers[0].ref }))
  tick(86400000)
  const stale = by(await run('read'), '婴儿餐椅')
  assert.equal(stale.decision, 'stale')
  assert.equal(stale.offers.length, 0)
  network.state.price = '19800'
  const next = by(await refresh(), '婴儿餐椅')
  assert.deepEqual(next.offers[0].last, { day, price: 249 })
  assert.equal(next.decision, 'risk')
  assert.ok(next.reasons.includes('offerChanged'))
  const updatedPlan = request(next, { ...completePlan, offer: row.offers[0].ref })
  await denied(run('planSave', updatedPlan), 'selectionConflict')
  const reviewed = by(await run('planSave', { ...updatedPlan, reviewed: true }), '婴儿餐椅')
  assert.equal(reviewed.offerChanged, false)
  assert.equal(reviewed.plan.observed, 198)
  tick(601000)
  network.state.outage = true
  const failed = await refresh()
  assert.equal(failed.publicRead.ok, 0)
  assert.equal(by(failed, '婴儿餐椅').decision, 'stale')
  assert.equal(failed.listings.length, 0)
  await run('publicClear')
  assert.equal(by(await run('read'), '婴儿餐椅').decision, 'stale')
})
test('Selection · daily snapshot with opt-in sources, schedule isolation, idempotent pushes and model privacy', async (t) => {
  const { run, refresh, ads, network, svc, modelPayloads, tick } = harness(t)
  await refresh()
  const row = by(await ads())
  await run('planSave', request(row, { ...completePlan, note: '内部私有备注', spec: '内部供应商规格' }))
  await run('analyze', { provider: 'remote', consent: true })
  assert.equal(modelPayloads.length, 1)
  assert.doesNotMatch(JSON.stringify(modelPayloads), /内部|https?:|private-author|spec|purchase|ceiling/)
  await run('schedule', { enabled: true, hour: 1, refresh: true, publicRefresh: true, expanded: true })
  await svc.poll()
  await svc.poll()
  const r = await run('read')
  assert.equal(r.inbox.length, 1)
  assert.equal(r.inbox[0].selection.counts.trial, 1)
  assert.equal(r.inbox[0].selection.items[0].label, '充电宝')
  assert.doesNotMatch(JSON.stringify(r.inbox[0]), /内部/)
  assert.equal(network.incoming.length, 10)
  assert.equal((await run('push')).pushed, true)
  assert.equal((await run('push')).pushed, false)
  tick(660000)
  await refresh()
  assert.equal(
    (await run('push')).pushed,
    false,
    'a new request timestamp alone must not create another letter',
  )
})
test('Selection · scheduled categories scope signals, discussions, supply and the digest without hiding other workspace rows', async (t) => {
  const { run, refresh, ads, search, svc } = harness(t)
  await refresh()
  await ads()
  await search()
  for (const categories of [[], ['bad'], ['baby', 'baby']])
    await denied(run('schedule', { enabled: true, hour: 1, filters: { categories } }), 'invalid')
  await denied(run('read', { filters: { categories: ['baby'], category: 'auto' } }), 'invalid')
  const filters = { categories: ['baby', 'fashion'], perCategory: 1 }
  const subset = await run('read', { filters })
  assert.ok(by(subset, '婴儿餐椅'))
  assert.ok(by(subset, '婴儿推车'))
  assert.ok(!by(subset))
  await run('schedule', { enabled: true, hour: 1, filters })
  await svc.poll()
  const full = await run('read')
  assert.ok(by(full))
  const [letter] = full.inbox
  assert.equal(letter.selection.items.length, 1)
  assert.ok(letter.groups.every((g) => g.category === 'baby'))
  assert.deepEqual(letter.filters.categories, filters.categories)
  assert.doesNotMatch(JSON.stringify(letter), /充电宝|耳机|earphones|power bank/i)
  assert.match(letter.report.summary, /识别商品讨论 0 条/)
})
test('Selection · quote sheet rejects ambiguous, mismatched and duplicate values before a write', async (t) => {
  const { refresh } = harness(t)
  const c = { country: 'AE', currency: 'AED', lang: 'zh' }
  const board = (await refresh()).selection.rows
  const [item] = board
  const header = quoteHeader(c.lang, c.currency)
  const line = [
    'AE',
    item.label,
    ...quoteFields.map((k) => (k === 'fx' ? '٠٫٥' : completePlan[k])),
    item.key,
    item.version,
  ]
  const parse = (...rows) => checkQuotes(c, board, [header, ...rows])
  const [quote] = parse(line, [])
  assert.equal(quote.calc.profit, 55)
  assert.equal(quote.plan.confirmed, false)
  assert.equal(quote.plan.stage, 'quote')
  const arabic = checkQuotes(c, board, [quoteHeader('ar', c.currency), line.with(1, item.ar)])
  assert.equal(arabic[0].calc.profit, 55)
  for (const [idx, value] of [
    [0, 'SA'],
    [1, 'other'],
    [2, '@private'],
    [2, '=2+2'],
    [5, '0'],
    [5, ''],
    [5, '3e-1'],
    [7, '-5'],
    [8, '10%'],
    [9, 151],
    [12, 'expired'],
  ])
    assert.throws(() => parse(line.with(idx, value)))
  assert.throws(() => parse(line, line), /duplicate/)
  assert.throws(() => parse([]), /empty/)
})
test('Selection · quote batch commits once or rolls back every plan and audit, never grants a sample', async (t) => {
  const { run, refresh, ads, s, owner } = harness(t)
  await refresh()
  const data = await ads()
  const a = by(data),
    b = by(data, '婴儿餐椅')
  const first = request(a, { ...completePlan, confirmed: false })
  const second = request(b, { ...completePlan, confirmed: false })
  const push = (quotes) => run('addQuotes', { quotes })
  await denied(push([]), 'selectionInvalid')
  await denied(push([first, { ...second, version: 'stale' }]), 'selectionConflict')
  await denied(push([first, first]), 'selectionConflict')
  await denied(push([first, request(b)]), 'selectionInvalid')
  await denied(push([first, request(b, { ...second.plan, freight: null })]), 'selectionInvalid')
  await denied(push([first, request(b, { ...second.plan, note: 'secret' })]), 'selectionInvalid')
  await denied(push(Array(201).fill(first)), 'selectionInvalid')
  assert.ok((await run('read')).selection.rows.every((r) => !r.plan))
  assert.equal(
    s.rows("SELECT record FROM audit WHERE owner=? AND action='selectionSaved'", owner).length,
    0,
  )
  const saved = await push([first, second])
  assert.equal(saved.addedQuotes, 2)
  assert.equal(by(saved).decision, 'check')
  assert.ok(by(saved).reasons.includes('needSpec'))
  await denied(push([first, second]), 'selectionConflict')
  await denied(push([request(by(saved), first.plan)]), 'selectionConflict')
  assert.equal(
    s.rows("SELECT record FROM audit WHERE owner=? AND action='selectionSaved'", owner).length,
    2,
  )
})

test('Selection · cached reads are private copies and never authorize a revoked viewer to edit or notify', async (t) => {
  const { run, refresh, owner, s, other } = harness(t)
  await refresh()
  const first = by(await run('read'))
  const saved = by(await run('planSave', request(first, { ...completePlan, note: 'keep-private' })))
  const latest = await run('read')
  by(latest).plan.note = 'tampered'
  assert.equal(by(await run('read')).plan.note, 'keep-private')
  assert.equal((await run('read', {}, other)).selection.rows.length, 0)
  s.run("INSERT INTO teams(id,owner,title) VALUES('test-sharing',?,'fixture')", other)
  s.run("INSERT INTO membership(user_id,team,role) VALUES(?,'test-sharing','viewer')", owner)
  await denied(run('planSave', request(saved)), 'forbidden')
  await denied(run('planRemove', request(saved)), 'forbidden')
  await denied(run('addQuotes', { quotes: [] }), 'forbidden')
  await denied(run('push'), 'forbidden')
  await denied(run('schedule', { enabled: true, hour: 8 }), 'forbidden')
  assert.equal(by(await run('read')).plan.note, 'keep-private')
})

test('Selection · backup and isolated restore keep plans, prices, digest and subscription without sessions', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'marsa-selection-'))
  const prior = path.join(root, 'source'),
    target = path.join(root, 'restored')
  fs.mkdirSync(prior)
  fs.mkdirSync(target)
  try {
    await t.test('snapshot and reopen', async (inner) => {
      const src = harness(inner, path.join(prior, 'marsa.sqlite'))
      await src.refresh()
      const response = await src.ads()
      await src.run('planSave', request(by(response)))
      await src.run('schedule', { enabled: true, hour: 8, filters: { categories: ['electronics'] } })
      await src.run('push')
      src.s.run("INSERT INTO sessions VALUES('disabled-fixture',?,1)", src.owner)
      const file = await snapshot(prior)
      await restore(target, file)
      const copy = harness(inner, path.join(target, 'marsa.sqlite'))
      const state = await copy.run('read')
      assert.equal(by(state).decision, 'trial')
      assert.equal(state.inbox[0].selection.counts.trial, 1)
      assert.equal(state.listings.length, 4)
      assert.deepEqual(state.schedule.filters.categories, ['electronics'])
      assert.equal(copy.s.first('SELECT COUNT(*) n FROM sessions').n, 0)
      assert.equal(copy.s.first('PRAGMA integrity_check').integrity_check, 'ok')
    })
  } finally {
    fs.rmSync(root, { force: true, recursive: true, maxRetries: 3 })
  }
})

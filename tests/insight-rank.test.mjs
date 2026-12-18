import test from 'node:test'
import assert from 'node:assert/strict'
import { analyzeInsights, insightCategories } from '../src/insight-rank.mjs'

const at = Date.parse('2026-12-17T20:30:00Z') // SA 23:30 on Dec 17, AE 00:30 on Dec 18
const day = '2026-12-17'
const row = (term, extra = {}) => ({
  source: 'noon_search',
  country: 'SA',
  from: day,
  to: day,
  batchId: 'batch1',
  term,
  unit: 'count',
  volume: 500,
  ...extra,
})
const ad = (term, extra = {}) =>
  row(term, {
    source: 'noon_ads',
    unit: 'ad',
    volume: undefined,
    views: 500,
    clicks: 21,
    orders: 3,
    spend: 12.5,
    revenue: 150,
    ...extra,
  })
const product = {
  id: '001',
  source: 'partner',
  sourceId: 'SA-123',
  name: '折叠式便携风扇',
  category: 'electronics',
  sourceTime: day,
  score: 80,
  brand: '',
  market: { country: 'SA', buyCNY: 12, fx: 0.5, sell: 50, shipping: 6, feePct: 10, extra: 2 },
}
const analyze = (rows, products = [], options = {}) => analyzeInsights(rows, products, { at, ...options })

test('Insights · 三语别名保留原词、来源和分品类名次，新闻不进榜', () => {
  const data = [
    ['electronics', 'portable fan', 'مِرْوَحَـة مَحْمُولَة', '手持风扇'],
    ['electronics', 'headphones', 'سماعات رأس', '蓝牙耳机'],
    ['home', 'ceramic mug', 'كوب خزفي', '圆润陶瓷马克杯'],
    ['auto', 'car sun shade', 'ظلة سيارة', '汽车遮阳挡'],
    ['beauty', 'sunscreen', 'واقي الشمس', '防晒霜'],
    ['baby', 'baby stroller', 'عربة أطفال', '婴儿车'],
    ['fashion', "men's watch", 'ساعة يد', '圆盘腕表'],
    ['outdoor', 'travel water bottle', 'قارورة مياه', '磨砂随行水杯'],
    ['kitchen', 'kitchen organizer', 'منظم المطبخ', '厨房置物架'],
    ['pets', 'pet brush', 'فرشاة قطط', '宠物刷'],
    ['office', 'adjustable reading lamp', 'مصباح قراءة', '台灯'],
  ]
  const rows = data.flatMap(([, ...terms]) => terms.map((t) => row(t)))
  rows.push(row('watch live stream news', { volume: 1e9 }), row('غير معروف'))
  const { groups, stats, topics } = analyze(rows, [], { perCategory: 1 })
  assert.deepEqual(stats, { signals: 35, topics: 13, recommended: 10, matched: 0 })
  assert.deepEqual(
    groups.map((g) => g.category),
    insightCategories.slice(0, -1),
  )
  assert.ok(groups.every((g) => g.items.length === 1))
  for (const [category, ...terms] of data) {
    const t = topics.find((x) => x.terms.includes(terms[0]))
    assert.equal(t.category, category)
    assert.deepEqual(t.terms, terms)
    assert.equal(t.product, null)
    assert.equal(t.status, 'opportunity')
    assert.equal(t.volume, 500)
    assert.equal(t.confidence, 'medium')
  }
  assert.ok(topics.at(-1).status === 'watch')
  assert.ok(topics.some((t) => t.reasons.includes('news')))
  assert.ok(topics.some((t) => t.reasons.includes('unclear')))
})

test('Insights · 时间按站点当地日，刷新不能使旧热搜重新变新，练习和市场互相隔离', () => {
  const daily = row('portable fan')
  const ae = (date) => row('headphones', { country: 'AE', from: date, to: date })
  const rows = [
    daily,
    ae(day),
    ae('2026-12-18'),
    row('stroller', { source: 'demo' }),
    row('watch', { to: '2026-12-18' }),
    row('fan', { source: 'google_rss', observedAt: '2026-10-07T01:00:00Z' }),
    row('wireless charger', { observedAt: '2026-12-17T20:31:00Z' }),
  ]
  assert.deepEqual(
    analyze(rows).topics.map((t) => t.term),
    ['portable fan'],
  )
  assert.deepEqual(analyze(rows, [], { country: 'AE', days: 1 }).topics[0].signals, [ae('2026-12-18')])
  assert.deepEqual(
    analyze(rows, [], { demo: true }).topics.map((t) => t.term),
    ['stroller'],
  )
})

test('Insights · 重复、重叠与历史批次不叠加，广告和搜索不跨口径相加', () => {
  const previous = row('portable fan', { from: '2026-12-02', to: '2026-12-08', volume: 90000 })
  const current = row('Portable Fan', { from: '2026-12-09', previous: 400, batchId: 'new' })
  const ads = ad('مروحة محمولة')
  const base = analyze([current, ads], [product]).topics[0]
  const inputs = [
    previous,
    current,
    row('PORTABLE FAN', { from: '2026-12-08', to: '2026-12-13', volume: 5000 }),
    ads,
    { ...ads, batchId: 'repeat' },
  ]
  const t = analyze(inputs, [product]).topics[0]
  assert.equal(t.signalCount, 3)
  assert.equal(t.signals[0].batchId, 'new')
  assert.equal(t.score, base.score)
  assert.equal(t.confidence, 'high')
  assert.deepEqual(
    [t.volume, t.growth, t.views, t.clicks, t.orders, t.spend, t.revenue],
    [500, 25, 500, 21, 3, 12.5, 150],
  )
  assert.ok(
    ['multi', 'snapshot', 'overlap', 'rising', 'orders', 'alias'].every((r) => t.reasons.includes(r)),
  )
  assert.equal(t.product.margin, 62)
  assert.equal(t.matchBy, 'alias')
  assert.equal(t.status, 'matched')
})

test('Insights · 区间、排名、指数、月均量、增幅、联想及 RSS 下限各自保留口径', () => {
  const forRow = (opts) => analyze([row('air fryer', { volume: undefined, ...opts })]).topics[0]
  const range = forRow({ unit: 'range', range: '20-100' })
  assert.deepEqual([range.range, range.volume, range.status], ['20-100', null, 'watch'])
  const rank = forRow({ unit: 'rank', rank: 3 })
  assert.deepEqual([rank.rank, rank.volume, rank.status], [3, null, 'opportunity'])
  assert.ok(rank.score > forRow({ unit: 'rank', rank: 90 }).score)
  const index = forRow({ source: 'google_trends', unit: 'index', volume: 90, previous: 0 })
  assert.deepEqual([index.volume, index.growth, index.unit], [90, null, 'index'])
  const growth = forRow({ source: 'google_trends', unit: undefined, growthPct: 250 })
  assert.deepEqual([growth.growth, growth.volume, growth.status], [250, null, 'watch'])
  const lower = forRow({ source: 'google_rss', volume: 100000 })
  assert.deepEqual([lower.volume, lower.unit, lower.status], [100000, 'lower_bound', 'watch'])
  const suggestion = forRow({ source: 'suggest', rank: 1 })
  assert.deepEqual([suggestion.volume, suggestion.rank, suggestion.status], [null, null, 'watch'])
  const monthly = forRow({ source: 'google_ads', volume: 300, previous: 600 })
  assert.deepEqual([monthly.growth, monthly.status, monthly.confidence], [-50, 'opportunity', 'medium'])
})

test('Insights · 优先按 SKU、名称、别名匹配，成本和白牌先过滤，利润未知不当作零', () => {
  const rows = [ad('portable fan', { sku: 'SA-123' })]
  const alternative = {
    ...product,
    id: '002',
    name: 'Portable Fan',
    sourceId: 'other',
    score: 99,
    brand: 'brand',
    oem: false,
  }
  const pick = (products, options) => analyze(rows, products, options).topics[0]
  assert.equal(pick([alternative, product]).matchBy, 'sku')
  assert.equal(pick([alternative]).matchBy, 'name')
  assert.equal(pick([alternative, product], { white: true, maxCost: 12, minMargin: 62 }).product.id, '001')
  assert.equal(pick([product], { maxCost: 11 }), undefined)
  assert.equal(pick([product], { minMargin: 63 }), undefined)
  assert.equal(pick([], { white: true }), undefined)
  const unscored = { ...product, score: null, market: null }
  assert.equal(pick([unscored]).product.score, null)
  assert.equal(pick([unscored]).product.margin, null)
  assert.equal(pick([unscored], { minMargin: 0 }), undefined)
  assert.equal(pick([{ ...product, market: { ...product.market, shipping: 100 } }]).status, 'watch')
  assert.equal(analyze([ad('portable fan', { orders: 0 })], [product]).stats.recommended, 0)
  for (const update of [
    { takenDown: true },
    { sample: true },
    { sourceTime: '2026-09-07' },
    { expiresAt: day },
    { market: { ...product.market, country: 'AE' } },
    { sourceTime: '2026-12-20' },
  ]) {
    assert.equal(pick([{ ...product, ...update }]).product, null)
  }
})

test('Insights · 不混合不同型号，过滤应用于完整数据，限制证据和主题返回量', () => {
  const rows = [row('iPhone 15 case'), row('iPhone 16 case'), row('كفر ايفون ١٦')]
  assert.equal(analyze(rows).stats.topics, 2)
  assert.equal(analyze(rows, [], { query: '١٦', category: 'electronics' }).stats.signals, 2)
  assert.equal(analyze(rows, [], { query: '手机壳', minScore: 100 }).stats.topics, 0)
  const variations = Array.from({ length: 50 }, (_, i) => row('wireless headphones ' + 'a'.repeat(i + 1)))
  const best = analyze(variations).topics[0]
  assert.deepEqual([best.signalCount, best.signals.length, best.terms.length], [50, 12, 20])
  const many = Array.from({ length: 210 }, (_, i) => row('item ' + i, { category: 'other' }))
  const result = analyze(many)
  assert.deepEqual([result.stats.topics, result.topics.length], [210, 200])
  assert.equal(analyze(many, [], { query: 'item 209' }).stats.topics, 1)
})

test('Insights · 同期 Google TOP 与 RISING 可并存，异词或异期不得拼接增幅', () => {
  const item = row('portable fan', { source: 'google_trends', unit: 'index', volume: 85 })
  const change = { ...item, unit: undefined, volume: undefined, rising: true, growthPct: 250 }
  for (const rows of [
    [item, change],
    [change, item],
  ]) {
    const t = analyze(rows).topics[0]
    assert.deepEqual([t.volume, t.growth, t.signalCount], [85, 250, 2])
  }
  for (const other of [{ term: 'مروحة محمولة' }, { from: '2026-12-15', to: '2026-12-15' }]) {
    const t = analyze([item, { ...change, ...other }]).topics[0]
    assert.equal(t.growth, null)
  }
})

test('Insights · 海湾当地午夜的日期列生效，未来发布时间和过期明细不可带入', () => {
  const next = '2026-12-18'
  const calendar = row('desk fan', {
    country: 'AE',
    from: day,
    to: next,
    observedAt: next + 'T00:00:00.000Z',
  })
  const old = { ...calendar, observedAt: day + 'T00:00:00.000Z', volume: 5000 }
  const future = { ...calendar, source: 'google_rss', unit: 'lower_bound', volume: 10000 }
  const instant = { ...calendar, source: 'google_ads', observedAt: '2026-12-17T20:31:00Z' }
  const rows = [old, future, calendar, instant]
  const result = analyze(rows, [], { country: 'AE', days: 1 })
  assert.deepEqual(result.topics[0].signals, [calendar])
  assert.equal(result.topics[0].volume, 500)
  const two = analyze(rows, [], { country: 'AE', days: 2 })
  assert.equal(two.stats.signals, 2)
  assert.equal(two.topics[0].volume, 500)
  assert.equal(analyze([{ ...calendar, country: 'SA' }]).stats.topics, 0)
})

test('Insights · 强新闻、弱热搜和纯曝光不能凭品类、SKU 或匹配商品入榜', () => {
  const rows = [
    row('watch football', { category: 'fashion', volume: 1000000 }),
    ad('iphone 16 release date', { orders: 2000 }),
    row('مباراة الهلال اليوم'),
    row('手机新闻'),
    row('portable fan', { source: 'google_rss', unit: 'lower_bound', volume: 1000000 }),
    ad('desk fan', { views: 1000000, orders: null, clicks: null }),
    row('fan suggestion', { source: 'suggest', unit: 'suggestion', volume: null }),
  ].map((x) => ({ ...x, sku: product.sourceId }))
  const result = analyze(rows, [product])
  assert.equal(result.stats.topics, 7)
  assert.ok(result.topics.every((t) => t.status === 'watch' && t.score < 20 && t.confidence === 'low'))
  assert.equal(result.topics.filter((t) => t.reasons.includes('news') && !t.product).length, 4)
  assert.deepEqual(result.groups, [])
})

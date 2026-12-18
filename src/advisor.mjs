import Decimal from 'decimal.js'
import { classify, numberOrNull, digits, categories } from './domain.mjs'
export const defaultsAI = {
  category: 'all',
  limit: 10,
  minScore: 0,
  minMargin: null,
  maxCost: null,
  maxWeight: null,
  white: false,
  maxCompetition: null,
  query: '',
  days: 30,
}
export const fieldsAI = [
  'country',
  'sales7',
  'prior7',
  'competition',
  'weightG',
  'buyCNY',
  'sell',
  'fx',
  'shipping',
  'feePct',
  'extra',
]
export const copyFields = [
  'product_title_en',
  'product_title_ar',
  'long_description_en',
  'long_description_ar',
  'feature_bullet_1_en',
  'feature_bullet_1_ar',
]
export const leadStages = ['new', 'contacted', 'qualified', 'won', 'lost', 'optout']
export const promotionFields = ['audience', 'keywords', 'headline', 'body', 'followup']
export const marketHeaders = [
  'source',
  'sourceId',
  'name',
  'category',
  'price',
  'currency',
  'brand',
  'oem',
  'reason',
  'score',
  'sourceTime',
  'url',
  ...fieldsAI,
]
const marketNames = ['home', 'electronics', 'beauty', 'fashion', 'outdoor', 'office', 'other']
export function marketOf(r) {
  const has = fieldsAI.some((k) => r[k] != null && r[k] !== '')
  if (!has) return null
  const o = { country: String(r.country || '').toUpperCase() }
  if (!['SA', 'AE'].includes(o.country)) throw Error('country')
  for (const k of fieldsAI.slice(1)) {
    if (r[k] == null || r[k] === '') {
      o[k] = null
      continue
    }
    const v = numberOrNull(r[k])
    if (
      v == null ||
      v < 0 ||
      v > 1e8 ||
      (['sales7', 'prior7'].includes(k) && !Number.isInteger(v)) ||
      (['buyCNY', 'sell', 'fx', 'weightG'].includes(k) && v === 0) ||
      (['feePct', 'competition'].includes(k) && v > 100)
    )
      throw Error(k)
    o[k] = v
  }
  return o
}
export function demoEvidence(p, country) {
  const n = Math.round(p.score || 60)
  return {
    country,
    sales7: n * 2,
    prior7: n + 32,
    competition: 100 - n,
    weightG: 100 + (n % 7) * 85,
    buyCNY: p.price,
    sell: Math.ceil(p.price * 1.5 + 20),
    fx: 0.5,
    shipping: 9,
    feePct: 12,
    extra: 3,
  }
}
export function intent(text, base) {
  const s = digits(text).toLowerCase(),
    rules = { ...base }
  const query = (re, key) => {
    const v = s.match(re)?.[1]
    if (v != null) rules[key] = Number(v)
  }
  query(/(\d+)\s*(?:款|件|个商品|products|منتج)/, 'limit')
  query(/(?:采购|进货|成本|cost|تكلفة)[^\d]{0,10}(\d+(?:\.\d+)?)/, 'maxCost')
  query(/(?:利润率|毛利率|margin|هامش)[^\d]{0,9}(\d+(?:\.\d+)?)/, 'minMargin')
  query(/(\d+)\s*(?:g\b|克|غرام)/, 'maxWeight')
  if (/白牌|贴牌|oem|علامة خاصة/.test(s)) rules.white = true
  if (/低竞争|low competition|منافسة منخفضة/.test(s)) rules.maxCompetition = 40
  const group = [
    /家居|厨房|home|المنزل/,
    /电子|数码|electronics|إلكترونيات/,
    /美妆|beauty|تجميل/,
    /时尚|服装|fashion|أزياء/,
    /户外|outdoor|التخييم/,
    /办公|office|مكتب/,
  ].findIndex((r) => r.test(s))
  if (group >= 0) rules.category = marketNames[group]
  const task = /爆款|选品|推荐商品|找.{0,15}(商品|产品|款)|top products|best seller|منتجات رائجة|رشح/.test(
    s,
  )
    ? 'rank'
    : /获客|线索|潜客|客户|lead|عملاء/.test(s)
      ? 'leads'
      : /库存|补货|退货|订单|stock|inventory|المخزون/.test(s)
        ? 'ops'
        : /利润|销售|亏损|财务|广告|经营|profit|sales|ربح|المبيعات|الإعلانات/.test(s)
          ? 'finance'
          : 'chat'
  return { task, rules }
}
const pct = (n, d) => (d > 0 ? new Decimal(n).mul(100).div(d).toDecimalPlaces(2).toNumber() : null)
export function candidate(p, country, demo) {
  const m = demo ? demoEvidence(p, country) : p.market || {}
  if (m.country && m.country !== country) return null
  const { sales7, prior7, competition, weightG, buyCNY, sell, fx, shipping, feePct, extra } = m
  const growth = sales7 != null && prior7 > 0 ? pct(sales7 - prior7, prior7) : null
  const valid = [buyCNY, sell, fx, shipping, feePct, extra].every((n) => n != null)
  const profit = valid
    ? new Decimal(sell)
        .mul(new Decimal(100).minus(feePct))
        .div(100)
        .minus(new Decimal(buyCNY).mul(fx))
        .minus(shipping)
        .minus(extra)
        .toDecimalPlaces(2)
        .toNumber()
    : null
  const margin = valid ? pct(profit, sell) : null
  const white = classify(p, 'either')
  const clamp = (n) => Math.max(0, Math.min(100, n))
  const factors = [
    [p.score, 40],
    [growth == null ? null : clamp(50 + growth / 2), 25],
    [competition == null ? null : 100 - competition, 15],
    [margin == null ? null : clamp(margin * 2), 20],
  ]
  const evidence = factors.reduce((s, [v, w]) => s + (v != null ? w : 0), 0)
  if (p.score == null && growth == null) return null
  const score = Math.round(factors.reduce((s, [v, w]) => s + (v ?? 0) * w, 0) / 100)
  return {
    id: p.id,
    score,
    evidence,
    heat: p.score,
    growth,
    sales7,
    prior7,
    competition,
    weightG,
    buyCNY,
    sell,
    profit,
    margin,
    white,
    name: p.name,
    source: p.source,
    sourceTime: p.sourceTime,
    category: p.category,
  }
}
export function filterAI(input) {
  const r = { ...defaultsAI }
  for (const k of Object.keys(r)) if (input?.[k] != null && input[k] !== '') r[k] = input[k]
  if (
    !['all', ...categories].includes(r.category) ||
    typeof r.white !== 'boolean' ||
    typeof r.query !== 'string' ||
    r.query.length > 70
  )
    throw Error('filters')
  for (const [k, low, high] of [
    ['limit', 1, 50],
    ['minScore', 0, 100],
    ['maxCost', 0, 1e8],
    ['maxWeight', 0, 1e8],
    ['minMargin', 0, 100],
    ['maxCompetition', 0, 100],
    ['days', 1, 365],
  ]) {
    if (r[k] == null) continue
    const n = numberOrNull(r[k])
    if (n == null || n < low || n > high || (['limit', 'days'].includes(k) && !Number.isInteger(n)))
      throw Error(k)
    r[k] = n
  }
  return r
}
export function rankAI(products, country, demo, r, at = Date.now()) {
  const within = (v, max) => max == null || (v != null && v <= max)
  return products
    .filter(
      (p) =>
        !!p.sample === demo &&
        !p.takenDown &&
        (!p.expiresAt || Date.parse(p.expiresAt) > at) &&
        Date.parse(p.sourceTime) >= at - r.days * 86400000 &&
        (!r.query ||
          [p.name, p.spec, p.sourceId, p.arabic]
            .join(' ')
            .toLowerCase()
            .includes(r.query.trim().toLowerCase())) &&
        (r.category === 'all' || p.category === r.category),
    )
    .map((p) => candidate(p, country, demo))
    .filter(
      (x) =>
        x &&
        x.score >= r.minScore &&
        (!r.white || x.white === 'yes') &&
        within(x.buyCNY, r.maxCost) &&
        within(x.weightG, r.maxWeight) &&
        within(x.competition, r.maxCompetition) &&
        (r.minMargin == null || (x.margin != null && x.margin >= r.minMargin)),
    )
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.evidence - a.evidence ||
        b.sourceTime.localeCompare(a.sourceTime) ||
        a.id.localeCompare(b.id),
    )
    .slice(0, r.limit)
}

import Decimal from 'decimal.js'

// All prices and fees are per unit. The exchange rate is local currency per CNY.
// Empty values are deliberately different from an explicit zero entered by the operator.
export const planFields = {
  price: [0.01, 10000000, 2],
  purchase: [0.01, 10000000, 2],
  fx: [0.000001, 1000, 6],
  freight: [0, 10000000, 2],
  other: [0, 10000000, 2],
  fee: [0, 100, 3],
  vat: [0, 100, 3],
  target: [0, 99.99, 2],
}
export const stages = ['watch', 'quote', 'sample', 'paused']
export const decisions = ['trial', 'cost', 'check', 'quote', 'observe', 'risk', 'stale']
export const validField = (key, value) => {
  const [min, max, places] = planFields[key]
  return (
    value == null ||
    (typeof value === 'number' &&
      Number.isFinite(value) &&
      value >= min &&
      value <= max &&
      new Decimal(value).decimalPlaces() <= places)
  )
}
const money = (n) => n.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber()
const up = (n) => n.toDecimalPlaces(2, Decimal.ROUND_CEIL).toNumber()
const down = (n) => n.toDecimalPlaces(2, Decimal.ROUND_FLOOR).toNumber()

// A single attributed observation is not a per-unit charge. It is intentionally
// never copied into "other" costs, even when the two numbers happen to agree.
export function adEconomics({ orders, clicks, spend, revenue } = {}) {
  const valid = (n) => Number.isFinite(n) && n >= 0
  const ratio = (x, y, factor = 1) =>
    valid(x) && valid(y) && y > 0 ? money(new Decimal(x).mul(factor).div(y)) : null
  return {
    spend: valid(spend) ? spend : null,
    revenue: valid(revenue) ? revenue : null,
    costPerOrder: ratio(spend, orders),
    conversion: ratio(orders, clicks, 100),
    roas: ratio(revenue, spend),
    acos: ratio(spend, revenue, 100),
    noRoom: valid(spend) && spend > 0 && valid(revenue) && spend >= revenue,
  }
}

export function economics(values = {}) {
  const missing = []
  for (const key of Object.keys(planFields)) {
    if (!validField(key, values[key])) return { invalid: key, ready: false, missing }
    if (values[key] == null) missing.push(key)
  }
  const result = { ready: false, missing }
  if (missing.some((k) => k !== 'purchase' && k !== 'price')) return result
  const { price, purchase, fx, freight, other, fee, vat, target } = values
  // Keep the common denominator through all limit checks. Rounding the tax factor
  // before testing equality can reject a supplier exactly on the agreed ceiling.
  const inclusive = new Decimal(100).plus(vat)
  const denominator = inclusive.mul(100)
  const factor = new Decimal(10000).minus(inclusive.mul(fee))
  const fixed = new Decimal(freight).plus(other)
  const desired = factor.minus(inclusive.mul(target))
  result.impossible = desired.lte(0)
  if (price != null) {
    const available = desired.mul(price).minus(fixed.mul(denominator))
    result.ceiling = available.gt(0) ? down(available.div(denominator.mul(fx))) : 0
  }
  if (purchase == null) return result
  const landed = new Decimal(purchase).mul(fx).plus(fixed)
  result.landed = money(landed)
  result.breakEven = factor.gt(0) ? up(landed.mul(denominator).div(factor)) : null
  result.targetPrice = desired.gt(0) ? up(landed.mul(denominator).div(desired)) : null
  if (price == null) return result
  const profit = factor.mul(price).div(denominator).minus(landed)
  const reduced = new Decimal(price).mul('0.90').toDecimalPlaces(2)
  result.ready = true
  result.profit = money(profit)
  result.margin = money(profit.mul(100).div(price))
  result.downside = money(reduced.mul(factor).div(denominator).minus(landed))
  result.passes = result.profit > 0 && desired.mul(price).gte(landed.mul(denominator))
  return result
}

// The operator controls the follow-up stage. It never upgrades the evidence by itself.
export function decide(row) {
  const risk = []
  const p = row.plan
  if (row.licensed?.verdict === 'risk' || row.public?.action === 'risk') risk.push('complaints')
  if (row.reasons?.includes('noOrders')) risk.push('emptyAds')
  if (row.reasons?.includes('loss')) risk.push('supplierLoss')
  if (row.sourceConflict) risk.push('conflict')
  if (row.itemChanged) risk.push('itemChanged')
  if (row.ad?.noRoom) risk.push('adDeficit')
  if (row.offerChanged) risk.push('offerChanged')
  if (row.expiredPlan) risk.push('planAge')
  if (row.calc?.impossible || (row.calc?.ready && !row.calc.passes)) risk.push('lowMargin')
  if (row.calc?.ready && row.calc.downside <= 0) risk.push('priceDrop')
  if (p?.stage === 'paused') risk.push('paused')
  if (!row.fresh) return { decision: 'stale', reasons: ['noEvidence', ...risk] }
  if (risk.length) return { decision: 'risk', reasons: risk }
  if (row.orderEvidence) {
    if (!row.calc?.ready) return { decision: 'cost', reasons: ['orders', 'needCost'] }
    if (!p?.spec || !p?.confirmed) return { decision: 'check', reasons: ['orders', 'needSpec'] }
    return { decision: 'trial', reasons: ['orders', 'costOK'] }
  }
  if (row.searchEvidence || row.licensed?.verdict === 'interest' || row.public?.action === 'verify')
    return { decision: 'check', reasons: [row.searchEvidence ? 'search' : 'intent', 'needOrders'] }
  if (row.public?.priced) return { decision: 'quote', reasons: ['prices', 'needOrders'] }
  return {
    decision: 'observe',
    reasons: [row.public?.listings && !row.public?.priced ? 'noPrice' : 'weak'],
  }
}

export const priority = (a, b) =>
  decisions.indexOf(a.decision) - decisions.indexOf(b.decision) ||
  (b.orders || 0) - (a.orders || 0) ||
  (b.score || 0) - (a.score || 0) ||
  Math.max(b.licensed?.buy || 0, b.public?.buy || 0) - Math.max(a.licensed?.buy || 0, a.public?.buy || 0) ||
  (b.public?.priced || 0) - (a.public?.priced || 0) ||
  a.key.localeCompare(b.key)

export const matchSelection = (row, { category = 'all', query = '', decision = 'all', stage = 'all' }) => {
  if (category !== 'all' && category !== row.category) return false
  if (decision !== 'all' && decision !== row.decision) return false
  if (stage === 'saved' ? !row.plan : stage !== 'all' && stage !== row.plan?.stage) return false
  const text = query.normalize('NFKC').trim().toLowerCase()
  return (
    !text ||
    [
      row.label,
      row.ar,
      row.term,
      row.metricSku,
      row.metricTerm,
      row.plan?.spec,
      row.product?.name,
      ...row.offers.map((o) => o.title),
      ...row.terms,
    ].some((v) => v?.normalize('NFKC').toLowerCase().includes(text))
  )
}

import Decimal from 'decimal.js'
import { digits } from './domain.mjs'
const D = Decimal.clone({ precision: 32, rounding: Decimal.ROUND_HALF_UP })
const amountCols = [
  'net_proceeds',
  'referral_fee',
  'fbn_outbound_fee',
  'noon_markup',
  'noon_promo',
  'shipping_fee',
  'other_amounts',
  'fulfillment_fee',
  'storage_fee',
  'return_fee',
  'penalty_fee',
  'advertising_fee',
  'fee_vat',
]
const currency = ['currency_code', 'id_partner', 'country_code', 'store']
export const templates = {
  detail: [
    'statement_nr',
    'statement_date',
    'item_nr',
    'order_nr',
    'partner_sku',
    'awb_nr',
    'reference_nr',
    'fee_name',
    'total_payment',
    ...amountCols,
    'transaction_nr',
    'category',
    'ordered_date',
    'item_status',
    'fulfillment',
    'marketplace',
    'sku',
    ...currency,
  ],
  statement: [
    'statement_nr',
    'statement_date',
    'opening_balance',
    'statement_amount',
    'statement_vat',
    'adjustments',
    'balance_transfer',
    'payout',
    'closing_balance',
    'expected_payout',
    ...currency,
  ],
  bank: ['statement_nr', 'bank_reference', 'received_date', 'net_received', 'bank_fee', ...currency],
  cost: [
    'cost_ref',
    'cost_date',
    'kind',
    'item_nr',
    'partner_sku',
    'quantity',
    'unit_cost',
    'logistics',
    'other_cost',
    'fx_rate',
    'source',
    ...currency,
  ],
  ads: [
    'report_date',
    'campaign_id',
    'campaign_name',
    'billing',
    'spend',
    'attributed_sales',
    'impressions',
    'clicks',
    'ad_orders',
    'partner_sku',
    ...currency,
  ],
  rate: [
    'effective_from',
    'partner_sku',
    'commission_pct',
    'fixed_fee',
    'fee_vat_pct',
    'source',
    'fulfillment',
    ...currency,
  ],
  traffic: ['report_date', 'visits', 'store_orders', 'units', 'gmv', ...currency],
}
export const required = {
  detail: ['statement_nr', 'statement_date', 'id_partner', 'currency_code', 'total_payment'],
  statement: [
    'statement_nr',
    'statement_date',
    'opening_balance',
    'statement_amount',
    'payout',
    'closing_balance',
    'currency_code',
  ],
  bank: ['statement_nr', 'bank_reference', 'received_date', 'net_received', 'currency_code'],
  cost: ['cost_ref', 'cost_date', 'kind', 'unit_cost', 'currency_code'],
  ads: ['report_date', 'campaign_id', 'billing', 'spend', 'attributed_sales', 'currency_code'],
  rate: [
    'effective_from',
    'partner_sku',
    'commission_pct',
    'fixed_fee',
    'fee_vat_pct',
    'source',
    'fulfillment',
    'currency_code',
  ],
  traffic: ['report_date', 'visits', 'store_orders', 'units', 'gmv', 'currency_code'],
}
export const reportKinds = Object.keys(templates)
export const feeTypes = [
  'commission',
  'fulfillment',
  'storage',
  'returns',
  'penalty',
  'promotion',
  'shipping',
  'markup',
  'platformAds',
  'vat',
  'other',
]
const feeMap = [
  ['platformAds', /advertis|sponsored|ad spend|noon ads|广告/],
  ['vat', /\bvat\b|增值税/],
  ['storage', /storage|warehousing|仓储/],
  ['returns', /return|reverse|rto|退货/],
  ['penalty', /cancellation|cncl|warranty|wnty|penalty|retp|altf|miscellaneous fees|\bmisc\b|罚|取消/],
  ['commission', /referral|commission|佣金/],
  ['fulfillment', /fulfil|outbound|directship|direct ship|delivery fee|配送/],
  ['shipping', /shipping fee|运费补贴/],
  ['promotion', /promo|subsid|coupon|促销/],
  ['markup', /markup/],
]
const lookup = {
  statement_number: 'statement_nr',
  statement_no: 'statement_nr',
  reference_number: 'reference_nr',
  reference_no: 'reference_nr',
  order_number: 'order_nr',
  item_number: 'item_nr',
  awb_number: 'awb_nr',
  currency: 'currency_code',
  country: 'country_code',
  seller_sku: 'partner_sku',
  partner_id: 'id_partner',
  merchant_code: 'store',
  commission: 'referral_fee',
  total_payout: 'total_payment',
  outbound_fee: 'fbn_outbound_fee',
  date: 'report_date',
  campaign: 'campaign_name',
  ad_spend: 'spend',
  cost: 'spend',
  sales: 'attributed_sales',
  ad_sales: 'attributed_sales',
  orders: 'ad_orders',
  ad_revenue: 'attributed_sales',
  revenue: 'attributed_sales',
  campaign_code: 'campaign_id',
  ad_clicks: 'clicks',
  ad_impressions: 'impressions',
  balance_transfers: 'balance_transfer',
  payout_amount: 'payout',
  net_closing_balance: 'closing_balance',
  transaction_id: 'transaction_nr',
  账单号: 'statement_nr',
  账单日期: 'statement_date',
  订单号: 'order_nr',
  币种: 'currency_code',
  站点: 'country_code',
  合作伙伴编号: 'id_partner',
  卖家sku: 'partner_sku',
  商品行号: 'item_nr',
  结算金额: 'total_payment',
  广告花费: 'spend',
  广告销售额: 'attributed_sales',
  曝光量: 'impressions',
  点击量: 'clicks',
  广告订单: 'ad_orders',
  广告活动编号: 'campaign_id',
  广告活动: 'campaign_name',
  日期: 'report_date',
  扣费方式: 'billing',
  实收金额: 'net_received',
}
export const mapField = (kind, name) => {
  let k = String(name)
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\d]+/gu, '_')
    .replace(/^_|_$/g, '')
  if (kind === 'traffic' && k === 'orders') k = 'store_orders'
  if (kind === 'traffic' && k === 'sales') k = 'gmv'
  if (!templates[kind].includes(k) && Object.hasOwn(lookup, k)) k = lookup[k]
  return templates[kind].includes(k) ? k : ''
}
function valid(check, field, code = 'mFields') {
  if (!check) throw Object.assign(Error(code), { publicCode: code, detail: { field } })
}
export function day(value) {
  const v = digits(String(value || ''))
    .trim()
    .replaceAll('/', '-')
  if (/^\d{5}(?:\.\d+)?$/.test(v) && +v >= 36526 && +v <= 73050)
    return new Date((Math.floor(+v) - 25569) * 86400000).toISOString().slice(0, 10)
  const d = v.match(/^(\d{4})-(\d\d?)-(\d\d?)(?:[T ]\d\d:\d\d.*)?$/)
  if (!d) return ''
  const date = d[1] + '-' + d[2].padStart(2, '0') + '-' + d[3].padStart(2, '0')
  const t = Date.parse(date + 'T00:00Z')
  return Number.isFinite(t) && new Date(t).toISOString().startsWith(date) ? date : ''
}
function num(s, k, scale = 4) {
  let v = digits(String(s ?? '')).trim()
  if (/^\(.+\)$/.test(v)) v = '-' + v.slice(1, -1)
  valid(/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(v), k, 'invalidNumber')
  const n = new D(v.replaceAll(',', ''))
  valid(n.dp() <= scale && n.abs().lte(999999999), k, 'invalidNumber')
  return n
}
function cents(n) {
  const c = new D(n).times(100).round().toNumber()
  valid(Number.isSafeInteger(c) && Math.abs(c) < 1e11, 'amount', 'invalidNumber')
  return c
}
export const ratio = (a, b, m = 100) =>
  b > 0 && a != null ? new D(a).mul(m).div(b).toDecimalPlaces(2).toNumber() : null
export function normalizeFinancial(kind, input, profile, sign = 'signed') {
  valid(reportKinds.includes(kind) && input && typeof input === 'object' && !Array.isArray(input), 'kind')
  const r = Object.fromEntries(
    templates[kind].map((k) => {
      const x = input[k] ?? ''
      valid(typeof x === 'string' || typeof x === 'number', k)
      const v = String(x).trim()
      valid(v.length <= 240 && !/[\u0000-\u001f]/.test(v) && !v.startsWith('='), k)
      return [k, v]
    }),
  )
  for (const k of required[kind]) valid(r[k], k)
  const text = (k, required = true) => {
    const v = r[k]
    valid(!required || v, k)
    return v
  }
  const date = (k) => {
    const s = day(r[k])
    valid(s, k)
    return s
  }
  const amount = (k, nonnegative = false) => {
    const n = num(r[k] || 0, k)
    valid(!nonnegative || !n.isNegative() || n.isZero(), k, 'invalidNumber')
    return cents(n)
  }
  const count = (k, optional = false) => {
    if (optional && !r[k]) return null
    const x = num(r[k], k, 0)
    valid(x.gte(0), k, 'invalidNumber')
    return x.toNumber()
  }
  const local = profile.country === 'SA' ? 'SAR' : 'AED'
  const curr = r.currency_code.toUpperCase()
  valid(!r.id_partner || r.id_partner === profile.partner, 'id_partner', 'nScope')
  valid(!r.store || r.store === profile.store, 'store', 'nScope')
  valid(!r.country_code || r.country_code.toUpperCase() === profile.country, 'country_code', 'nScope')
  valid(
    !r.marketplace || r.marketplace.toLowerCase() === profile.model.toLowerCase(),
    'marketplace',
    'nScope',
  )
  valid(
    kind === 'cost' ? ['CNY', 'USD', 'SAR', 'AED', 'EUR'].includes(curr) : curr === local,
    'currency_code',
    'nScope',
  )
  if (r.fulfillment) valid(['FBP', 'FBN'].includes(r.fulfillment.toUpperCase()), 'fulfillment')
  const sku = r.partner_sku || '',
    item = r.item_nr || '',
    statement = r.statement_nr || ''
  const key = (...a) => JSON.stringify([kind, ...a])
  if (kind === 'detail') {
    const name = r.fee_name || ''
    valid(item || r.reference_nr || r.transaction_nr || r.awb_nr || r.order_nr, 'reference_nr')
    const parts = {}
    const category =
      r.category ||
      feeMap.find(([, re]) => re.test(name.toLowerCase().replaceAll('_', ' ')))?.[0] ||
      'other'
    valid(feeTypes.includes(category), 'category')
    let sales = 0
    for (const k of amountCols) {
      if (!r[k]) continue
      let v = amount(k)
      if (k === 'net_proceeds') {
        sales = v
        continue
      }
      const group = {
        referral_fee: 'commission',
        fbn_outbound_fee: 'fulfillment',
        fulfillment_fee: 'fulfillment',
        noon_markup: 'markup',
        noon_promo: 'promotion',
        shipping_fee: 'shipping',
        other_amounts: category,
        storage_fee: 'storage',
        return_fee: 'returns',
        penalty_fee: 'penalty',
        advertising_fee: 'platformAds',
        fee_vat: 'vat',
      }[k]
      if (sign === 'positive' && !['promotion', 'shipping', 'markup', 'other'].includes(group)) v = -v
      if (v) parts[group] = (parts[group] || 0) + v
    }
    const total = amount('total_payment')
    const diff = total - sales - Object.values(parts).reduce((a, b) => a + b, 0)
    return {
      key: r.transaction_nr
        ? key('tx', r.transaction_nr)
        : key('ref', statement, item, r.order_nr, r.awb_nr, r.reference_nr, name, r.item_status),
      date: date('statement_date'),
      statement,
      order: r.order_nr,
      item,
      sku,
      platformSku: r.sku,
      awb: r.awb_nr,
      ref: r.transaction_nr || r.reference_nr,
      name,
      status: r.item_status,
      model: r.fulfillment?.toUpperCase() || profile.fulfillment,
      orderDay: r.ordered_date ? date('ordered_date') : '',
      sales,
      parts,
      total,
      diff,
    }
  }
  if (kind === 'statement')
    return {
      key: key(statement),
      date: date('statement_date'),
      statement,
      opening: amount('opening_balance'),
      declared: amount('statement_amount'),
      vat: amount('statement_vat'),
      adjust: amount('adjustments'),
      transfer: amount('balance_transfer'),
      payout: amount('payout', true),
      closing: amount('closing_balance'),
      expected: r.expected_payout ? amount('expected_payout', true) : null,
    }
  if (kind === 'bank')
    return {
      key: key(statement, r.bank_reference),
      date: date('received_date'),
      statement,
      ref: r.bank_reference,
      received: amount('net_received', true),
      bankFee: amount('bank_fee', true),
    }
  if (kind === 'cost') {
    const type = r.kind.toLowerCase()
    valid(['purchase', 'credit', 'expense'].includes(type), 'kind')
    valid(type === 'expense' || (item && sku), 'item_nr')
    const qty = count('quantity', true) ?? 1
    valid(qty === 1 || (type === 'expense' && qty > 0), 'quantity')
    const rate = num(r.fx_rate || (curr === local ? '1' : ''), 'fx_rate', 8)
    valid(rate.gt(0) && (curr !== local || rate.eq(1)), 'fx_rate')
    if (curr !== local) text('source')
    const list = ['unit_cost', 'logistics', 'other_cost'].map((k) => num(r[k] || 0, k))
    valid(
      list.every((x) => x.gte(0)),
      'unit_cost',
    )
    const subtotal = list[0].times(qty).plus(list[1]).plus(list[2])
    valid(subtotal.gt(0) && cents(subtotal.times(rate)) > 0, 'unit_cost')
    return {
      key: key(r.cost_ref),
      date: date('cost_date'),
      ref: r.cost_ref,
      type,
      item,
      sku,
      qty,
      curr,
      fx: rate.toString(),
      source: r.source,
      original: subtotal.toString(),
      components: list.map((x) => x.toString()),
      amount: cents(subtotal.times(rate)) * (type === 'credit' ? -1 : 1),
    }
  }
  if (kind === 'rate') {
    const pct = num(r.commission_pct, 'commission_pct'),
      vat = num(r.fee_vat_pct, 'fee_vat_pct')
    valid(
      [pct, vat].every((x) => x.gte(0) && x.lte(100)),
      'commission_pct',
    )
    const start = date('effective_from'),
      model = r.fulfillment.toUpperCase()
    return {
      key: key(sku, start, model),
      date: start,
      sku,
      model,
      pct: pct.toNumber(),
      vat: vat.toNumber(),
      fixed: amount('fixed_fee', true),
      source: r.source,
    }
  }
  if (kind === 'ads') {
    const dateKey = date('report_date'),
      billing = r.billing.toLowerCase()
    valid(['statement', 'external'].includes(billing), 'billing')
    const impressions = count('impressions', true),
      clicks = count('clicks', true),
      orders = count('ad_orders', true)
    valid(impressions == null || clicks == null || clicks <= impressions, 'clicks')
    return {
      key: key(dateKey, r.campaign_id, sku),
      date: dateKey,
      campaign: r.campaign_id,
      name: r.campaign_name,
      sku,
      billing,
      spend: amount('spend', true),
      attributed: amount('attributed_sales', true),
      impressions,
      clicks,
      orders,
    }
  }
  const dateKey = date('report_date')
  return {
    key: key(dateKey),
    date: dateKey,
    visits: count('visits'),
    orders: count('store_orders'),
    units: count('units'),
    gmv: amount('gmv', true),
  }
}
export function entries(book) {
  const data = Object.fromEntries(reportKinds.map((k) => [k, []]))
  const labels = new Map(
    (book.labels || [])
      .slice()
      .reverse()
      .map((n) => [n.batch + '|' + n.line, n.category]),
  )
  for (const batch of book.batches)
    if (!batch.voided)
      for (const row of batch.rows) {
        const entry = { ...row, batch: batch.id }
        const type = labels.get(batch.id + '|' + row.line)
        if (type && type !== 'other' && entry.parts?.other) {
          const { other, ...parts } = entry.parts
          parts[type] = (parts[type] || 0) + other
          entry.parts = parts
        }
        data[batch.kind].push(entry)
      }
  return data
}
function group(rows, key) {
  const m = new Map()
  for (const row of rows) {
    const k = key(row)
    if (!m.has(k)) m.set(k, [])
    m.get(k).push(row)
  }
  return m
}
function total(rows, key) {
  let n = 0
  for (const row of rows) {
    const v = typeof key === 'function' ? key(row) : row[key]
    n += v || 0
    valid(Number.isSafeInteger(n), 'amount', 'invalidNumber')
  }
  return n
}
const measured = (rows, key) => (rows.length && !rows.some((x) => x[key] == null) ? total(rows, key) : null)
function adSummary(rows, sales) {
  const spend = total(rows, 'spend'),
    attributed = total(rows, 'attributed'),
    clicks = measured(rows, 'clicks'),
    impressions = measured(rows, 'impressions'),
    orders = measured(rows, 'orders')
  return {
    spend,
    attributed,
    impressions,
    clicks,
    orders,
    roas: ratio(attributed, spend, 1),
    acos: ratio(spend, attributed),
    ctr: ratio(clicks, impressions),
    cvr: ratio(orders, clicks),
    cpc: ratio(spend, clicks, 0.01),
    tacos: rows.length ? ratio(spend, sales) : null,
  }
}

// All additive values are signed integer minor units. Statement totals are authoritative.
export function calculateFinance(book, from = '', to = '') {
  const all = entries(book)
  const inside = (r) => (!from || r.date >= from) && (!to || r.date <= to)
  const detail = all.detail.filter(inside).sort((a, b) => b.date.localeCompare(a.date))
  const controls = all.statement.filter(inside),
    ads = all.ads.filter(inside),
    traffic = all.traffic.filter(inside)
  const bank = all.bank.filter(inside)
  const sums = group(all.detail, (x) => x.statement),
    paid = group(all.bank, (x) => x.statement)
  const headers = new Map(all.statement.map((r) => [r.statement, r]))
  const purchase = new Map(all.cost.filter((x) => x.type === 'purchase').map((x) => [x.item, x]))
  const sold = group(
    all.detail.filter((x) => x.sales > 0 && x.item).sort((a, b) => a.date.localeCompare(b.date)),
    (x) => x.item,
  )
  const versions = group(
    all.rate.slice().sort((a, b) => b.date.localeCompare(a.date)),
    (x) => JSON.stringify([x.sku, x.model]),
  )
  const problems = [],
    flows = [],
    analysis = [],
    detailsBySku = new Map(),
    month = new Map()
  const issue = (reason, row, diff = null) =>
    problems.push({
      reason,
      statement: row.statement || '',
      ref: row.item || row.ref || row.campaign || row.statement || row.sku,
      date: row.date,
      batch: row.batch,
      line: row.line,
      diff,
    })
  function flow(date, sku, field, n) {
    if (!detailsBySku.has(sku))
      detailsBySku.set(sku, {
        sku,
        sales: 0,
        refunds: 0,
        payment: 0,
        cost: 0,
        external: 0,
        bankFee: 0,
        controls: 0,
        profit: 0,
        count: 0,
        estimated: 0,
        estimatedCount: 0,
        missing: 0,
      })
    const a = detailsBySku.get(sku)
    const dayKey = date.slice(0, 7)
    if (!month.has(dayKey))
      month.set(dayKey, {
        date: dayKey,
        sales: 0,
        refunds: 0,
        payment: 0,
        cost: 0,
        external: 0,
        bankFee: 0,
        controls: 0,
        profit: 0,
        count: 0,
      })
    const m = month.get(dayKey)
    const impact = ['payment', 'controls'].includes(field)
      ? n
      : ['external', 'bankFee', 'cost'].includes(field)
        ? -n
        : 0
    for (const row of [a, m]) {
      row[field] += n
      row.profit += impact
    }
    flows.push({ date, field, n, impact })
    return a
  }
  const fees = Object.fromEntries(feeTypes.map((k) => [k, 0]))
  const feeRows = []
  for (const r of detail) {
    const a = flow(r.date, r.sku, 'payment', r.total)
    if (r.sales) flow(r.date, r.sku, r.sales > 0 ? 'sales' : 'refunds', r.sales)
    if (r.diff) issue('difference', r, r.diff)
    if (r.parts.other) issue('unclassified', r, r.parts.other)
    for (const [category, amount] of Object.entries(r.parts)) {
      fees[category] += amount
      feeRows.push({ ...r, category, amount })
    }
    if (r.sales > 0) {
      flow(r.date, r.sku, 'count', 1)
      const cost = purchase.get(r.item),
        sales = sold.get(r.item)
      if (!r.item || !r.sku || !cost || cost.sku !== r.sku) {
        a.missing++
        issue('noCost', r)
      } else if (sales?.[0].key === r.key) flow(r.date, r.sku, 'cost', cost.amount)
      if (sales?.length > 1) {
        issue('duplicateSale', r)
        a.missing++
      }
      if (r.estimated != null) {
        a.estimated += r.estimated
        a.estimatedCount++
      }
      const rule = versions
        .get(JSON.stringify([r.sku, r.model]))
        ?.find((v) => v.date <= (r.orderDay || r.date))
      const commission = rule ? new D(r.sales).mul(rule.pct).div(100).round().toNumber() : null
      const expected = rule ? commission + rule.fixed : null
      const actual = -(r.parts.commission || 0) - (r.parts.fulfillment || 0)
      analysis.push({
        ...r,
        rule,
        expected,
        actual,
        expectedVat: rule ? new D(expected).times(rule.vat).div(100).round().toNumber() : null,
        delta: rule ? actual - expected : null,
      })
    } else if (
      r.sales < 0 &&
      (!sold.has(r.item) || !sold.get(r.item).some((x) => x.sku === r.sku && x.date <= r.date))
    )
      issue('orphanRefund', r, r.sales)
  }
  const recoveredByItem = group(
    all.cost.filter((x) => x.type === 'credit'),
    (x) => x.item,
  )
  const refundByItem = group(
    all.detail.filter((x) => x.sales < 0),
    (x) => x.item,
  )
  for (const c of all.cost) {
    if (c.type === 'purchase') {
      if (inside(c) && !sold.get(c.item)?.some((x) => x.sku === c.sku)) issue('orphanCost', c, c.amount)
      continue
    }
    if (!inside(c)) continue
    if (c.type === 'credit') {
      const purchaseRow = purchase.get(c.item)
      const refunds = refundByItem.get(c.item)?.some((x) => x.sku === c.sku && x.date <= c.date)
      const recovered = total(
        recoveredByItem.get(c.item).filter((x) => x.date <= c.date),
        'amount',
      )
      if (
        !purchaseRow ||
        purchaseRow.sku !== c.sku ||
        !sold.get(c.item)?.some((x) => x.sku === c.sku && x.date <= c.date) ||
        !refunds ||
        !sold.has(c.item) ||
        -recovered > purchaseRow.amount
      ) {
        issue('creditReview', c, c.amount)
        continue
      }
    }
    flow(c.date, c.sku, 'cost', c.amount)
  }
  const ordered = all.statement
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date) || a.statement.localeCompare(b.statement))
  const previous = new Map(ordered.map((x, i) => [x.statement, ordered[i - 1]]))
  const statementIds = new Set(
    [...controls, ...detail, ...bank.filter((r) => !headers.has(r.statement))].map((x) => x.statement),
  )
  const reconciled = []
  for (const statement of statementIds) {
    const h = headers.get(statement),
      lines = sums.get(statement) || [],
      payments = paid.get(statement) || []
    const base = h || lines[0] || payments[0],
      sum = total(lines, 'total'),
      net = total(payments, 'received'),
      charges = total(payments, 'bankFee')
    const gap = h ? sum - h.declared : null,
      bankDelta = h ? net + charges - h.payout : null
    const balance = h ? h.opening + h.declared + h.vat + h.adjust + h.transfer - h.payout - h.closing : null
    let vat = 0
    if (!h) issue('noControl', base)
    else {
      const prev = previous.get(statement)
      if (prev && prev.date < h.date && prev.closing !== h.opening)
        issue('carryGap', h, h.opening - prev.closing)
      if (gap) issue('statementGap', h, gap)
      if (bankDelta) issue('bankGap', h, bankDelta)
      if (balance) issue('balanceGap', h, balance)
      if (h.vat && lines.some((l) => l.parts.vat)) issue('vatTwice', h, h.vat)
      else vat = h.vat
      if (inside(h)) {
        flow(h.date, '', 'controls', h.adjust + vat)
        if (vat) {
          fees.vat += vat
          feeRows.push({ ...h, category: 'vat', amount: vat })
        }
      }
    }
    reconciled.push({
      statement,
      date: base.date,
      lines: lines.length,
      sum,
      gap,
      balance,
      vat,
      bankDelta,
      net,
      charges,
      h,
      ok: !!h && !gap && !balance && !bankDelta && !problems.some((x) => x.statement === statement),
    })
  }
  for (const b of bank) flow(b.date, '', 'bankFee', b.bankFee)
  for (const ad of ads) if (ad.billing === 'external') flow(ad.date, ad.sku, 'external', ad.spend)
  const sumField = (k) =>
    total(
      flows.filter((x) => x.field === k),
      'n',
    )
  const sales = sumField('sales'),
    refunds = sumField('refunds'),
    payment = sumField('payment'),
    cost = sumField('cost'),
    external = sumField('external'),
    bankFee = sumField('bankFee'),
    other = sumField('controls')
  const netSales = sales + refunds,
    calculated = total(flows, 'impact')
  const ad = adSummary(ads, sales)
  const billed = total(
    ads.filter((r) => r.billing === 'statement'),
    'spend',
  )
  const adGap = billed + fees.platformAds
  if (adGap)
    issue(
      'adGap',
      ads.find((x) => x.billing === 'statement') || feeRows.find((x) => x.category === 'platformAds'),
      adGap,
    )
  const campaigns = [...group(ads, (r) => r.campaign).entries()].map(([id, rows]) => ({
    campaign: id,
    name: rows[0].name,
    billing: rows[0].billing,
    ...adSummary(rows, sales),
  }))
  const visits = measured(traffic, 'visits'),
    storeOrders = measured(traffic, 'orders')
  const margin = ratio(calculated, netSales)
  const periods = [...month.values()].sort((a, b) => a.date.localeCompare(b.date))
  const skuRows = [...detailsBySku.values()].sort((a, b) => b.profit - a.profit)
  const audited = detail.length > 0 && !problems.length
  const overview = {
    sales,
    refunds,
    netSales,
    payment,
    cost,
    external,
    bankFee,
    other,
    calculated,
    profit: audited ? calculated : null,
    margin: audited ? margin : null,
    orders: new Set(detail.filter((x) => x.sales > 0 && x.order).map((x) => x.order)).size,
    units: sumField('count'),
    payout: total(controls, 'payout'),
    received: total(bank, 'received'),
    closing: controls.length ? ordered.filter(inside).at(-1).closing : null,
    adGap,
    ad,
    billed,
    adExpense: external - fees.platformAds,
    visits,
    storeOrders,
    conversion: ratio(storeOrders, visits),
    gmv: measured(traffic, 'gmv'),
    soldUnits: measured(traffic, 'units'),
    refunded: total(
      detail.filter((x) => x.sales < 0),
      () => 1,
    ),
  }
  return {
    overview,
    periods,
    detail,
    ads,
    traffic,
    reconciled,
    bank,
    analysis,
    fees,
    feeRows,
    skuRows,
    campaigns,
    problems,
    controls,
    costs: all.cost.filter((c) =>
      c.type === 'purchase' && sold.has(c.item) ? inside(sold.get(c.item)[0]) : inside(c),
    ),
    rates: all.rate,
    flows,
  }
}

import Decimal from 'decimal.js'
export const categories = ['electronics', 'home', 'outdoor', 'office', 'fashion', 'beauty', 'other']
export const currencies = [
  'CNY',
  'SAR',
  'USD',
  'AED',
  'EUR',
  'GBP',
  'RUB',
  'JPY',
  'KWD',
  'QAR',
  'BHD',
  'OMR',
  'EGP',
  'CAD',
  'AUD',
  'MXN',
  'INR',
  'TRY',
  'HKD',
]
export const lengthUnits = { cm: 1, mm: 0.1, m: 100, in: 2.54, ft: 30.48 }
export const massUnits = { kg: 1, g: 0.001, lb: 0.45359237, oz: 0.028349523125 }
export const defaults = { lang: 'zh', categories, rule: 'either', minScore: 0 }
export function digits(value) {
  return typeof value === 'string'
    ? value
        .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632))
        .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776))
        .replace(/٫/g, '.')
        .replace(/٬/g, '')
    : value
}
export function numberOrNull(n) {
  n = digits(n)
  if (typeof n === 'string' && n.startsWith('.')) n = '0' + n
  if (typeof n === 'number') return Number.isFinite(n) ? n : null
  if (typeof n !== 'string' || !/^\d{1,12}(?:\.\d{1,10})?$/.test(n.trim())) return null
  return Number(n)
}
export function unitForQuantity(product, qty) {
  const quantity = numberOrNull(qty)
  if (!product?.tiers?.length) return product?.price ?? null
  if (!Number.isInteger(quantity) || quantity < 1) return null
  return product.tiers.findLast((step) => quantity >= step.min)?.price ?? null
}
export const starting = {
  name: '',
  price: '',
  qty: '1',
  length: '',
  width: '',
  height: '',
  weight: '',
  lengthUnit: 'cm',
  weightUnit: 'kg',
  from: 'CNY',
  to: 'SAR',
  rate: '',
  rateSource: 'manual',
  rateTime: null,
  divisor: '6000',
  step: '0.5',
  perKg: '',
  base: '0',
  minimum: '0',
  other: '0',
  duty: '0',
  commission: '0',
  sale: '',
}
const D = Decimal.clone({ precision: 36, rounding: Decimal.ROUND_HALF_UP })
export function convert(n, from, to, units) {
  if (numberOrNull(n) === null) return n
  return new D(digits(n)).mul(units[from]).div(units[to]).toDP(10).toFixed()
}
// Dimensions and mass are per unit. All logistics inputs are in the purchase currency.
export function calculate(v) {
  const errors = {},
    num = {}
  for (const field of [
    'price',
    'qty',
    'length',
    'width',
    'height',
    'weight',
    'divisor',
    'perKg',
    'base',
    'minimum',
    'other',
    'duty',
    'commission',
    'sale',
    'step',
    'rate',
  ]) {
    const raw = field === 'rate' && v.from === v.to ? '1' : field === 'sale' && !v.sale ? '0' : v[field]
    const n = numberOrNull(raw)
    if (
      n === null ||
      n > 1e9 ||
      n < 0 ||
      (![
        'base',
        'minimum',
        'other',
        'duty',
        'commission',
        'sale',
        'perKg',
        'step',
        'weight',
        'price',
      ].includes(field) &&
        n === 0)
    )
      errors[field] = 'invalidNumber'
    else if (field === 'qty' && (!Number.isInteger(n) || n > 1000000)) errors.qty = 'qtyRange'
    else if ((field === 'duty' || field === 'commission') && n > 100) errors[field] = 'percentRange'
    else num[field] = new D(n)
  }
  if (!Object.hasOwn(lengthUnits, v.lengthUnit)) errors.lengthUnit = 'invalid'
  if (!Object.hasOwn(massUnits, v.weightUnit)) errors.weightUnit = 'invalid'
  for (const key of ['from', 'to']) if (!currencies.includes(v[key])) errors[key] = 'invalid'
  if (Object.keys(errors).length) return { errors }
  const {
    price,
    qty,
    length,
    width,
    height,
    weight,
    divisor,
    step,
    base,
    minimum,
    other,
    perKg,
    duty,
    commission,
    sale,
    rate,
  } = num
  const volume = length.mul(width).mul(height).mul(new D(lengthUnits[v.lengthUnit]).pow(3)).mul(qty)
  const dimensional = volume.div(divisor),
    actual = weight.mul(massUnits[v.weightUnit]).mul(qty)
  const raw = D.max(dimensional, actual),
    charge = step.isZero() ? raw : raw.div(step).ceil().mul(step)
  const freight = D.max(minimum, base.plus(charge.mul(perKg)))
  const goods = qty.mul(price),
    tax = goods.mul(duty).div(100),
    total = goods.add(freight).add(tax).add(other)
  const converted = total.mul(rate),
    unit = converted.div(qty),
    revenue = sale.mul(qty),
    fees = revenue.mul(commission).div(100)
  const profit = revenue.sub(fees).sub(converted)
  const out = {
    volume: volume.div(1e6),
    dimensional,
    actual,
    charge,
    freight,
    goods,
    tax,
    other,
    total,
    converted,
    unit,
    fees,
    profit,
    revenue,
    margin: revenue.gt(0) ? profit.div(revenue).mul(100) : null,
    breakEven: commission.lt(100) ? unit.div(new D(1).minus(commission.div(100))) : null,
  }
  if (Object.values(out).some((x) => x && x.abs().gt(1e14))) return { errors: { qty: 'tooLarge' } }
  return {
    errors,
    basis: dimensional.gt(actual) ? 'dimensional' : 'actual',
    ...Object.fromEntries(Object.entries(out).map(([k, x]) => [k, x ? x.toDP(10).toNumber() : null])),
  }
}
export function classify(product, rule) {
  if (product.review === 'yes' || product.review === 'no') return product.review
  // Unknown is different from an explicitly empty brand.
  const blank =
    typeof product.brand === 'string' &&
    /^(?:无|无品牌|其他无品牌|白牌|unbranded|no brand|generic|بدون علامة تجارية)?$/i.test(
      product.brand.trim(),
    )
  const can = product.oem === true
  const qualifies = { either: blank || can, both: blank && can, blank, oem: can }[rule]
  if (qualifies) return 'yes'
  return (rule !== 'oem' && product.brand == null) || (rule !== 'blank' && product.oem == null)
    ? 'pending'
    : 'no'
}
export function shipmentErrors(row) {
  const errors = {}
  for (const key of ['order', 'carrier', 'tracking', 'warehouse', 'qty']) {
    const val = String(row[key] ?? '').trim()
    if (!val) errors[key] = 'required'
    else if (val.length > 80 || /[\u0000-\u001f]/.test(val)) errors[key] = 'invalid'
    else if (key === 'tracking' && !/^[a-zA-Z0-9][a-zA-Z0-9_-]{4,39}$/.test(val))
      errors[key] = 'trackingFormat'
    else if (key === 'qty' && !/^[1-9]\d{0,5}$/.test(val)) errors[key] = 'qtyRange'
  }
  return errors
}
export function safeUrl(value, https = false) {
  try {
    const u = new URL(value)
    if (!['https:', ...(https ? [] : ['http:'])].includes(u.protocol) || u.username || u.password) return ''
    u.hash = ''
    return u.href
  } catch {
    return ''
  }
}
export function cleanProductUrl(value) {
  const href = safeUrl(value)
  if (!href) return ''
  const u = new URL(href)
  for (const k of [...u.searchParams.keys()])
    if (!/^(?:id|item_?id|product_?id|sku_?id|offer_?id|goods_id|asin|variant|pid)$/i.test(k))
      u.searchParams.delete(k)
  return u.href
}
export function csv(rows, keys) {
  function cell(v) {
    let s = String(v ?? '')
    if (/^[\s\uFEFF]*[=+\-@]/.test(s) || /^[\r\n\t]/.test(s)) s = "'" + s
    return '"' + s.replaceAll('"', '""') + '"'
  }
  return (
    '\uFEFF' +
    [keys, ...rows.map((o) => keys.map((k) => o[k]))].map((r) => r.map(cell).join(',')).join('\r\n')
  )
}

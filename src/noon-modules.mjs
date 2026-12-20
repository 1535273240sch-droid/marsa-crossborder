// Shared by visible-table extraction, the extension and the local service.
export const moduleKinds = Object.freeze([
  'products',
  'orders',
  'inventory',
  'shipments',
  'returns',
  'finance',
])
const moduleStatuses = [
  'pending',
  'loading',
  'ready',
  'empty',
  'denied',
  'warehouse',
  'noWarehouse',
  'summary',
  'login',
  'unknown',
  'unavailable',
  'scope',
  'timeout',
  'missing',
  'closed',
  'failed',
  'limited',
]
export const moduleRowStatuses = Object.freeze([
  'Live',
  'Not Live',
  'Active',
  'Inactive',
  'Pending',
  'Approved',
  'Rejected',
  'Processing',
  'New',
  'Open',
  'Closed',
  'Cancelled',
  'Confirmed',
  'Packed',
  'Ready to Ship',
  'Shipped',
  'In Transit',
  'Delivered',
  'Failed',
  'Completed',
  'Returned',
  'Received',
  'Refunded',
  'Paid',
  'Unpaid',
  'Settled',
  'On Hold',
  'In Stock',
  'Out of Stock',
])

const schemas = {
  products: {
    fields: ['sku', 'price', 'currency', 'stock', 'status'],
    complete: (r) => r.sku,
  },
  orders: {
    fields: ['order', 'shipment', 'sku', 'qty', 'amount', 'currency', 'date', 'status'],
    complete: (r) => r.order,
  },
  inventory: {
    fields: ['sku', 'stock', 'qty', 'status'],
    complete: (r) => r.sku && r.stock !== undefined,
  },
  shipments: {
    fields: ['shipment', 'order', 'qty', 'date', 'status'],
    complete: (r) => r.shipment,
  },
  returns: {
    fields: ['order', 'reference', 'shipment', 'sku', 'qty', 'amount', 'currency', 'date', 'status'],
    complete: (r) => r.reference || r.order,
  },
  finance: {
    fields: ['amount', 'currency', 'order', 'reference', 'date', 'status'],
    complete: (r) => r.amount !== undefined && r.currency && (r.reference || r.date),
  },
}

// Copy only own, enumerable data properties. Never evaluate accessors or retain input objects.
function hasInheritedKeys(value) {
  for (const key in value) if (!Object.hasOwn(value, key)) return true
  return false
}

function record(value, fields) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const prototype = Object.getPrototypeOf(value)
  if (prototype !== null && (prototype !== Object.prototype || hasInheritedKeys(value))) return null
  const out = Object.create(null)
  for (const key of Reflect.ownKeys(value)) {
    if (!fields.includes(key)) return null
    const prop = Object.getOwnPropertyDescriptor(value, key)
    if (!prop?.enumerable || !Object.hasOwn(prop, 'value')) return null
    out[key] = prop.value
  }
  return out
}

export function isModuleId(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9._/-]{1,80}$/.test(value) || !/[A-Za-z0-9]/.test(value))
    return false
  const compact = value.replace(/[._/-]/g, '')
  return (
    !/^\d{9,16}$/.test(compact) &&
    !/^(?:AE\d{21}|SA\d{4}[A-Z0-9]{18})$/i.test(compact) &&
    !/(?:password|passwd|cookie|sessionid|token|apiKey|authorization|bearer|secret)/i.test(compact) &&
    !/^(?:session|eyJ[\w-]*\.)/i.test(value) &&
    !/(?:^\/|\/\/|^www\.|\.(?:com|net|org|partners|ae|sa|io|invalid)(?:\/|$))/i.test(value)
  )
}

const count = (value) => Number.isSafeInteger(value) && value >= 0
const validators = {
  sku: isModuleId,
  order: isModuleId,
  shipment: isModuleId,
  reference: isModuleId,
  status: (value) => moduleRowStatuses.includes(value),
  qty: count,
  stock: count,
  price: (value) => Number.isFinite(value) && value >= 0,
  amount: Number.isFinite,
  currency: (value) => value === 'AED' || value === 'SAR',
  date: (value) =>
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value,
}

// Extraction can check a row before store matching. The full snapshot always requires a country.
export function cleanModuleRow(kind, row, country) {
  if (!moduleKinds.includes(kind) || (country !== undefined && country !== 'AE' && country !== 'SA'))
    return null
  const { fields, complete } = schemas[kind]
  const out = record(row, fields)
  if (!out) return null
  for (const [key, value] of Object.entries(out)) {
    if (!validators[key](value)) return null
  }
  if (!complete(out)) return null
  if (out.currency) {
    if (out.price === undefined && out.amount === undefined) return null
    if (country && out.currency !== (country === 'AE' ? 'AED' : 'SAR')) return null
  }
  return { ...out }
}

function cleanEntry(kind, value, country, latest) {
  const item = record(value, ['status', 'rows', 'total', 'at', 'summary'])
  if (!item) return null
  const { status, rows, total, at } = item
  if (['warehouse', 'noWarehouse'].includes(status) && !['orders', 'shipments'].includes(kind)) return null
  if (!moduleStatuses.includes(status) || !Number.isSafeInteger(at) || at <= 0 || at > latest) return null
  if (
    !Array.isArray(rows) ||
    Object.getPrototypeOf(rows) !== Array.prototype ||
    rows.length > 100 ||
    hasInheritedKeys(rows) ||
    Reflect.ownKeys(rows).length !== rows.length + 1
  )
    return null
  const hasData = status === 'ready' || status === 'limited'
  if (hasData !== Boolean(rows.length)) return null
  const out = { status, rows: [], at }
  if (Object.hasOwn(item, 'summary')) {
    if (kind !== 'inventory' || !['summary', 'ready', 'limited', 'empty'].includes(status)) return null
    const totals = record(item.summary, ['stock', 'skus', 'saleable', 'unsaleable'])
    if (
      !totals ||
      ![totals.stock, totals.skus, totals.saleable, totals.unsaleable].every(count) ||
      totals.stock !== totals.saleable + totals.unsaleable ||
      (!totals.stock && totals.skus) ||
      (status === 'empty' && totals.stock !== 0)
    )
      return null
    out.summary = { ...totals }
  } else if (status === 'summary') return null
  if (Object.hasOwn(item, 'total')) {
    if (!count(total) || total < rows.length || (!hasData && (status !== 'empty' || total !== 0)))
      return null
    out.total = total
  }
  for (let i = 0; i < rows.length; i++) {
    const prop = Object.getOwnPropertyDescriptor(rows, i)
    if (!prop?.enumerable || !Object.hasOwn(prop, 'value')) return null
    const row = cleanModuleRow(kind, prop.value, country)
    if (!row) return null
    out.rows.push(row)
  }
  return out
}

export function cleanModules(modules, country) {
  if (country !== 'AE' && country !== 'SA') return null
  const input = record(modules, moduleKinds)
  if (!input) return null
  const out = {}
  const latest = Date.now() + 5000
  for (const [kind, value] of Object.entries(input)) {
    const entry = cleanEntry(kind, value, country, latest)
    if (!entry) return null
    out[kind] = entry
  }
  return out
}

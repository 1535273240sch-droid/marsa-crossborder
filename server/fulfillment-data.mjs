import { strict, fail, now } from './store.mjs'
import { openLine } from '../src/fulfillment.mjs'
export function code(v) {
  strict(
    typeof v === 'string' && /^[\w][\w.:/-]{0,119}$/.test(v) && !v.includes('/') && !v.includes('..'),
    'nFields',
  )
  return v
}
export function ids(arr, max = 100) {
  strict(Array.isArray(arr) && arr.length > 0 && arr.length <= max, 'nFields')
  const a = arr.map(code)
  strict(new Set(a).size === a.length, 'duplicate')
  return a
}
export function quantity(n) {
  strict(Number.isInteger(n) && n >= 0 && n <= 9999999, 'invalidNumber')
  return n
}
function time(v) {
  strict(
    typeof v === 'string' &&
      /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d.*(?:Z|[+-]\d\d:\d\d)$/.test(v) &&
      Number.isFinite(Date.parse(v)),
    'nFields',
  )
  return new Date(v).toISOString()
}
export function get(rows, nr) {
  const r = rows.find((x) => x.nr === nr)
  strict(r, 'fMissing')
  return r
}
export function parseOrder(p, row) {
  strict(
    row?.warehouse_code === p.warehouse &&
      row.merchant_code === p.store &&
      row.mp_country_code?.toUpperCase() === p.country &&
      row.currency_code?.toUpperCase() === (p.country === 'SA' ? 'SAR' : 'AED') &&
      row.mp_code === p.model,
    'nScope',
  )
  strict(Array.isArray(row.items) && row.items.length, 'badResponse')
  const lines = row.items.map((l) => {
    const m = l.mp_status,
      i = l.integration_status
    let state = 'waiting'
    if (m === 'MP_ITEM_STATUS_CANCELLED' || i === 'INTEGRATION_ITEM_STATUS_OUT_OF_STOCK')
      state = 'cancelled'
    else if (i === 'INTEGRATION_ITEM_STATUS_SHIPPED') state = 'sent'
    else if (m === 'MP_ITEM_STATUS_CONFIRMED' && i === 'INTEGRATION_ITEM_STATUS_ACKNOWLEDGED')
      state = 'ready'
    const date = l.estimated_shipping_date
    return {
      nr: code(l.mp_item_nr),
      sku: code(l.partner_sku),
      state,
      due: date && /(Z|[+-]\d\d:\d\d)$/.test(date) ? time(date) : '',
      date: typeof date === 'string' ? date.slice(0, 32) : '',
      reason: String(l.cancellation_reason_code || '').slice(0, 80),
    }
  })
  ids(
    lines.map((x) => x.nr),
    2000,
  )
  return {
    nr: code(row.fbpi_order_nr),
    market: code(row.mp_order_nr),
    created: time(row.order_created_at),
    lines,
  }
}
export function mergeOrder(d, o) {
  const old = d.orders.find((x) => x.nr === o.nr)
  if (!old) {
    d.orders.unshift(o)
    return
  }
  strict(old.market === o.market && old.created === o.created, 'conflict')
  for (const l of old.lines) {
    const next = get(o.lines, l.nr)
    strict(next.sku === l.sku, 'conflict')
    if (!openLine(l) && openLine(next)) next.state = l.state
    if (!openLine(l) && !openLine(next) && l.state !== next.state) next.discrepancy = true
  }
  Object.assign(old, o)
}
export function validatePack(d, pack) {
  const { nr, order, carrier, awb, lines } = pack
  code(nr)
  code(awb)
  code(carrier)
  strict(!d.shipments.some((x) => x.nr === nr), 'duplicate')
  uniqueTracking(d, carrier, awb)
  const o = get(d.orders, order)
  for (const id of ids(lines, 500)) {
    const item = get(o.lines, id)
    strict(
      item.state === 'ready' && !d.shipments.some((s) => s.order === o.nr && s.lines.includes(id)),
      'locked',
    )
  }
}
export function uniqueTracking(d, carrier, awb) {
  strict(
    !d.shipments.some((x) =>
      [{ carrier: x.carrier, awb: x.awb }, ...x.extra].some(
        (a) =>
          a.carrier.toLowerCase() === carrier.toLowerCase() && a.awb.toUpperCase() === awb.toUpperCase(),
      ),
    ),
    'duplicate',
  )
}
export function savePack(d, pack, source) {
  validatePack(d, pack)
  const order = get(d.orders, pack.order)
  for (const id of pack.lines) get(order.lines, id).state = 'sent'
  d.shipments.unshift({ ...pack, source, extra: [], created: now(), manifest: '', cancelled: false })
  d.awbs = d.awbs.filter((x) => x !== pack.awb)
}
export function importDirect(d, p, rows) {
  strict(Array.isArray(rows) && rows.length > 0 && rows.length <= 2000, 'nFields')
  const groups = new Map(),
    packs = new Map()
  for (const r of rows) {
    strict(
      r.country_code === p.country &&
        r.id_partner === p.partner &&
        r.warehouse_code === p.warehouse &&
        r.store === p.store,
      'nScope',
    )
    const order = code(r.order_nr),
      market = code(r.mp_order_nr),
      created = time(r.order_created_at)
    if (!groups.has(order)) groups.set(order, { nr: order, market, created, lines: [] })
    const o = groups.get(order)
    strict(
      o.market === market &&
        o.created === created &&
        ['ready', 'waiting', 'sent', 'cancelled'].includes(r.status),
      'nFields',
    )
    const id = code(r.mp_item_nr)
    strict(!o.lines.some((l) => l.nr === id), 'duplicate')
    o.lines.push({
      nr: id,
      sku: code(r.partner_sku),
      state: r.status,
      due: r.estimated_shipping_date ? time(r.estimated_shipping_date) : '',
    })
    if (r.status === 'sent') {
      const nr = code(r.shipment_nr),
        carrier = code(r.courier),
        awb = code(r.awb_nr)
      if (!packs.has(nr)) packs.set(nr, { order, nr, carrier, awb, lines: [] })
      const pack = packs.get(nr)
      strict(pack.order === order && carrier === pack.carrier && awb === pack.awb, 'conflict')
      pack.lines.push(id)
    } else strict(!r.shipment_nr && !r.awb_nr && !r.courier, 'nFields')
  }
  for (const o of groups.values()) mergeOrder(d, o)
  for (const pack of packs.values()) {
    const old = d.shipments.find((x) => x.nr === pack.nr)
    if (old) {
      strict(
        old.order === pack.order &&
          old.carrier === pack.carrier &&
          old.awb === pack.awb &&
          old.lines.length === pack.lines.length &&
          old.lines.every((k) => pack.lines.includes(k)),
        'conflict',
      )
      continue
    }
    for (const id of pack.lines) get(get(d.orders, pack.order).lines, id).state = 'ready'
    savePack(d, pack, 'file')
  }
}
export function seed(d) {
  strict(!d.orders.length && !d.stock.length, 'locked')
  const shift = (h) => new Date(Date.now() + h * 3600000).toISOString()
  for (const [i, h] of [3, -1, 14, 32, null].entries()) {
    const nr = 'TEST-100' + i
    d.orders.push({
      nr,
      market: 'MARKET-' + i,
      created: shift(-48),
      lines: Array.from({ length: i ? 1 : 3 }, (_, j) => ({
        nr: 'I' + i + j,
        sku: 'CUP-00' + (j + 1),
        state: 'ready',
        due: h === null ? '' : shift(h),
      })),
    })
  }
  d.stock = [12, 2, 0].map((qty, i) => ({ sku: 'CUP-00' + (i + 1), qty, stamp: now(), observed: now() }))
}
export function success(item) {
  const s = item?.status
  return (
    !!s &&
    (s.status_id === 0 || s.status_code === 'OK') &&
    (s.status_id === undefined || s.status_id === 0) &&
    (s.status_code === undefined || s.status_code === 'OK')
  )
}
export function stockRows(p, skus, response) {
  strict(Array.isArray(response?.items), 'badResponse')
  const rows = new Map()
  for (const r of response.items) {
    strict(
      r?.warehouse_code === p.warehouse && skus.includes(r.partner_sku) && !rows.has(r.partner_sku),
      'nScope',
    )
    rows.set(r.partner_sku, r)
  }
  return skus.map((sku) => rows.get(sku))
}
export function mergeStock(d, p, skus, response) {
  const incoming = stockRows(p, skus, response)
  const result = { ok: 0, failed: 0 }
  for (const [i, sku] of skus.entries()) {
    let prev = d.stock.find((x) => x.sku === sku)
    if (!prev) {
      prev = { sku, qty: null }
      d.stock.push(prev)
    }
    const r = incoming[i]
    try {
      strict(success(r), 'fRejected')
      const stamp = r.stock_updated_at ? time(r.stock_updated_at) : ''
      if (prev.stamp)
        strict(stamp && stamp >= prev.stamp && (stamp !== prev.stamp || prev.qty === r.qty), 'conflict')
      strict(!stamp || Date.parse(stamp) <= Date.now() + 60000, 'conflict')
      if (prev.requested != null && r.qty !== prev.requested) {
        strict(stamp && stamp > (prev.stamp || prev.submitted), 'fReadBack')
      }
      Object.assign(prev, { qty: quantity(r.qty), stamp, observed: now(), error: '' })
      delete prev.requested
      delete prev.submitted
      result.ok++
    } catch (e) {
      prev.error = e.publicCode || 'badResponse'
      result.failed++
    }
  }
  return result
}
export function matchReturn(p, d, barcode, response) {
  strict(Array.isArray(response.items), 'badResponse')
  const list = []
  for (const r of response.items) {
    strict(
      r.merchant_code === p.store &&
        r.mp_code === p.model &&
        r.references?.some((x) => x.barcode === barcode),
      'nScope',
    )
    const orders = d.orders.filter((o) => o.market === r.order_nr || o.nr === r.order_nr)
    if (orders.length !== 1) continue
    const o = orders[0],
      l = o.lines.find((x) => x.nr === r.purchase_item_nr && x.sku === r.partner_sku)
    const pack = l && d.shipments.find((x) => x.order === o.nr && x.lines.includes(l.nr))
    list.push({
      order: o.nr,
      purchase: code(r.purchase_item_nr),
      sku: code(r.partner_sku),
      shipment: pack?.nr || '',
      line: l?.nr || '',
    })
  }
  if (!list.length) fail('fMissing')
  return list
}

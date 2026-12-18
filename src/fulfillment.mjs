// Shared display rules. A missing or date-only deadline cannot prove an exact dispatch SLA.
export const csvColumns = [
  'country_code',
  'id_partner',
  'store',
  'warehouse_code',
  'order_nr',
  'mp_order_nr',
  'order_created_at',
  'mp_item_nr',
  'partner_sku',
  'status',
  'estimated_shipping_date',
  'shipment_nr',
  'courier',
  'awb_nr',
]
export const stockColumns = ['partner_sku', 'qty']
export const openLine = (l) => ['ready', 'waiting'].includes(l.state)
export function deadline(o) {
  const dates = o.lines
    .filter(openLine)
    .map((x) => x.due)
    .filter(Boolean)
    .sort()
  return dates[0] || ''
}
export function orderStatus(o) {
  const remaining = o.lines.filter(openLine)
  if (remaining.length === 0) return o.lines.some((x) => x.state === 'sent') ? 'sent' : 'cancelled'
  return remaining.length < o.lines.length
    ? 'partial'
    : remaining.some((x) => x.state === 'ready')
      ? 'ready'
      : 'waiting'
}
export function urgency(o, time = Date.now()) {
  if (!o.lines.some(openLine)) return 'finished'
  const due = Date.parse(deadline(o))
  if (!Number.isFinite(due)) return 'undated'
  const hours = (due - time) / 3600000
  return hours < 0 ? 'late' : hours < 6 ? 'soon' : hours <= 24 ? 'today' : 'later'
}
export function stockState(r, threshold) {
  if (r.error || !Number.isInteger(r.qty)) return 'unverified'
  return r.qty === 0 ? 'emptyStock' : r.qty <= threshold ? 'low' : 'normal'
}
export const activeReturns = (r) => !['closed', 'void'].includes(r.stage)
export function workSummary(d, now) {
  const upcoming = d.orders.filter((o) => ['late', 'soon'].includes(urgency(o, now))).length
  return [
    d.orders.filter((o) => o.lines.some(openLine)).length,
    upcoming,
    d.stock.filter((x) => stockState(x, d.threshold) !== 'normal').length,
    d.shipments.filter((x) => !x.manifest && !x.cancelled).length,
    d.returns.filter(activeReturns).length,
  ]
}

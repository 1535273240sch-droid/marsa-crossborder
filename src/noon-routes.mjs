// Only the read-only list entries in Seller Lab's own navigation.
// Paths are constants. No URL, search string or navigation target comes from an untrusted page.
import { region } from './noon-observation.mjs'
import { moduleKinds } from './noon-modules.mjs'

const projectPattern = /^PRJ\d{1,15}$/
const paths = (market) => ({
  products: 'noon-catalog.noon.partners/en/catalog',
  orders: 'directship.noon.partners/en/orders',
  inventory: 'fbn.noon.partners/en-' + market + '/inventory',
  shipments: 'directship.noon.partners/en/handovers',
  warehouse: 'directship.noon.partners/en/warehouse',
  returns: 'mp-partners-fbp-returns.noon.partners/en-' + market,
  finance: 'noon-payments.noon.partners/en/statements',
})
function context(store, project) {
  const site = region(store)
  return site && typeof project === 'string' && projectPattern.test(project)
    ? site.country.toLowerCase()
    : null
}
export function moduleURL(kind, store, project) {
  const market = context(store, project)
  if (!market || (!moduleKinds.includes(kind) && kind !== 'warehouse')) return null
  return (
    'https://' +
    paths(market)[kind] +
    '?' +
    (kind === 'inventory' ? 'mp=noon&' : '') +
    'project=' +
    project +
    (kind === 'finance'
      ? '&country_code=' + market.toUpperCase()
      : kind === 'orders'
        ? '&activeTab=all'
        : '')
  )
}
function trusted(raw, project) {
  try {
    const u = new URL(raw)
    if (
      u.protocol !== 'https:' ||
      u.username ||
      u.password ||
      u.port ||
      u.searchParams.getAll('project').length !== 1 ||
      u.searchParams.get('project') !== project
    )
      return null
    return u
  } catch {
    return null
  }
}
// The seller dashboard sometimes reveals the list anchors only on hover. Matching
// links are evidence only. They are never followed. A complete, currency-checked
// dashboard with the same explicit project also works with a collapsed menu.
export function dashboardProof(links, { store, project, metrics }, current) {
  const market = context(store, project)
  if (!market) return false
  let found = false
  for (const raw of links) {
    const u = trusted(raw, project)
    if (!u) {
      try {
        const link = new URL(raw)
        if (
          ['noon-catalog.noon.partners', 'fbp.noon.partners'].includes(link.hostname) &&
          /^\/(?:en|ar)(?:-(?:sa|ae))?\/(?:catalog|directship)\/?$/.test(link.pathname) &&
          link.searchParams.has('project')
        )
          return false
      } catch {}
      continue
    }
    if (u.hostname === 'noon-catalog.noon.partners' && /^\/(?:en|ar)\/catalog\/?$/.test(u.pathname))
      found = true
    if (u.hostname === 'fbp.noon.partners') {
      const ds = /^\/(?:en|ar)-(ae|sa)\/directship\/?$/.exec(u.pathname)
      if (ds && ds[1] !== market) return false
      if (ds) found = true
    }
  }
  if (found) return true
  const here = trusted(current, project)
  return !!(
    here &&
    here.hostname === 'noon-store.noon.partners' &&
    here.pathname
      .toUpperCase()
      .replace(/\/$/, '')
      .endsWith('/' + store + '/HOME') &&
    Number.isFinite(metrics?.sales) &&
    Number.isFinite(metrics?.live) &&
    Number.isFinite(metrics?.pending) &&
    ['adSales', 'impressions', 'units', 'conversion'].some((k) => Number.isFinite(metrics[k]))
  )
}
export function verifiedRoute(raw, kind, store, project) {
  const market = context(store, project)
  const u = trusted(raw, project)
  if (!market || !u || (!moduleKinds.includes(kind) && kind !== 'warehouse') || u.hash) return false
  const route = u.hostname + u.pathname.replace(/\/$/, '').replace(/^\/ar(?=-|\/)/, '/en')
  if (paths(market)[kind] !== route) return false
  // These are NOON's own defaults after client-side navigation. Do not
  // forward them or allow redirect parameters, arbitrary filters or page two.
  const q = u.searchParams
  if (kind === 'finance' && q.get('country_code') !== market.toUpperCase()) return false
  for (const [k, v] of q) {
    if (q.getAll(k).length !== 1) return false
    if (k === 'project') continue
    if (k === 'page' && v === '1' && kind !== 'warehouse') continue
    if (kind === 'products' && k === 'tab' && v === 'noon') continue
    if (kind === 'inventory' && k === 'mp' && v === 'noon') continue
    if ((kind === 'orders' || kind === 'shipments') && k === 'pageSize' && /^(?:10|20|50|100)$/.test(v))
      continue
    if (
      k === 'activeTab' &&
      ((kind === 'orders' && ['pending', 'all'].includes(v)) || (kind === 'shipments' && v === 'give'))
    )
      continue
    if (kind === 'finance') {
      if (k === 'country_code') continue
      if (k === 'perPage' && /^(?:10|20|50|100)$/.test(v)) continue
      if ((k === 'fromDate' || k === 'toDate') && /^\d{4}-\d{2}-\d{2}$/.test(v)) continue
    }
    return false
  }
  return true
}
// Only a single bit is needed from the official warehouse list. Never return a
// facility identifier, name, address or phone number.
export function noWarehouseNotice(text, project) {
  if (
    !projectPattern.test(project) ||
    [...text.matchAll(/\bPRJ\d+\b/gi)].some((m) => m[0].toUpperCase() !== project)
  )
    return false
  const s = text.replace(/\s+/g, ' ')
  if (/access denied|session expired|not authorized|无权访问|没有权限|登录过期/i.test(s)) return false
  return /(?:no (?:available )?warehouses?(?: (?:are |is )?available)?|you (?:have no|don.t have any) warehouses?).{0,65}(?:create|add) (?:a |your )?(?:new |first )?warehouse|(?:暂无可用仓库|没有可用仓库).{0,20}(?:创建|添加)(?:新的?|首个)?仓库|لا توجد مستودعات.{0,60}إنشاء مستودع/i.test(
    s,
  )
}
export function inventoryTotals(body) {
  const s = body.replace(/[\u061c\u200e\u200f\u200b\ufeff]/g, '').replace(/\s+/g, ' ')
  if (!/(?:My Inventory|我的库存)/i.test(s)) return null
  const v = s.match(
    /(?:Total Stock|总库存)\s*([\d,]+)\s*(?:items?|个项目)\s*([\d,]+)\s*(?:个\s*)?SKUs?\s*(?:Saleable Stock|Sellable Stock|可售库存)\s*([\d,]+)\s*(?:items?|个项目)\s*(?:Non[- ](?:saleable|sellable) Stock|非销售库存|不可售库存)\s*([\d,]+)\s*(?:items?|个项目)/i,
  )
  if (!v || !/(?:last updated|最后更新时间)\s*[:：]?\s*(?:[A-Za-z]{3,10} )?\d/i.test(s)) return null
  const numbers = v.slice(1)
  if (!numbers.every((n) => /^(?:\d{1,10}|\d{1,3}(?:,\d{3}){1,3})$/.test(n))) return null
  const [stock, skus, saleable, unsaleable] = numbers.map((n) => Number(n.replaceAll(',', '')))
  if (stock !== saleable + unsaleable || (!stock && skus)) return null
  return { stock, skus, saleable, unsaleable }
}
export function pageScope(kind, store, project, body, selection, result, noBusinessRows = false) {
  const error = (status) => ({ status, rows: [] })
  if (!context(store, project) || !moduleKinds.includes(kind)) return error('scope')
  if (
    /does(?: not|n.t) belong to any seller|access denied|not authori[sz]ed|permission denied|不属于任何卖家|没有权限|无权访问|غير مصرح/i.test(
      body.slice(0, 3200),
    )
  )
    return error('denied')
  if (['login', 'denied', 'loading'].includes(result.status)) return result
  const codes = [...body.matchAll(/\b(?:PRJ\d{1,15}|STR\d{1,15}-N(?:SA|AE))\b/gi)].map((m) =>
    m[0].toUpperCase(),
  )
  if (codes.some((c) => c !== project && c !== store)) return error('scope')
  const country = region(store).country
  const ae =
    /\b(?:AED|UAE)\b|阿联酋迪拉姆|د\.إ|درهم إماراتي/i.test(body) ||
    /\b(?:AE|United Arab Emirates)\b|阿联酋|الإمارات/i.test(selection)
  const sa =
    /\b(?:SAR|KSA)\b|沙特里亚尔|ر\.س|ريال سعودي/i.test(body) ||
    /\b(?:SA|Saudi Arabia)\b|沙特|السعودية/i.test(selection)
  if (country === 'AE' ? sa : ae) return error('scope')
  if (
    ['orders', 'shipments'].includes(kind) &&
    /(?:select|choose)\s+(?:(?:a|your)\s+)?(?:ware\s*house|wh)\b|选择仓库|选择仓|اختر المستودع|🏳/i.test(
      selection + '\n' + body.slice(0, 2200),
    )
  )
    return error('warehouse')
  // Only these verified routes may use the explicit empty page messages.
  // Seller Lab sometimes renders split tables, an illustration and a paragraph
  // inside a single placeholder cell. Numeric card balances alone are never enough.
  if (kind === 'inventory' && ['empty', 'ready', 'limited', 'unknown'].includes(result.status)) {
    const summary = inventoryTotals(body)
    if (summary) {
      if (result.rows.length && !summary.stock && result.rows.some((row) => row.stock > 0))
        return error('scope')
      if (result.rows.length) return { ...result, summary }
      if (
        !summary.stock &&
        !summary.skus &&
        /(?:All Warehouses|所有仓库)\s*0(?!\d)/i.test(body) &&
        (noBusinessRows || result.status === 'empty')
      )
        return { ...error('empty'), summary, total: 0 }
      return { ...error('summary'), summary }
    }
  }
  if (noBusinessRows && result.status === 'unknown' && !result.rows.length) {
    const s = body.replace(/[\u061c\u200e\u200f]/g, '').replace(/\s+/g, ' ')
    if (
      kind === 'inventory' &&
      /my inventory|我的库存|مخزوني/i.test(s) &&
      /total stock|total inventory|总库存|إجمالي المخزون/i.test(s) &&
      /\bno data\b|无数据|暂无数据|لا توجد بيانات/i.test(s) &&
      /(?:^|\D)0\s*(?:items?|units?|个项目|件商品|个|منتج)/i.test(s)
    )
      return error('empty')
    if (
      kind === 'finance' &&
      (ae || sa) &&
      /reference (?:no|number|nr)|参考编号|رقم المرجع/i.test(s) &&
      /net (?:proceeds|earnings|balance)|closing balance|期末净余额|净收益|الرصيد الختامي/i.test(s) &&
      /no (?:matching )?statements?(?: were)? found|(?:couldn.t|could not|cannot|can.t) find any statements?|未找到任何语句|没有符合条件的对账单|لم يتم العثور على كشوف/i.test(
        s,
      )
    )
      return error('empty')
  }
  // Project-only routes can be shared across AE and SA. A nonempty row needs independent market evidence.
  if (
    result.rows.length &&
    !['returns', 'inventory'].includes(kind) &&
    !codes.includes(store) &&
    !ae &&
    !sa
  )
    return error('scope')
  return result
}

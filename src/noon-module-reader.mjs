import { cleanModuleRow, isModuleId, moduleRowStatuses } from './noon-modules.mjs'

// The caller verifies the tab origin, store and country. Only rendered labels and
// specifically identified business columns are read here, never links or form values.
const tables = 'table,[role="grid"],[role="table"]'
const hidden = '[hidden],[aria-hidden="true"],[inert]'
const controls = 'input,textarea,select,[contenteditable="true"]'
const visible = (el) =>
  el.getClientRects().length > 0 &&
  !el.closest(hidden) &&
  (el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? true)
// innerText omits display:none but may still include transparent or inert descendants.
function readable(el) {
  if (
    !visible(el) ||
    el.querySelector(controls + ',' + tables + ',[hidden],[inert],[aria-hidden="true"]:not(svg)')
  )
    return false
  if (el.childElementCount) {
    for (const child of el.querySelectorAll(':not(svg,svg *)')) if (!visible(child)) return false
  }
  return true
}
const text = (el) => el.innerText.replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim()
const digits = (s) =>
  s
    .replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) & 15))
    .replaceAll('٬', ',')
    .replaceAll('٫', '.')
const key = (s) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replaceAll('#', 'number')
    .replace(/[^\p{L}\p{N}]/gu, '')
const dictionary = (aliases) =>
  new Map(
    Object.entries(aliases).flatMap(([name, list]) => list.split('|').map((label) => [key(label), name])),
  )

const headers = dictionary({
  partner: 'partner sku|seller sku|psku|卖家sku|商家sku|合作伙伴sku|رمز البائع',
  sku: 'sku|noon sku|nsku|商品编码|产品编码|رمز المنتج|وحدة حفظ المخزون',
  details: 'product details|item details|产品详情|商品详情|تفاصيل المنتج',
  order: 'order number|order nr|order id|order no|订单编号|订单号|رقم الطلب',
  shipment:
    'shipment number|shipment id|shipment nr|shipment no|awb|awb number|运单号|货件号|发货单号|رقم الشحنة',
  manifest: 'manifest nr|manifest number|manifest no|manifest id|交接单号|清单号|清单编号|رقم البيان',
  return:
    'return number|return no|return nr|return id|return reference|rma|rma number|退货号|退货单号|退货编号|رقم الإرجاع',
  statement:
    'statement number|statement no|statement nr|statement id|transaction id|transaction number|invoice number|invoice id|payment id|对账单号|对账单编号|账单编号|交易编号|发票编号|رقم الكشف|رقم الفاتورة',
  reference: 'reference|reference id|reference number|reference nr|reference no|参考编号|参考号|رقم المرجع',
  live: 'live status|实时状态|上架状态|حالة العرض',
  seller: 'seller status|卖家状态|حالة البائع',
  status:
    'status|order status|shipment status|return status|payment status|statement status|状态|订单状态|运单状态|退货状态|付款状态|الحالة|حالة الطلب|حالة الشحنة',
  qty: 'qty|quantity|units|item quantity|number of items|数量|件数|商品数量|الكمية',
  shipments:
    'shipment count|shipments count|shipments|number of shipments|no of shipments|shipment quantity|shipment qty|发货数量|货件数量|عدد الشحنات',
  stock:
    'stock|active net stock|net stock|available stock|available qty|available quantity|库存|可用库存|活跃净库存|المخزون|المخزون المتاح',
  totalStock: 'total stock|total quantity|总库存|إجمالي المخزون',
  price: 'price|selling price|sale price|价格|售价|السعر',
  amount:
    'amount|total amount|order amount|order total|refund amount|net amount|statement amount|payment amount|payout amount|金额|总金额|订单金额|退款金额|净额|账单金额|对账单金额|المبلغ|المبلغ الإجمالي',
  total: 'total|grand total|总计|合计|الإجمالي',
  currency: 'currency|currency code|币种|货币|العملة',
  date: 'date|order date|return date|statement date|transaction date|payment date|shipment date|received at|received on|日期|下单日期|退货日期|对账单日期|付款日期|收到于|التاريخ|تاريخ الطلب',
  created: 'created at|created on|created date|创建于|创建时间|تاريخ الإنشاء',
  closed: 'closed at|closed on|closed date|关闭于|关闭时间|تاريخ الإغلاق',
})

const statuses = dictionary({
  Live: '已上线|在售|已上架|مباشر',
  'Not Live': '未上线|非实时|已下架|غير مباشر',
  Active: '活跃|已启用|نشط',
  Inactive: '未激活|非活跃|已停用|غير نشط',
  Pending: '待处理|等待中|قيد الانتظار',
  Approved: '已批准|تمت الموافقة',
  Rejected: '已拒绝|مرفوض',
  Processing: '处理中|قيد المعالجة',
  New: '新建|جديد',
  Open: '开放|مفتوح',
  Closed: '已关闭|مغلق',
  Cancelled: 'canceled|已取消|ملغي',
  Confirmed: '已确认|مؤكد',
  Packed: '已打包|تم التغليف',
  'Ready to Ship': '待发货|جاهز للشحن',
  Shipped: '已发货|تم الشحن',
  'In Transit': '运输中|قيد النقل',
  Delivered: '已送达|已交付|تم التسليم',
  Failed: '失败|فشل',
  Completed: '已完成|مكتمل',
  Returned: '已退货|تم الإرجاع',
  Received: '已收到|تم الاستلام',
  Refunded: '已退款|تم رد المبلغ',
  Paid: '已付款|مدفوع',
  Unpaid: '未付款|غير مدفوع',
  Settled: '已结算|تمت التسوية',
  'On Hold': '已暂停|معلق',
  'In Stock': '有库存|متوفر',
  'Out of Stock': '缺货|无库存|غير متوفر',
})
for (const name of moduleRowStatuses) statuses.set(key(name), name)

const headings = {
  products:
    /^(?:products?|(?:partner |my |noon )?catalog(?:ue)?|product list|商品列表|产品列表|商品目录|产品目录|我的目录|目录|产品|المنتجات|الكتالوج)$/i,
  orders:
    /^(?:(?:all |manage |direct ?ship |pending )?orders|order list|订单|直销订单|所有订单|订单管理|订单列表|الطلبات)$/i,
  inventory:
    /^(?:(?:fbn |my )?(?:inventory|stock)(?: overview| management| details)?|我的库存|库存|库存管理|库存概览|المخزون)$/i,
  shipments:
    /^(?:(?:all |direct ?ship )?(?:shipments|manifests|handover(?: history)?)|shipment list|运单|货件|交接|交接历史|交接单|发货清单|الشحنات)$/i,
  returns:
    /^(?:(?:customer |all |manage (?:fulfilled by partner|fbp) )?returns|客户退货|顾客退货|退货|管理(?:由)?合作伙伴(?:履行的|履约|配送的|完成的)?退货|مرتجعات العملاء|المرتجعات)[.。]?$/i,
  finance:
    /^(?:finance|payments|(?:account |payment |financial )?statements|transactions|invoices|财务|对账单|付款|账单|声明|语句|المدفوعات|كشوف الحساب)$/i,
}
const emptyLabels = {
  products: /^(?:no products?|no skus?|暂无商品|暂无产品|لا توجد منتجات)$/i,
  orders: /^(?:no orders(?: available)?(?: to view)?|暂无订单(?:可供查看)?|没有订单|لا توجد طلبات)$/i,
  inventory: /^(?:no inventory records|暂无库存记录|没有库存记录)$/i,
  shipments:
    /^(?:no shipments|no manifests|no handovers?(?: available to view)?|暂无交接服务|暂无货件|暂无运单|لا توجد شحنات)$/i,
  returns: /^(?:no (?:customer )?returns|暂无退货|无退货记录|لا توجد مرتجعات)$/i,
  finance:
    /^(?:no statements|no payments|no transactions|we couldn.t find any statements matching your selected filters|暂无对账单|暂无账单|暂无交易记录|未找到任何语句|我们找不到任何符合您选择的筛选条件的语句|لا توجد مدفوعات)$/i,
}
function emptyLabel(kind, line) {
  const label = line.replace(/[.!。]+$/, '').replace(/ (found|available)$/i, '')
  return (
    emptyLabels[kind].test(label) ||
    /^(?:no (?:data|results|records|items)(?: to display)?|暂无数据|无数据|没有结果|暂无记录|未找到结果|لا توجد بيانات|لا توجد نتائج)$/i.test(
      label,
    )
  )
}

// Only accept a complete numeric token. Empty strings, dashes and ranges stay missing.
function count(s) {
  const n = digits(s)
  if (/^(?:\d{1,8}|\d{1,3}(?:,\d{3}){1,2})$/.test(n)) return Number(n.replaceAll(',', ''))
}
function currency(s) {
  if (/^(?:AED|(?:阿联酋)?迪拉姆|د\.إ)$/i.test(s)) return 'AED'
  if (/^(?:SAR|(?:沙特)?里亚尔|ر\.س)$/i.test(s)) return 'SAR'
}
function money(text) {
  if (text.length > 64 || /\d\s+\d/.test(digits(text))) return
  const token = digits(text)
    .replace(/\s+/g, '')
    .replace(/^\((.+)\)$/, '-$1')
  const parts =
    /^(-)?(AED|SAR|(?:阿联酋)?迪拉姆|(?:沙特)?里亚尔|د\.إ|ر\.س)?(-)?(\d{1,8}|\d{1,3}(?:,\d{3}){1,2})(\.\d{1,4})?(AED|SAR|(?:阿联酋)?迪拉姆|(?:沙特)?里亚尔|د\.إ|ر\.س)?$/i.exec(
      token,
    )
  if (!parts || (parts[1] && parts[3]) || (parts[2] && parts[6])) return
  const number = Number(parts[4].replaceAll(',', '') + (parts[5] || ''))
  return { value: parts[1] || parts[3] ? -number : number, unit: currency(parts[2] || parts[6]) }
}
function date(s) {
  const token = digits(s)
    .replace(/年|月/g, '-')
    .replace('日', '')
    .replace(/[T ,]+\d{1,2}:\d\d(?::\d\d)?(?:\s*[ap]m|Z)?$/i, '')
  const match = /^(20\d{2})[-/](\d{1,2})[-/](\d{1,2})$/.exec(token)
  if (match) return [match[1], match[2].padStart(2, '0'), match[3].padStart(2, '0')].join('-')
  const named = /^(?:(\d{1,2}) ([a-z]{3})|([a-z]{3}) (\d{1,2})),? (20\d{2})$/i.exec(token)
  if (named) {
    const month =
      'jan feb mar apr may jun jul aug sep oct nov dec'
        .split(' ')
        .indexOf((named[2] || named[3]).toLowerCase()) + 1
    if (month)
      return [named[5], String(month).padStart(2, '0'), (named[1] || named[4]).padStart(2, '0')].join('-')
  }
}

const businessId = (s) => isModuleId(s) && !/^(?:n\/?a|null|undefined|none)$/i.test(s)
// A product title is never a SKU. Combined detail cells require a separate, labeled value.
function detailSku(value) {
  const lines = value.split(/\r?\n/).map((s) => s.trim())
  const ids = { partner: new Set(), sku: new Set() }
  for (const [i, line] of lines.entries()) {
    const [label, code] = line.split(/[:：](.*)/, 2)
    const field = headers.get(key(label))
    if (field !== 'sku' && field !== 'partner') continue
    const id = code?.trim() || lines[i + 1]
    if (id && businessId(id)) ids[field].add(id)
  }
  const chosen = ids.partner.size ? ids.partner : ids.sku
  if (chosen.size === 1) return [...chosen][0]
}
function column(el) {
  // Sort buttons contain decorative hidden spans even on visible column labels.
  if (!visible(el) || el.querySelector(controls)) return {}
  const label = text(el)
  const unit = label.match(/\b(?:AED|SAR)\b|(?:阿联酋)?迪拉姆|(?:沙特)?里亚尔/i)
  return { field: headers.get(key(unit ? label.replace(unit[0], '') : label)), unit: currency(unit?.[0]) }
}
function matches(kind, fields, heading) {
  const has = (...names) => names.some((name) => fields.includes(name))
  const sku = has('partner', 'sku', 'details')
  switch (kind) {
    case 'products':
      return (
        sku &&
        !has('order', 'manifest', 'return', 'statement', 'totalStock') &&
        (heading || has('price', 'live', 'seller'))
      )
    case 'inventory':
      return (
        sku &&
        has('totalStock') &&
        !has('price', 'live', 'seller', 'order', 'manifest', 'return', 'statement')
      )
    case 'orders':
      return (
        has('order') &&
        (heading || has('status', 'qty', 'date', 'amount')) &&
        !has('return', 'statement', 'manifest')
      )
    case 'shipments':
      return (
        has('manifest') &&
        (heading || has('status', 'qty', 'shipments', 'date', 'created', 'closed')) &&
        !has('return')
      )
    case 'returns':
      return has('return') || (heading && has('order', 'reference') && !has('statement', 'manifest'))
    case 'finance':
      return has('amount', 'total') && (has('statement') || (heading && has('date', 'reference')))
  }
}

const ambiguous = Symbol('scope')
function extract(kind, columns, cells) {
  const row = {}
  const put = (field, value) => {
    if (value !== undefined) row[field] = value
  }
  const read = (...fields) => {
    for (const field of fields) {
      const i = columns.findIndex((c) => c.field === field)
      const cell = cells[i]
      if (cell && readable(cell)) return text(cell)
    }
    return ''
  }
  const code = (...fields) => {
    const value = read(...fields)
    if (businessId(value)) return value
  }
  if (['products', 'inventory', 'orders', 'returns'].includes(kind))
    put('sku', code('partner', 'sku') || detailSku(read('details', 'sku')))
  if (['orders', 'shipments', 'returns', 'finance'].includes(kind)) {
    put('order', code('order'))
    put('date', date(kind === 'shipments' ? read('created', 'date', 'closed') : read('date', 'created')))
    if (kind !== 'finance') put('shipment', kind === 'shipments' ? code('manifest') : code('shipment'))
    if (kind === 'returns') put('reference', code('return', 'reference'))
    if (kind === 'finance') put('reference', code('statement', 'reference'))
  }
  if (kind === 'products' || kind === 'inventory')
    put('stock', count(kind === 'inventory' ? read('totalStock') : read('stock')))
  else if (kind !== 'finance')
    put('qty', count(kind === 'shipments' ? read('shipments', 'qty') : read('qty')))
  for (const field of kind === 'products' ? ['live', 'status', 'seller'] : ['status']) {
    const label = key(read(field))
    let status = statuses.get(label)
    if (field === 'live' && /^(?:yes|是|نعم)$/.test(label)) status = 'Live'
    if (field === 'live' && /^(?:no|否|لا)$/.test(label)) status = 'Not Live'
    if (status) {
      row.status = status
      break
    }
  }
  if (['products', 'orders', 'returns', 'finance'].includes(kind)) {
    const field = kind === 'products' ? 'price' : 'amount'
    const source = kind === 'finance' && columns.some((c) => c.field === 'total') ? 'total' : field
    const amount = money(read(source))
    if (amount && !(field === 'price' && amount.value < 0)) {
      const unit = read('currency')
      if (unit && !currency(unit)) return ambiguous
      const units = new Set(
        [currency(unit), amount.unit, columns.find((c) => c.field === source)?.unit].filter(Boolean),
      )
      if (units.size > 1) return ambiguous
      if (units.size || kind !== 'finance') {
        row[field] = amount.value
        put('currency', [...units][0])
      }
    }
  }
  return cleanModuleRow(kind, row)
}

function pagination(line) {
  const summary =
    /^(?:共\s*([\d,]+)\s*条(?:记录)?|total (?:records|results|entries):?\s*([\d,]+))[.。]?$/i.exec(line)
  if (summary) return count(summary[1] || summary[2])
  const m =
    /^(?:(?:showing|displaying|显示)\s*)?([\d,]+)\s*(?:[-–—至到]|to)\s*([\d,]+)\s*(?:条(?:记录)?|个)?[,，]?\s*(?:of|共|من)\s*([\d,]+)(?:\s*(?:results|records|entries|items|条(?:记录)?|个))?[.。]?$/i.exec(
      line,
    )
  if (!m) return
  const [start, end, total] = m.slice(1).map(count)
  // Customer Returns uses a one-based first row even when there are no results.
  if (start === 1 && end === 0 && total === 0) return 0
  if ((start > 0 || total === 0) && start <= end && end <= total) return total
}
function pageLabels() {
  const labels = new Set()
  const selectors =
    'h1,h2,h3,h4,h5,h6,[role="heading"],[role="alert"],[role="status"],main,section,p,span,div,body'
  for (const el of document.querySelectorAll(selectors)) {
    if (
      el.closest(tables + ',nav,aside,[role="navigation"],[role="menu"],form') ||
      el.querySelector(tables + ',section,div,p,nav,aside,form,' + controls + ',' + hidden) ||
      !visible(el)
    )
      continue
    for (const line of text(el).split(/[\n\t]+/)) {
      if (line && line.length <= 250) labels.add(digits(line.trim().replace(/\s+/g, ' ')))
    }
  }
  return [...labels]
}
const merged = (el) =>
  el.colSpan > 1 ||
  el.rowSpan > 1 ||
  el.matches?.('[aria-colspan]:not([aria-colspan="1"]),[aria-rowspan]:not([aria-rowspan="1"])')
const state = (status) => ({ status, rows: [] })
export function readModule(kind) {
  if (typeof kind !== 'string' || !Object.hasOwn(headings, kind)) return state('unknown')
  const shown = (selector) => [...document.querySelectorAll(selector)].some(visible)
  if (shown('input[type=password],input[autocomplete=one-time-code]')) return state('login')
  if (shown('[aria-busy="true"]') || document.readyState === 'loading') return state('loading')
  const labels = pageLabels()
  const has = (pattern) => labels.some((s) => pattern.test(s))
  if (
    has(
      /^(?:sign in|log in|login|session expired|please (?:sign|log) in(?: again)?|登录|请登录|登录已过期|تسجيل الدخول)[.!。]?$/i,
    )
  )
    return state('login')
  if (
    has(
      /access denied|not authori[sz]ed|permission denied|do(?:es)?(?: not|n.t) have (?:access|permission)|does(?: not|n.t) belong to any seller|不属于任何卖家|没有权限|无权访问|غير مصرح/i,
    )
  )
    return state('denied')
  if (has(/^(?:loading|please wait|正在加载|加载中|جار[يٍ] التحميل)[.…。]*$/i)) return state('loading')
  if (
    has(
      /no (?:active )?warehouses?|warehouse (?:is )?not (?:configured|set up)|set up your (?:first )?warehouse|未找到仓库|暂无仓库|请先创建仓库|لا توجد مستودعات/i,
    )
  )
    return state('unavailable')
  if (
    has(
      /^(?:select|choose) (?:your |a )?(?:store|operating country|project)$|^请选择店铺$|^选择您的运营国家$/i,
    )
  )
    return state('scope')
  const heading = has(headings[kind])
  let matched = false,
    invalid = false,
    empty = labels.some((s) => emptyLabel(kind, s))
  const rows = []
  const grids = [...document.querySelectorAll(tables)].filter(
    (table) => visible(table) && !table.parentElement?.closest(tables),
  )
  for (const table of grids) {
    let head = [...table.querySelectorAll('thead th,thead td,[role="columnheader"]')].filter(
      (el) => el.closest(tables) === table,
    )
    // Browsers put a plain <tr><th>… header in the implicit tbody.
    const first = !head.length && table.querySelector('tr')
    if (first && first.querySelector('th')) head = [...first.querySelectorAll('th,td')]
    if (!head.length || head.length > 100) continue
    const columns = head.map(column)
    const fields = columns.map((c) => c.field).filter(Boolean)
    if (!matches(kind, fields, heading)) continue
    if (matched || head.some(merged) || new Set(fields).size !== fields.length) return state('scope')
    matched = true
    for (const line of table.querySelectorAll('tbody tr,[role="row"]')) {
      if (
        line === first ||
        line.closest(tables) !== table ||
        line.closest('thead,tfoot') ||
        !visible(line) ||
        line.querySelector('[role="columnheader"]')
      )
        continue
      const cells = [...line.querySelectorAll('td,th,[role="gridcell"],[role="cell"],[role="rowheader"]')]
      if (
        cells.length === 1 &&
        visible(cells[0]) &&
        !cells[0].querySelector(controls) &&
        emptyLabel(kind, text(cells[0]))
      ) {
        empty = true
        continue
      }
      if (cells.length !== columns.length || cells.some(merged)) {
        invalid = true
        continue
      }
      const row = extract(kind, columns, cells)
      if (row === ambiguous) return state('scope')
      if (row) rows.push(row)
      else invalid = true
      if (rows.length >= 100) break
    }
  }
  // Seller Lab can split a sticky header and its body into separate tables.
  // Only use an explicit empty placeholder when no visible business row exists.
  if (heading && !rows.length && grids.length && typeof document.body?.innerText === 'string') {
    const bodies = [...document.querySelectorAll('table tbody')].filter(visible)
    const rendered = bodies.map((el) => text(el).replace(/\s+/g, ' ').trim()).filter(Boolean)
    if (
      rendered.length === 1 &&
      emptyLabel(kind, rendered[0]) &&
      bodies.every((el) => !el.querySelector(controls)) &&
      !labels.some((line) => pagination(line) > 0)
    )
      return state('empty')
  }
  if (!matched && (!heading || grids.length)) return state('unknown')
  // A page-wide pager cannot safely be attributed to one of several tables.
  const totals = new Set(labels.map(pagination).filter((n) => n !== undefined))
  const total = grids.length <= 1 && totals.size === 1 ? [...totals][0] : undefined
  if (rows.length)
    return {
      status: invalid || rows.length === 100 || total > rows.length ? 'limited' : 'ready',
      rows,
      ...(total >= rows.length ? { total } : {}),
    }
  if (!invalid && grids.length <= 1 && (total === 0 || (empty && !totals.size)))
    return { status: 'empty', rows, ...(total === 0 ? { total } : {}) }
  return state('unknown')
}

// Kept self-contained for chrome.scripting.executeScript. No account IDs, page URLs or customer rows are returned.
export function readNoonPage() {
  const host = location.hostname
  if (
    location.protocol !== 'https:' ||
    location.port ||
    !/^[a-z0-9-]+\.noon\.partners$/.test(host) ||
    host === 'login.noon.partners'
  )
    return null
  const route = location.pathname
  const pages = {
    'noon-catalog': /\/(imports|exports)/.test(route)
      ? 'nFiles'
      : /\/catalog\/(add-product|create)/.test(route)
        ? 'nNew'
        : 'nCatalog',
    directship: 'nOrder',
    fbp: 'nOrder',
    fbn: 'nInventory',
    'noon-store': 'nPanel',
    'noon-payments': 'nPanel',
    'mp-partners-fbp-returns': 'nPanel',
    vantage: 'nPanel',
    admanager: 'nPanel',
    welcome: 'nPanel',
  }
  const page = pages[host.split('.')[0]]
  if (!page) return { page: 'nPanel', unknown: true }
  const country =
    route.match(/-N(AE|SA)(?:\/|$)/i)?.[1]?.toUpperCase() ||
    route.match(/^\/(?:en|ar|zh)-(ae|sa)\//i)?.[1]?.toUpperCase()
  const scope = { page, ...(country ? { country } : {}) }
  const visible = (el) =>
    el.getClientRects().length &&
    !el.closest('[hidden],[aria-hidden="true"],[inert]') &&
    (el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? true)
  if ([...document.querySelectorAll('[aria-busy="true"]')].some(visible)) return { ...scope, busy: true }
  const body = (document.body?.innerText || '').slice(0, 65000)
  if (
    /access denied|not authorized|does not belong to any seller|doesn.t belong to any seller|不属于任何卖家|没有权限|无权访问/i.test(
      body.slice(0, 2200),
    )
  )
    return { ...scope, denied: true }
  if (host === 'welcome.noon.partners') {
    const markets = ['AE', 'SA'].filter((k) =>
      [...document.querySelectorAll('a[href]')].some(
        (a) =>
          visible(a) &&
          a.origin === 'https://noon-store.noon.partners' &&
          a.pathname.toUpperCase().endsWith('-N' + k + '/HOME'),
      ),
    )
    return markets.length ? { ...scope, view: 'welcome', markets } : { ...scope, unknown: true }
  }
  const text = body
    .replace(/[\u200e\u200f\u061c]/g, '')
    .split(/[\n\t]+/)
    .map((x) => x.trim())
    .filter(Boolean)
  if (host === 'noon-store.noon.partners' && /\/home\/?$/.test(route)) {
    const metrics = {}
    const num = (v) =>
      v
        .replace(/[٠-٩۰-۹]/g, (c) => String(c.charCodeAt(0) & 15))
        .replace(/٫/g, '.')
        .replace(/٬/g, ',')
    const fields = [
      ['sales', /^(销售|销售额|sales|المبيعات)$/i, 'money'],
      ['adSales', /^(广告销售|广告销售额|ad[s]? sales|advertising sales|مبيعات الإعلانات)$/i, 'money'],
      ['live', /^(实时库存单位|在售商品|实时 SKU|live skus?|live sku count|المنتجات النشطة)$/i],
      ['impressions', /^(产品印象|产品曝光量|商品曝光|product impressions|مرات ظهور المنتج)$/i],
      ['conversion', /^(转化率|conversion rate|معدل التحويل)$/i, 'rate'],
      ['units', /^(销量|已售件数|units sold|units|الوحدات المباعة)$/i],
      ['pending', /^(待处理订单|pending orders|الطلبات المعلقة)$/i],
    ]
    for (const [key, pattern, type] of fields) {
      const i = text.findIndex((x) => pattern.test(x))
      if (i < 0) continue
      const token = num(text[i + 1] || '')
      const value = token.match(
        /^(?:(AED|SAR)\s*)?(\d{1,3}(?:,\d{3})+|\d{1,12})(?:\.(\d{1,4}))?\s*(AED|SAR|迪拉姆|里亚尔|%|٪)?$/i,
      )
      if (!value) continue
      const amount = Number(value[2].replaceAll(',', '') + (value[3] ? '.' + value[3] : ''))
      const unit = (value[1] || value[4] || '').toUpperCase()
      if (!Number.isFinite(amount) || amount > 1e12) continue
      if (type === 'money') {
        if (!country || !(country === 'AE' ? ['AED', '迪拉姆'] : ['SAR', '里亚尔']).includes(unit)) continue
      } else if (type === 'rate') {
        if (!['%', '٪'].includes(unit) || amount > 100) continue
      } else if (unit || value[3]) continue
      metrics[key] = amount
    }
    return Object.keys(metrics).length
      ? { ...scope, view: 'dashboard', metrics }
      : { ...scope, unknown: true }
  }
  if (host === 'noon-store.noon.partners' && /\/guide\/?$/.test(route)) {
    const checks = {}
    for (const [id, re] of [
      ['entity', /提交您的法人实体|submit your legal entity/i],
      ['product', /添加产品|add products/i],
      ['fulfillment', /建立履行方式|set up fulfillment/i],
    ]) {
      const i = text.findIndex((x) => re.test(x))
      if (i < 0) continue
      const status = text.slice(i, i + 3).join(' ')
      if (/已完成|completed/i.test(status)) checks[id] = 'complete'
      else if (/必填|required|mandatory/i.test(status)) checks[id] = 'required'
    }
    return Object.keys(checks).length ? { ...scope, view: 'guide', checks } : { ...scope, unknown: true }
  }
  if (host === 'mp-partners-fbp-returns.noon.partners' && /Customer Returns|顾客退货/i.test(body)) {
    const total = body.match(
      /Showing\s+[\d,]+\s*[-–]\s*[\d,]+\s+of\s+([\d,]+)|显示\s*[\d,]+\s*[-到至]\s*[\d,]+.*?共\s*([\d,]+)/i,
    )
    if (total && /^\d{1,9}$/.test((total[1] || total[2]).replaceAll(',', '')))
      return {
        ...scope,
        view: 'returns',
        metrics: { returns: Number((total[1] || total[2]).replaceAll(',', '')) },
      }
  }
  if (host === 'admanager.noon.partners' && /启动您的第一个营销活动|launch your first campaign/i.test(body))
    return { ...scope, view: 'adsSetup' }
  if (
    host === 'vantage.noon.partners' &&
    /选择您的运营国家|select your operating country|choose your operating country/i.test(body)
  )
    return { ...scope, view: 'chooseMarket' }
  if (
    host === 'noon-payments.noon.partners' ||
    page === 'nFiles' ||
    (host === 'directship.noon.partners' && /\/(warehouse|reports)/.test(route))
  ) {
    const view =
      host === 'noon-payments.noon.partners'
        ? 'finance'
        : route.includes('/warehouse')
          ? 'warehouses'
          : 'reports'
    const empty =
      /^无数据$|暂无数据|没有结果|no data(?: available)?$|no results found|no records found|暂无对账单|未找到仓库|no warehouses found/im.test(
        body,
      )
    return { ...scope, view, ...(empty ? { empty: true } : {}) }
  }
  const map = {
    nCatalog: [
      /产品详情|商品详情|product details/i,
      /价格|^price$/i,
      /实时状态|live status/i,
      /卖家状态|seller status/i,
    ],
    nOrder: [
      /订单号|order number|shipment number|运单号|manifest nr/i,
      /状态|status|关闭时间|closed at|数量|quantity/i,
    ],
    nInventory: [/^sku$/i, /仓库|warehouse/i, /条形码|条码|barcode/i],
  }
  if (!map[page]) return { ...scope, unknown: true }
  for (const table of document.querySelectorAll('table,[role="grid"]')) {
    if (!visible(table)) continue
    const cols = [...table.querySelectorAll('thead th,[role="columnheader"]')].map((el) =>
      el.innerText.trim(),
    )
    if (!map[page].every((re) => cols.some((k) => re.test(k)))) continue
    const lines = [...table.querySelectorAll('tbody tr,[role="row"]')].filter(
      (r) => visible(r) && r.querySelectorAll('td,[role="gridcell"]').length >= 2,
    )
    const known =
      /^(?:live status|seller status|price|product details|active net stock|sku|warehouse|barcode|order number|quantity|status|shipment number|manifest nr|closed at|实时状态|卖家状态|产品详情|商品详情|活跃净库存|价格|预估费用|订单号|状态|数量|收到于|最后更新于|预计发货时间|仓库|条形码|运单号|关闭时间)$/i
    const result = { ...scope, count: lines.length, cols: cols.filter((x) => known.test(x)).slice(0, 12) }
    if (
      !lines.length &&
      !/暂无订单|无数据|共\s*0\s*条记录|no data|no orders|no records|no results|showing\s+0.+of\s+0/i.test(
        body,
      )
    )
      return { ...scope, unknown: true }
    if (page === 'nCatalog') {
      const live = cols.findIndex((k) => /实时状态|live status/i.test(k))
      const inactive = cols.findIndex((k) => /卖家状态|seller status/i.test(k))
      const ix = cols.findIndex((k) => /活跃净库存|active net stock/i.test(k))
      result.needsAttention = lines.filter((r) => {
        const c = [...r.querySelectorAll('td,[role="gridcell"]')].map((k) => k.innerText.trim())
        return (
          /not live|未上线|非实时|^否$/i.test(c[live]) ||
          /inactive|已停用/i.test(c[inactive]) ||
          c[ix] === '0'
        )
      }).length
    }
    return result
  }
  return { page, unknown: true }
}

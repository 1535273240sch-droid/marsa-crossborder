// Runs in the isolated world of the active tab via chrome.scripting.executeScript.
// Keep the function self-contained. Do not inspect page state, input values or links.
export function extractInsightPage() {
  const refused = { error: 'insightPage' }
  const hosts = ['admanager.noon.partners', 'vantage.noon.partners', 'noon-store.noon.partners']
  if (location.protocol !== 'https:' || location.port || !hosts.includes(location.hostname)) return refused
  const visible = (el) =>
    el.getClientRects().length > 0 &&
    !el.closest('[hidden],[inert],[aria-hidden="true"],[aria-busy="true"]') &&
    (el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ??
      getComputedStyle(el).visibility === 'visible')
  const text = (el) => el.innerText.replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim()
  const clean = (v) =>
    v
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[أإآ]/g, 'ا')
      .replace(/[^\p{L}\p{N}]/gu, '')
  // Restrict matching to the actual query, never target keyword or campaign name.
  const aliases = {
    Query:
      'query|queries|customer query|customer queries|customer query term|customer search term|search query|search queries|search term|search terms|查询|查询词|搜索词|搜索字词|搜索查询|客户查询词|استعلام|استعلام البحث|عبارة البحث|مصطلح البحث|استعلام العميل',
    Views: 'views|impressions|曝光|曝光量|展示次数|浏览量|المشاهدات|مشاهدات|مرات الظهور',
    Clicks: 'clicks|点击|点击量|点击次数|النقرات|نقرات',
    Orders: 'orders|订单|订单数|订单量|الطلبات',
    Spend: 'spend|spends|ad spend|花费|广告花费|الإنفاق',
    Revenue: 'revenue|sales|销售额|收入|营收|الإيرادات|المبيعات',
    'Search Volume':
      'search query volume|search volume|query volume|搜索量|搜索次数|حجم البحث|حجم عمليات البحث|حجم استعلام البحث',
    'Previous Volume':
      'previous volume|previous search volume|previous search query volume|上期搜索量|前期搜索量|حجم البحث السابق',
    Rank: 'rank|search rank|search query rank|search frequency rank|排名|搜索排名|الترتيب|ترتيب البحث',
    Spiking: 'spiking|is spiking|rising|飙升|是否飙升|صاعد',
    Category: 'category|product category|类目|品类|الفئة',
    SKU: 'sku|advertised sku|noon sku|商品编码|رمز المنتج',
    Country: 'country|country code|国家|站点|البلد|الدولة',
    Currency: 'currency|currency code|币种|货币|العملة',
  }
  const names = new Map(
    Object.entries(aliases).flatMap(([name, list]) => list.split('|').map((x) => [clean(x), name])),
  )
  const selector = 'table,[role="grid"]'
  const merged = (el) =>
    el.colSpan > 1 ||
    el.rowSpan > 1 ||
    Number(el.getAttribute('aria-colspan')) > 1 ||
    Number(el.getAttribute('aria-rowspan')) > 1
  let result
  for (const table of document.querySelectorAll(selector)) {
    if (!visible(table) || table.parentElement?.closest(selector)) continue
    const lines = [...table.querySelectorAll('tr,[role="row"]')].filter(
      (el) => el.closest(selector) === table && visible(el),
    )
    const headers = lines.filter((row) => row.querySelector('th,[role="columnheader"]'))
    if (!headers.length) continue
    const head = [...headers[0].querySelectorAll('th,td,[role="columnheader"]')]
    if (head.length > 100) continue
    const labels = head.map((el) => (visible(el) ? clean(text(el)) : ''))
    const cols = labels
      .map((label, i) => {
        const money = label.match(/^(revenue|sales|spend|spends)(sar|aed)$/)
        const name = money ? names.get(money[1]) + ' (' + money[2].toUpperCase() + ')' : names.get(label)
        return { name, i, field: name?.split(' (')[0] }
      })
      .filter((c) => c.name)
    const fields = cols.map((c) => c.field)
    if (!fields.includes('Query')) continue
    if (
      labels.some((label) =>
        /customer(id|name|email|phone)|order(id|number|nr)|email|address|phone|mobile|buyer|recipient|客户姓名|收货|手机号|订单号|邮箱|地址|العنوان|الهاتف|رقمالطلب|البريدالالكتروني/.test(
          label,
        ),
      )
    )
      return refused
    const ad = fields.some((x) => ['Views', 'Clicks', 'Orders', 'Spend', 'Revenue'].includes(x))
    const search = fields.some((x) => ['Search Volume', 'Rank', 'Spiking'].includes(x))
    if (!ad && !search) continue
    if (
      ad === search ||
      result ||
      new Set(fields).size !== fields.length ||
      headers.length !== 1 ||
      head.some(merged) ||
      (ad && location.hostname === 'vantage.noon.partners') ||
      (search && location.hostname === 'admanager.noon.partners')
    )
      return refused
    const matrix = [cols.map((c) => c.name)]
    for (const line of lines) {
      if (line === headers[0] || line.closest('tfoot')) continue
      const cells = [...line.querySelectorAll('td,[role="gridcell"],[role="cell"],[role="rowheader"]')]
      if (cells.length !== head.length || cells.some(merged)) return refused
      const values = []
      for (const { i, field } of cols) {
        const cell = cells[i]
        if (
          !visible(cell) ||
          cell.querySelector(
            'input,textarea,select,[contenteditable="true"],table,[role="grid"],[aria-hidden="true"]:not(svg)',
          )
        )
          return refused
        const value = text(cell)
        if (
          value.length > 200 ||
          (field === 'Query' && !value) ||
          /[\r\n]|^[=+@]|@.*\./.test(value) ||
          ([
            'Views',
            'Clicks',
            'Orders',
            'Spend',
            'Revenue',
            'Search Volume',
            'Previous Volume',
            'Rank',
          ].includes(field) &&
            !/^(?:(?:SAR|AED)?[\s\d٠-٩۰-۹٫٬.,#<+–—-]*(?:SAR|AED|K|M|千|万|ألف|مليون)?\+?|N\/?A)$/i.test(
              value,
            )) ||
          (['Query', 'Category'].includes(field) && /(?:[\d٠-٩۰-۹][\s-]*){10}/.test(value))
        )
          return refused
        values.push(value)
      }
      matrix.push(values)
      if (matrix.length > 5001) return refused
    }
    if (matrix.length === 1) return refused
    result = { matrix, source: ad ? 'noon_ads' : 'noon_search' }
  }
  return result || refused
}

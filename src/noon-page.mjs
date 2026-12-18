// Kept self-contained for chrome.scripting.executeScript. No account IDs, page URLs or customer rows are returned.
export function readNoonPage() {
  const host = location.hostname
  if (!host.endsWith('.noon.partners') || host === 'login.noon.partners') return null
  const route = location.pathname
  const pages = {
    'noon-catalog': /\/imports/.test(route)
      ? 'nFiles'
      : /\/catalog\/(add-product|create)/.test(route)
        ? 'nNew'
        : 'nCatalog',
    directship: 'nOrder',
    fbp: 'nOrder',
    fbn: 'nInventory',
    'noon-store': 'nPanel',
    welcome: 'nPanel',
  }
  const page = pages[host.split('.')[0]]
  if (!page) return { page: 'nPanel', unknown: true }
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
  if (!map[page]) return { page }
  if (document.querySelector('[aria-busy="true"]')) return { page, busy: true }
  if (/access denied|not authorized|没有权限|无权访问/i.test(document.body.innerText.slice(0, 1800)))
    return { page, denied: true }
  for (const table of document.querySelectorAll('table,[role="grid"]')) {
    if (!table.getClientRects().length) continue
    const cols = [...table.querySelectorAll('thead th,[role="columnheader"]')].map((el) =>
      el.innerText.trim(),
    )
    if (!map[page].every((re) => cols.some((k) => re.test(k)))) continue
    const lines = [...table.querySelectorAll('tbody tr,[role="row"]')].filter(
      (r) => r.getClientRects().length && r.querySelectorAll('td,[role="gridcell"]').length >= 2,
    )
    const result = { page, count: lines.length, cols: cols.filter((x) => x && x.length < 42).slice(0, 12) }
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

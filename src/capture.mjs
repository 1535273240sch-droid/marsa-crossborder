// This function is serialized by chrome.scripting. Keep it independent of the extension runtime.
export function readPage() {
  const result = [],
    host = location.hostname.toLowerCase()
  const source = host === '1688.com' || host.endsWith('.1688.com') ? '1688' : host.replace(/^www\./, '')
  const text = (selector) => document.querySelector(selector)?.textContent?.trim() || ''
  const attr = (selector, key = 'content') => document.querySelector(selector)?.getAttribute(key) || ''
  const meta = (k) => attr('meta[property="' + k + '"],meta[name="' + k + '"],meta[itemprop="' + k + '"]')
  const imageOf = (img) => (typeof img === 'string' ? img : img?.url || img?.contentUrl)
  function link(value) {
    if (!value) return ''
    try {
      return new URL(value, location.href).href
    } catch {
      return ''
    }
  }
  function amount(raw) {
    const s = String(raw || '')
      .trim()
      .replace(/[\s٬]/g, '')
      .replace(/٫/g, '.')
      .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632))
    const number = s.match(/[\d,.]+/)?.[0] || ''
    if (/^\d+,\d{1,2}$/.test(number)) return number.replace(',', '.')
    if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(number)) return number.replaceAll(',', '')
    return /^\d+(\.\d+)?$/.test(number) ? number : ''
  }
  function candidate(p) {
    const offer = (Array.isArray(p.offers) ? p.offers[0] : p.offers) || {}
    const url = link(p.url || offer.url || location.href)
    const id = String(
      p.sku ||
        p.productID ||
        p.mpn ||
        url.match(/\/(?:offer|dp|product|item)\/([\w-]+)/i)?.[1] ||
        new URL(location.href).searchParams.get('id') ||
        '',
    )
    const brand = (typeof p.brand === 'object' ? p.brand?.name : p.brand) ?? null
    const image = link(imageOf(Array.isArray(p.image) ? p.image[0] : p.image))
    const currency = String(offer.priceCurrency || p.priceCurrency || '')
      .trim()
      .toUpperCase()
    const entry = {
      name: String(p.name || '')
        .trim()
        .slice(0, 180),
      source,
      sourceId: id.slice(0, 240),
      url,
      price: amount(offer.lowPrice ?? offer.price ?? p.price),
      max: amount(offer.highPrice),
      currency,
      image,
      brand,
      spec: [p.size, p.color, p.material]
        .filter((v) => typeof v === 'string')
        .join(' · ')
        .slice(0, 240),
      sourceTime: new Date().toISOString(),
      category: 'other',
    }
    if (entry.name && !result.some((x) => x.sourceId === entry.sourceId && x.name === entry.name))
      result.push(entry)
  }
  function walk(obj, depth = 0) {
    if (!obj || typeof obj !== 'object' || depth > 9 || result.length >= 40) return
    if (Array.isArray(obj)) {
      for (const item of obj.slice(0, 80)) walk(item, depth + 1)
      return
    }
    if ([obj['@type']].flat().some((t) => ['Product', 'ProductGroup', 'IndividualProduct'].includes(t)))
      candidate(obj)
    for (const key of ['@graph', 'mainEntity', 'itemListElement', 'item', 'hasVariant'])
      walk(obj[key], depth + 1)
  }
  for (const node of document.querySelectorAll('script[type="application/ld+json"]')) {
    if (node.textContent.length > 2000000) continue
    try {
      walk(JSON.parse(node.textContent))
    } catch {}
  }
  if (!result.length) {
    const name =
      meta('og:title') ||
      text(
        '#productTitle, .d-title, .offer-title, .sku-name, [data-widget="webProductHeading"] h1, [itemprop="name"], h1',
      )
    const price =
      meta('product:price:amount') ||
      meta('og:price:amount') ||
      meta('price') ||
      text(
        '#corePriceDisplay_desktop_feature_div .a-offscreen, .price-text, .price-num, [data-widget="webPrice"] span, [itemprop="price"], .tm-price, .p-price .price',
      )
    const currency = meta('product:price:currency') || meta('og:price:currency') || meta('priceCurrency')
    const image =
      meta('og:image') || attr('#landingImage, #spec-img, [itemprop="image"], .detail-gallery-img', 'src')
    if (name && (price || image || meta('og:type') === 'product'))
      candidate({
        name,
        image,
        price,
        priceCurrency: currency,
        sku: meta('product:retailer_item_id'),
        brand: meta('product:brand') || null,
      })
  }
  return result
}

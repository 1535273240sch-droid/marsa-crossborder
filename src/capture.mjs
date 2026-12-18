// This function is serialized by chrome.scripting. Keep it independent of the extension runtime.
export function readPage() {
  const result = [],
    host = location.hostname.toLowerCase()
  if (host.endsWith('.noon.partners')) return []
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
  function productId(value) {
    try {
      const u = new URL(value, location.href)
      for (const k of ['skuId', 'sku_id', 'variant', 'goods_id', 'item_id', 'offerId', 'productId', 'id']) {
        const v = u.searchParams.get(k)
        if (v && /^[\w-]{1,120}$/.test(v)) return v
      }
      return (
        u.pathname.match(/\/(?:offer|dp|gp\/product|item|itm|catalog)\/([\w-]+)(?:[./]|$)/i)?.[1] ||
        u.pathname.match(/\/(?:product\/[^/]+-|itm\/[^/]+\/)?(\d{4,})(?:\.html|\/|$)/)?.[1] ||
        u.pathname.match(/\/(?:products|product)\/([\w-]+)/)?.[1] ||
        ''
      )
    } catch {
      return ''
    }
  }
  function candidate(p) {
    const choices = [p.offers].flat().filter(Boolean).slice(0, 40)
    const offer = choices[0] || {}
    const url = link(p.url || offer.url || location.href)
    const id = String(p.sku || offer.sku || p.productID || p.mpn || productId(url) || '')
    const brand = (typeof p.brand === 'object' ? p.brand?.name : p.brand) ?? null
    const image = link(imageOf(Array.isArray(p.image) ? p.image[0] : p.image))
    const currency = String(offer.priceCurrency || p.priceCurrency || '')
      .trim()
      .toUpperCase()
    const gallery = [
      ...new Set(
        [p.image]
          .flat()
          .slice(0, 20)
          .map(imageOf)
          .map(link)
          .filter((x) => x.startsWith('https://') && x.length < 1800),
      ),
    ].slice(0, 9)
    const tiers = choices
      .flatMap((o) => {
        const min = Number(o.eligibleQuantity?.minValue ?? o.priceSpecification?.eligibleQuantity?.minValue)
        const price = amount(o.price ?? o.priceSpecification?.price)
        if (
          !currency ||
          String(o.priceCurrency || currency).toUpperCase() !== currency ||
          !Number.isInteger(min) ||
          min < 1 ||
          min > 1e8 ||
          !price
        )
          return []
        return [{ min, price }]
      })
      .sort((a, b) => a.min - b.min)
      .filter((x, i, list) => !i || x.min !== list[i - 1].min)
      .slice(0, 12)
    const entry = {
      gallery,
      tiers,
      moq: tiers[0]?.min,
      name: String(p.name || '')
        .trim()
        .slice(0, 180),
      source,
      sourceId: id.slice(0, 240),
      url,
      price: tiers.length
        ? String(Math.min(...tiers.map((x) => +x.price)))
        : amount(offer.lowPrice ?? offer.price ?? p.price),
      max: tiers.length ? String(Math.max(...tiers.map((x) => +x.price))) : amount(offer.highPrice),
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
    if (
      entry.name &&
      !result.some((x) =>
        entry.sourceId ? x.sourceId === entry.sourceId : x.url === entry.url && x.name === entry.name,
      )
    )
      result.push(entry)
  }
  function walk(obj, depth = 0) {
    if (!obj || typeof obj !== 'object' || depth > 9 || result.length >= 40) return
    if (Array.isArray(obj)) {
      for (const item of obj.slice(0, 80)) walk(item, depth + 1)
      return
    }
    const before = result.length
    const variants = [obj.hasVariant]
      .flat()
      .filter((v) => v && typeof v === 'object')
      .slice(0, 40)
    if (variants.length) {
      for (const child of variants) {
        if (result.length >= 40) break
        const sku = child.sku || child.productID || child.offers?.sku || child.mpn || child['@id']
        if (!sku && !child.url) continue
        candidate({
          ...obj,
          ...child,
          sku,
          productID: child.productID || '',
          offers: child.offers || obj.offers,
        })
      }
    }
    if (
      (!variants.length || result.length === before) &&
      [obj['@type']].flat().some((t) => ['Product', 'ProductGroup', 'IndividualProduct'].includes(t))
    )
      candidate(obj)
    for (const key of ['@graph', 'mainEntity', 'itemListElement', 'item']) walk(obj[key], depth + 1)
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
        '#productTitle, .d-title, .offer-title, .sku-name, .x-item-title__mainTitle, .product-title-text, .tb-main-title, [data-widget="webProductHeading"] h1, [itemprop="name"], h1',
      )
    const price =
      meta('product:price:amount') ||
      meta('og:price:amount') ||
      meta('price') ||
      text(
        '#corePriceDisplay_desktop_feature_div .a-offscreen, .price-text, .price-num, [data-widget="webPrice"] span, [itemprop="price"], .tm-price, .p-price .price, .x-price-primary, .product-price-value',
      )
    const currency = meta('product:price:currency') || meta('og:price:currency') || meta('priceCurrency')
    const image =
      meta('og:image') || attr('#landingImage, #spec-img, [itemprop="image"], .detail-gallery-img', 'src')
    if (name && (price || image || meta('og:type') === 'product'))
      candidate({
        name,
        image: [
          image,
          ...Array.from(
            document.querySelectorAll(
              '#altImages img, .detail-gallery-img, [itemprop="image"], .gallery img, #spec-list img',
            ),
          )
            .slice(0, 10)
            .map((n) => n.currentSrc || n.src || n.content),
        ].filter(Boolean),
        price,
        priceCurrency: currency,
        sku:
          meta('product:retailer_item_id') ||
          attr('input#ASIN', 'value') ||
          productId(location.href) ||
          attr('main[data-sku]', 'data-sku') ||
          '',
        brand: meta('product:brand') || null,
      })
  }
  return result
}

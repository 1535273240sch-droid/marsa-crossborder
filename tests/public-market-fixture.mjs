export function sampleNetwork(now = Date.now()) {
  const calls = [],
    bad = new Set()
  const fetchImpl = async (url, options) => {
    const u = new URL(url)
    calls.push({ url, options })
    if (bad.has(u.hostname)) return new Response('private upstream', { status: 429 })
    const stamp = new Date(now - 120000)
    const created_at = stamp.toISOString()
    if (u.hostname === 'trends.google.com')
      return new Response(
        '<rss><channel><link>' +
          url +
          '</link><item><title>Power bank</title><ht:approx_traffic>500+</ht:approx_traffic><pubDate>' +
          stamp.toUTCString() +
          '</pubDate></item></channel></rss>',
        { headers: { 'content-type': 'text/xml' } },
      )
    if (u.hostname === 'mastodon.social') {
      const origin = {
        created_at,
        visibility: 'public',
        tags: [{ name: 'dubai' }],
        content: '<p>Where can I buy a power bank? #Dubai</p>',
        account: { acct: 'private-username' },
      }
      return Response.json([
        origin,
        origin,
        { ...origin, visibility: 'private' },
        { ...origin, sensitive: true },
        { ...origin, account: { bot: true } },
        { ...origin, content: '@private-lover power bank' },
        { ...origin, tags: [{ name: 'riyadh' }] },
        { ...origin, created_at: '2021-01-01T00:00:00Z' },
      ])
    }
    if (u.hostname === 'hn.algolia.com')
      return Response.json({
        hits: [
          { created_at, comment_text: 'Power bank is too expensive in Dubai' },
          { created_at, comment_text: 'Power bank broke in Tokyo' },
        ],
      })
    if (u.pathname.endsWith('/reviews')) return Response.json([])
    if (u.hostname === 'as2.ae') return Response.json([])
    const offer = {
      name: '20W Power Bank',
      prices: { currency_code: 'AED', currency_minor_unit: 2, price: '3499' },
      is_in_stock: true,
      permalink: 'https://amblytrading.ae/product/a/',
    }
    return Response.json([
      offer,
      offer,
      { ...offer, permalink: 'https://bad.invalid/product/a/' },
      {
        ...offer,
        permalink: 'https://amblytrading.ae/product/b/',
        prices: { ...offer.prices, price: '0' },
      },
      {
        ...offer,
        permalink: 'https://amblytrading.ae/product/c/',
        prices: { ...offer.prices, currency_code: 'SAR' },
      },
      {
        ...offer,
        permalink: 'https://amblytrading.ae/product/d/',
        is_in_stock: false,
        prices: { ...offer.prices, price: '10' },
      },
    ])
  }
  return { calls, bad, fetchImpl }
}

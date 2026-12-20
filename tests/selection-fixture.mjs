import { sampleNetwork } from './public-market-fixture.mjs'
export const completePlan = {
  stage: 'quote',
  spec: 'USB C 20W',
  confirmed: true,
  price: 115,
  purchase: 40,
  fx: 0.5,
  freight: 8.5,
  other: 5,
  fee: 10,
  vat: 15,
  target: 20,
}
export const adRows = [
  ['Campaign Name', 'SKU', 'Query', 'Views', 'Clicks', 'Orders', 'Revenue', 'Spend', 'Currency'],
  ['QA', 'P-20', 'باور بانك', '500', '35', '6', '360', '45', 'AED'],
  ['QA', 'E-01', 'earphones', '600', '30', '0', '0', '45', 'AED'],
]
export const searchRows = [
  ['Search Query', 'Search Query Volume', 'Previous Volume', 'Country'],
  ['power bank', '800', '400', 'AE'],
  ['earphones', '900', '850', 'AE'],
  ['stroller', '422', '350', 'AE'],
  ['weather forecast', '100000', '5000', 'AE'],
]
export function selectionNetwork(clock = Date.now) {
  const base = sampleNetwork(clock())
  const state = { price: '24900', outage: false }
  const incoming = []
  const fetchImpl = async (url, opts) => {
    incoming.push({ url, opts })
    const u = new URL(url)
    if (state.outage) return new Response('not exported', { status: 429 })
    if (u.hostname === 'kidilo.ae' || u.hostname === 'adwatrading.sa') {
      const ae = u.hostname === 'kidilo.ae'
      const item = {
        name: ae ? 'Kidilo Baby Feeding Chair' : 'قلم حواجب طويل الثبات',
        prices: { currency_code: ae ? 'AED' : 'SAR', currency_minor_unit: 2, price: state.price },
        is_in_stock: true,
        permalink: u.origin + '/product/valid/',
      }
      return Response.json([
        item,
        item,
        { ...item, permalink: u.origin + '/product/secret/', is_password_protected: true },
        { ...item, permalink: u.origin + '/product/old/', date_created: '2024-06-01T01:58:00' },
        { ...item, permalink: u.origin + '/product/invalid/', date_created: '2026-02-30T01:58:00' },
        { ...item, permalink: u.origin + '/product/future/', date_created: '2030-01-01T00:00:00' },
      ])
    }
    if (u.hostname === 'mastodon.social' && /[\u0600-\u06ff]/.test(decodeURIComponent(u.pathname))) {
      const name = decodeURIComponent(u.pathname).split('/').at(-1)
      const item = {
        created_at: new Date(clock() - 60000).toISOString(),
        tags: [{ name }],
        visibility: 'public',
        account: { acct: 'private-author-qa' },
        content: 'وين احصل باوربانك؟',
      }
      return Response.json([
        item,
        { ...item, content: 'بكم باور بانك؟' },
        { ...item, visibility: 'private', content: 'وين احصل لابتوب؟' },
      ])
    }
    return base.fetchImpl(url, opts)
  }
  return { incoming, state, fetchImpl }
}

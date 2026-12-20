import assert from 'node:assert/strict'
import test from 'node:test'
import { unzipSync, strFromU8 } from 'fflate'
import { parseDiscussions, discussionHeaders } from '../src/discussions.mjs'
import { discussionProduct } from '../src/insight-rank.mjs'
import { marketBook } from '../src/market-book.mjs'
import { makeOpenReader, publicRows, selectionHistory, uniqueListings } from '../server/public-market.mjs'
import { render, validateHost } from '../deploy/configure.mjs'
import { checkSite } from '../deploy/verify.mjs'
test('340 · headphone port is a feature and unrelated keywords cannot cause a purchase or complaint', () => {
  assert.equal(discussionProduct('looking for a phone with a headphone jack')?.label, '手机')
  assert.equal(discussionProduct('headphone jack'), null)
  const day = '2026-12-18'
  const sample = (txt) =>
    parseDiscussions([discussionHeaders, ['AE', 'forum', day, txt]], 'AE', day, (x) => x).rows[0]
  assert.equal(sample('I love how much better my headphones sound').tone, 'praise')
  assert.equal(
    sample(
      'The taxi is expensive but all the people who came with us for the journey to the event were wearing headphones',
    ).tone,
    'neutral',
  )
  assert.equal(
    sample('In the UAE after my long visit to several cities in the region I am looking for a power bank')
      .tone,
    'buy',
  )
})
const at = Date.parse('2026-12-18T12:00:00Z')
const created_at = new Date(at - 1000).toISOString()
const social = (s, opts = {}) => ({
  created_at,
  visibility: 'public',
  tags: [{ name: 'uae' }],
  content: s,
  ...opts,
})
const reader = (fn) => makeOpenReader({ fetchImpl: async (url) => Response.json(fn(url)) })
const part = (items) => ({ items, at: created_at })
const line = (label, buy = 1, complaint = 0) => ({
  label,
  ar: 'اختبار',
  category: 'electronics',
  mentions: buy + complaint,
  buy,
  complaint,
})
test('340 · Gulf dialect, repeated regional tags, denial, marketing and filtered snippets', async () => {
  const read = reader(() => [
    social('وين احصل باوربانك؟'),
    social('ودي اشتري باور بانك'),
    social('ما ودي اشتري باور بانك'),
    social('اشتري الآن باور بانك'),
    social('contact me @private'),
    social('my power bank is broken'),
    social('I love Dubai'),
    social('وين احصل باوربانك؟', { sensitive: true }),
  ])
  const p = await read('AE', 'posts', at)
  assert.equal(p.received, 16)
  assert.equal(p.accepted, 4)
  assert.equal(p.items[0].buy, 2)
  assert.equal(p.items[0].complaint, 1)
  assert.equal(p.rejected.duplicate, 4)
  assert.equal(p.accepted + Object.values(p.rejected).reduce((a, b) => a + b, 0), p.received)
  assert.doesNotMatch(JSON.stringify(p), /private|broken|اشتري|content/)
})
test('340 · damaged secondary search and wrong market are explicit', async () => {
  const read = reader((url) => (url.includes('/uae?') ? {} : [social('looking to buy a power bank')]))
  const p = await read('AE', 'posts', at)
  assert.deepEqual(p.missing, ['uae'])
  assert.equal(p.accepted, 1)
  await assert.rejects(read('SA', 'as2', at))
})
test('340 · rankings never corroborate intent, two independent channels can, complaints veto', () => {
  const posts = part([line('充电宝', 2)])
  const o = {
    ...line('充电宝', 0),
    title: 'A',
    price: 10,
    available: true,
    url: 'https://ublue.sa/product/one/',
  }
  const offers = { name: 'UBlue', ...part([o]) }
  const as2 = { name: 'UBlue', ...part([{ ...o, rank: 3 }]) }
  const groups = (more) => publicRows({ posts, offers, as2, ...more }, [])[0]
  assert.equal(groups().action, 'observe')
  assert.equal(groups({ forum: part([line('充电宝')]) }).action, 'verify')
  assert.equal(groups({ forum: part([line('充电宝', 1, 4)]) }).action, 'risk')
  assert.equal(groups({ trends: part([{ label: '充电宝', term: 'power bank' }]) }).action, 'verify')
  assert.equal(groups().listings, 1)
  assert.equal(groups().ranks.UBlue, 3)
  assert.equal(groups({ posts: { error: 'rateLimited' } }).action, 'price')
})
test('340 · fresh stock beats a stale listing, missing prices stay null across pages', () => {
  const o = {
    name: 'AS2',
    ...part([{ url: 'https://as2.ae/item/', available: true, price: 100, title: 'Product A' }]),
  }
  const parts = {
    offers: o,
    as2: {
      ...o,
      at: new Date(at).toISOString(),
      items: [{ ...o.items[0], rank: 1, available: false, url: 'https://as2.ae/item' }],
    },
  }
  assert.equal(uniqueListings(parts).length, 1)
  const [group] = publicRows(parts, [])
  assert.equal(group.action, 'unpriced')
  assert.equal(group.low, null)
  assert.equal(group.cheapest, null)
})
test('340 · current-year publication windows use local market time, disabled reviews never fetch', async () => {
  const urls = []
  const when = Date.parse('2026-01-02T12:00:00Z')
  const read = reader((url) => {
    urls.push(new URL(url))
    if (url.includes('hn.algolia'))
      return {
        hits: [{ created_at: '2025-12-28T00:00:00Z', comment_text: 'Dubai want to buy a power bank' }],
      }
    if (url.includes('mastodon')) return []
    return ['2025-12-30', '2026-01-01', '2026-01-03'].map((day, n) => ({
      name: 'headphones',
      date_created: day + 'T12:00:00',
      is_in_stock: true,
      permalink: 'https://ublue.sa/product/' + n,
      prices: { currency_code: 'SAR', currency_minor_unit: 2, price: '2000' },
    }))
  })
  await assert.rejects(read('SA', 'reviews', when))
  assert.equal(urls.length, 0)
  const sa = await read('SA', 'offers', when)
  assert.equal(sa.accepted, 1)
  assert.equal(urls[0].searchParams.get('after'), '2026-01-01T00:00:00')
  assert.equal(urls[0].searchParams.get('before'), '2026-01-02T15:00:00')
  assert.equal(urls[0].searchParams.get('orderby'), 'date')
  const f = await read('AE', 'forum', when)
  assert.equal(f.accepted, 0)
  assert.ok(
    urls[1].searchParams
      .get('numericFilters')
      .startsWith('created_at_i>=' + Date.parse('2025-12-31T20:00:00Z') / 1000),
  )
  await read('AE', 'posts', when)
  assert.equal(
    urls[3].searchParams.get('since_id'),
    String(65536n * BigInt(Date.parse('2025-12-31T20:00:00Z')) - 1n),
  )
})
test('340 · live trend feed rejects prior-year, older than 24h and future timestamps before import', async () => {
  const now = Date.parse('2026-01-02T12:00:00Z')
  const read = makeOpenReader({
    fetchImpl: async (url) =>
      new Response(
        '<rss><channel><link>' +
          url +
          '</link>' +
          ['2025-12-01', '2026-01-01', '2026-01-02', '2026-01-03']
            .map(
              (d, i) =>
                '<item><title>test-' +
                i +
                '</title><pubDate>' +
                new Date(d).toUTCString() +
                '</pubDate></item>',
            )
            .join('') +
          '</channel></rss>',
        { headers: { 'content-type': 'text/xml' } },
      ),
  })
  const r = await read('SA', 'trends', now)
  assert.equal(r.received, 4)
  assert.equal(r.accepted, 1)
  assert.equal(r.batch.rows[0].term, 'test-2')
  assert.doesNotMatch(JSON.stringify(r), /2025/)
})
test('340 · at most one price sample per market day, historic days cannot inflate demand', () => {
  let history = []
  for (let k = 1; k <= 22; k++) {
    const day = '2026-12-' + String(k).padStart(2, '0')
    for (const price of [99, 47]) {
      const offers = {
        name: 'AS2',
        at: day + 'T00:30:00Z',
        items: [
          { url: 'https://as2.ae/item/', price, available: true, label: '耳机', category: 'electronics' },
        ],
      }
      history = selectionHistory(history, day, { offers }, 'AE')
    }
  }
  assert.equal(history.length, 14)
  assert.equal(history[0].day, '2026-12-09')
  assert.deepEqual(history.at(-1).topics, [['耳机', 47, 47, 1]])
})
test('340 · Excel text is inert, headers freeze, column names cross Z and Arabic views work', () => {
  const xml = strFromU8(
    unzipSync(marketBook({ 需求: [Array(29).fill('项目'), ['=2+2', '<x>&', '_x000d_', 3.4]] }, true))[
      'xl/worksheets/sheet1.xml'
    ],
  )
  assert.match(xml, /AC1/)
  assert.match(xml, /rightToLeft="1"/)
  assert.match(xml, /&lt;x&gt;&amp;/)
  assert.match(xml, /_x005F_x000d_/)
  assert.match(xml, /state="frozen"/)
  assert.match(xml, /<v>3.4<\/v>/)
  assert.doesNotMatch(xml, /<f>/)
})
test('340 · deployment rejects unsafe hosts, placeholders, injection and shared domains', () => {
  for (const bad of [
    'app.example.com',
    'localhost',
    '192.168.1.1',
    '127.0.0.1',
    'https://a.com',
    'example.org',
    'team.github.io',
    'a.local',
    'x.org:5000',
    'k.org\nrespond 200',
    'user@org.net',
    'org.net/p',
    'name.invalid',
  ])
    assert.throws(() => validateHost(bad))
  assert.throws(() => render('shop.marsatest.dev', 'shop.marsatest.dev'))
  const site = render('shop.marsatest.dev')
  assert.ok(!site['callback.txt'])
  assert.doesNotMatch(site.Caddyfile, /noon-auth/)
  const auth = render('shop.marsatest.dev', 'noon.marsatest.dev')
  assert.equal(auth['callback.txt'].trim(), 'https://noon.marsatest.dev/noon-auth/callback')
  assert.match(auth.Caddyfile, /respond 404/)
  assert.doesNotMatch(auth.Caddyfile, /\{\$/)
  assert.match(auth['marsa.service'], /StateDirectoryMode=0700/)
})
test('340 · offline setup cannot mark OAuth active without operator confirmation', () => {
  const publicOrigin = 'https://shop.marsatest.dev'
  const manifest = {
    host_permissions: [publicOrigin + '/*'],
    content_security_policy: { extension_pages: 'connect-src ' + publicOrigin + ';' },
  }
  const env = { MARSA_SIGNUP_CODE: 'offline-fixture-only-not-a-secret' }
  assert.equal(checkSite({ publicOrigin }, manifest, env), false)
  assert.throws(() => checkSite({ publicOrigin }, manifest, {}))
  assert.throws(() =>
    checkSite({ publicOrigin }, { ...manifest, host_permissions: ['https://other.site/*'] }, env),
  )
  const cfg = {
    publicOrigin,
    noonOAuth: { origin: 'https://oauth.marsatest.dev', stores: [], clientId: 'fixture' },
  }
  assert.throws(() => checkSite(cfg, manifest, env))
  assert.equal(checkSite(cfg, manifest, { ...env, MARSA_NOON_ACTIVE_CONFIRMED: '1' }), true)
})

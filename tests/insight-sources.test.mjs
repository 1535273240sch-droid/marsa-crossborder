import test from 'node:test'
import assert from 'node:assert/strict'
import { fetchTrends, parseInsightTable } from '../server/insight-sources.mjs'

const parse = (source, matrix, options = {}) =>
  parseInsightTable(matrix, { source, country: 'SA', ...options })
const adHead = [
  'Campaign Name',
  'SKU',
  'Query',
  'Views',
  'Clicks',
  'Orders',
  'Revenue',
  'Spend',
  'ROAS',
  'CTR',
  'CPC',
]
const adRow = [
  'Private campaign',
  '001',
  'شاحن سريع',
  '١٬٢٠٠',
  '15',
  '0',
  'SAR 0',
  '١٠٫٥٠',
  '0',
  '1.25%',
  '0.70',
]

test('NOON Campaign Queries keeps SKU detail, blanks and zero, and does not count ad views as searches', () => {
  const rows = parse('noon_ads', [
    ['Campaign Queries Report'],
    adHead,
    adRow,
    ['', '002', adRow[2], '4', '—', 'N/A', '', '1.2 SAR'],
  ])
  assert.deepEqual(rows, [
    {
      source: 'noon_ads',
      country: 'SA',
      term: adRow[2],
      sku: '001',
      views: 1200,
      clicks: 15,
      orders: 0,
      revenue: 0,
      spend: 10.5,
      unit: 'ad',
    },
    { source: 'noon_ads', country: 'SA', term: adRow[2], sku: '002', views: 4, spend: 1.2, unit: 'ad' },
  ])
  assert.throws(() => parse('noon_ads', [adHead, adRow, adRow]), { message: 'insightRow:3' })
  assert.throws(
    () =>
      parse('noon_ads', [
        ['Query', 'Volume'],
        ['term', '15'],
      ]),
    { message: 'insightHeader:1' },
  )
  assert.throws(() => parse('noon_ads', [adHead, ['', '', 'term', '—']]), { message: 'insightRow:2' })
})

test('Vantage Search Terms distinguishes volume, rank, intervals and spiking', () => {
  const rows = parse('noon_search', [
    [
      'Search Query',
      'Search Query Volume',
      'Previous Volume',
      'Search Frequency Rank',
      'Spiking',
      'Category',
      'SKU',
      'Product Name',
    ],
    ['wireless charger', '1,202', '0', '#2', 'Yes', 'Electronics', 'ABC', '15W Charger'],
    ['charger', '100 – 1K', '', '', 'No'],
    ['usb c', '', '', '1'],
    ['شاحن', '', '', '', 'true'],
  ])
  assert.deepEqual(rows[0], {
    term: 'wireless charger',
    country: 'SA',
    source: 'noon_search',
    volume: 1202,
    unit: 'count',
    previous: 0,
    rank: 2,
    rising: true,
    category: 'Electronics',
    sku: 'ABC',
    product: '15W Charger',
  })
  assert.equal(rows[1].range, '100 – 1K')
  assert.equal(rows[1].volume, undefined)
  assert.equal(rows[1].rising, false)
  assert.equal(rows[2].unit, 'rank')
  assert.equal(rows[2].rank, 1)
  assert.equal(rows[3].rising, true)
  assert.equal(rows[3].volume, undefined)
})

test('Arabic, Chinese, Excel dates and custom CSV templates map consistently', () => {
  const [ar] = parse('noon_search', [
    ['استعلام البحث', 'حجم البحث', 'حجم البحث السابق', 'الفئة', 'البلد'],
    ['حامل الهاتف', '۱٬۰۴۰', '٣٥٠', 'إلكترونيات', 'المملكة العربية السعودية'],
  ])
  assert.equal(ar.volume, 1040)
  assert.equal(ar.previous, 350)
  assert.equal(ar.category, 'إلكترونيات')
  const [zh] = parse(
    'custom',
    [
      [
        '\uFEFF关键词',
        '本期搜索量',
        '上期搜索量',
        '排名',
        '飙升',
        '类目',
        'SKU',
        '商品名称',
        '站点',
        '日期',
      ],
      ['车载支架', '200', '108', '2', '否', '汽车', '001', '金属支架', '阿联酋', '46023'],
    ],
    { country: 'AE', from: '2026-01-01', to: '2026-01-03' },
  )
  assert.deepEqual(zh, {
    term: '车载支架',
    country: 'AE',
    source: 'custom',
    volume: 200,
    previous: 108,
    unit: 'count',
    rank: 2,
    rising: false,
    category: '汽车',
    sku: '001',
    product: '金属支架',
    observedAt: '2026-01-01T00:00:00.000Z',
    from: '2026-01-01',
    to: '2026-01-03',
  })
  const [en] = parse('custom', [
    ['Keyword', 'Search Volume', 'Previous Volume', 'Rank', 'Spiking', 'Category', 'SKU', 'Product Name'],
    ['stand', '2K', '1.2K', '6', '0', 'Office'],
  ])
  assert.equal(en.previous, 1200)
  assert.equal(en.volume, 2000)
  assert.equal(en.unit, 'count')
})

test('Google Trends separates bucket lower bounds, 0-100 scores and growth percentages', () => {
  const [trend] = parse('google_trends', [
    ['Trends', 'Search volume', 'Started', 'Ended', 'Trend breakdown', 'Explore link'],
    ['mobile phone', '2K+', '10/01/26', '', '', ''],
  ])
  assert.equal(trend.unit, 'lower_bound')
  assert.equal(trend.volume, 2000)
  const [index] = parse('google_trends', [
    ['Query', 'Index', 'Previous Index'],
    ['socks', '72', '35'],
  ])
  assert.deepEqual(index, {
    source: 'google_trends',
    country: 'SA',
    unit: 'index',
    term: 'socks',
    volume: 72,
    previous: 35,
  })
  const rows = parse('google_trends', [
    ['Category: Shopping'],
    [],
    ['TOP'],
    ['wallet', '100'],
    ['black wallet', '<1'],
    [],
    ['RISING'],
    ['wallet', '+2,350%'],
    ['mini wallet', 'Breakout'],
  ])
  assert.equal(rows[0].category, 'Shopping')
  assert.equal(rows[0].volume, 100)
  assert.equal(rows[1].unit, 'range')
  assert.equal(rows[1].range, '<1')
  assert.equal(rows[2].growthPct, 2350)
  assert.equal(rows[2].volume, undefined)
  assert.equal(rows[3].rising, true)
  assert.equal(rows[3].growthPct, undefined)
})

test('country, report dates, units and source errors are explicit and never echo private data', () => {
  assert.throws(
    () =>
      parse('google_trends', [
        ['Category: All categories'],
        ['desk: (Last week, United Arab Emirates)'],
        ['TOP'],
        ['chair', '33'],
      ]),
    { message: 'insightCountry:2' },
  )
  assert.throws(
    () =>
      parse('noon_search', [
        ['Search Query', 'Spiking'],
        ['private', '-1'],
      ]),
    { message: 'insightRow:2' },
  )
  for (const [matrix, source, message] of [
    [
      [
        ['keyword', 'Volume', 'Country'],
        ['private', '123', 'AE'],
      ],
      'custom',
      'insightCountry:2',
    ],
    [
      [
        ['Query', 'Spend (AED)'],
        ['private', '22'],
      ],
      'noon_ads',
      'insightCountry:1',
    ],
    [
      [
        ['Query', 'Spend'],
        ['private', 'USD 22'],
      ],
      'noon_ads',
      'insightCountry:2',
    ],
    [
      [
        ['Query', 'Views', 'Date'],
        ['private', '12', '2026-02-30'],
      ],
      'noon_ads',
      'insightDate:2',
    ],
    [
      [
        ['Keyword', 'Rank'],
        ['private', '0'],
      ],
      'noon_search',
      'insightRow:2',
    ],
    [
      [
        ['Query', 'Index'],
        ['private', '101'],
      ],
      'google_trends',
      'insightRow:2',
    ],
    [
      [
        ['Query', 'Index'],
        ['private', '-7'],
      ],
      'google_trends',
      'insightRow:2',
    ],
    [
      [
        ['Query', 'Query', 'Views'],
        ['private', '', '1'],
      ],
      'noon_ads',
      'insightHeader:1',
    ],
    [
      [
        ['Keyword', 'Index', 'Volume'],
        ['private', '27', '500'],
      ],
      'custom',
      'insightHeader:1',
    ],
    [
      [
        ['Query', 'Views'],
        ['', '3'],
      ],
      'noon_ads',
      'insightRow:2',
    ],
    [
      [
        ['Query', 'Views'],
        ['private', '3', '2'],
      ],
      'noon_ads',
      'insightRow:2',
    ],
    [
      [
        ['Query', 'Views'],
        ['=private()', '3'],
      ],
      'noon_ads',
      'insightRow:2',
    ],
    [
      [
        ['Keyword', 'Volume'],
        ['private', '1'],
      ],
      'google_rss',
      'insightHeader',
    ],
    [[['Query', 'Volume']], 'noon_search', 'insightEmpty'],
  ])
    assert.throws(() => parse(source, matrix), { message })
  for (const invalid of [
    '-5',
    '1e3',
    '10%',
    '1,20',
    '3.4',
    '2.3.4',
    '9-1',
    'NaN',
    'Infinity',
    '99999999999999999',
  ]) {
    assert.throws(
      () =>
        parse('custom', [
          ['Keyword', 'Volume'],
          ['private', invalid],
        ]),
      { message: 'insightRow:2' },
    )
  }
})

const sourceUrl = 'https://trends.google.com/trending/rss?geo=AE'
const xml =
  '<?xml version="1.0"?><rss xmlns:ht="https://trends.google.com/trending/rss" version="2.0"><channel><link>' +
  sourceUrl +
  '</link><item><title>إضاءة &amp; &#x41;</title><ht:approx_traffic>1,000+</ht:approx_traffic><pubDate>Fri, 18 Dec 2026 06:40:00 -0800</pubDate><ht:news_item><ht:news_item_url>https://example.invalid/</ht:news_item_url></ht:news_item></item><item><title><![CDATA[Cat & dog]]></title><pubDate>Fri, 18 Dec 2026 06:30:00 -0800</pubDate></item></channel></rss>'
const feed = (body = xml, extra = {}) =>
  new Response(body, { headers: { 'Content-Type': 'text/xml; charset=utf-8', ...extra } })

test('Google Trends RSS requests exactly one fixed URL with a timeout, returns publication times and decodes text', async () => {
  let requests = 0
  const result = await fetchTrends('AE', {
    fetchImpl: async (url, init) => {
      requests++
      assert.equal(url, sourceUrl)
      assert.equal(init.credentials, 'omit')
      assert.equal(init.redirect, 'error')
      assert.ok(init.signal instanceof AbortSignal)
      return feed()
    },
  })
  assert.equal(requests, 1)
  assert.equal(result.sourceUrl, sourceUrl)
  assert.equal(new Date(result.fetchedAt).toISOString(), result.fetchedAt)
  assert.deepEqual(result.rows[0], {
    term: 'إضاءة & A',
    country: 'AE',
    source: 'google_rss',
    observedAt: '2026-12-18T14:40:00.000Z',
    unit: 'lower_bound',
    volume: 1000,
  })
  assert.equal(result.rows[1].term, 'Cat & dog')
  assert.equal(result.rows[1].volume, undefined)
})

test('RSS rejects redirects, network errors, wrong country, malformed and oversized bodies', async () => {
  await assert.rejects(fetchTrends('US', { fetchImpl: () => assert.fail() }), { message: 'insightCountry' })
  await assert.rejects(
    fetchTrends('AE', {
      fetchImpl: () => {
        throw Error('private')
      },
    }),
    { message: 'insightNetwork' },
  )
  await assert.rejects(
    fetchTrends('AE', { fetchImpl: () => Response.redirect('https://example.invalid/') }),
    { message: 'insightHttp' },
  )
  for (const response of [
    feed(xml, { 'Content-Type': 'text/html' }),
    feed(xml, { 'Content-Length': '9999999' }),
    feed(' '.repeat(512 * 1024) + xml),
    feed(xml.replace('geo=AE', 'geo=SA')),
    feed('<!DOCTYPE rss>' + xml),
    feed(xml.replace('&#x41;', '&unk;')),
    feed(xml.replace('1,000+', 'NaN')),
    feed(xml.replace('2026', '??')),
    feed(xml.slice(0, -10)),
    feed('<rss><channel></channel></rss>'),
    feed(new Uint8Array([255])),
  ])
    await assert.rejects(fetchTrends('AE', { fetchImpl: () => response }), { message: 'insightFeed' })
})

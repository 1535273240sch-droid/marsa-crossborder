import { digits } from '../src/domain.mjs'

const check = (ok, code, line) => {
  if (!ok) throw Error(line ? code + ':' + line : code)
}
const countries = ['SA', 'AE']
const MAX_FEED_BYTES = 512 * 1024
const trim = (value) => value.replace(/[\u061C\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim()
const plain = (value, limit = 200, line) => {
  const text = trim(value).replace(/\s+/gu, ' ')
  check(
    text && text.length <= limit && !/[\p{Cc}\ufffd]/u.test(text),
    line ? 'insightRow' : 'insightFeed',
    line,
  )
  return text
}

// Only text from the three expected RSS fields is used. No URLs from the document are followed.
function rssText(value) {
  if (value === undefined) return ''
  const raw = value.trim()
  if (raw.startsWith('<![CDATA[') && raw.endsWith(']]>')) return raw.slice(9, -3).trim()
  const entities = { amp: '&', apos: "'", quot: '"', lt: '<', gt: '>' }
  check(!/[<>]|&(?!(?:amp|apos|quot|lt|gt|#\d{1,7}|#x[a-fA-F0-9]{1,6});)/.test(raw), 'insightFeed')
  return raw.replace(/&([^;]+);/g, (_, key) => {
    if (key[0] !== '#') return entities[key]
    const n = key[1] === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1))
    check(n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff), 'insightFeed')
    return String.fromCodePoint(n)
  })
}

function readRss(xml, country, sourceUrl) {
  check(!/<!DOCTYPE|<!ENTITY|<script\b/i.test(xml), 'insightFeed')
  const content = xml.trim().replace(/^<\?xml\s[^>]*\?>\s*/i, '')
  check(/^<rss\b[^>]*>\s*<channel>/.test(content) && /<\/channel>\s*<\/rss>$/.test(content), 'insightFeed')
  const [header, ...items] = content.split('<item>')
  check(items.length && items.length <= 200, 'insightFeed')
  const feedLink = rssText(header.match(/<link>(.*?)<\/link>/s)?.[1])
  check(!feedLink || feedLink === sourceUrl, 'insightFeed')
  return items.map((item) => {
    const [entry, tail, extra] = item.split('</item>')
    check(
      tail !== undefined &&
        extra === undefined &&
        (!tail.trim() || /^<\/channel>\s*<\/rss>$/.test(tail.trim())),
      'insightFeed',
    )
    const term = plain(rssText(entry.match(/<title>(.*?)<\/title>/s)?.[1]))
    const traffic = rssText(entry.match(/<ht:approx_traffic>(.*?)<\/ht:approx_traffic>/s)?.[1])
    const published = rssText(entry.match(/<pubDate>(.*?)<\/pubDate>/s)?.[1])
    check(
      /^\w{3}, \d{1,2} \w{3} \d{4} \d\d:\d\d:\d\d (?:[+-]\d{4}|GMT|UTC)$/.test(published),
      'insightFeed',
    )
    const date = Date.parse(published)
    check(Number.isFinite(date), 'insightFeed')
    const row = {
      term,
      country,
      source: 'google_rss',
      unit: 'lower_bound',
      observedAt: new Date(date).toISOString(),
    }
    if (traffic) row.volume = quantity(traffic.replace(/\+$/, ''))
    return row
  })
}

export async function fetchTrends(country, { fetchImpl = fetch } = {}) {
  check(countries.includes(country), 'insightCountry')
  const sourceUrl = 'https://trends.google.com/trending/rss?geo=' + country
  const signal = AbortSignal.timeout(8000)
  let response, xml
  try {
    response = await fetchImpl(sourceUrl, {
      signal,
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      headers: { Accept: 'application/rss+xml, application/xml, text/xml' },
    })
  } catch {
    throw Error(signal.aborted ? 'insightTimeout' : 'insightNetwork')
  }
  const reject = async (code) => {
    await response.body?.cancel().catch(() => {})
    throw Error(code)
  }
  if (response.status !== 200 || response.redirected || (response.url && response.url !== sourceUrl))
    return reject('insightHttp')
  if (
    !/^(?:application\/(?:rss\+)?xml|text\/xml)(?:\s*;|$)/i.test(response.headers.get('content-type')) ||
    !response.body ||
    Number(response.headers.get('content-length')) > MAX_FEED_BYTES
  )
    return reject('insightFeed')
  try {
    const chunks = []
    let size = 0
    for await (const chunk of response.body) {
      size += chunk.byteLength
      check(size <= MAX_FEED_BYTES, 'insightFeed')
      chunks.push(chunk)
    }
    xml = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, size))
  } catch {
    throw Error(signal.aborted ? 'insightTimeout' : 'insightFeed')
  }
  return { rows: readRss(xml, country, sourceUrl), sourceUrl, fetchedAt: new Date().toISOString() }
}

function numeric(text, line, { decimal = false, compact = false } = {}) {
  const code = line ? 'insightRow' : 'insightFeed'
  const value = digits(text.normalize('NFKC').replace(/٬/g, ',')).trim()
  const parts = /^(\d{1,15}|\d{1,3}(?:,\d{3}){1,4})(\.\d{1,10})?\s*(K|M|万|千|ألف|مليون)?$/i.exec(value)
  check(parts && (!parts[3] || compact), code, line)
  const factor =
    { k: 1000, m: 1000000, 万: 10000, 千: 1000, ألف: 1000, مليون: 1000000 }[parts[3]?.toLowerCase()] || 1
  const n = Number(parts[1].replaceAll(',', '') + (parts[2] || '')) * factor
  check(decimal ? n <= Number.MAX_SAFE_INTEGER : Number.isSafeInteger(n), code, line)
  return n
}
const quantity = (text, line) => numeric(text, line, { compact: true })

const key = (text) =>
  trim(text)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/[^\p{L}\p{N}]/gu, '')
const aliases = {
  term: 'term|query|queries|keyword|keywords|search term|search terms|search query|search queries|customer query|customer queries|customer query term|customer search term|customer search query|关键词|关键字|词条|搜索词|查询|查询词|搜索字词|搜索查询|客户查询词|استعلام|استعلام البحث|استعلام العميل|عبارة البحث|مصطلح البحث|الكلمة الرئيسية|كلمة البحث|كلمة مفتاحية',
  category:
    'category|category name|primary category|product category|类目|分类|品类|商品类目|类别|الفئة|التصنيف',
  product:
    'product|product name|product title|top product|top 1 product bought|top product bought|top 3 products bought|商品|商品名称|产品|产品名称|商品标题|المنتج|اسم المنتج',
  sku: 'sku|noon sku|advertised sku|partner sku|seller sku|商品编码|商家sku|رمز المنتج|وحدة حفظ المخزون',
  country: 'country|country code|market|marketplace|geo|国家|国家代码|站点|市场|البلد|الدولة|السوق',
  currency: 'currency|currency code|币种|货币|العملة',
  campaign: 'campaign name|campaign|广告活动名称|活动名称|اسم الحملة',
  date: 'date|report date|日期|报告日期|التاريخ',
  volume:
    'volume|search volume|search query volume|query volume|searches|search count|current|current volume|current search volume|current search query volume|monthly search volume|search volume range|搜索量|搜索次数|本期|本期搜索量|当前搜索量|搜索热度值|حجم البحث|حجم عمليات البحث|حجم استعلام البحث|عدد عمليات البحث',
  index:
    'index|interest|search interest|interest score|current index|trend index|google trends index|搜索热度|指数|热度|趋势指数|本期指数|搜索指数|المؤشر|الاهتمام|مستوى الاهتمام',
  previous:
    'previous|previous volume|previous period|previous search volume|previous search query volume|previous period volume|previous index|prior volume|last volume|上期|前期|上期指数|前期指数|上期搜索量|前期搜索量|上期热度|حجم البحث السابق|المؤشر السابق|الفترة السابقة',
  rank: 'rank|ranking|search rank|search query rank|search frequency rank|query rank|search term rank|rank by search volume|排名|搜索排名|名次|搜索频率排名|الترتيب|الرتبة|ترتيب البحث',
  rising: 'spiking|is spiking|rising|is rising|飙升|是否飙升|上升|صاعد|رائج',
  growth:
    'growth|growth pct|growth percentage|percent change|search growth|change|search volume growth|增幅|增长率|涨幅|增长百分比|النمو|نسبة النمو',
  views: 'views|impressions|ad views|曝光|曝光量|展示|展示次数|浏览量|المشاهدات|مشاهدات|مرات الظهور',
  clicks: 'clicks|点击|点击量|点击次数|النقرات|نقرات',
  orders: 'orders|units sold|订单|订单数|订单量|归因订单|الطلبات|طلبات',
  spend: 'spend|spends|ad spend|cost|花费|广告花费|支出|消耗|الإنفاق|تكلفة الإعلان',
  revenue: 'revenue|sales|sales revenue|ad revenue|收入|销售额|营收|广告销售额|الإيرادات|المبيعات',
}
const fields = new Map(
  Object.entries(aliases).flatMap(([field, list]) => list.split('|').map((x) => [key(x), field])),
)
const ads = ['views', 'clicks', 'orders', 'spend', 'revenue']
const top = new Set(
  [
    'top',
    'top queries',
    'top searches',
    '热门',
    '热门搜索',
    '热门查询',
    'أهم عمليات البحث',
    'الأكثر بحثا',
  ].map(key),
)
const rising = new Set(
  [
    'rising',
    'rising queries',
    'rising searches',
    '飙升',
    '上升',
    '快速上升',
    '飙升搜索',
    'عمليات البحث المتزايدة',
    'الصاعدة',
  ].map(key),
)
const yes = new Set(
  [
    '1',
    'yes',
    'true',
    'spiking',
    'spiking search queries',
    'rising',
    '是',
    '飙升',
    '上升',
    'نعم',
    'صاعد',
  ].map(key),
)
const no = new Set(['0', 'no', 'false', 'general', 'general search queries', '否', '普通', 'لا'].map(key))
const breakout = new Set(['breakout', '飙升', '激增', '急剧上升', 'ارتفاع هائل', 'رائج'].map(key))
const markets = {
  SA: [
    'sa',
    'sau',
    'ksa',
    'saudi arabia',
    'kingdom of saudi arabia',
    '沙特',
    '沙特阿拉伯',
    'السعودية',
    'المملكة العربية السعودية',
  ].map(key),
  AE: [
    'ae',
    'are',
    'uae',
    'united arab emirates',
    '阿联酋',
    '阿拉伯联合酋长国',
    'الإمارات',
    'الإمارات العربية المتحدة',
  ].map(key),
}
const missing = (v) => !v || /^(?:[-–—]|n\/?a|null)$/i.test(v)

function fieldFor(text, source) {
  const name = key(text)
  if (source === 'google_trends') {
    if (/^(?:trends?|趋势|趋势话题|趋势搜索|مؤشرات البحث|المواضيع الرائجة)(?:\s*[(（].*)?$/i.test(text))
      return 'term'
    if (['topqueries', 'risingqueries', 'topsearches', 'risingsearches'].includes(name)) return 'term'
    if (['value', 'score', 'popularity', '热度指数'].includes(name)) return 'index'
  }
  if (source === 'noon_search' && ['spikingsearchqueries', 'generalsearchqueries'].includes(name))
    return 'term'
  return fields.get(name.replace(/^(revenue|spends?|sales|adspend)(?:sar|aed|usd|egp)$/, '$1'))
}

function measure(row, value, asIndex, line) {
  if (missing(value)) return
  check(value.length <= 60, 'insightRow', line)
  const text = digits(value.normalize('NFKC').replace(/٬/g, ','))
  const range = /^(.+?)\s*[-–—]\s*(.+)$/.exec(text)
  if (range || /^</.test(text)) {
    const low = range ? quantity(range[1], line) : 0
    const high = quantity(range ? range[2] : text.slice(1), line)
    check(low < high && (!asIndex || high <= 100), 'insightRow', line)
    row.unit = 'range'
    row.range = text
    return
  }
  if (asIndex) {
    row.volume = numeric(text, line, { decimal: true })
    check(row.volume <= 100, 'insightRow', line)
    row.unit = 'index'
  } else {
    row.volume = quantity(text.replace(/\+$/, ''), line)
    row.unit = text.endsWith('+') || row.source === 'google_trends' ? 'lower_bound' : 'count'
  }
}

function growth(row, value, line) {
  if (missing(value)) return
  if (breakout.has(key(value))) {
    row.rising = true
    return
  }
  const n = numeric(value.replace(/^[+-]/, '').replace(/[%٪]$/, ''), line, { decimal: true })
  row.growthPct = value.startsWith('-') ? -n : n
  check(row.growthPct >= -100, 'insightRow', line)
  if (row.growthPct > 0) row.rising = true
}

function readMetrics(row, values, currency, line) {
  if (row.source === 'noon_ads' || row.source === 'custom') {
    for (const field of ads) {
      let value = values[field]
      if (missing(value)) continue
      const decimal = field === 'spend' || field === 'revenue'
      if (decimal) {
        const match = /^(SAR|AED|USD|EGP)|(SAR|AED|USD|EGP)$/i.exec(value)
        if (match) {
          check(match[0].toUpperCase() === currency, 'insightCountry', line)
          value = value.replace(match[0], '').trim()
        }
      }
      row[field] = numeric(value, line, { decimal })
    }
    if (row.source === 'noon_ads') {
      check(
        ads.some((field) => row[field] !== undefined),
        'insightRow',
        line,
      )
      row.unit = 'ad'
      return
    }
  }
  const asIndex = values.index !== undefined
  measure(row, asIndex ? values.index : values.volume, asIndex, line)
  if (!missing(values.previous)) {
    row.previous = numeric(values.previous, line, { decimal: asIndex, compact: !asIndex })
    check(
      (!asIndex || row.previous <= 100) && row.unit !== 'range' && row.unit !== 'lower_bound',
      'insightRow',
      line,
    )
  }
  if (!missing(values.rank)) {
    row.rank = numeric(values.rank.replace(/^#\s*/, ''), line)
    check(row.rank > 0, 'insightRow', line)
    row.unit ??= 'rank'
  }
  if (!missing(values.rising)) {
    const flag = key(digits(values.rising))
    check(!/[^\p{L}\p{N}\s]/u.test(values.rising), 'insightRow', line)
    check(yes.has(flag) || no.has(flag), 'insightRow', line)
    row.rising = yes.has(flag)
  }
  growth(row, values.growth, line)
  if (row.source === 'custom' && ads.some((field) => row[field] !== undefined)) row.unit ??= 'ad'
  check(row.unit || row.rising !== undefined || row.growthPct !== undefined, 'insightRow', line)
}

function dateKey(text, line) {
  if (line && /^\d{5}$/.test(text)) return new Date((+text - 25569) * 86400000).toISOString().slice(0, 10)
  check(
    typeof text === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(text) &&
      Number.isFinite(Date.parse(text)) &&
      new Date(text).toISOString().slice(0, 10) === text,
    'insightDate',
    line,
  )
  return text
}

function checkedText(value, max, line) {
  const result = plain(value, max, line)
  check(!/^[=+@-]/.test(result.normalize('NFKC')), 'insightRow', line)
  return result
}

// Older Google relatedQueries.csv files have two independent, headerless sections.
// Their scores and changes differ in meaning, even when the same query occurs in both.
function sectionName(cells, source) {
  if (cells.filter(Boolean).length !== 1 || !cells[0]) return
  const name = key(cells[0])
  if (source === 'google_trends') {
    if (top.has(name)) return 'index'
    if (rising.has(name)) return 'growth'
  }
  if (source === 'noon_search' && ['generalsearchqueries', 'spikingsearchqueries'].includes(name))
    return name === 'spikingsearchqueries' ? 'spiking' : 'general'
}

export function parseInsightTable(matrix, { source, country, from, to } = {}) {
  check(countries.includes(country), 'insightCountry')
  check(['noon_ads', 'noon_search', 'google_trends', 'custom'].includes(source), 'insightHeader')
  check(Array.isArray(matrix) && matrix.length, 'insightEmpty')
  check(matrix.length <= 5040, 'fileSize')
  if (from != null) dateKey(from)
  if (to != null) dateKey(to)
  check(!from || !to || from <= to, 'insightDate')
  const currency = country === 'SA' ? 'SAR' : 'AED'
  const rows = [],
    seen = new Set()
  let columns, section, categoryHint
  for (const [i, cells] of matrix.entries()) {
    const line = i + 1
    check(
      Array.isArray(cells) &&
        cells.length <= 180 &&
        cells.every((v) => typeof v === 'string' && v.length <= 8192),
      'insightRow',
      line,
    )
    const values = cells.map(trim)
    if (!values.some(Boolean)) continue
    const marker = sectionName(values, source)
    if (marker) {
      section = marker
      columns = ['index', 'growth'].includes(marker) ? ['term', marker] : undefined
      continue
    }
    if (!columns || section) {
      const names = values.map((text) => fieldFor(text, source))
      if (names.includes('term') && names.some((x) => x && x !== 'term')) {
        const mapped = names.filter(Boolean)
        check(
          new Set(mapped).size === mapped.length &&
            !(mapped.includes('index') && mapped.includes('volume')),
          'insightHeader',
          line,
        )
        if (source === 'noon_ads')
          check(
            ads.some((x) => mapped.includes(x)),
            'insightHeader',
            line,
          )
        else
          check(
            mapped.some(
              (x) =>
                ['volume', 'index', 'growth', 'rank', 'rising'].includes(x) ||
                (source === 'custom' && ads.includes(x)),
            ) || section === 'spiking',
            'insightHeader',
            line,
          )
        for (const [j, name] of names.entries()) {
          if (!['spend', 'revenue'].includes(name)) continue
          const code = key(values[j]).match(/(sar|aed|usd|egp)$/)?.[1]
          check(!code || code.toUpperCase() === currency, 'insightCountry', line)
        }
        if (key(values[names.indexOf('term')]) === 'spikingsearchqueries') section = 'spiking'
        columns = names
        continue
      }
      if (!columns) {
        check(i < 39, 'insightHeader')
        const market = values[0]?.match(/^(?:country|geo|国家|站点|الدولة|البلد)\s*[:：]\s*(.+)$/i)?.[1]
        if (market) check(markets[country].includes(key(market)), 'insightCountry', line)
        if (source === 'google_trends') {
          const region = values.join(',').match(/[,،，]\s*([^,،，()（）]+)[)）]\s*$/)?.[1]
          if (region && countries.some((c) => markets[c].includes(key(region))))
            check(markets[country].includes(key(region)), 'insightCountry', line)
        }
        const hint = values[0]?.match(/^(?:category|类别|类目|الفئة)\s*[:：]\s*(.+)$/i)?.[1]
        if (hint && !['allcategories', '所有类别', '全部类别', 'جميعالفئات'].includes(key(hint)))
          categoryHint = checkedText(hint, 160, line)
        continue
      }
    }
    check(!values.slice(columns.length).some(Boolean), 'insightRow', line)
    const fields = {}
    columns.forEach((field, j) => {
      if (field) fields[field] = values[j] || ''
    })
    check(fields.term && !missing(fields.term), 'insightRow', line)
    const row = { term: checkedText(fields.term, 200, line), country, source }
    if (fields.country) check(markets[country].includes(key(fields.country)), 'insightCountry', line)
    if (fields.currency) check(fields.currency.toUpperCase() === currency, 'insightCountry', line)
    if (from) row.from = from
    if (to) row.to = to
    if (fields.date) {
      const date = dateKey(digits(fields.date), line)
      check((!from || from <= date) && (!to || date <= to), 'insightDate', line)
      row.observedAt = date + 'T00:00:00.000Z'
    }
    if (categoryHint) row.category = categoryHint
    for (const name of ['sku', 'product', 'category'])
      if (!missing(fields[name]))
        row[name] = checkedText(fields[name], name === 'product' ? 500 : 160, line)
    if (section === 'spiking') row.rising = true
    readMetrics(row, fields, currency, line)
    if (source === 'noon_ads') {
      const id = JSON.stringify([fields.campaign, row])
      check(!seen.has(id), 'insightRow', line)
      seen.add(id)
    }
    rows.push(row)
    check(rows.length <= 5000, 'fileSize')
  }
  check(columns, 'insightHeader')
  check(rows.length, 'insightEmpty')
  return rows
}

import { fetchTrends } from './insight-sources.mjs'
import { discussionProduct } from '../src/insight-rank.mjs'
import { parseDiscussions, discussionHeaders, shiftDay } from '../src/discussions.mjs'
import { hash, strict, fail } from './store.mjs'

// Fixed public endpoints. Never forward credentials, an operator's query, cookies or a store identifier.
const markets = {
  AE: {
    tag: 'dubai',
    area: 'uae',
    nation: 'UAE',
    city: 'Dubai',
    arabic: ['دبي', 'الإمارات'],
    domain: 'amblytrading.ae',
    currency: 'AED',
    shop: 'Ambly Trading',
  },
  SA: {
    tag: 'riyadh',
    area: 'saudiarabia',
    nation: 'Saudi Arabia',
    city: 'Riyadh',
    arabic: ['الرياض', 'السعودية'],
    domain: 'ublue.sa',
    currency: 'SAR',
    shop: 'UBlue',
  },
}
// Additional sources require a new one-click selection or an explicit subscription.
// A previously saved daily report must not silently start contacting new hosts.
const additions = {
  adwa: { country: 'SA', domain: 'adwatrading.sa', shop: 'Adwa Trading' },
  kidilo: { country: 'AE', domain: 'kidilo.ae', shop: 'Kidilo' },
}
export const openSources = ['trends', 'posts', 'forum', 'offers', 'as2', ...Object.keys(additions)]
export const regionSources = (country, expanded = false) =>
  openSources.filter(
    (k) =>
      (k !== 'as2' || country === 'AE') &&
      (!additions[k] || (expanded && additions[k].country === country)),
  )
const catalogs = ['offers', 'as2', ...Object.keys(additions)]
const localDay = (country, ms) =>
  new Date(ms + (country === 'SA' ? 3 : 4) * 3600000).toISOString().slice(0, 10)
const maxBytes = 2 * 1024 * 1024
async function json(url, fetchImpl) {
  const signal = AbortSignal.timeout(12000)
  try {
    const r = await fetchImpl(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'MarsaMarket/3.5.0 (public catalog integration)',
      },
      credentials: 'omit',
      redirect: 'error',
      signal,
    })
    if (
      r.status !== 200 ||
      r.redirected ||
      (r.url && r.url !== url) ||
      !/^application\/json(?:\s*;|$)/i.test(r.headers.get('content-type')) ||
      !r.body ||
      Number(r.headers.get('content-length')) > maxBytes
    ) {
      await r.body?.cancel().catch(() => {})
      fail(
        r.status === 429
          ? 'rateLimited'
          : r.status === 403 || r.status === 401
            ? 'forbidden'
            : r.status !== 200
              ? 'insightHttp'
              : 'badResponse',
      )
    }
    let size = 0
    const chunks = []
    for await (const chunk of r.body) {
      size += chunk.length
      strict(size <= maxBytes, 'badResponse')
      chunks.push(chunk)
    }
    return JSON.parse(new TextDecoder('utf8', { fatal: true }).decode(Buffer.concat(chunks)))
  } catch (e) {
    if (e.publicCode) throw e
    fail(signal.aborted ? 'insightTimeout' : e instanceof SyntaxError ? 'badResponse' : 'insightNetwork')
  }
}
function plain(s) {
  return s
    .replace(/<[^>]{0,1200}>/g, ' ')
    .replace(/&(?:amp;)+amp;/gi, '&amp;')
    .replace(/&(?:amp|quot|apos|nbsp|lt|gt|#\d{1,6}|#x[a-f\d]{1,5});/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
function listedProduct(title, region) {
  // A travel system includes a car seat. Do not blend its price into the single-stroller range.
  if (region.domain === 'kidilo.ae' && /\btravel system\b/i.test(title))
    return { label: '婴儿出行套装', ar: 'نظام سفر للأطفال', category: 'baby' }
  // Merchant-specific product names. A camera hot shoe is not footwear.
  const specialized = [
    [/\b(?:cinema camera|mirrorless camera|digital camera|camera body)\b/i, '相机', 'كاميرا رقمية'],
    [/\b(?:RGB LED light|studio light)\b/i, '摄影布光设备', 'إضاءة تصوير'],
    [/\b(?:hot[- ]?shoe|cold[- ]?shoe|shoe adapter)\b/i, '相机热靴配件', 'ملحقات فلاش الكاميرا'],
    [/\b(?:full.duplex|intercom)\b/i, '对讲耳机', 'سماعة اتصال'],
    [/\b(?:lens|lenses)\b/i, '相机镜头', 'عدسة كاميرا'],
    [/\b(?:SDXC|SDHC|CFexpress|memory card|UHS-II card)\b/i, '存储卡', 'بطاقة ذاكرة'],
    [/\b(?:monolight|softbox|outdoor flash|flash light)\b/i, '摄影布光设备', 'إضاءة تصوير'],
    [/\b(?:monopod|tripod)\b/i, '相机三脚架', 'حامل ثلاثي'],
    [/\b(?:VND|ND) filter\b/i, '镜头滤镜', 'مرشح عدسة'],
    [/\bmonitor.recorder\b/i, '摄影监视器', 'شاشة تصوير'],
    [/\bHDMI cable\b/i, 'HDMI线', 'كابل HDMI'],
    [/\bbattery\b/i, '相机电池', 'بطارية كاميرا'],
  ]
  if (region.domain === 'amblytrading.ae') {
    const rule = specialized.find(([re]) => re.test(title))
    if (rule) return { label: rule[1], ar: rule[2], category: 'electronics' }
    const product = discussionProduct(title)
    return product?.category === 'electronics' ? product : null
  }
  if (region.domain === 'ublue.sa' && /^magnetic usb-c-(blue|green)$/i.test(title))
    return { label: '磁吸 USB-C 配件', ar: 'ملحق USB-C مغناطيسي', category: 'electronics' }
  if (/wireless charging stand/i.test(title))
    return { label: '无线充电器', ar: 'شاحن لاسلكي', category: 'electronics' }
  return discussionProduct(title)
}
function offers(data, region, window) {
  strict(Array.isArray(data) && data.length <= 30, 'badResponse')
  const items = [],
    seen = new Set()
  for (const [index, row] of data.entries()) {
    if (
      typeof row?.name !== 'string' ||
      row.is_password_protected ||
      typeof row.permalink !== 'string' ||
      row.name.length > 350 ||
      row.permalink.length > 700 ||
      typeof row.is_in_stock !== 'boolean'
    )
      continue
    if (row.date_created != null) {
      const stamp = String(row.date_created)
      if (
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(stamp) ||
        !Number.isFinite(Date.parse(stamp + 'Z')) ||
        new Date(stamp + 'Z').toISOString().slice(0, 19) !== stamp ||
        stamp < window.first ||
        stamp > window.until
      )
        continue
    }
    const p = row.prices
    if (p?.currency_code !== region.currency || ![0, 1, 2, 3].includes(p.currency_minor_unit)) continue
    const href = URL.parse(row.permalink)
    if (
      !href ||
      href.origin !== 'https://' + region.domain ||
      href.username ||
      href.password ||
      href.search ||
      href.hash ||
      /%(?:00|0a|0d|2f|5c)/i.test(href.pathname) ||
      !(region.domain === 'as2.ae'
        ? /^\/[a-z0-9][a-z0-9-]{2,220}\/?$/i.test(href.pathname)
        : /^\/product\/[^/]+\/?$/u.test(href.pathname)) ||
      seen.has(href.href)
    )
      continue
    const title = plain(row.name)
    if (!title || /[\p{Cc}\p{Cf}<>@]|^[+=-]/u.test(title)) continue
    const price =
      /^[1-9]\d{0,9}$/.test(String(p.price)) && !p.price_range
        ? Number(p.price) / 10 ** p.currency_minor_unit
        : null
    seen.add(href.href)
    items.push({
      title,
      rank: index + 1,
      url: href.href,
      price,
      available: row.is_in_stock,
      ...(row.date_created ? { published: row.date_created } : {}),
      ...listedProduct(title, region),
    })
  }
  strict(!data.length || items.length, 'badResponse')
  return {
    name: region.shop,
    period: window.first + ' – ' + window.until.slice(0, 10),
    rejected: { invalidOrDuplicate: data.length - items.length },
    link: 'https://' + region.domain + '/',
    currency: region.currency,
    received: data.length,
    items,
    accepted: items.length,
  }
}
function discussions(data, key, region, country, at, focus, missing = [], tags = []) {
  const mastodon = key === 'posts'
  const lines = mastodon ? data : data?.hits
  strict(Array.isArray(lines) && lines.length <= (mastodon ? 160 : 100), 'badResponse')
  const day = localDay(country, at),
    start = collectionWindow(country, at).start,
    unique = new Map(),
    rejected = { invalid: 0, expired: 0, restricted: 0, irrelevant: 0, promotional: 0, duplicate: 0 }
  const skip = (k) => {
    rejected[k]++
  }
  const place = new RegExp('\\b' + '(?:' + region.tag + '|' + region.nation + ')' + '\\b', 'i')
  for (const x of lines) {
    if (!x || typeof x.created_at !== 'string') {
      skip('invalid')
      continue
    }
    const stamp = Date.parse(x.created_at)
    if (!Number.isFinite(stamp) || stamp > at) {
      skip('invalid')
      continue
    }
    const date = localDay(country, stamp)
    if (date < start) {
      skip('expired')
      continue
    }
    if (
      mastodon &&
      (x.visibility !== 'public' ||
        x.sensitive ||
        x.reblog ||
        x.spoiler_text ||
        x.account?.bot ||
        !Array.isArray(x.tags) ||
        !x.tags.some((t) => tags.includes(String(t?.name).toLowerCase())))
    ) {
      skip('restricted')
      continue
    }
    const raw = mastodon ? x.content : x.comment_text || x.title
    if (typeof raw !== 'string' || raw.length > 9000) {
      skip('invalid')
      continue
    }
    let text = plain(raw)
    if (focus) {
      const sentence = text
        .split(/(?<=[.?!。！？])\s+/)
        .find((s) => discussionProduct(s)?.label === focus.label)
      if (!sentence) {
        skip('irrelevant')
        continue
      }
      text = sentence
    } else if (!mastodon && !place.test(text)) {
      skip('irrelevant')
      continue
    }
    if (!text || text.length > 480 || /(?:https?:|www\.|@|واتساب|whatsapp)/iu.test(text)) {
      skip('restricted')
      continue
    }
    if (
      /\b(?:sale|buy now|order now|deal|sponsored|for rent|promo|advertisement|discount|offering|call now|free delivery)\b|للبيع|خصم|اطلب الآن|اشتر الآن|للطلب|توصيل مجاني|وفر الان|اطلب الان/i.test(
        text,
      )
    ) {
      skip('promotional')
      continue
    }
    try {
      const line = [country, 'forum', date, text]
      // Reject sensitive content per item, without sending a single excerpt to storage or a model.
      const {
        rows: [entry],
      } = parseDiscussions([discussionHeaders, line], country, day, hash)
      if (unique.has(entry.id)) skip('duplicate')
      else unique.set(entry.id, entry)
    } catch (e) {
      if (!/^social(?:Sensitive|Empty)$/.test(e.code)) throw e
      skip(e.code === 'socialSensitive' ? 'restricted' : 'irrelevant')
    }
  }
  const rows = Array.from(unique.values())
  const totals = new Map()
  for (const { label, category, ar, tone, pain } of rows) {
    const g = totals.get(label) || { label, category, ar, mentions: 0, buy: 0, complaint: 0, pains: {} }
    g.mentions++
    if (tone === 'buy' || tone === 'complaint') g[tone]++
    if (pain) g.pains[pain] = (g.pains[pain] || 0) + 1
    totals.set(label, g)
  }
  if (focus)
    return {
      name: 'Hacker News',
      scope: 'global',
      label: focus.label,
      ar: focus.ar,
      link: 'https://hn.algolia.com/?query=' + encodeURIComponent(focus.term),
      received: lines.length,
      accepted: rows.length,
      items: [...totals.values()],
    }
  return {
    name: mastodon ? 'Mastodon' : 'Hacker News',
    city: region.city + ' / ' + (mastodon ? region.area : region.nation),
    ...(mastodon ? { tags } : {}),
    rejected,
    missing,
    link: mastodon
      ? 'https://mastodon.social/tags/' + region.tag
      : 'https://hn.algolia.com/?query=' + region.city,
    received: lines.length,
    accepted: rows.length,
    items: [...totals.values()],
  }
}
export const publicFocus = {
  power: { term: 'power bank', label: '充电宝', ar: 'بنك طاقة' },
  earphones: { term: 'headphones', label: '耳机', ar: 'سماعات رأس' },
  lens: { term: 'camera lens', label: '相机镜头', ar: 'عدسة كاميرا' },
  fan: { term: 'portable fan', label: '便携风扇', ar: 'مروحة محمولة' },
}
export function collectionWindow(country, at) {
  const offset = (country === 'SA' ? 3 : 4) * 3600000
  const until = new Date(at + offset).toISOString().slice(0, 19)
  const first = until.slice(0, 4) + '-01-01'
  strict(first >= '2026-01-01', 'insightDate')
  const start = [first, shiftDay(until.slice(0, 10), -13)].sort().at(-1)
  const since = Date.parse(start + 'T00:00:00Z') - offset
  return { first, since, start, until }
}
async function sample(country, key, at, fetchImpl, expanded) {
  const window = collectionWindow(country, at)
  const byDate =
    '&numericFilters=' +
    encodeURIComponent(
      'created_at_i>=' + Math.floor(window.since / 1000) + ',created_at_i<=' + Math.floor(at / 1000),
    )
  const region = markets[country]
  if (Object.hasOwn(publicFocus, key)) {
    const spec = publicFocus[key]
    const url =
      'https://hn.algolia.com/api/v1/search_by_date?query=' +
      encodeURIComponent(spec.term) +
      '&tags=comment&hitsPerPage=50' +
      byDate
    return discussions(await json(url, fetchImpl), key, region, country, at, spec)
  }
  if (key === 'trends') {
    const feed = await fetchTrends(country, { fetchImpl })
    const rows = feed.rows.filter((r) => {
      const observed = Date.parse(r.observedAt)
      return observed <= at && observed >= Math.max(at - 86400000, window.since)
    })
    const items = rows.map((r) => ({
      ...discussionProduct(r.term),
      term: r.term,
      volume: r.volume,
      observedAt: r.observedAt,
    }))
    return {
      name: 'Google Trends',
      link: feed.sourceUrl,
      received: feed.rows.length,
      rejected: { expired: feed.rows.length - items.length },
      accepted: items.length,
      items,
      ...(rows.length ? { batch: { source: 'google_rss', rows, sourceUrl: feed.sourceUrl } } : {}),
    }
  }
  if (catalogs.includes(key)) {
    const store =
      key === 'as2' ? { ...region, domain: 'as2.ae', shop: 'AS2' } : { ...region, ...additions[key] }
    // WooCommerce's public Store API uses the merchant's local publication date.
    const params = new URLSearchParams({
      per_page: '30',
      orderby: 'date',
      order: 'desc',
      date_column: 'date',
      after: window.first + 'T00:00:00',
      before: window.until,
    })
    const url = 'https://' + store.domain + '/wp-json/wc/store/v1/products?' + params
    const rows = await json(url, fetchImpl)
    return { ...offers(rows, store, window), sourceQuery: url }
  }
  const social = key === 'posts'
  const places = social
    ? [region.tag, region.area, ...(expanded ? region.arabic : [])]
    : [region.city, region.nation]
  const pages = await Promise.allSettled(
    places.map(async (place) => {
      const url = social
        ? 'https://mastodon.social/api/v1/timelines/tag/' +
          encodeURIComponent(place) +
          '?limit=40&since_id=' +
          String(BigInt(window.since) * 65536n - 1n)
        : 'https://hn.algolia.com/api/v1/search_by_date?query=' +
          encodeURIComponent(place) +
          '&hitsPerPage=50' +
          byDate
      const data = await json(url, fetchImpl)
      const page = social ? data : data?.hits
      strict(Array.isArray(page) && page.length <= (social ? 40 : 50), 'badResponse')
      return page
    }),
  )
  if (pages.every((p) => p.status === 'rejected')) throw pages[0].reason
  const items = pages.flatMap((p) => p.value || [])
  return discussions(
    social ? items : { hits: items },
    key,
    region,
    country,
    at,
    null,
    places.filter((_, i) => pages[i].status === 'rejected'),
    places,
  )
}
export function makeOpenReader({ fetchImpl = fetch } = {}) {
  // Bounded to two markets, fixed providers and four fixed global searches. Only public, sanitised results are cached.
  const cache = new Map()
  return async (country, key, at, expanded = false) => {
    strict(
      ['SA', 'AE'].includes(country) &&
        (regionSources(country, expanded).includes(key) || Object.hasOwn(publicFocus, key)),
      'notConfigured',
    )
    const id = country + key + (key === 'posts' && expanded ? '-ar' : '')
    const prior = cache.get(id)
    if (
      prior &&
      at >= prior.at &&
      prior.until > at &&
      localDay(country, prior.at) === localDay(country, at)
    )
      return { ...(await prior.promise), cached: true }
    const entry = { at, until: at + 600000 }
    entry.promise = sample(country, key, at, fetchImpl, expanded)
      .then((value) => ({
        ...value,
        policy: 'published-this-year-v1',
        at: new Date(at).toISOString(),
        key,
      }))
      .catch((e) => {
        entry.until = at + (e?.publicCode === 'rateLimited' ? 600000 : 60000)
        const code = e?.publicCode || e?.message
        return {
          key,
          policy: 'published-this-year-v1',
          at: new Date(at).toISOString(),
          error: [
            'insightNetwork',
            'insightTimeout',
            'insightHttp',
            'badResponse',
            'forbidden',
            'rateLimited',
            'insightFeed',
          ].includes(code)
            ? code
            : 'badResponse',
        }
      })
    cache.set(id, entry)
    return entry.promise
  }
}

export function uniqueListings(parts) {
  const byUrl = new Map()
  for (const key of catalogs) {
    const p = parts[key]
    if (!p || p.error || p.outdated) continue
    for (const item of p.items) {
      const id = item.url.replace(/\/$/, '')
      const prev = byUrl.get(id)
      // Prefer the most recent observation, retaining a same-day publication position.
      const next = prev && prev.at >= p.at ? prev : { ...item, shop: p.name, at: p.at, source: key }
      byUrl.set(id, { ...next, rank: item.rank || prev?.rank || null })
    }
  }
  return [...byUrl.values()]
}
export function selectionHistory(history = [], day, parts, country) {
  const current = Object.fromEntries(
    Object.entries(parts).filter(([, p]) => localDay(country, Date.parse(p.at)) === day),
  )
  // Aggregate once per local day. Never sum overlapping 14-day discussion windows.
  const groups = publicRows(current, [])
  const topics = groups
    .filter((g) => g.category !== 'other' && g.priced)
    .map((g) => [g.label, g.low, g.high, g.priced])
  return [
    ...history.filter(
      (h) => h.day.slice(0, 4) === day.slice(0, 4) && h.day < day && h.day >= shiftDay(day, -13),
    ),
    {
      day,
      topics,
      // Compare the exact same product URL, never two different variants in the same group.
      quotes: uniqueListings(current)
        .filter((x) => x.available && x.price > 0)
        .map((x) => [hash(x.url.replace(/\/$/, '')), x.price]),
    },
  ].slice(-14)
}
// Distinct public observations never become NOON traffic, verified local residents, or sales.
export function publicRows(snapshot, topics) {
  const groups = new Map()
  const unique = uniqueListings(snapshot)
  for (const key of openSources) {
    const part = snapshot[key]
    if (!part || part.error || part.outdated) continue
    const isCatalog = catalogs.includes(key)
    if (
      isCatalog &&
      key !== catalogs.find((k) => snapshot[k] && !snapshot[k].error && !snapshot[k].outdated)
    )
      continue
    for (const item of isCatalog ? unique : part.items) {
      if (!item.label && !isCatalog) continue
      const label = item.label || item.title
      const g = groups.get(label) || {
        label,
        ar: item.ar || label,
        category: item.category || 'other',
        sources: [],
        merchants: [],
        inquiryChannels: [],
        cheapest: null,
        priced: 0,
        ranks: {},
        prices: [],
        listings: 0,
        available: 0,
        mentions: 0,
        buy: 0,
        complaint: 0,
        terms: [],
      }
      const channel = isCatalog ? item.source : key
      if (!g.sources.includes(channel)) g.sources.push(channel)
      if (item.buy > 0 && !g.inquiryChannels.includes(channel)) g.inquiryChannels.push(channel)
      if (isCatalog) {
        if (!g.merchants.includes(item.shop)) g.merchants.push(item.shop)
        if (item.rank) g.ranks[item.shop] = Math.min(g.ranks[item.shop] || Infinity, item.rank)
        g.listings++
        if (item.available) {
          g.available++
          if (item.price > 0) {
            if (!g.prices.length || item.price < Math.min(...g.prices))
              g.cheapest = { url: item.url, shop: item.shop, title: item.title }
            g.prices.push(item.price)
            g.priced++
          }
        }
      } else if (key === 'trends') g.terms.push(item.term)
      else for (const k of ['mentions', 'buy', 'complaint']) g[k] += item[k]
      groups.set(label, g)
    }
  }
  return [...groups.values()]
    .map(({ prices, ...g }) => {
      const topic = topics.find(
        (t) => t.label === g.label && t.sources.some((s) => s === 'noon_ads' || s === 'noon_search'),
      )
      const low = prices.length ? Math.min(...prices) : null,
        high = prices.length ? Math.max(...prices) : null
      prices.sort((a, b) => a - b)
      const mid = Math.floor(prices.length / 2)
      const median = prices.length
        ? Math.round(((prices[mid] + prices[prices.length - 1 - mid]) / 2) * 1000) / 1000
        : null
      const action =
        g.complaint >= 3 && g.complaint / g.mentions >= 0.4
          ? 'risk'
          : g.buy >= 2 &&
              g.buy > g.complaint &&
              g.buy / g.mentions >= 0.3 &&
              (topic || g.terms.length || g.inquiryChannels.length >= 2)
            ? 'verify'
            : !g.mentions && !g.terms.length && !topic && g.listings
              ? low == null
                ? 'unpriced'
                : 'price'
              : 'observe'
      return { ...g, low, high, median, action, noon: !!topic }
    })
    .sort(
      (a, b) =>
        Number(b.action === 'verify') - Number(a.action === 'verify') ||
        Number(b.action === 'risk') - Number(a.action === 'risk') ||
        b.buy - a.buy ||
        b.mentions - a.mentions ||
        b.priced - a.priced ||
        b.listings - a.listings,
    )
}
export function publicSummary(snapshot, groups, lang) {
  const ok = Object.values(snapshot).filter((x) => !x.error && !x.outdated && x.scope !== 'global')
  if (!ok.length) return ''
  const posts = groups.reduce((total, g) => total + g.mentions, 0)
  const price = groups.filter((g) => g.low != null).length
  const errors = Object.values(snapshot).filter((x) => x.error).length
  return lang === 'ar'
    ? '\nمصادر عامة محدثة ' +
        ok.length +
        '، نقاشات مرتبطة بمنتج ' +
        posts +
        '، مجموعات بسعر متاح ' +
        price +
        '، تعذر تحديث ' +
        errors +
        '. ليست مبيعات.'
    : '\n今日公开来源更新 ' +
        ok.length +
        ' 项，识别商品讨论 ' +
        posts +
        ' 条，取得在售报价的商品分组 ' +
        price +
        ' 个，读取失败 ' +
        errors +
        ' 项。讨论和标价不能代替销量。'
}

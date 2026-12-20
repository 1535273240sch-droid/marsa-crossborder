import { discussionProduct } from './insight-rank.mjs'
import { digits } from './domain.mjs'

// A row is a licensed, de-identified excerpt, never a user, thread, or estimated sale.
export const discussionHeaders = ['country', 'platform', 'date', 'text']
export const platforms = ['youtube', 'tiktok', 'instagram', 'facebook', 'snapchat', 'reddit', 'x', 'forum']
const dateOf = (ms) => new Date(ms).toISOString().slice(0, 10)
export const shiftDay = (day, n) => dateOf(Date.parse(day) + n * 86400000)
const painRules = [
  ['battery', /battery|charge dies|بطاري|شحن|电池|续航|耗电|没电/],
  ['heat', /overheat|too hot|burning|حراره|حار جدا|يسخن|过热|发烫|太热/],
  ['size', /too (small|big)|doesn t fit|مقاس|حجم|尺寸|太小|太大/],
  ['price', /expensive|overpriced|غالي|سعر مرتفع|贵|价格高/],
  ['quality', /quality|broke|broken|flimsy|جوده|ينكسر|مكسور|质量|坏了|易碎/],
  ['noise', /noise|noisy|loud|صوته عالي|ضجيج|噪音|太吵/],
]
function classify(v) {
  const unhappy =
    /\b(not (good|worth|recommend|working)|too (small|big|hot)|worst|poor|bad|hate|terrible|broken|broke|overheat\w*|flimsy|overpriced|expensive|noisy|disappointed|stopped working|doesn t (work|fit)|do not buy|don t buy|avoid buying)\b|لا انصح|لا تشتري|ما انصح|ما يشتغل|سيء|سيئ|رديء|خرب|غالي|ينكسر|مكسور|يسخن|صوته عالي|不推荐|别买|不要买|很差|太贵|坏了|太吵|不耐用|过热|发烫|太小|太大|不合适|续航差/.test(
      v,
    )
  if (unhappy) return { tone: 'complaint', pain: painRules.find(([, re]) => re.test(v))?.[0] || 'other' }
  const negated =
    /\b(not|never|don t|won t|no need|can t|cannot)\b|لا اريد|ما ودي|مب محتاج|مو محتاج|ما احتاج|ما ابا|ما ابي|ما ابغي|لا احتاج|مش عايز|لا اشتري|لن اشتري|ما راح اشتري|不想|不买|不要|不需要|不打算|没打算/.test(
      v,
    )
  if (
    !negated &&
    /\b(where (can i |to |do i )?(buy|order|get|find)|want (to buy|to order|a |an )|need (a |an |to buy)|looking (?:to buy|for)|any recommendations for|where sells|where can i purchase|anyone know where (?:to|i can)|how much(?: is| are| for| does| would| do|$)|price please|anyone selling)\b|وين (القي|احصل|اشتري|اباع)|من وين|ابي اشتري|ابغي|ابغى|اريد اشتري|اين (اجد|اشتري)|بكم|كم سعر|ادور علي|ادور (?:لي )?|ابا اشتري|محتاج اشتري|ودي اشتري|ناوي اشتري|كم يكلف|كم حق|وين القاه|وين الاقي|شو احسن|وش افضل|哪里买|哪儿买|怎么买|求购|想买|多少钱|求链接|想入手/.test(
      v,
    )
  )
    return { tone: 'buy' }
  if (
    !negated &&
    /\b(love|liked|excellent|great|recommend|amazing|works well|good)\b|انصح|رائع|ممتاز|احب|好用|喜欢|很棒|推荐/.test(
      v,
    )
  )
    return { tone: 'praise' }
  return { tone: 'neutral' }
}
function productTone(term, product) {
  const result = classify(term)
  if (result.tone === 'neutral') return result
  // A distant price or request in a separate clause cannot describe this product.
  const words = term.split(' ')
  if (words.length <= 14) return result
  for (let i = 0; i + 14 <= words.length; i++) {
    const window = words.slice(i, i + 14).join(' ')
    if (classify(window).tone === result.tone && discussionProduct(window)?.label === product.label)
      return classify(window)
  }
  return { tone: 'neutral' }
}
function invalid(code, row) {
  throw Object.assign(Error(code), { code, row })
}
export function parseDiscussions(matrix, country, today, fingerprint) {
  if (!Array.isArray(matrix) || matrix.length < 2 || matrix.length > 2001) invalid('socialSize')
  const [h, ...data] = matrix
  if (!Array.isArray(h) || h.length !== 4 || !discussionHeaders.every((k, i) => k === h[i]))
    invalid('socialHeader')
  const unique = new Map()
  let unmatched = 0,
    ads = 0,
    duplicates = 0
  for (const [index, line] of data.entries()) {
    const n = index + 2
    if (!Array.isArray(line) || line.length !== 4 || !line.every((s) => typeof s === 'string'))
      invalid('socialRow', n)
    const [market, platform, date, excerpt] = line.map((x) => x.trim())
    if (country !== market || !platforms.includes(platform)) invalid('socialRow', n)
    if (
      !/^\d{4}-\d\d-\d\d$/.test(date) ||
      !Number.isFinite(Date.parse(date)) ||
      shiftDay(date, 0) !== date ||
      date > today ||
      date < shiftDay(today, -13)
    )
      invalid('socialDate', n)
    const raw = digits(excerpt.normalize('NFKC'))
    if (
      !raw ||
      raw.length > 480 ||
      /[\p{Cc}\p{Cf}<>@]|https?:|www\.|(?:^|\s)[\w.-]+\.(?:com|org|net|sa|ae)\b|(?:\d[\W_]*){7,}|^\s*[+=-]|(?:whatsapp|telegram|واتساب|微信|手机号|邀请码)/iu.test(
        raw,
      )
    )
      invalid('socialSensitive', n)
    const term = raw
      .toLowerCase()
      .replace(/[\p{M}ـ]/gu, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
    if (
      /\b(sponsored|coupon|discount code|promo code|affiliate|use code|paid partnership)\b|اعلان مدفوع|اشتري الان|اطلب الان|شحن مجاني|متوفر لدينا|كود خصم|优惠码|折扣码|广告合作/.test(
        term,
      )
    ) {
      ads++
      continue
    }
    const product = discussionProduct(term)
    if (!product) {
      unmatched++
      continue
    }
    const id = fingerprint(JSON.stringify([country, platform, date, term]))
    if (unique.has(id)) {
      duplicates++
      continue
    }
    unique.set(id, { id, date, platform, ...product, ...productTone(term, product) })
  }
  const rows = [...unique.values()]
  if (!rows.length) invalid('socialEmpty')
  const dates = rows.map((r) => r.date).sort()
  return {
    rows,
    from: dates[0],
    to: dates.at(-1),
    summary: { input: data.length, accepted: rows.length, duplicates, ads, unmatched },
  }
}

export function summarizeDiscussions(batches, day) {
  const seen = new Set(),
    groups = new Map()
  const start = shiftDay(day, -6),
    prior = shiftDay(day, -13)
  let duplicates = 0
  for (const batch of batches) {
    for (const r of batch.rows) {
      if (r.date > day || r.date < prior) continue
      if (seen.has(r.id)) {
        duplicates++
        continue
      }
      seen.add(r.id)
      const g = groups.get(r.label) || {
        label: r.label,
        ar: r.ar,
        category: r.category,
        mentions: 0,
        previous: 0,
        buy: 0,
        praise: 0,
        complaint: 0,
        neutral: 0,
        pains: {},
        channels: {},
        timeline: Array(14).fill(0),
      }
      groups.set(r.label, g)
      g.timeline[(Date.parse(r.date) - Date.parse(prior)) / 86400000]++
      if (r.date < start) {
        g.previous++
        continue
      }
      g.mentions++
      g[r.tone]++
      if (r.pain) g.pains[r.pain] = (g.pains[r.pain] || 0) + 1
      g.channels[r.platform] = (g.channels[r.platform] || 0) + 1
    }
  }
  const items = [...groups.values()]
    .filter((x) => x.mentions > 0)
    .map((g) => {
      const risk = g.complaint >= 3 && g.complaint / g.mentions >= 0.4
      const interest = g.mentions >= 5 && g.buy >= 2 && g.buy / g.mentions >= 0.3 && g.buy > g.complaint
      const verdict = risk ? 'risk' : interest ? 'interest' : 'observe'
      const change = g.previous >= 3 ? Math.round((100 * (g.mentions - g.previous)) / g.previous) : null
      return { ...g, verdict, change }
    })
    .sort((a, b) => b.mentions - a.mentions || b.buy - a.buy || a.label.localeCompare(b.label))
  return { start, end: day, prior, duplicates, items }
}

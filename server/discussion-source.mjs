import { parseDiscussions, discussionHeaders, shiftDay } from '../src/discussions.mjs'
import { hash, fail } from './store.mjs'

export function discussionBatch(owner, country, day, source, matrix) {
  try {
    const result = parseDiscussions(matrix, country, day, (body) => hash(owner + '|' + body))
    return { ...result, source, social: true, rows: result.rows.map((r) => ({ ...r, source, country })) }
  } catch (e) {
    if (/^social(?:Header|Row|Sensitive|Size|Empty|Date)$/.test(e.code)) fail(e.code, { row: e.row })
    throw e
  }
}
export function examples(country, day) {
  const rows = [discussionHeaders]
  const add = (platform, ago, text) => rows.push([country, platform, shiftDay(day, -ago), text])
  add('youtube', 12, 'I use a portable fan')
  add('forum', 10, 'مروحة محمولة ممتازة')
  add('youtube', 8, 'mini fan at home')
  add('forum', 6, 'مروحة محمولة للرحلات')
  add('youtube', 5, 'Where can I buy a portable fan?')
  add('forum', 4, 'كم سعر مروحة محمولة؟')
  add('tiktok', 3, 'I love my handheld fan')
  add('youtube', 2, 'Looking for a mini fan for travel')
  add('forum', 1, 'وين اشتري مروحة يد')
  add('youtube', 0, 'portable fan works well')
  add('tiktok', 0, 'مروحة صغيرة ممتازة')
  add('youtube', 0, 'Portable fan is too noisy')
  add('tiktok', 1, 'My power bank stopped working')
  add('forum', 2, 'باور بانك غالي')
  add('youtube', 4, 'Power bank battery is terrible')
  add('forum', 0, 'شاحن متنقل يسخن')
  add('youtube', 0, 'Do not buy this power bank')
  add('forum', 0, 'I need a power bank for travel')
  add('tiktok', 1, 'Where to buy a car sun shade?')
  add('forum', 0, 'مظلة سيارة ممتازة')
  add('youtube', 0, 'car sun shade works well')
  add('forum', 0, 'اريد اشتري مظلة سيارة')
  add('youtube', 0, 'I want to buy a car sunshade')
  add('forum', 1, 'I like this cat brush')
  add('youtube', 0, 'Looking for a cat brush')
  add('forum', 0, 'Power bank coupon code')
  add('youtube', 0, 'portable fan is too noisy!')
  add('forum', 0, 'What is the weather forecast?')
  return rows
}
export function discussionSummary(data, lang) {
  const leader = data.items[0]
  if (!leader) return ''
  const risk = data.items.find((x) => x.verdict === 'risk')
  if (lang === 'ar')
    return (
      '\nأكثر المنتجات ذكراً في عينة الأسبوع «' +
      leader.ar +
      '» (' +
      leader.mentions +
      ')، منها ' +
      leader.buy +
      ' استفسارات شراء. ' +
      (risk ? 'راجع شكاوى «' + risk.ar + '» قبل الاختيار. ' : '') +
      'هذه إشارات نقاش وليست مبيعات.'
    )
  return (
    '\n近 7 天样本中「' +
    leader.label +
    '」讨论最多，共 ' +
    leader.mentions +
    ' 条，含 ' +
    leader.buy +
    ' 条求购或询价。' +
    (risk ? '「' + risk.label + '」投诉集中，先核实问题。' : '') +
    '讨论数不能代替订单量。'
  )
}

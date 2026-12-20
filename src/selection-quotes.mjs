import { numberOrNull } from './domain.mjs'
import { economics, validField } from './selection.mjs'
import { nameFor, labelFor, costUnit } from './selection-book.mjs'
import { marketBook } from './market-book.mjs'

// A blank row can be left for a future quotation. A partially filled quote must be corrected.
export const quoteFields = ['spec', 'price', 'purchase', 'fx', 'freight', 'other', 'fee', 'vat', 'target']
export function quoteHeader(lang, currency) {
  const ar = lang === 'ar'
  return [
    ...(ar ? ['السوق', 'المنتج'] : ['市场', '商品主题']),
    ...quoteFields.map(
      (key) => labelFor(lang, key) + (key === 'spec' ? '' : ' · ' + costUnit(key, currency)),
    ),
    ...(ar ? ['لا تعدّل · المعرّف', 'لا تعدّل · الإصدار'] : ['匹配码 · 保留原样', '版本 · 保留原样']),
  ]
}
export const eligibleQuotes = (rows) => rows.filter((r) => r.fresh && !r.plan)
export function quoteTemplate(c, rows) {
  const list = eligibleQuotes(rows)
  if (!list.length || list.length > 200) throw Error('selectionFull')
  return marketBook(
    {
      [c.lang === 'ar' ? 'عروض الأسعار' : '询价试算']: [
        quoteHeader(c.lang, c.currency),
        ...list.map((r) => [
          c.country,
          nameFor(c.lang, r),
          ...quoteFields.map(() => null),
          r.key,
          r.version,
        ]),
      ],
    },
    c.lang === 'ar',
  )
}

export function checkQuotes(c, rows, matrix) {
  const problem = (code, line, key) => {
    throw Object.assign(Error(code), { line, key })
  }
  if (!Array.isArray(matrix) || matrix.length < 2 || matrix.length > 201) problem('size')
  const titles = matrix[0].map((x) => String(x ?? '').trim())
  const lang = ['zh', 'ar'].find(
    (l) => JSON.stringify(titles) === JSON.stringify(quoteHeader(l, c.currency)),
  )
  if (!lang) problem('header', 1)
  const index = new Map(eligibleQuotes(rows).map((row) => [row.key, row]))
  const quotes = [],
    seen = new Set()
  for (let i = 1; i < matrix.length; i++) {
    const values = Array.from(matrix[i], (x) => String(x ?? '').trim())
    const line = i + 1
    if (!values.some(Boolean)) continue
    if (values.slice(titles.length).some(Boolean)) problem('header', line)
    const start = quoteFields.length + 2
    if (!values.slice(2, start).some(Boolean)) continue
    const [key, version] = values.slice(start)
    const row = index.get(key)
    if (!row || row.version !== version || values[0] !== c.country || values[1] !== nameFor(lang, row))
      problem('changed', line)
    if (seen.has(key)) problem('duplicate', line)
    seen.add(key)
    const spec = values[2]
    if (
      !spec ||
      spec.length > 88 ||
      /[\p{Cc}\p{Cf}<>@]|^[=+]|https?:\/\/|(?:\d[\s()-]*){9,}|(?:bearer|token|password|secret)\s*[:= ]/iu.test(
        spec,
      )
    )
      problem('field', line, 'spec')
    const plan = { spec, stage: 'quote', confirmed: false }
    for (const [j, id] of quoteFields.entries()) {
      if (!j) continue
      const n = numberOrNull(values[2 + j])
      if (n == null || !validField(id, n)) problem('field', line, id)
      plan[id] = n
    }
    const calc = economics(plan)
    quotes.push({ key, version, plan, calc, line, label: nameFor(c.lang, row) })
  }
  if (!quotes.length) problem('empty')
  return quotes
}

import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import { hash, strict } from './store.mjs'
import {
  adEconomics,
  economics,
  planFields,
  validField,
  stages,
  priority,
  decide,
} from '../src/selection.mjs'
import { discussionProduct } from '../src/insight-rank.mjs'
import { shiftDay } from '../src/discussions.mjs'

const quantity = (name) =>
  z
    .number()
    .finite()
    .refine((v) => validField(name, v))
    .nullable()
    .default(null)
const noExternalData = (n) =>
  z
    .string()
    .trim()
    .max(n)
    .refine(
      (v) =>
        !/[\p{Cc}\p{Cf}<>@]|https?:\/\/|(?:\d[\s()-]*){9,}|(?:bearer|token|password|secret)\s*[:= ]/iu.test(
          v,
        ),
    )
    .default('')
const schema = z
  .object({
    stage: z.enum(stages),
    spec: noExternalData(88),
    note: noExternalData(180),
    offer: z
      .string()
      .regex(/^offer_[A-Za-z0-9_-]{43}$/)
      .nullable()
      .default(null),
    confirmed: z.boolean().default(false),
    ...Object.fromEntries(Object.keys(planFields).map((k) => [k, quantity(k)])),
  })
  .strict()
  .refine((p) => !p.confirmed || p.spec.length > 0)
const kind = (scope) => 'selection-' + scope
export const plansOf = (s, owner, scope) => s.list(owner, kind(scope))
export const revisions = (plans) => plans.map((p) => [p.key, p.plan.revision])
// Resource keys are derived only from a market + standardized product topic, never post identifiers.
const reference = (prefix, value) => prefix + '_' + Buffer.from(hash(value), 'hex').toString('base64url')
const keyOf = (scope, label) => reference('topic', JSON.stringify([scope, label]))
// The same topic may represent a different SKU tomorrow. A manual confirmation
// is valid for the product and offer it referred to, never for a whole category.
// Without a SKU, a keyword is ambiguous. Tie it to its report window as well.
const identity = (row, offer) =>
  reference(
    'item',
    JSON.stringify([
      row.key,
      row.category,
      row.product?.id,
      row.product?.name,
      offer?.ref,
      offer?.title,
      row.orderEvidence
        ? [
            row.metricSource,
            row.metricSku,
            row.metricTerm,
            ...(row.metricSku ? [] : [row.metricFrom, row.metricDate]),
          ]
        : null,
    ]),
  )
const textMatch = (a, b) => a.normalize('NFKC').toLowerCase().includes(b.normalize('NFKC').toLowerCase())
const dayIn = (at, country) =>
  new Date(Date.parse(at) + (country === 'SA' ? 3 : 4) * 3600000).toISOString().slice(0, 10)

export function quoteHistory(listings, history) {
  const prev = new Map()
  for (const day of history) {
    for (const [ref, price] of day.quotes || []) prev.set(ref, { day: day.day, price })
  }
  return listings.map((offer) => {
    const url = offer.url.replace(/\/$/, '')
    const ref = reference('offer', url)
    const last = prev.get(hash(url))
    return { ...offer, ref, ...(last ? { last } : {}) }
  })
}

function allowed(x, filters) {
  if (filters.category !== 'all' && filters.category !== x.category) return false
  if (filters.categories && !filters.categories.includes(x.category)) return false
  if (
    filters.query &&
    ![
      x.label,
      x.ar,
      x.term,
      ...x.terms,
      x.product?.name,
      x.plan?.spec,
      ...x.offers.map((o) => o.title),
    ].some((value) => value && textMatch(value, filters.query))
  )
    return false
  if (
    !x.topicId &&
    (filters.white || filters.maxCost != null || filters.minMargin != null || filters.minScore > 0)
  )
    return false
  return true
}

export function buildSelection({
  scope,
  day,
  country,
  demo,
  filters,
  openGroups,
  listings,
  topics,
  discussions,
  plans,
  products,
}) {
  const byLabel = new Map()
  const ensure = ({ label, category, ar }) => {
    if (!byLabel.has(label))
      byLabel.set(label, {
        key: keyOf(scope, label),
        label,
        ar: ar || discussionProduct(label)?.ar || label,
        category,
        terms: [],
        sources: [],
        offers: [],
        fresh: false,
        plan: null,
      })
    const row = byLabel.get(label)
    if (row.category !== category && category !== 'other' && row.category !== 'other')
      row.sourceConflict = true
    if (row.category === 'other') row.category = category
    return row
  }
  for (const group of openGroups) {
    const row = ensure(group)
    row.fresh = true
    const { prices, cheapest, ...evidence } = group
    row.public = evidence
    row.sources.push(...group.sources)
    row.terms.push(...group.terms)
  }
  for (const o of listings) byLabel.get(o.label || o.title)?.offers.push(o)
  for (const x of discussions.items) {
    const row = ensure(x)
    row.fresh = true
    row.licensed = {
      mentions: x.mentions,
      buy: x.buy,
      complaint: x.complaint,
      channels: Object.keys(x.channels),
      pains: x.pains,
      verdict: x.verdict,
      change: x.change,
    }
    row.sources.push(demo ? 'social_demo' : 'social')
  }
  const inventory = new Map(products.map((p) => [p.id, p]))
  // An undated record and a total spanning two years cannot support a current-year claim.
  const inYear = (...stamps) =>
    stamps.some(Boolean) &&
    stamps.filter(Boolean).every((stamp) => {
      if (!Number.isFinite(Date.parse(stamp))) return false
      const local = stamp.length > 10 ? dayIn(stamp, country) : stamp
      return local <= day && local.slice(0, 4) === day.slice(0, 4)
    })
  for (const topic of topics) {
    if (topic.reasons.includes('news') || topic.reasons.includes('unclear')) continue
    if (topic.category === 'other' && !topic.product && !topic.orders) continue
    if (topic.sources.every((k) => k === 'google_rss' || k === 'suggest') && !byLabel.has(topic.label))
      continue
    const row = ensure(topic)
    row.fresh = true
    row.topicId = topic.id
    row.term = topic.term
    row.terms.push(...topic.terms)
    row.sources.push(...topic.sources)
    row.score = topic.score
    row.metricSource = topic.metricSource
    row.metricTerm = topic.metricTerm
    row.metricSku = topic.metricSku
    if (row.metricSource === (demo ? 'demo' : 'noon_ads')) row.ad = adEconomics(topic)
    row.metricDate = topic.metricDate || topic.metricTo
    row.metricFrom = topic.metricFrom
    row.orders = topic.orders
    row.clicks = topic.clicks
    row.unit = topic.unit
    row.volume = topic.volume
    row.searchSource = topic.searchSource
    row.reasons = topic.reasons
    row.orderEvidence =
      topic.orders > 0 &&
      topic.status !== 'watch' &&
      topic.metricSource === (demo ? 'demo' : 'noon_ads') &&
      inYear(topic.metricDate, topic.metricFrom, topic.metricTo)
    row.searchEvidence =
      topic.status !== 'watch' &&
      topic.searchSource === (demo ? 'demo' : 'noon_search') &&
      (topic.volume > 0 || topic.rank > 0) &&
      inYear(topic.searchDate, topic.searchFrom, topic.searchTo)
    if (topic.product) {
      row.product = topic.product
      row.matchBy = topic.matchBy
      const m = inventory.get(topic.product.id)?.market
      if (!demo && m?.country === country)
        row.inputHint = {
          price: m.sell,
          purchase: m.buyCNY,
          fx: m.fx,
          freight: m.shipping,
          other: m.extra,
          fee: m.feePct,
        }
    }
  }
  for (const saved of plans) {
    const row = ensure(saved)
    row.plan = saved.plan
    row.expiredPlan = saved.plan.day < shiftDay(day, -13) || saved.plan.day > day
    row.offerChanged =
      !!saved.plan.offer &&
      !row.offers.some(
        (o) => o.ref === saved.plan.offer && o.available && o.price > 0 && o.price === saved.plan.observed,
      )
    const chosen = row.offers.find((o) => o.ref === saved.plan.offer)
    row.itemChanged =
      !!saved.plan.confirmed && !row.offerChanged && saved.plan.identity !== identity(row, chosen)
    row.calc = economics(saved.plan)
  }
  const rows = []
  for (const row of byLabel.values()) {
    row.terms = [...new Set(row.terms)]
    row.sources = [...new Set(row.sources)]
    row.offers.sort(
      (a, b) => Number(b.available) - Number(a.available) || (a.price || Infinity) - (b.price || Infinity),
    )
    if (!allowed(row, filters)) continue
    const { decision, reasons } = decide(row)
    row.decision = decision
    row.reasons = reasons
    // Detect edits in another tab or changes to the evidence while the editor was open.
    row.version = reference('rev', JSON.stringify([row, day]))
    rows.push(row)
  }
  rows.sort(priority)
  return { day, country, demo, rows }
}

export function updateSelection(s, owner, scope, board, input, prior, at) {
  const current = board.rows.find((r) => r.key === input.key)
  strict(input.confirm === true && current && current.version === input.version, 'selectionConflict')
  const category = kind(scope)
  const old = s.byRef(owner, category, current.key)
  strict((old?.plan.revision || null) === (current.plan?.revision || null), 'selectionConflict')
  if (input.op === 'planRemove') {
    strict(old, 'selectionConflict')
    s.remove(owner, category, old.id)
    s.audit(owner, old.id, 'selectionRemoved', scope)
    return
  }
  strict(old || prior.length < 250, 'selectionFull')
  const parsed = schema.safeParse(input.plan)
  strict(parsed.success, 'selectionInvalid')
  const plan = parsed.data
  const chosen =
    plan.offer && current.offers.find((o) => o.ref === plan.offer && o.available && o.price > 0)
  strict(!plan.offer || chosen, 'selectionConflict')
  // A note edit cannot implicitly renew a stale comparison.
  strict(
    !plan.confirmed ||
      !(current.itemChanged || current.offerChanged || current.expiredPlan) ||
      input.reviewed === true,
    'selectionConflict',
  )
  const item = s.save(
    owner,
    category,
    {
      id: old?.id,
      key: current.key,
      label: current.label,
      ar: current.ar,
      category: current.category,
      plan: {
        ...plan,
        identity: plan.confirmed ? identity(current, chosen) : null,
        observed: chosen?.price ?? null,
        day: board.day,
        at: new Date(at).toISOString(),
        revision: randomUUID(),
      },
    },
    current.key,
  )
  s.audit(owner, item.id, 'selectionSaved', scope + ' ' + plan.stage)
}

// The caller wraps this operation in a single SQLite transaction. Each row is
// checked again inside the transaction. We never replace a previously saved plan.
export function addQuotes(s, owner, scope, board, input, prior, at) {
  const items = input.quotes
  strict(
    input.confirm === true && Array.isArray(items) && items.length > 0 && items.length <= 200,
    'selectionInvalid',
  )
  strict(prior.length + items.length <= 250, 'selectionFull')
  const seen = new Set()
  const eligible = new Set(board.rows.filter((r) => r.fresh && !r.plan).map((r) => r.key))
  for (const entry of items) {
    strict(eligible.has(entry?.key) && !seen.has(entry.key), 'selectionConflict')
    seen.add(entry.key)
    const parsed = schema.safeParse(entry.plan)
    strict(
      parsed.success &&
        parsed.data.stage === 'quote' &&
        parsed.data.spec &&
        !parsed.data.confirmed &&
        !parsed.data.offer &&
        !parsed.data.note &&
        economics(parsed.data).ready,
      'selectionInvalid',
    )
    updateSelection(
      s,
      owner,
      scope,
      board,
      { op: 'planSave', key: entry.key, version: entry.version, plan: parsed.data, confirm: true },
      prior,
      at,
    )
  }
  return items.length
}

// Compact snapshots retain the rationale and declared scenario, not the operator's private notes.
export function selectionBrief(board, perCategory) {
  const counts = {}
  const shown = new Map()
  const items = []
  for (const x of board.rows) {
    if (!x.fresh || x.plan?.stage === 'paused') continue
    counts[x.decision] = (counts[x.decision] || 0) + 1
    const n = shown.get(x.category) || 0
    if (n >= perCategory || items.length >= 30) continue
    shown.set(x.category, n + 1)
    items.push({
      label: x.label,
      ar: x.ar,
      category: x.category,
      decision: x.decision,
      reasons: x.reasons,
      sources: x.sources,
      orders: x.orders,
      metricSource: x.metricSource,
      median: x.public?.median,
      buy: x.licensed?.buy,
      publicBuy: x.public?.buy,
      margin: x.calc?.margin,
      ceiling: x.calc?.ceiling,
      stage: x.plan?.stage,
    })
  }
  return { day: board.day, counts, items }
}

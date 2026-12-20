import { categories, currencies, csv, cleanProductUrl, numberOrNull } from './domain.mjs'

// Only explicitly saved public product fields. No page bodies, account state or service keys.
export const draftKey = 'marsa-product-drafts-v1'
const fields = [
  'source',
  'sourceId',
  'name',
  'category',
  'price',
  'max',
  'currency',
  'moq',
  'brand',
  'spec',
  'image',
  'url',
  'sourceTime',
]
const fail = (code) => {
  throw Object.assign(new Error(code), { code })
}
function product(input) {
  const p = Object.fromEntries(fields.map((k) => [k, String(input[k] ?? '').trim()]))
  p.url = cleanProductUrl(p.url)
  p.image = p.image.startsWith('https://') ? cleanProductUrl(p.image) : ''
  p.sourceTime ||= new Date().toISOString()
  if (
    !p.name ||
    !p.source ||
    (!p.sourceId && !p.url) ||
    !categories.includes(p.category) ||
    !Number.isFinite(Date.parse(p.sourceTime)) ||
    (p.currency && !currencies.includes(p.currency)) ||
    (p.price && !p.currency) ||
    (p.max && (!p.price || numberOrNull(p.max) < numberOrNull(p.price))) ||
    (p.moq && (!Number.isInteger(numberOrNull(p.moq)) || numberOrNull(p.moq) < 1))
  )
    fail('invalid')
  for (const [k, length] of Object.entries({
    source: 80,
    sourceId: 240,
    name: 180,
    brand: 180,
    spec: 240,
    image: 1800,
    url: 1800,
    sourceTime: 50,
  })) {
    if (p[k].length > length) fail('invalid')
  }
  for (const k of ['price', 'max', 'moq']) {
    if (p[k] && (numberOrNull(p[k]) === null || numberOrNull(p[k]) > 1e9)) fail('invalid')
  }
  return p
}
export function updateDrafts(rows, items, removed = []) {
  const discard = new Set(removed)
  const changes = new Map()
  for (const row of [
    ...rows.filter((r) => !discard.has(r.id)),
    ...items.map((item) => ({ id: crypto.randomUUID(), item: product(item) })),
  ]) {
    const key = JSON.stringify([row.item.source, row.item.sourceId || row.item.url])
    changes.set(key, row)
  }
  if (changes.size > 100) fail('draftFull')
  return [...changes.values()]
}
export function exportDrafts(rows) {
  return csv(
    rows.map((r) => product(r.item)),
    fields,
  )
}
export async function loadDrafts() {
  const saved = (await chrome.storage.local.get(draftKey))[draftKey] ?? []
  if (!Array.isArray(saved)) fail('draftFailed')
  return saved.map(({ id, item }) => ({ id, item: product(item) }))
}
export function changeDrafts(items, removed = []) {
  return navigator.locks.request(draftKey, async () => {
    const rows = updateDrafts(await loadDrafts(), items, removed)
    await chrome.storage.local.set({ [draftKey]: rows })
    return rows
  })
}

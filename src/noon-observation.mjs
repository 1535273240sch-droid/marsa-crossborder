// Shared contract between the isolated content script, service worker and loopback service.
// Only business identifiers, aggregate numbers and allowlisted, typed list rows. No page URL or free text.
import { cleanModules } from './noon-modules.mjs'
export const observationKey = 'marsa-noon-current-v1'
export const pauseKey = 'marsa-noon-paused-v1'
export const maxObservationAge = 90000
const storeCode = /^STR[0-9]{1,15}-N(AE|SA)$/
const projectCode = /^PRJ[0-9]{1,15}$/
const keys = ['sales', 'adSales', 'units', 'impressions', 'live', 'conversion', 'pending']
const exact = (v, names) =>
  v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).every((k) => names.includes(k))
export function storePath(raw) {
  try {
    const u = new URL(raw)
    if (
      u.protocol !== 'https:' ||
      u.port ||
      u.username ||
      u.password ||
      /\/(?:login|logout|signin|sign-in|auth|callback|password|reset)(?:\/|$)/i.test(u.pathname)
    )
      return null
    if (u.hostname === 'welcome.noon.partners') return { view: 'welcome' }
    if (u.hostname !== 'noon-store.noon.partners') return null
    const path = u.pathname.match(
      /^\/(?:(?:en|ar|zh)(?:-(?:ae|sa))?\/)?(STR\d{1,15}-N(AE|SA))\/(home|guide)\/?$/i,
    )
    if (!path) return null
    return {
      view: 'store',
      store: path[1].toUpperCase(),
      country: path[2].toUpperCase(),
      page: path[3].toLowerCase(),
    }
  } catch {
    return null
  }
}
export function cleanObservation(data) {
  if (!data) return null
  if (
    data.view === 'welcome' &&
    exact(data, ['view', 'stores']) &&
    Array.isArray(data.stores) &&
    data.stores.length > 0 &&
    data.stores.length <= 50 &&
    data.stores.every((s) => typeof s === 'string' && storeCode.test(s))
  )
    return { view: 'welcome', stores: [...new Set(data.stores)].sort() }
  if (
    !exact(data, ['view', 'store', 'project', 'metrics', 'modules']) ||
    data.view !== 'store' ||
    typeof data.store !== 'string' ||
    !storeCode.test(data.store) ||
    typeof data.project !== 'string' ||
    !projectCode.test(data.project)
  )
    return null
  const metrics = {}
  if (data.metrics !== undefined) {
    if (!exact(data.metrics, keys)) return null
    for (const [k, x] of Object.entries(data.metrics)) {
      if (
        !Number.isFinite(x) ||
        x < 0 ||
        x > 1e12 ||
        (k === 'conversion' && x > 100) ||
        (!['sales', 'adSales', 'conversion'].includes(k) && !Number.isInteger(x))
      )
        return null
      metrics[k] = x
    }
  }
  const result = { view: 'store', store: data.store, project: data.project, metrics }
  if (data.modules !== undefined) {
    result.modules = cleanModules(data.modules, region(data.store).country)
    if (!result.modules) return null
  }
  return result
}
export function observationFrom(raw, data) {
  const path = storePath(raw),
    v = cleanObservation(data)
  if (!v || v.modules || !path || v.view !== path.view || (v.view === 'store' && v.store !== path.store))
    return null
  return v
}
export function region(store) {
  const country = typeof store === 'string' && store.match(storeCode)?.[1]
  return country ? { country, currency: country === 'AE' ? 'AED' : 'SAR' } : null
}
export function matchingShop(shops, current) {
  const v = cleanObservation(current)
  if (v?.view !== 'store') return null
  const { currency, country } = region(v.store)
  const matches = shops.filter(
    (s) =>
      s.platform === 'Noon' &&
      s.currency === currency &&
      !s.noonFixture &&
      (s.noon
        ? s.noon.project === v.project &&
          s.noon.country === country &&
          [v.store, v.store.split('-')[0]].includes(s.noon.store)
        : s.code === v.store && s.browserProject === v.project),
  )
  return matches.length === 1 ? matches[0] : null
}
export function fromDashboard(raw, summary, visibleLinks, visibleProjects) {
  const path = storePath(raw)
  if (!path || !summary || summary.denied || summary.unknown || summary.busy) return null
  if (path.view === 'welcome' && summary.view === 'welcome') {
    const stores = [
      ...new Set(
        visibleLinks
          .map(storePath)
          .filter((p) => p?.view === 'store' && p.page === 'home')
          .map((p) => p.store),
      ),
    ]
    return cleanObservation({ view: 'welcome', stores })
  }
  if (
    path.view !== 'store' ||
    path.country !== summary.country ||
    summary.view !== (path.page === 'home' ? 'dashboard' : 'guide')
  )
    return null
  const projects = new Set()
  // The official store switcher can render the selected project entirely as an icon.
  // Allow only the visible, validated project code. Never save the query string.
  const selected = new URL(raw).searchParams.getAll('project')
  if (selected.length > 1 || (selected.length && !projectCode.test(selected[0]))) return null
  if (selected.length) projects.add(selected[0])
  for (const text of visibleProjects) {
    for (const found of text.matchAll(/\bPRJ\d{1,15}\b/gi)) projects.add(found[0].toUpperCase())
  }
  if (projects.size !== 1) return null
  return cleanObservation({
    view: 'store',
    store: path.store,
    project: [...projects][0],
    metrics: summary.metrics || {},
  })
}

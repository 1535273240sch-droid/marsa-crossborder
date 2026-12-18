import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { readConfig } from '../server/config.mjs'
import { apiClient } from '../server/noon-api.mjs'
import { permissions, pullSource } from '../server/market-live.mjs'
import { desktopAuth } from '../server/market-oauth.mjs'

const pass = '通过',
  failed = '失败',
  denied = '缺授权',
  empty = '无有效数据'
const countries = ['SA', 'AE']
const samples = { SA: 'مصباح مكتب', AE: 'desk lamp' }
const labels = { collect: 'Google Trends', suggest: 'Google Ads', feed: '授权网关' }

// Only fixed status labels leave this module. In particular do not log thrown
// config, provider or validation errors, which may contain private identifiers.
async function check(run) {
  try {
    return (await run()) ? pass : empty
  } catch (error) {
    if (['fAuth', 'upstreamAuth', 'notConfigured', 'forbidden'].includes(error?.publicCode)) return denied
    if (error?.publicCode === 'insightEmpty' || error?.message === 'insightEmpty') return empty
    return failed
  }
}

async function checkAll(items, run) {
  if (!items.length) return denied
  const outcomes = new Set()
  for (const item of items) outcomes.add(await check(() => run(item)))
  return [denied, failed, empty, pass].find((value) => outcomes.has(value))
}

async function merchant(binding, timeout, client) {
  // Both calls share apiClient's short-lived login. Never request an export,
  // fetch its contents, inspect orders or invoke operations from binding.writes.
  const api = client(binding, timeout)
  const catalog = await api.reportTypes()
  const warehouses = await api.warehouses()
  const matched = warehouses.filter((w) => w?.warehouse_code === binding.warehouse)
  if (matched.length !== 1 || matched[0].is_active !== true) return false
  const warehouse = matched[0]
  if (warehouse.country_code && warehouse.country_code.toUpperCase() !== binding.country) return false
  const system = String(warehouse.fulfillment_system_code || '')
    .toLowerCase()
    .replace(/[-_ ]/g, '')
  if (system !== binding.system.toLowerCase()) return false
  return (
    Array.isArray(catalog?.export_categories) &&
    (binding.marketReports || []).every((spec) =>
      catalog.export_categories.some((x) => x?.export_category_code === spec.code),
    ) &&
    catalog.export_categories.some(
      (x) => typeof x?.export_category_code === 'string' && x.export_category_code.trim(),
    )
  )
}

function usable(result, op, country) {
  const sources = {
    collect: ['google_rss'],
    suggest: ['google_ads'],
    feed: ['noon_ads', 'noon_search', 'google_trends', 'custom'],
  }
  if (!sources[op].includes(result?.source) || !Array.isArray(result.rows) || !result.rows.length)
    return false
  const today = new Date(Date.now() + (country === 'SA' ? 3 : 4) * 3600000).toISOString().slice(0, 10)
  if (op === 'feed' && !(result.from <= result.to && result.to <= today)) return false
  return result.rows.every((row) => {
    if (
      row?.source !== result.source ||
      row.country !== country ||
      typeof row.term !== 'string' ||
      !row.term.trim()
    )
      return false
    if (op === 'suggest') return Number.isSafeInteger(row.volume) && row.volume >= 0
    if (op === 'collect') return Date.parse(row.observedAt) <= Date.now()
    return true // Feed rows and their units have already passed parseInsightTable.
  })
}

export async function verifyMarket({
  load = readConfig,
  client = apiClient,
  pull = pullSource,
  auth = desktopAuth,
  pause = delay,
} = {}) {
  const statuses = {}
  const finish = () => ({
    statuses,
    exitCode: Object.keys(statuses).length && Object.values(statuses).every((v) => v === pass) ? 0 : 1,
  })
  let cfg
  try {
    cfg = load()
    if (cfg.sandbox || !cfg.market) throw Error()
  } catch {
    statuses['配置'] = failed
    return finish()
  }
  const production = (cfg.noonAccounts ?? []).filter((b) => !b.writes?.includes('sandboxOrder'))
  statuses['NOON 报表目录和仓库'] = await checkAll(production, (b) => merchant(b, cfg.timeout, client))
  const probe = (op, country, owners) =>
    checkAll(owners, async (owner) => {
      const data = await pull(cfg, owner, country, op, op === 'suggest' ? samples[country] : undefined)
      return usable(data, op, country)
    })
  for (const country of countries)
    statuses[labels.collect + ' ' + country] = await probe(
      'collect',
      country,
      cfg.market.googleTrends ? [undefined] : [],
    )

  const google = cfg.market.googleAds
  let session
  try {
    if (google) session = auth(cfg)
    // A single customer and refresh token serve all owners of this connection.
    const owner = google?.owners[0]
    const allowed = owner && permissions(cfg, owner).suggest
    for (const country of countries) {
      if (allowed && country === 'AE') await pause(1100)
      statuses[labels.suggest + ' ' + country] = await probe('suggest', country, allowed ? [owner] : [])
    }
  } catch {
    statuses[labels.suggest] = failed
  } finally {
    session?.shutdown()
  }
  const gateway = cfg.market.keywordFeed
  if (gateway) {
    for (const country of countries)
      statuses[labels.feed + ' ' + country] = await probe('feed', country, [...new Set(gateway.owners)])
  }
  return finish()
}

if (import.meta.main ?? (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)) {
  process.exitCode = 1
  try {
    const { statuses, exitCode } = await verifyMarket()
    for (const [name, value] of Object.entries(statuses)) console.log(name + '　' + value)
    process.exitCode = exitCode
  } catch {
    console.log('核验　失败')
  }
}

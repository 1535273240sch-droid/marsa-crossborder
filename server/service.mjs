import { noonConnect } from './noon-connect.mjs'
import { cleanObservation, maxObservationAge, matchingShop, region } from '../src/noon-observation.mjs'
import { catalogRead } from './catalog-read.mjs'
import { z } from 'zod'
import { metaService } from './meta.mjs'
import { teamService } from './team.mjs'
import { insightService } from './insights.mjs'
import { modelHub } from './ai-model.mjs'
import { advisorService } from './advisor.mjs'
import { financeService } from './finance.mjs'
import { fulfillmentService } from './fulfillment.mjs'
import { noonService } from './noon.mjs'
import { commerce, dailyRates } from './commerce.mjs'
import {
  makeCatalog,
  makeShipping,
  active,
  request,
  parseRows,
  eligible,
  timestamp,
} from './connectors.mjs'
import { createJobs } from './jobs.mjs'
import { hash, strict, fail, now } from './store.mjs'
import { calculate, currencies, categories, starting, numberOrNull, csv } from '../src/domain.mjs'
import { capabilities } from './config.mjs'
import { sheetWrites } from './sheet-writes.mjs'
const settings = z.object({
  lang: z.enum(['zh', 'ar']),
  categories: z.array(z.enum(categories)).max(categories.length),
  rule: z.enum(['blank', 'oem', 'either', 'both']),
  minScore: z.number().int().min(0).max(100),
})
const exportsFor = {
  shipment: [
    'id',
    'order',
    'tracking',
    'carrier',
    'warehouse',
    'qty',
    'status',
    'local',
    'sample',
    'receipt',
    'error',
    'created',
    'updated',
  ],
  product: [
    'id',
    'source',
    'sourceId',
    'name',
    'url',
    'image',
    'price',
    'max',
    'currency',
    'category',
    'reason',
    'brand',
    'oem',
    'moq',
    'spec',
    'score',
    'review',
    'saved',
    'sourceTime',
    'sample',
    'expiresAt',
  ],
  sheet: [
    'id',
    ...Object.keys(starting),
    'goods',
    'volume',
    'actual',
    'dimensional',
    'charge',
    'freight',
    'tax',
    'total',
    'converted',
    'unit',
    'profit',
    'margin',
    'created',
    'updated',
  ],
}
function matches(obj, query) {
  if (!query) return true
  return Object.values(obj).some(
    (value) => typeof value === 'string' && value.toLowerCase().includes(query.toLowerCase()),
  )
}
export function makeService(s, config) {
  const costWrites = sheetWrites(s)
  if (config.noonOAuth) config = { ...config, noonAccounts: [...(config.noonAccounts || [])] }
  const catalog = makeCatalog(s, config),
    shipping = makeShipping(s, config),
    jobs = createJobs(s),
    reads = catalogRead(s)
  const cfg = capabilities(config)
  const teams = teamService(s, catalog),
    selling = commerce(s, config, teams),
    noon = noonService(s, config),
    fulfillment = fulfillmentService(s, config, noon),
    finance = financeService(s, config),
    access = noonConnect(s, config, teams, fulfillment, finance),
    ai = modelHub(s, config),
    advisor = advisorService(s, config, catalog, finance, ai),
    insights = insightService(s, config, catalog, ai),
    meta = metaService(s, config),
    daily = dailyRates()
  function log(owner, query = '', limit = 300) {
    return s.rows(
      'SELECT * FROM audit WHERE owner=? AND (record LIKE ? OR action LIKE ?) ORDER BY seq DESC LIMIT ?',
      owner,
      '%' + query + '%',
      '%' + query + '%',
      limit,
    )
  }
  function list(owner, kind, query) {
    strict(Object.hasOwn(exportsFor, kind) || kind === 'job')
    return s.list(owner, kind).filter((p) => (kind !== 'product' || active(p)) && matches(p, query))
  }
  function info(owner) {
    const user = s.user(owner)
    return { ...user, role: !user.local && user.email === config.admin ? 'admin' : 'user' }
  }
  let activeNoon = null,
    lastNoon = 0
  function visibleNoon() {
    if (activeNoon && (Date.now() - lastNoon >= maxObservationAge || Date.now() < lastNoon - 5000))
      activeNoon = null
    return activeNoon
  }
  async function call({ action, data = {}, token }, localRequest = false, fromExtension = false) {
    strict(typeof action === 'string' && data && typeof data === 'object')
    const deviceMode = !!config.localExtension && !config.publicOrigin && !config.sandbox
    const local = deviceMode && localRequest === true
    if (action === 'localWorkspace') {
      if (!deviceMode) return { local: false }
      strict(local, 'forbidden')
      return s.localWorkspace(data.lang, token)
    }
    if (['register', 'login', 'recover'].includes(action)) {
      // Device mode has no account lifecycle. Existing account records stay dormant.
      strict(!deviceMode, 'forbidden')
      if (action === 'register' && config.publicOrigin)
        strict(typeof data.signup === 'string' && hash(data.signup) === hash(config.signup), 'badSignup')
      const auth = await s.auth(action, data)
      if (action === 'register') setImmediate(() => catalog.poll().catch(() => {}))
      return { ...auth, user: info(s.authenticate(auth.token)) }
    }
    const owner = s.authenticate(token)
    strict(deviceMode ? local && s.isLocal(owner) : !s.isLocal(owner), 'unauthorized')
    const { id, kind } = data
    if (id !== undefined) strict(typeof id === 'string')
    switch (action) {
      case 'noonBrowser': {
        strict(local && fromExtension === true, 'forbidden')
        const value = cleanObservation(data.value)
        strict(data.value === null || !!value)
        strict(
          Number.isSafeInteger(data.at) &&
            data.at <= Date.now() + 5000 &&
            Date.now() - data.at < maxObservationAge,
        )
        if (data.at < lastNoon && lastNoon <= Date.now() + 5000) return false
        lastNoon = data.at
        activeNoon = value ? { value, at: lastNoon } : null
        return true
      }
      case 'noonVisible':
        strict(local, 'forbidden')
        return visibleNoon()
      case 'noonPrepare': {
        strict(local, 'forbidden')
        const v = visibleNoon()?.value
        strict(v?.view === 'store' && v.store === data.store && v.project === data.project, 'nScope')
        const shops = s.list(owner, 'shop')
        const match = matchingShop(shops, v)
        if (match) return match
        const { currency, country } = region(v.store)
        strict(
          !shops.some(
            (x) =>
              x.platform === 'Noon' &&
              (x.code.toUpperCase() === v.store ||
                (x.noon?.country === country && [v.store, v.store.split('-')[0]].includes(x.noon.store))),
          ),
          'nScope',
        )
        strict(shops.length < teams.plan(owner).shops, 'overPlan')
        return s.transaction(() => {
          const row = s.save(
            owner,
            'shop',
            {
              platform: 'Noon',
              code: v.store,
              currency,
              name: 'NOON · ' + country + ' · ' + v.store,
              browserProject: v.project,
            },
            'Noon|' + v.store.toLowerCase(),
          )
          s.audit(owner, row.id, 'shopAdded')
          return row
        })
      }
      case 'logout':
        access.endSession?.(owner, hash(token))
        meta.endSession?.(owner, hash(token))
        s.run('DELETE FROM sessions WHERE token=?', hash(token))
        s.audit(owner, '', 'logout')
        return true
      case 'me':
        return info(owner)
      case 'team':
        return teams.change(owner, data)
      case 'insights':
        return insights.run(owner, data)
      case 'meta':
        return meta.run(owner, data, hash(token))
      case 'advisor':
        return advisor.run(owner, data)
      case 'finance':
        return finance.run(owner, data)
      case 'fulfillment':
        return fulfillment.run(owner, data)
      case 'noonConnect':
        return access.run(owner, data, hash(token))
      case 'noon':
        return noon(owner, data)
      case 'commerce':
        return selling(owner, data)
      case 'catalogPage':
        return reads.page(owner, data)
      case 'activity':
        return reads.activity(owner, data.revision, data.view)
      case 'state': {
        const user = info(owner)
        const compact = data.mode === 'workbench'
        const catalog = compact ? reads.summary(owner, user.prefs) : undefined
        return {
          user,
          ...(compact ? { catalog } : {}),
          team: teams.read(owner),
          plan: teams.plan(owner),
          shops: s
            .list(owner, 'shop')
            .map((shop) =>
              config.noonAccounts?.some((b) => b.owner === owner && b.shop === shop.id && b.oauth)
                ? { ...shop, noonLinked: true, noonFixture: !!config.noonFetch }
                : shop,
            ),
          listings: !compact || data.picker ? s.list(owner, 'listing') : [],
          cfg,
          aiBadge: advisor.badge(owner),
          insightBadge: insights.badge(owner),
          products: !compact
            ? list(owner, 'product')
            : data.popup
              ? reads.captured(owner)
              : data.picker && data.revision !== catalog.revision
                ? list(owner, 'product')
                : [],
          shipments:
            !compact || data.view === 'shipping'
              ? list(owner, 'shipment')
              : reads.running(owner, 'shipment'),
          sheets: !compact || data.picker ? list(owner, 'sheet') : [],
          jobs: !compact || data.view === 'studio' ? list(owner, 'job') : reads.running(owner, 'job'),
          connections: s.list(owner, 'connection'),
          logs: compact && !data.logs ? [] : log(owner),
        }
      }
      case 'prefs': {
        const parsed = settings.safeParse({ ...s.user(owner).prefs, ...data })
        strict(parsed.success)
        s.run('UPDATE users SET prefs=? WHERE id=?', JSON.stringify(parsed.data), owner)
        for (const p of list(owner, 'product')) {
          if (eligible(p, parsed.data) && !p.pushedAt) {
            s.save(owner, 'product', { ...p, pushedAt: now(), unread: true })
            s.audit(owner, p.id, 'pushed')
          }
        }
        return info(owner)
      }
      case 'log':
        return log(owner, String(data.query || '').slice(0, 120))
      case 'list':
        return list(owner, kind, data.query)
      case 'detail': {
        strict(Object.hasOwn(exportsFor, kind) || kind === 'job')
        const item = s.get(owner, kind, id)
        if (kind === 'product' && !active(item)) fail('delisted')
        return item
      }
      case 'media': {
        const { mime, bytes } = s.media(owner, id)
        return 'data:' + mime + ';base64,' + bytes.toString('base64')
      }
      case 'export': {
        strict(Object.hasOwn(exportsFor, kind))
        if (data.ids) {
          strict(Array.isArray(data.ids))
          for (const key of data.ids) s.get(owner, kind, key)
        }
        const ids = data.ids && new Set(data.ids)
        const items =
          kind === 'product' && data.catalog
            ? reads.page(owner, data.catalog, true).items
            : list(owner, kind, data.query).filter((o) => !ids || ids.has(o.id))
        s.audit(owner, '', 'exported', kind)
        if (kind === 'product')
          return csv(
            items.map((p) => ({
              ...p,
              gallery: (p.gallery || []).join(' | '),
              tiers: JSON.stringify(p.tiers || []),
            })),
            [...exportsFor.product, 'gallery', 'tiers'],
          )
        return csv(
          items.map((o) => (kind === 'sheet' ? { ...o, ...o.result } : o)),
          exportsFor[kind],
        )
      }
      case 'examples': {
        const products = catalog.samples(owner)
        if (!s.list(owner, 'shipment').some((r) => r.sample))
          shipping.create(
            owner,
            {
              items: [
                {
                  order: 'PO-2026-0915',
                  carrier: 'SF',
                  tracking: 'SF1530019274410',
                  warehouse: 'RUH-01',
                  qty: 4,
                },
                {
                  order: 'PO-2026-0916',
                  carrier: 'ZTO',
                  tracking: 'ZTO78331091642',
                  warehouse: 'JED-02',
                  qty: 2,
                },
                { order: 'PO-2026-0917', carrier: 'YTO', tracking: '', warehouse: 'RUH-01', qty: 1 },
              ],
            },
            true,
          )
        return products
      }
      case 'clearExamples': {
        s.transaction(() => {
          for (const k of ['product', 'shipment'])
            for (const item of s.list(owner, k)) if (item.sample) s.remove(owner, k, item.id)
          s.audit(owner, '', 'exampleCleared')
        })
        return true
      }
      case 'saveSheet': {
        const obj = Object.fromEntries(Object.keys(starting).map((k) => [k, data[k] ?? starting[k]]))
        strict(
          Object.values(obj).every(
            (x) => x === null || (['string', 'number'].includes(typeof x) && String(x).length <= 140),
          ),
        )
        strict(typeof obj.name === 'string' && obj.name.trim(), 'needName')
        if (id) s.get(owner, 'sheet', id)
        const result = calculate(obj)
        strict(!Object.keys(result.errors).length, 'invalidNumber')
        if (obj.from === obj.to) {
          obj.rate = '1'
          obj.rateSource = 'equal'
          obj.rateTime = now()
        } else if (obj.rateSource === 'provider') {
          const quote = s.byRef(owner, 'quote', obj.from + obj.to)
          strict(
            quote && Number(quote.rate) === Number(obj.rate) && quote.rateTime === obj.rateTime,
            'staleRate',
          )
          obj.provider = quote.provider
        } else {
          obj.rateSource = 'manual'
          obj.rateTime = timestamp(obj.rateTime) || now()
        }
        const productId = data.productId
        if (productId) s.get(owner, 'product', productId)
        return costWrites.save(() => {
          // A session may be revoked or its input records removed while a write is queued.
          strict(s.authenticate(token) === owner, 'unauthorized')
          if (id) s.get(owner, 'sheet', id)
          if (obj.rateSource === 'provider') {
            const q = s.byRef(owner, 'quote', obj.from + obj.to)
            strict(
              q &&
                Number(q.rate) === Number(obj.rate) &&
                q.rateTime === obj.rateTime &&
                q.provider === obj.provider,
              'staleRate',
            )
          }
          const product = productId ? s.get(owner, 'product', productId) : null
          const entry = s.save(owner, 'sheet', {
            ...obj,
            id: id || undefined,
            result,
            productId: product?.id,
            priceSource: product?.source || 'manual',
            priceTime: product?.sourceTime || now(),
            sample: !!product?.sample,
          })
          s.audit(owner, entry.id, 'sheetSaved')
          return entry
        })
      }
      case 'quote': {
        const { from, to } = data
        strict(currencies.includes(from) && currencies.includes(to))
        const obj =
          data.daily === true
            ? await daily(from, to)
            : await request(config, 'exchange', owner, { from, to })
        const time = timestamp(obj?.time),
          rate = numberOrNull(obj?.rate)
        strict(
          obj?.from === from &&
            obj?.to === to &&
            typeof obj?.source === 'string' &&
            obj.source.trim() &&
            time &&
            rate > 0,
          'badResponse',
        )
        const ref = from + to
        return s.save(
          owner,
          'quote',
          {
            ...s.byRef(owner, 'quote', ref),
            provider: obj.source.slice(0, 100),
            rateSource: 'provider',
            rateTime: time,
            rate: String(rate),
          },
          ref,
        )
      }
      case 'remove': {
        if (kind === 'job') {
          jobs.remove(owner, id)
          return true
        }
        strict(['shipment', 'product', 'sheet'].includes(kind))
        const row = s.get(owner, kind, id)
        if (kind === 'shipment') strict(!row.locked && row.status !== 'syncing', 'locked')
        if (kind === 'product')
          strict(
            ['manual', 'capture'].includes(row.channel) &&
              !s.list(owner, 'noonItem').some((r) => r.product === id),
            'locked',
          )
        s.remove(owner, kind, id)
        s.audit(owner, id, 'removed', kind)
        return true
      }
      case 'shipment':
        return id ? shipping.edit(owner, data) : shipping.create(owner, data)
      case 'transfer': {
        const item = s.get(owner, 'shipment', id)
        strict(config.warehouse && item.status === 'synced' && item.local && !item.sample, 'locked')
        const { target, syncedAt, receipt, local, ...entry } = item
        s.audit(owner, id, 'transfer')
        return s.save(owner, 'shipment', { ...entry, locked: false, status: 'unsynced' })
      }
      case 'sync':
        return shipping.sync(owner, data.ids)
      case 'import':
      case 'capture': {
        const items = parseRows(data)
        strict(items?.length > 0, 'invalidCSV')
        return catalog.ingest(owner, items, action === 'capture' ? 'capture' : 'manual')
      }
      case 'refresh':
        return catalog.refresh(owner, data.name)
      case 'mark': {
        const row = s.get(owner, 'product', id)
        if (data.review !== undefined) {
          strict(['yes', 'no', ''].includes(data.review))
          row.review = data.review
          s.audit(owner, id, 'reviewed', row.review || 'reset')
        }
        if (typeof data.saved === 'boolean') row.saved = data.saved
        if (data.read) row.unread = false
        return s.save(owner, 'product', row)
      }
      case 'readAll': {
        const prefs = s.user(owner).prefs
        for (const item of list(owner, 'product'))
          if (item.unread && eligible(item, prefs)) s.save(owner, 'product', { ...item, unread: false })
        return true
      }
      case 'badge': {
        const { prefs } = s.user(owner)
        const a = advisor.badge(owner),
          market = insights.badge(owner)
        return {
          ...(a.count ? { ai: a } : {}),
          ...(market.count ? { market } : {}),
          count: reads.summary(owner, prefs).unread + a.count + market.count,
          lang: prefs.lang,
        }
      }
      case 'image':
        return jobs.create(owner, data)
      case 'cutout':
        return jobs.preview(owner, data)
      case 'retry':
        return jobs.retry(owner, data)
      default:
        fail('invalid')
    }
  }
  return {
    call,
    cacheStats: reads.stats,
    poll: () =>
      Promise.all([
        catalog.poll().then(async () => {
          await insights.poll()
          await advisor.poll()
        }),
        fulfillment.poll(),
        finance.poll(),
        meta.poll(),
        access.sweep?.(),
      ]),
    shutdown() {
      costWrites.close()
      jobs.shutdown()
      reads.clear()
      access.shutdown?.()
      meta.shutdown()
      insights.shutdown()
      advisor.shutdown()
    },
    leadPage: advisor.page,
    noonRoute: access.route,
    metaRoute: meta.route,
    pollMeta: meta.poll,
    receiveNoon: fulfillment.receive,
    pollNoon: fulfillment.poll,
  }
}

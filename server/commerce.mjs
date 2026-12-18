import { hash, strict, now, fail } from './store.mjs'
import { request, active } from './connectors.mjs'
import { currencies, numberOrNull, csv } from '../src/domain.mjs'
import { z } from 'zod'

const shopSchema = z.object({
  name: z.string().trim().min(1).max(60),
  platform: z.enum(['Amazon', 'Noon', 'Shopify', 'Ozon', 'TikTok Shop', 'WooCommerce', 'ERP']),
  code: z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
  currency: z.enum(currencies),
})
const cols = [
  'platform',
  'shopCode',
  'source',
  'sourceId',
  'name',
  'spec',
  'price',
  'currency',
  'stock',
  'image',
  'url',
  'status',
  'receipt',
]
export function commerce(s, config, teams) {
  for (const r of s.rows(
    "SELECT owner,id FROM records WHERE kind='listing' AND json_extract(content,'$.status')='sending'",
  )) {
    const row = s.get(r.owner, 'listing', r.id)
    s.save(r.owner, 'listing', { ...row, status: 'failed', error: 'interrupted' })
  }
  return async function call(owner, d) {
    if (d.op === 'shop') {
      const parsed = shopSchema.safeParse(d)
      strict(parsed.success)
      const shop = parsed.data,
        ref = shop.platform + '|' + shop.code.toLowerCase()
      strict(!s.byRef(owner, 'shop', ref), 'duplicate')
      strict(s.list(owner, 'shop').length < teams.plan(owner).shops, 'overPlan')
      const result = s.save(owner, 'shop', shop, ref)
      s.audit(owner, result.id, 'shopAdded')
      return result
    }
    if (d.op === 'draft') {
      strict(typeof d.shop === 'string' && typeof d.product === 'string')
      const shop = s.get(owner, 'shop', d.shop),
        p = s.get(owner, 'product', d.product)
      strict(active(p), 'delisted')
      const price = numberOrNull(d.price),
        stock = numberOrNull(d.stock)
      strict(
        price > 0 && price <= 1e8 && Number.isInteger(stock) && stock >= 0 && stock < 1e7,
        'invalidNumber',
      )
      const ref = hash(JSON.stringify([shop.id, p.source, p.sourceId, !!p.sample]))
      const old = s.byRef(owner, 'listing', ref)
      strict(!old || old.status === 'draft', 'locked')
      strict(!old || old.rev === d.rev, 'conflict')
      const result = s.save(
        owner,
        'listing',
        {
          id: old?.id,
          rev: (old?.rev || 0) + 1,
          shop: shop.id,
          product: p.id,
          platform: shop.platform,
          shopCode: shop.code,
          source: p.source,
          sourceId: p.sourceId,
          name: p.name,
          spec: p.spec,
          image: p.image,
          url: p.url,
          sample: !!p.sample,
          price,
          stock,
          currency: shop.currency,
          status: 'draft',
        },
        ref,
      )
      s.audit(owner, result.id, 'draftSaved')
      return result
    }
    if (d.op === 'export') {
      const items = s.list(owner, 'listing').filter((p) => !d.shop || d.shop === p.shop)
      s.audit(owner, '', 'exported', 'listing')
      return csv(items, cols.concat('sample', 'updated'))
    }
    strict(typeof d.id === 'string')
    if (d.op === 'removeShop') {
      s.get(owner, 'shop', d.id)
      strict(
        !s.list(owner, 'listing').some((x) => x.shop === d.id) &&
          !config.noonAccounts?.some((b) => b.shop === d.id) &&
          ![
            'noonItem',
            'noonOffer',
            'noonBatch',
            'fulfillment',
            'noonEvent',
            'finance',
            'aiCampaign',
            'advisor',
          ].some((k) => s.list(owner, k).some((x) => x.shop === d.id)),
        'locked',
      )
      s.remove(owner, 'shop', d.id)
      return true
    }
    const row = s.get(owner, 'listing', d.id)
    strict(row.rev === d.rev, 'conflict')
    if (d.op === 'discard') {
      strict(row.status === 'draft' || row.status === 'simulated', 'locked')
      s.remove(owner, 'listing', row.id)
      s.audit(owner, row.id, 'removed', 'listing')
      return true
    }
    strict(d.op === 'send' && d.confirm === true)
    strict(['draft', 'failed'].includes(row.status), 'locked')
    const p = s.get(owner, 'product', row.product)
    strict(active(p), 'delisted')
    const local = !config.erp || row.sample
    strict(d.local === local, 'changedTarget')
    const target = hash(local ? 'local' : config.erp.url)
    strict(!row.target || row.target === target, 'changedTarget')
    const key = hash([owner, row.id, row.rev, target].join('|'))
    const save = (more) => s.save(owner, 'listing', { ...row, target, local, error: null, ...more })
    if (local) {
      s.audit(owner, row.id, 'simulated')
      return save({ status: 'simulated', receipt: 'TEST-' + key.slice(0, 12), sent: now() })
    }
    const payload = Object.fromEntries(cols.slice(0, -2).map((k) => [k, row[k]]))
    save({ status: 'sending' })
    try {
      const response = await request(
        config,
        'erp',
        owner,
        { ...payload, idempotencyKey: key },
        { 'Idempotency-Key': key },
      )
      strict(
        response?.ok === true &&
          typeof response.receipt === 'string' &&
          response.receipt.trim() &&
          response.receipt.length <= 128,
        'badReceipt',
      )
      s.audit(owner, row.id, 'erpSent')
      return save({ status: 'submitted', receipt: response.receipt, sent: now() })
    } catch (error) {
      s.audit(owner, row.id, 'erpFailed')
      return save({ status: 'failed', error: error.publicCode || 'upstreamError' })
    }
  }
}

// This opt-in provider receives only the base currency. Never send the account or a product.
export function dailyRates(fetcher = fetch) {
  const cache = new Map(),
    inflight = new Map()
  async function load(from) {
    try {
      const res = await fetcher('https://open.er-api.com/v6/latest/' + from, {
        signal: AbortSignal.timeout(12000),
        redirect: 'error',
      })
      strict(res.status !== 429, 'rateLimited')
      strict(res.ok, 'upstreamError')
      const val = await res.json()
      const time = val?.time_last_update_unix * 1000
      strict(
        val?.result === 'success' &&
          val.base_code === from &&
          Number.isFinite(time) &&
          time <= Date.now() + 60000 &&
          time > Date.now() - 72 * 3600000,
        'staleRate',
      )
      const entry = { rates: val.rates, time: new Date(time).toISOString(), expires: Date.now() + 3600000 }
      cache.set(from, entry)
      return entry
    } catch (e) {
      if (e.publicCode) throw e
      fail(e.name === 'TimeoutError' ? 'timeout' : 'offline')
    }
  }
  return async (from, to) => {
    strict(currencies.includes(from) && currencies.includes(to))
    let entry = cache.get(from)
    if (!entry || entry.expires <= Date.now()) {
      if (!inflight.has(from))
        inflight.set(
          from,
          load(from).finally(() => inflight.delete(from)),
        )
      entry = await inflight.get(from)
    }
    const rate = entry.rates?.[to]
    strict(Number.isFinite(rate) && rate > 0, 'badResponse')
    return { rate, from, to, source: 'ExchangeRate-API', time: entry.time }
  }
}

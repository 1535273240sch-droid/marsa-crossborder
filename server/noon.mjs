import { z } from 'zod'
import { strict, hash, now, fail } from './store.mjs'
import { sites, kinds, parseHeaders, checkRow } from '../src/noon.mjs'
import { active, request } from './connectors.mjs'
const code = z
  .string()
  .trim()
  .regex(/^[\w][\w.-]{0,95}$/)
const profileSchema = z.object({
  country: z.enum(['AE', 'SA']),
  project: code,
  partner: z.string().regex(/^[0-9]{1,18}$/),
  store: code,
  fulfillment: z.enum(['FBP', 'FBN']),
  warehouse: z.union([code, z.literal('')]),
  model: code,
})
const checkState = z.enum(['pending', 'done', 'denied', 'missing'])
const readiness = z.object({ entity: checkState, catalog: checkState, fulfillment: checkState })
const line = z.string().trim().max(240).default('')
const sku = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/)
const schema = z.object({
  partner_sku: sku,
  mode: z.enum(['hold', 'existing', 'new']),
  sku: line,
  barcode: line,
  brandState: z.enum(['unknown', 'none', 'approved', 'restricted']),
  brand: line,
  family: line,
  product_type: line,
  product_subtype: line,
  product_title_en: line,
  product_title_ar: line,
  long_description_en: z.string().trim().max(5000).default(''),
  long_description_ar: z.string().trim().max(5000).default(''),
  feature_bullet_1_en: line,
  feature_bullet_1_ar: line,
  extra: z.string().max(8000).default(''),
  images: z.array(z.string().trim().max(1800)).max(9).default([]),
  price: line,
  sale_price: line,
  sale_start: line,
  sale_end: line,
  stock_gross: line,
  floor: line,
  ceiling: line,
  cost: line,
  freight: line,
  ad: line,
  fee: line,
  loss: line,
  commission: line,
  allowLoss: z.boolean().default(false),
  rights: z.boolean().default(false),
  reviewed: z.boolean().default(false),
})
function read(schema, data, err = 'invalid') {
  const r = schema.safeParse(data)
  if (!r.success) fail(err, { field: r.error.issues[0]?.path.join('.') })
  return r.data
}
function flag(value) {
  const key = String(value ?? '')
    .trim()
    .toLowerCase()
    .replaceAll(' ', '_')
  if (['true', 'yes', '1', 'active', 'live', '实时', '是', '在线', '已启用'].includes(key)) return true
  if (['false', 'no', '0', 'inactive', 'not_live', '否', '不在线', '已停用', '未上线'].includes(key))
    return false
  if (!key) return null
  fail('invalidRow')
}
function checkScope(p, r, required = true) {
  if (required || r.country_code) strict(r.country_code?.toUpperCase() === p.country, 'nScope')
  if (required || r.id_partner) strict(r.id_partner === p.partner, 'nScope')
  if (r.business_model) strict(r.business_model === p.model, 'nScope')
  if (r.currency) strict(r.currency === sites[p.country], 'nScope')
  if (r.noon_warehouse_code) strict(r.noon_warehouse_code === p.warehouse, 'nScope')
}
const resultSchema = z.record(z.string().max(96), z.string().max(2000))
const rowsSchema = z.array(resultSchema).min(1).max(10000)
const norm = (v) => v.toUpperCase()
const ref = (shop, k) => hash(JSON.stringify([shop, norm(k)]))
export function noonService(s, config) {
  return async (owner, d) => {
    const shop = s.get(owner, 'shop', read(z.string(), d.shop))
    strict(shop.platform === 'Noon', 'nScope')
    const profile = shop.noon
    const list = (kind) => s.list(owner, kind).filter((x) => x.shop === shop.id)
    const batches = () => list('noonBatch')
    const rowFor = (kind, id) => {
      const row = s.get(owner, kind, read(z.string(), id))
      strict(row.shop === shop.id, 'nScope')
      return row
    }
    const writable = () =>
      strict(s.first('SELECT role FROM membership WHERE user_id=?', owner)?.role !== 'viewer', 'forbidden')
    if (d.op === 'read')
      return {
        items: list('noonItem'),
        offers: list('noonOffer'),
        batches: batches(),
        gateway: !!config.noon,
      }
    writable()
    if (d.op === 'bind') {
      const p = read(profileSchema, d.profile, 'nScope')
      strict(
        shop.currency === sites[p.country] && (p.fulfillment === 'FBN' ? !p.warehouse : !!p.warehouse),
        'nScope',
      )
      strict((profile?.rev || 0) === d.rev, 'conflict')
      if (
        profile &&
        (list('aiCampaign').length ||
          list('advisor').length ||
          list('finance').length ||
          list('fulfillment').length ||
          config.noonAccounts?.some((x) => x.shop === shop.id))
      )
        fail('locked')
      if (profile && (list('noonItem').length || list('noonOffer').length || batches().length))
        strict(false, 'locked')
      strict(
        !s
          .list(owner, 'shop')
          .some(
            (x) =>
              x.id !== shop.id &&
              x.noon &&
              x.noon.project === p.project &&
              x.noon.partner === p.partner &&
              x.noon.country === p.country &&
              x.noon.model === p.model &&
              x.noon.store === p.store,
          ),
        'duplicate',
      )
      const res = s.save(owner, 'shop', { ...shop, readiness: undefined, noon: { ...p, rev: d.rev + 1 } })
      s.audit(owner, shop.id, 'noonBound')
      return res
    }
    strict(profile && profile.rev === d.scope, 'nScope')
    if (d.op === 'checklist') {
      strict((shop.readiness?.rev ?? 0) === d.rev, 'conflict')
      const value = read(readiness, d.values, 'nFields')
      const saved = s.save(owner, 'shop', { ...shop, readiness: { ...value, rev: d.rev + 1 } })
      s.audit(owner, shop.id, 'noonChecklist')
      return saved.readiness
    }
    if (d.op === 'save') {
      const item = read(schema, d.values, 'nFields')
      const product = s.get(owner, 'product', read(z.string(), d.product))
      strict(active(product), 'delisted')
      const old = d.id ? rowFor('noonItem', d.id) : null
      if (old)
        strict(
          old.rev === d.rev && old.product === product.id && old.partner_sku === item.partner_sku,
          'conflict',
        )
      const key = ref(shop.id, item.partner_sku)
      strict(old || !s.byRef(owner, 'noonItem', key), 'duplicate')
      const catalog = s
        .list(owner, 'shop')
        .filter((x) => x.noon?.project === profile.project && x.noon.partner === profile.partner)
        .map((x) => x.id)
      for (const row of s.list(owner, 'noonItem')) {
        if (
          !catalog.includes(row.shop) ||
          row.id === old?.id ||
          norm(row.partner_sku) !== norm(item.partner_sku)
        )
          continue
        strict(
          row.product === product.id &&
            row.partner_sku === item.partner_sku &&
            (!item.sku || !row.sku || item.sku === row.sku),
          'duplicate',
        )
      }
      const existing = s.byRef(owner, 'noonOffer', key)
      if (existing?.sku && item.sku) strict(existing.sku === item.sku, 'nMatch')
      const res = s.save(
        owner,
        'noonItem',
        {
          ...item,
          shop: shop.id,
          id: old?.id,
          product: product.id,
          sample: !!product.sample,
          rev: (old?.rev ?? 0) + 1,
        },
        key,
      )
      s.audit(owner, res.id, 'noonSaved')
      return res
    }
    if (d.op === 'remove') {
      const item = rowFor('noonItem', d.id)
      strict(item.rev === d.rev, 'conflict')
      strict(!batches().some((b) => b.lines.some((x) => x.id === item.id)), 'locked')
      s.remove(owner, 'noonItem', item.id)
      s.audit(owner, item.id, 'removed')
      return true
    }
    if (d.op === 'offers' || d.op === 'pull') {
      strict(d.confirm === true)
      let data = d.rows
      if (d.op === 'pull') {
        strict(config.noon, 'notConfigured')
        const skus = list('noonItem')
          .filter((r) => config.sandbox || !r.sample)
          .map((r) => r.partner_sku)
        strict(skus.length && skus.length <= 500, 'nFields')
        const response = await request(config, 'noon', owner, {
          operation: 'offers',
          profile,
          partner_skus: skus,
        })
        strict(response?.ok === true && Array.isArray(response.rows), 'badResponse')
        data = response.rows
        const fresh = s.get(owner, 'shop', shop.id)
        strict(fresh.noon?.rev === profile.rev, 'nScope')
        writable()
        strict(
          data.every((row) => skus.includes(row?.partner_sku)),
          'badResponse',
        )
      }
      const seen = new Set()
      const rows = read(rowsSchema, data, 'invalidRow')
      return s.transaction(() => {
        for (const row of rows) {
          checkScope(profile, row)
          const psku = read(sku, row.partner_sku, 'invalidRow'),
            key = ref(shop.id, psku)
          strict(!seen.has(key), 'duplicate')
          seen.add(key)
          const old = s.byRef(owner, 'noonOffer', key)
          const current = s.byRef(owner, 'noonItem', key)
          for (const prev of [old, current].filter(Boolean)) {
            strict(prev.partner_sku === psku && (!row.sku || !prev.sku || prev.sku === row.sku), 'nMatch')
          }
          strict(!row.price || /^\d{1,9}(?:\.\d{1,4})?$/.test(row.price), 'invalidNumber')
          strict(!row.active_net_stock || /^\d{1,9}$/.test(row.active_net_stock), 'invalidNumber')
          const stamp = row.observed_at || now()
          strict(
            Number.isFinite(Date.parse(stamp)) &&
              Date.parse(stamp) <= Date.now() + 60000 &&
              (!old || Date.parse(stamp) >= Date.parse(old.observed_at)),
            'conflict',
          )
          const offer = {
            shop: shop.id,
            id: old?.id,
            partner_sku: psku,
            sku: row.sku || old?.sku || '',
            offer_code: row.offer_code || '',
            price: row.price || '',
            title: (row.title || row.product_title_en || row.x_noon_title || '').slice(0, 240),
            barcode: row.barcode || '',
            brand: row.brand || row.x_noon_brand || '',
            live_status: flag(row.live_status),
            is_active: flag(row.is_active),
            offer_issues: row.offer_issues || '',
            qc_status: row.qc_status || '',
            active_net_stock: row.active_net_stock ? Number(row.active_net_stock) : null,
            observed_at: stamp,
          }
          s.save(owner, 'noonOffer', offer, key)
        }
        s.audit(owner, shop.id, 'noonOffers')
        return rows.length
      })
    }
    if (d.op === 'batch') {
      strict(kinds.includes(d.kind) && d.confirm === true)
      const header = read(z.array(z.string().max(120)).max(420), d.header, 'nHeader')
      let keys
      try {
        keys = parseHeaders(header, d.kind)
      } catch {
        fail('nHeader')
      }
      const additional = read(z.array(z.string()).max(420).default([]), d.required, 'nHeader')
      strict(
        additional.every((k) => keys.includes(k)),
        'nHeader',
      )
      const required = keys.filter((k, i) => header[i].includes('*') || additional.includes(k))
      const rows = read(
        z
          .array(z.object({ id: z.string(), rev: z.number().int() }))
          .min(1)
          .max(1000),
        d.selection,
      )
      strict(new Set(rows.map((v) => v.id)).size === rows.length, 'duplicate')
      const past = batches().filter((b) => b.kind === d.kind)
      const catalog = new Set(
        s
          .list(owner, 'shop')
          .filter(
            (x) =>
              x.noon?.project === profile.project && x.noon.partner === profile.partner && x.id !== shop.id,
          )
          .map((x) => x.id),
      )
      const alreadyListed = new Set()
      if (d.kind === 'nis') {
        for (const o of s.list(owner, 'noonOffer'))
          if (catalog.has(o.shop)) alreadyListed.add(norm(o.partner_sku))
        for (const b of s.list(owner, 'noonBatch'))
          if (catalog.has(b.shop) && b.kind === 'nis') {
            for (const l of b.lines)
              if (l.status === 'ok' || l.status === 'pending') alreadyListed.add(norm(l.partner_sku))
          }
      }
      const retry = d.retry ? rowFor('noonBatch', d.retry) : null
      if (retry) strict(retry.kind === d.kind, 'nScope')
      const cells = [],
        lines = []
      for (const sel of rows) {
        const item = rowFor('noonItem', sel.id)
        strict(item.rev === sel.rev, 'conflict')
        strict(active(s.get(owner, 'product', item.product)), 'delisted')
        const offer = s.byRef(owner, 'noonOffer', ref(shop.id, item.partner_sku))
        const last = past.flatMap((b) =>
          b.lines.filter((v) => v.id === item.id).map((v) => ({ ...v, batch: b.id })),
        )[0]
        if (retry) strict(last?.batch === retry.id && last.status === 'failed', 'locked')
        strict(
          !last ||
            last.status === 'void' ||
            last.status === 'failed' ||
            (last.status === 'ok' && d.kind !== 'nis' && last.rev !== item.rev),
          'locked',
        )
        if (d.kind === 'nis') strict(!offer && !alreadyListed.has(norm(item.partner_sku)), 'nLinked')
        const check = checkRow(profile, { ...item, linked: !!offer?.sku }, d.kind, keys, required)
        if (check.problems.length) fail('nFields', { field: check.problems.join(', ') })
        cells.push(check.cells)
        lines.push({
          ...sel,
          partner_sku: item.partner_sku,
          status: 'pending',
          digest: hash(JSON.stringify(check.cells)),
        })
      }
      const demo = rows.some((x) => rowFor('noonItem', x.id).sample)
      strict(!demo || rows.every((x) => rowFor('noonItem', x.id).sample), 'nMixed')
      const result = s.save(owner, 'noonBatch', {
        kind: d.kind,
        shop: shop.id,
        rev: 1,
        header,
        lines,
        demo: demo || !!config.sandbox,
        retry: d.retry || '',
        template: hash(JSON.stringify(header)),
      })
      s.audit(owner, result.id, 'noonBatch')
      return { batch: result, cells }
    }
    if (d.op === 'void') {
      const b = rowFor('noonBatch', d.id)
      strict(
        d.rev === b.rev && d.confirm === true && b.lines.every((x) => x.status === 'pending'),
        'locked',
      )
      s.audit(owner, b.id, 'noonVoid')
      return s.save(owner, 'noonBatch', {
        ...b,
        rev: b.rev + 1,
        lines: b.lines.map((x) => ({ ...x, status: 'void' })),
      })
    }
    if (d.op === 'receipt') {
      const b = rowFor('noonBatch', d.id)
      strict(d.rev === b.rev && d.confirm === true, 'conflict')
      const byKey = new Map(b.lines.map((x) => [x.partner_sku, x]))
      const updates = read(rowsSchema, d.rows, 'invalidRow')
      const seen = new Set()
      for (const r of updates) {
        checkScope(profile, r)
        const row = byKey.get(r.partner_sku)
        strict(row && !seen.has(r.partner_sku) && (!r.batch_id || r.batch_id === b.id), 'nScope')
        seen.add(r.partner_sku)
        const v = (r.status || '').toLowerCase().trim()
        const status = ['success', 'succeeded', 'completed', 'ok', '成功', '完成'].includes(v)
          ? 'ok'
          : ['failed', 'error', 'rejected', '失败', '拒绝'].includes(v)
            ? 'failed'
            : ''
        strict(status, 'invalidRow')
        strict(row.status === 'pending' || row.status === status, 'locked')
        row.status = status
        row.reason = (r.reason || '').slice(0, 400)
      }
      s.audit(owner, b.id, 'noonReceipt')
      return s.save(owner, 'noonBatch', { ...b, rev: b.rev + 1 })
    }
    fail('invalid')
  }
}

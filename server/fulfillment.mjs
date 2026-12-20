import { randomUUID, timingSafeEqual } from 'node:crypto'
import { hash, strict, now, fail } from './store.mjs'
import { apiClient, scopeKeys, writes } from './noon-api.mjs'
import {
  code,
  ids,
  get,
  quantity,
  seed,
  importDirect,
  parseOrder,
  mergeOrder,
  mergeStock,
  stockRows,
  success,
  matchReturn,
  savePack,
  validatePack,
  uniqueTracking,
} from './fulfillment-data.mjs'
const initial = () => ({
  rev: 0,
  orders: [],
  stock: [],
  shipments: [],
  manifests: [],
  returns: [],
  awbs: [],
  history: [],
  threshold: 3,
  automatic: false,
})
const equal = (a, b) => timingSafeEqual(Buffer.from(hash(a)), Buffer.from(hash(b)))
const fbpiOnly = ['orders', 'order', 'ship', 'oos', 'awb', 'addAwb', 'cancel', 'checkShip', 'sandboxOrder']
function authorize(s, b) {
  const shop = s.get(b.owner, 'shop', b.shop)
  strict(shop.noon?.fulfillment === 'FBP' && scopeKeys.every((k) => shop.noon[k] === b[k]), 'nScope')
  strict(s.first('SELECT role FROM membership WHERE user_id=?', b.owner)?.role !== 'viewer', 'forbidden')
  return shop
}
function returnFlow(d, q, source) {
  if (q.op === 'receive') {
    const nr = code(q.nr),
      shipment = get(d.shipments, q.shipment),
      lines = ids(q.lines)
    strict(!shipment.cancelled && ['delivery', 'customer'].includes(q.type), 'locked')
    strict(!d.returns.some((r) => r.nr === nr), 'duplicate')
    for (const l of lines) {
      strict(shipment.lines.includes(l), 'nScope')
      strict(
        !d.returns.some((r) => r.shipment === shipment.nr && r.lines.includes(l) && r.stage !== 'void'),
        'duplicate',
      )
    }
    const barcode = code(q.barcode)
    const purchases = []
    if (q.verified) {
      const candidates = d.lookup
      strict(candidates?.barcode === barcode, 'nScope')
      for (const id of lines) {
        const row = candidates.items.find((r) => r.shipment === shipment.nr && r.line === id)
        strict(row, 'nMatch')
        purchases.push(row.purchase)
      }
    }
    d.returns.unshift({
      nr,
      shipment: shipment.nr,
      order: shipment.order,
      lines,
      barcode,
      type: q.type,
      purchases,
      source,
      created: now(),
      stage: 'received',
      notes: [],
    })
  } else {
    const r = get(d.returns, q.nr)
    const transitions = {
      received: ['intact', 'damaged', 'disputed', 'void'],
      intact: ['closed', 'disputed'],
      damaged: ['closed', 'disputed'],
      disputed: ['intact', 'damaged', 'closed'],
    }
    strict(transitions[r.stage]?.includes(q.stage), 'locked')
    const note = String(q.note || '').trim()
    strict(note.length <= 240 && (note || ['intact', 'closed'].includes(q.stage)), 'nFields')
    r.stage = q.stage
    r.notes.push({ stage: q.stage, note, time: now() })
  }
}
function addManifest(d, q) {
  const nr = code(q.nr),
    shipments = ids(q.shipments, 500)
  strict(!d.manifests.some((m) => m.nr === nr), 'duplicate')
  for (const id of shipments) {
    const p = get(d.shipments, id)
    strict(!p.manifest && !p.cancelled, 'locked')
    p.manifest = nr
  }
  d.manifests.unshift({ nr, shipments, created: now(), closed: '' })
}
function eventKey(owner, shop, message) {
  return hash(JSON.stringify([owner, shop, message]))
}
function addHistory(d, op, ref, result, detail) {
  d.history.unshift({ time: now(), op, ref, result, detail })
  d.history.length = Math.min(150, d.history.length)
}
function checkShipment(response, pack, order) {
  strict(
    response.fbpi_order_nr === pack.order &&
      response.awbs?.some((a) => a.courier === pack.carrier && a.awb_nr === pack.awb) &&
      Array.isArray(response.items) &&
      response.items.length === pack.lines.length,
    'nScope',
  )
  for (const k of pack.lines)
    strict(
      response.items.some((x) => x.mp_item_nr === k && x.partner_sku === get(order.lines, k).sku),
      'nScope',
    )
}
function safeAction(op, q) {
  if (op === 'ship')
    return {
      order: code(q.order),
      nr: code(q.nr),
      carrier: code(q.carrier),
      awb: code(q.awb),
      lines: ids(q.lines, 500),
    }
  if (op === 'oos') return { order: code(q.order), lines: ids(q.lines, 500) }
  if (op === 'addAwb') return { nr: code(q.nr), carrier: code(q.carrier), awb: code(q.awb) }
  if (op === 'cancel') return { nr: code(q.nr) }
  if (op === 'stock') {
    strict(Array.isArray(q.items), 'nFields')
    ids(q.items.map((x) => x.sku))
    return { items: q.items.map((x) => ({ sku: x.sku, qty: quantity(x.qty), before: quantity(x.before) })) }
  }
  if (op === 'sandboxOrder') return { sku: code(q.sku), key: randomUUID() }
  return {}
}
export function fulfillmentService(s, config, noon) {
  const accounts = config.noonAccounts || []
  const clients = new WeakMap(),
    locks = new Set()
  function client(b) {
    if (!clients.has(b)) clients.set(b, apiClient(b, config.timeout, config.noonFetch))
    return clients.get(b)
  }
  const binding = (owner, shop) => accounts.find((b) => b.owner === owner && b.shop === shop)
  const kind = 'fulfillment'
  async function run(owner, q, background = false) {
    const shop = s.get(owner, 'shop', code(q.shop)),
      p = shop.noon,
      op = q.op
    strict(shop.platform === 'Noon' && p && q.scope === p.rev && p.fulfillment === 'FBP', 'nScope')
    const b = binding(owner, shop.id),
      demo = q.channel === 'demo',
      official = q.channel === 'official'
    strict(demo || official || q.channel === 'file', 'invalid')
    if (official) {
      strict(b && !config.sandbox, 'notConfigured')
      authorize(s, b)
    }
    const api = official ? client(b) : null
    const system = official ? b.system : demo ? 'demo' : 'DirectShip'
    const ref = [shop.id, p.rev, q.channel, system, ...(official && b.oauth ? ['oauth'] : [])].join('|')
    const writable = () =>
      strict(s.first('SELECT role FROM membership WHERE user_id=?', owner)?.role !== 'viewer', 'forbidden')
    const check = () => {
      writable()
      if (official) b.checkAccess?.()
      strict(s.get(owner, 'shop', shop.id).noon?.rev === q.scope, 'nScope')
    }
    const read = () =>
      s.byRef(owner, kind, ref) || {
        ...initial(),
        shop: shop.id,
        scope: q.scope,
        channel: q.channel,
        ...(official && b.oauth ? { oauth: true } : {}),
        system,
      }
    const d = read()
    const resolved = () => ({
      ...d,
      connected: !!b && !config.sandbox && scopeKeys.every((k) => p[k] === b[k]),
      writes: demo ? writes.filter((x) => x !== 'sandboxOrder') : official ? b.writes : [],
      interval: official ? b.intervalMinutes : null,
      hook: official && !!b.destination,
      events: official
        ? s
            .list(owner, 'noonEvent')
            .filter((x) => x.shop === shop.id)
            .slice(0, 40)
            .map(({ nr, stage, attempts, error, created }) => ({ nr, stage, attempts, error, created }))
        : [],
      suggested: s
        .list(owner, 'noonItem')
        .filter((r) => !r.sample && r.shop === shop.id)
        .map((r) => r.partner_sku)
        .slice(0, 100),
    })
    if (op === 'read') return resolved()
    if (official && b.oauth)
      strict(
        ['verify', 'orders', 'stocks', 'order', 'threshold', 'automatic', 'lookup', 'offers'].includes(op),
        'forbidden',
      )
    check()
    strict(!locks.has(ref), 'fBusy')
    strict(background || q.rev === d.rev, 'conflict')
    strict(background || q.confirm === true, 'invalid')
    const save = () => {
      strict((read().rev || 0) === d.rev, 'conflict')
      d.rev++
      Object.assign(d, s.save(owner, kind, d, ref))
    }
    const stamp = () => {
      check()
      strict((read().rev || 0) === d.rev, 'conflict')
    }
    const verify = async () => {
      const wh = (await api.warehouses()).filter((x) => x.warehouse_code === p.warehouse)
      strict(wh.length === 1 && wh[0].is_active === true, 'fWarehouse')
      const sys = String(wh[0].fulfillment_system_code || '')
      strict(
        sys &&
          (!b.oauth || sys.replace(/[_ -]/g, '').toLowerCase() === b.system.toLowerCase()) &&
          (!/fbpi/i.test(sys) || b.system === 'FBPI') &&
          (!/direct.?ship/i.test(sys) || b.system === 'DirectShip') &&
          !/^fbn$/i.test(sys),
        'fWarehouse',
      )
      d.verified = {
        at: now(),
        system: sys.slice(0, 60),
        name: String(wh[0].display_name || '').slice(0, 120),
      }
    }
    const refreshOrder = async (nr) => {
      const o = parseOrder(p, await api.order(code(nr)))
      strict(o.nr === nr, 'nScope')
      return o
    }
    const syncOrders = async (days) => {
      strict(Number.isInteger(days) && days >= 1 && days <= 90)
      const iso = (n) => new Date(n).toISOString().replace(/\.\d+Z$/, 'Z')
      const end = Date.now()
      const rows = await api.orders(iso(end - days * 86400000), iso(end))
      const seen = new Set()
      for (const raw of rows) {
        const row = parseOrder(p, raw)
        strict(!seen.has(row.nr), 'duplicate')
        seen.add(row.nr)
        mergeOrder(d, row)
      }
      d.lastOrders = now()
      return { ok: rows.length }
    }
    const readStock = async (skus) => {
      const list = ids(skus),
        r = await api.stocks(list)
      const result = mergeStock(d, p, list, r)
      d.lastStock = now()
      return result
    }
    const reason = op === 'stock' ? q.items?.length : undefined
    let target = String(q.nr || q.order || q.barcode || reason || shop.code).slice(0, 120)
    let result = {},
      sent = false
    locks.add(ref)
    try {
      if (official && fbpiOnly.includes(op)) strict(system === 'FBPI', 'fManual')
      if (writes.includes(op)) {
        strict(!d.pending, 'fUncertain')
        strict(demo || (official && b.writes.includes(op)), 'forbidden')
        const a = safeAction(op, q)
        if (official) {
          strict(q.approve === shop.code && q.operation === op, 'fApproval')
          if (b.writes.includes('sandboxOrder') && op !== 'sandboxOrder') {
            const order =
              a.order || (['cancel', 'addAwb'].includes(op) ? get(d.shipments, a.nr).order : null)
            strict(op === 'awb' || d.sandboxOrders?.includes(order), 'forbidden')
          }
          await verify()
        }
        if (op === 'ship' || op === 'oos') {
          if (official) {
            const fresh = await refreshOrder(a.order)
            for (const id of a.lines) {
              const remote = get(fresh.lines, id),
                local = get(get(d.orders, a.order).lines, id)
              strict(remote.state === 'ready' && local.sku === remote.sku, 'conflict')
            }
          }
          if (op === 'ship') validatePack(d, a)
          else
            for (const nr of a.lines)
              strict(get(get(d.orders, a.order).lines, nr).state === 'ready', 'locked')
        }
        if (['cancel', 'addAwb'].includes(op)) {
          const pack = get(d.shipments, a.nr)
          strict(!pack.manifest && !pack.cancelled && !d.returns.some((r) => r.shipment === a.nr), 'locked')
          if (official) checkShipment(await api.checkShip(pack.nr), pack, get(d.orders, pack.order))
          if (op === 'addAwb') uniqueTracking(d, a.carrier, a.awb)
          if (op === 'cancel') strict(q.cancelOrder === a.nr, 'fApproval')
        }
        if (op === 'stock') {
          const skus = a.items.map((i) => i.sku)
          if (official) {
            const current = stockRows(p, skus, await api.stocks(skus))
            a.items.forEach((x, i) => {
              const prev = d.stock.find((r) => r.sku === x.sku)
              strict(
                success(current[i]) &&
                  current[i].qty === x.before &&
                  (!prev?.stamp || Date.parse(current[i].stock_updated_at) === Date.parse(prev.stamp)),
                'conflict',
              )
            })
          }
          for (const x of a.items) {
            const prev = d.stock.find((r) => r.sku === x.sku)
            strict(prev && !prev.error && prev.qty === x.before && x.before !== x.qty, 'conflict')
            strict(x.qty > 0 || q.zero === true, 'fApproval')
          }
        }
        if (official) {
          stamp()
          d.pending = { key: randomUUID(), op, target, data: a, at: now() }
          save()
          sent = true
        }
        if (op === 'ship') {
          if (official) await api.ship(a)
          savePack(d, a, q.channel)
        } else if (op === 'stock') {
          let response
          if (official) {
            const ack = await api.stock(a.items.map((x) => ({ partner_sku: x.sku, qty: x.qty })))
            response = stockRows(
              p,
              a.items.map((x) => x.sku),
              ack,
            )
            strict(
              response.every(
                (x) =>
                  x?.status &&
                  (typeof x.status.status_code === 'string' || typeof x.status.status_id === 'number'),
              ),
              'badResponse',
            )
          }
          result = { ok: 0, failed: 0, failedSkus: [], changes: a.items }
          a.items.forEach((x, i) => {
            const prev = d.stock.find((r) => r.sku === x.sku)
            if (official && !success(response[i])) {
              result.failed++
              result.failedSkus.push(x.sku)
              prev.error = 'fRejected'
            } else {
              result.ok++
              if (official) Object.assign(prev, { requested: x.qty, submitted: now(), error: 'fReadBack' })
              else Object.assign(prev, { qty: x.qty, stamp: now(), observed: now(), error: '' })
            }
          })
        } else if (op === 'oos' || op === 'cancel') {
          if (official) await (op === 'oos' ? api.oos(a) : api.cancel(a.nr))
          const pack = op === 'cancel' ? get(d.shipments, a.nr) : a
          for (const nr of pack.lines) get(get(d.orders, pack.order).lines, nr).state = 'cancelled'
          if (op === 'cancel') pack.cancelled = true
        } else if (op === 'addAwb') {
          if (official) await api.addAwb(a)
          get(d.shipments, a.nr).extra.push({ carrier: a.carrier, awb: a.awb })
        } else if (op === 'awb') {
          const awb = official ? code((await api.awb()).awb_nrs?.[0]) : 'TEST-' + randomUUID().slice(0, 8)
          strict(!d.awbs.includes(awb), 'duplicate')
          d.awbs.unshift(awb)
          target = awb
        } else if (op === 'sandboxOrder') {
          target = code((await api.sandboxOrder(a)).fbpi_order_nr)
          d.testOrder = target
          d.sandboxOrders = [...(d.sandboxOrders || []), target]
        }
        d.pending = null
      } else if (op === 'seed') {
        strict(demo, 'forbidden')
        seed(d)
      } else if (op === 'import') {
        strict(q.channel === 'file', 'fManual')
        importDirect(d, p, q.rows)
        result = { ok: q.rows.length }
      } else if (op === 'record') {
        strict(q.channel === 'file', 'fManual')
        savePack(d, safeAction('ship', q), 'file')
      } else if (op === 'manifest') {
        addManifest(d, q)
      } else if (op === 'handover') {
        const m = get(d.manifests, q.nr)
        strict(!m.closed, 'locked')
        m.closed = now()
      } else if (op === 'receive' || op === 'inspect') {
        returnFlow(d, q, q.channel)
      } else if (op === 'threshold') {
        d.threshold = quantity(q.threshold)
      } else if (op === 'verify' && official) {
        await verify()
      } else if (op === 'automatic' && official) {
        if (q.enabled === true) await verify()
        d.automatic = q.enabled === true
        d.nextSync = now()
      } else if (op === 'orders' && official) {
        result = await syncOrders(q.days || 7)
      } else if (op === 'order' && official) {
        mergeOrder(d, await refreshOrder(q.nr))
      } else if (op === 'stocks' && official) {
        result = await readStock(q.skus)
      } else if (op === 'lookup' && official) {
        const barcode = code(q.barcode)
        const rows = matchReturn(p, d, barcode, await api.returns(barcode))
        d.lookup = { barcode, items: rows, time: now() }
        result = { ok: rows.length }
      } else if (op === 'offers' && official) {
        const rows = []
        for (const sku of ids(q.skus, 25)) {
          const r = await api.offer(sku)
          strict(r.partner_sku === sku && Array.isArray(r.offers), 'badResponse')
          const matches = r.offers.filter(
            (x) => x.country_code?.toUpperCase() === p.country && x.business_model === p.model,
          )
          strict(matches.length === 1, 'nScope')
          const v = matches[0]
          rows.push({
            country_code: p.country,
            id_partner: p.partner,
            partner_sku: sku,
            sku: code(r.sku),
            title: r.title || '',
            brand: r.brand || '',
            business_model: p.model,
            offer_code: v.offer_code || '',
            price: String(v.price?.amount ?? ''),
            currency: v.price?.currency || '',
            is_active: String(v.is_active ?? ''),
            live_status: String(v.live_status ?? ''),
            active_net_stock: String(v.active_net_stock ?? ''),
            offer_issues: (v.offer_issues || [])
              .map((x) => [x.reason, x.subreason, x.description].filter(Boolean).join(' · '))
              .join(' / ')
              .slice(0, 1800),
            observed_at: now(),
          })
        }
        stamp()
        result = {
          ok: await noon(owner, { op: 'offers', scope: p.rev, shop: shop.id, confirm: true, rows }),
        }
      } else if (op === 'checkShip' && official) {
        const nr = code(q.nr),
          r = await api.checkShip(nr)
        const old = d.shipments.find((x) => x.nr === nr)
        if (old) {
          checkShipment(r, old, get(d.orders, old.order))
          old.verified = now()
        } else {
          const order = get(d.orders, r.fbpi_order_nr)
          const pack = {
            nr,
            order: order.nr,
            lines: ids(
              r.items?.map((x) => x.mp_item_nr),
              500,
            ),
            carrier: code(r.awbs?.[0]?.courier),
            awb: code(r.awbs[0].awb_nr),
          }
          checkShipment(r, pack, order)
          for (const id of pack.lines) {
            const l = get(order.lines, id)
            strict(['ready', 'sent'].includes(l.state), 'conflict')
            l.state = 'ready'
          }
          savePack(d, pack, 'official')
          get(d.shipments, nr).verified = now()
        }
      } else if (op === 'resolve' && official) {
        const w = d.pending
        strict(
          w &&
            q.key === w.key &&
            q.approve === shop.code &&
            q.note?.trim().length >= 4 &&
            q.note.length <= 180,
          'fApproval',
        )
        if (w.op === 'ship' && q.applied === true) {
          const pack = get(d.shipments, w.data.nr)
          strict(pack.verified && pack.order === w.data.order && pack.awb === w.data.awb, 'conflict')
        }
        if (w.op === 'stock')
          for (const x of w.data.items) {
            const row = d.stock.find((y) => y.sku === x.sku)
            strict(row && !row.error && row.observed > w.at, 'fReadBack')
          }
        if (q.applied === true && ['oos', 'cancel'].includes(w.op)) {
          const pack = w.op === 'cancel' ? get(d.shipments, w.data.nr) : w.data
          const fresh = await refreshOrder(pack.order)
          strict(
            pack.lines.every((n) => get(fresh.lines, n).state === 'cancelled'),
            'conflict',
          )
          mergeOrder(d, fresh)
          if (w.op === 'cancel') pack.cancelled = true
        }
        if (q.applied === true && w.op === 'addAwb') {
          const pack = get(d.shipments, w.data.nr)
          const info = await api.checkShip(pack.nr)
          strict(
            info.fbpi_order_nr === pack.order &&
              info.awbs?.some((x) => x.courier === w.data.carrier && x.awb_nr === w.data.awb),
            'conflict',
          )
          pack.extra.push({ carrier: w.data.carrier, awb: w.data.awb })
        }
        result = { operation: w.op, note: q.note, applied: q.applied === true }
        target = w.target
        d.pending = null
      } else fail('notConfigured')
      if (!sent) stamp()
      if (background && op !== 'order')
        d.nextSync = new Date(Date.now() + b.intervalMinutes * 60000).toISOString()
      addHistory(d, op, target, result.failed ? 'partial' : 'ok', result)
      save()
      s.audit(owner, shop.id, 'fulfillment', op)
      return resolved()
    } catch (e) {
      if (sent) {
        const persisted = read()
        if (persisted.pending) {
          const rejected = ['fAuth', 'fRejected', 'rateLimited', 'fMissing'].includes(e.publicCode)
          if (rejected) persisted.pending = null
          addHistory(persisted, op, target, rejected ? 'rejected' : 'uncertain', {
            error: e.publicCode || 'badResponse',
          })
          persisted.rev++
          s.save(owner, kind, persisted, ref)
          s.audit(owner, shop.id, 'fulfillment', rejected ? 'rejected' : 'uncertain')
          if (!rejected) fail('fUncertain')
        }
      }
      throw e
    } finally {
      locks.delete(ref)
    }
  }

  function receive(event, secret) {
    const meta = event?.metadata
    const b = accounts.find((x) => x.destination && x.destination === meta?.destination_id)
    strict(
      b && b.secret && typeof secret === 'string' && equal(secret, b.secret) && !config.sandbox,
      'forbidden',
    )
    const shop = authorize(s, b)
    strict(
      event.event_type === 'FBPI::ORDER_SYNC' &&
        event.event_schema_version === 1 &&
        meta.project_code === b.project,
      'nScope',
    )
    const nr = code(event.payload?.order_nr),
      key = eventKey(b.owner, b.shop, code(meta.message_id))
    const existing = s.byRef(b.owner, 'noonEvent', key)
    if (existing) {
      strict(existing.nr === nr, 'conflict')
      return
    }
    s.save(
      b.owner,
      'noonEvent',
      { nr, shop: b.shop, scope: shop.noon.rev, stage: 'queued', attempts: 0, next: 0 },
      key,
    )
    s.audit(b.owner, b.shop, 'fulfillment', 'queued')
  }
  let polling = false
  async function poll() {
    if (polling || config.sandbox) return
    polling = true
    try {
      for (const b of accounts) {
        try {
          const shop = authorize(s, b)
          const q = { shop: b.shop, scope: shop.noon.rev, channel: 'official' }
          const task = (op, params) => run(b.owner, { ...q, ...params, op }, true)
          const events = s
            .list(b.owner, 'noonEvent')
            .filter(
              (x) =>
                x.shop === b.shop && x.scope === q.scope && x.stage === 'queued' && x.next <= Date.now(),
            )
            .reverse()
            .slice(0, 20)
          for (const ev of events) {
            try {
              await task('order', { nr: ev.nr })
              ev.stage = 'done'
              ev.error = ''
            } catch (e) {
              if (e.publicCode === 'fBusy') break
              ev.error = e.publicCode || 'badResponse'
              ev.next = Date.now() + Math.min(3600000, 60000 * 2 ** ev.attempts)
              if (ev.attempts >= 6 || ev.error === 'nScope') ev.stage = 'failed'
            }
            ev.attempts++
            s.save(b.owner, 'noonEvent', ev)
          }
          const read = () =>
            s.byRef(
              b.owner,
              kind,
              [b.shop, q.scope, 'official', b.system, ...(b.oauth ? ['oauth'] : [])].join('|'),
            )
          const d = read()
          if (!d?.automatic || Date.parse(d.nextSync) > Date.now()) continue
          const tasks = []
          if (b.system === 'FBPI') tasks.push(['orders', { days: 7 }])
          for (let i = 0; i < d.stock.length; i += 100)
            tasks.push(['stocks', { skus: d.stock.slice(i, i + 100).map((r) => r.sku) }])
          for (const [op, args] of tasks) {
            if (!read()?.automatic) break
            try {
              await task(op, args)
            } catch (e) {
              if (e.publicCode === 'fBusy') break
              const current = read()
              current.rev++
              current.nextSync = new Date(Date.now() + b.intervalMinutes * 60000).toISOString()
              addHistory(current, op, shop.code, 'rejected', { error: e.publicCode || 'badResponse' })
              s.save(b.owner, kind, current)
            }
          }
        } catch {
          /* An invalidated binding cannot affect another store. */
        }
      }
    } finally {
      polling = false
    }
  }
  return { run, receive, poll }
}

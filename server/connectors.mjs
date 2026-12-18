import { marketOf } from '../src/advisor.mjs'
import { fail, strict, hash, now } from './store.mjs'
import {
  categories,
  currencies,
  safeUrl,
  cleanProductUrl,
  numberOrNull,
  shipmentErrors,
} from '../src/domain.mjs'
import { parse } from 'csv-parse/sync'
import { randomUUID } from 'node:crypto'

export async function request(config, name, owner, payload, headers = {}) {
  const endpoint = config[name]
  strict(endpoint, 'notConfigured')
  const signal = AbortSignal.timeout(config.timeout)
  try {
    const response = await fetch(endpoint.url, {
      method: 'POST',
      redirect: 'error',
      signal,
      headers: {
        'Content-Type': 'application/json',
        'X-Marsa-User': owner,
        ...(endpoint.token ? { Authorization: 'Bearer ' + endpoint.token } : {}),
        ...headers,
      },
      body: JSON.stringify(payload),
    })
    if (response.status === 429) fail('rateLimited')
    if (response.status === 401 || response.status === 403) fail('upstreamAuth')
    if (!response.ok) fail('upstreamError', { status: response.status })
    const parts = []
    let size = 0
    for await (const part of response.body) {
      size += part.length
      if (size > 4 * 1024 * 1024) fail('badResponse')
      parts.push(part)
    }
    return JSON.parse(Buffer.concat(parts).toString('utf8'))
  } catch (e) {
    if (e.publicCode) throw e
    fail(signal.aborted ? 'timeout' : e instanceof SyntaxError ? 'badResponse' : 'offline')
  }
}

const text = (s, n = 120) =>
  typeof s === 'string' || typeof s === 'number' ? String(s).trim().slice(0, n) : ''
export function timestamp(value) {
  const t = Date.parse(value)
  return Number.isFinite(t) && t <= Date.now() + 60000 ? new Date(t).toISOString() : null
}
const idRef = (src, id) => hash(src.trim().toLowerCase() + '|' + id)
export function parseRows(data) {
  if (typeof data.csv === 'string') {
    try {
      strict(data.csv.length < 2048000)
      return parse(data.csv, {
        bom: true,
        columns: (keys) => {
          strict(
            new Set(keys).size === keys.length &&
              keys.every(
                (k) => /^[a-zA-Z][a-zA-Z0-9_]{0,50}$/.test(k) && !['prototype', 'constructor'].includes(k),
              ),
          )
          return keys
        },
        trim: true,
        skip_empty_lines: true,
        to: 202,
      })
    } catch {
      fail('invalidCSV')
    }
  }
  return data.items
}
function trackingRef(row, sample = false) {
  return hash(
    JSON.stringify([sample ? 'demo' : 'live', row.carrier.toUpperCase(), row.tracking.toUpperCase()]),
  )
}
export function makeShipping(s, cfg) {
  // Re-index legacy tracking numbers without changing outstanding gateway retries.
  s.transaction(() => {
    for (const row of s.rows("SELECT id,owner,content,ref FROM records WHERE kind='shipment'")) {
      const item = JSON.parse(row.content)
      if (!item.tracking) continue
      const key = trackingRef(item, item.sample)
      if (key !== row.ref)
        s.run(
          'UPDATE records SET ref=?,content=? WHERE id=?',
          key,
          JSON.stringify({ ...item, legacyKey: !!item.target }),
          row.id,
        )
    }
  })
  function create(owner, data, sample = false) {
    const items = parseRows(data)
    strict(
      Array.isArray(items) &&
        items.length > 0 &&
        items.length <= 200 &&
        (!data.csv ||
          ['order', 'tracking', 'qty', 'carrier', 'warehouse'].every((k) => Object.hasOwn(items[0], k))),
      'invalidCSV',
    )
    const results = []
    s.transaction(() => {
      for (const row of items) {
        strict(row && typeof row === 'object', 'invalidCSV')
        const entry = Object.fromEntries(
          ['order', 'tracking', 'carrier', 'warehouse', 'qty'].map((k) => [k, text(row[k], 150)]),
        )
        const ref = entry.tracking ? trackingRef(entry, sample) : randomUUID()
        const old = s.byRef(owner, 'shipment', ref)
        if (old) {
          results.push({ ...old, duplicate: true })
          continue
        }
        const record = s.save(
          owner,
          'shipment',
          { ...entry, status: 'unsynced', sample, errors: shipmentErrors(entry) },
          ref,
        )
        results.push(record)
        s.audit(owner, record.id, 'shipmentCreated')
      }
    })
    return results
  }
  function edit(owner, data) {
    const row = s.get(owner, 'shipment', data.id)
    strict(['failed', 'unsynced'].includes(row.status) && !row.locked, 'locked')
    const next = { ...row, status: 'unsynced', error: null }
    for (const key of ['order', 'tracking', 'carrier', 'warehouse', 'qty']) next[key] = text(data[key], 150)
    const ref = next.tracking ? trackingRef(next, row.sample) : randomUUID()
    const old = s.byRef(owner, 'shipment', ref)
    strict(!old || old.id === row.id, 'duplicate')
    next.errors = shipmentErrors(next)
    s.transaction(() => {
      s.run('UPDATE records SET ref=? WHERE id=? AND owner=?', ref, row.id, owner)
      s.save(owner, 'shipment', next)
      s.audit(owner, row.id, 'shipmentEdited')
    })
    return next
  }
  async function one(owner, id) {
    const item = s.get(owner, 'shipment', id)
    if (item.status === 'syncing' || item.status === 'synced') return item
    const errors = shipmentErrors(item)
    const local = item.sample || !cfg.warehouse
    const target = hash(local ? 'local' : cfg.warehouse.url)
    const key = item.legacyKey
      ? hash([owner, target, item.sample ? 'demo' : 'real', item.tracking.toUpperCase()].join('|'))
      : hash(JSON.stringify([owner, target, trackingRef(item, item.sample)]))
    const save = (more) => s.save(owner, 'shipment', { ...item, errors, local, ...more })
    if (item.target && item.target !== target) fail('changedTarget')
    if (Object.keys(errors).length) {
      s.audit(owner, id, 'syncFailed', 'invalidFields')
      return save({ status: 'failed', error: 'invalidFields' })
    }
    save({ status: 'syncing', target, locked: true, error: null })
    s.audit(owner, id, 'syncStart', local ? 'local' : 'remote')
    try {
      let receipt
      if (local) {
        s.run(
          'INSERT OR IGNORE INTO receipts VALUES (?,?,?,?)',
          owner,
          key,
          'TEST-' + key.slice(0, 12).toUpperCase(),
          now(),
        )
        receipt = s.first('SELECT receipt FROM receipts WHERE owner=? AND key=?', owner, key).receipt
      } else {
        const { order, tracking, carrier, warehouse, qty } = item
        const obj = await request(
          cfg,
          'warehouse',
          owner,
          { idempotencyKey: key, order, tracking, carrier, warehouse, qty: Number(qty) },
          { 'Idempotency-Key': key },
        )
        strict(
          obj?.ok === true &&
            typeof obj.receipt === 'string' &&
            obj.receipt.trim() &&
            obj.receipt.length <= 128,
          'badReceipt',
        )
        receipt = obj.receipt
      }
      s.audit(owner, id, 'syncDone', local ? 'local' : 'remote')
      return save({ status: 'synced', locked: true, target, error: null, receipt, syncedAt: now() })
    } catch (e) {
      const error = e.publicCode || 'upstreamError'
      s.audit(owner, id, 'syncFailed', error)
      return save({ status: 'failed', error, target, locked: true })
    }
  }
  async function sync(owner, ids) {
    strict(
      Array.isArray(ids) &&
        ids.length &&
        ids.length <= cfg.batchLimit &&
        ids.every((v) => typeof v === 'string'),
      'batchLimit',
    )
    const pending = [...new Set(ids)]
    for (const id of pending) s.get(owner, 'shipment', id)
    const results = []
    async function worker() {
      while (pending.length) {
        const id = pending.shift()
        try {
          results.push(await one(owner, id))
        } catch (e) {
          results.push({ id, status: 'failed', error: e.publicCode || 'upstreamError' })
        }
      }
    }
    await Promise.all(Array.from({ length: 4 }, worker))
    return results
  }
  return { create, edit, sync }
}

const sampleRows = [
  ['headset', '头戴式耳机', 'سماعات رأس', 'electronics', 36, 49, 10, '黑色', '', true, 96],
  ['bottle', '磨砂随行水杯', 'قارورة مياه مطفية', 'outdoor', 13.5, 18, 20, '雾绿', '', true, 93],
  ['watch', '简约圆盘腕表', 'ساعة يد دائرية', 'fashion', 26, 32, 12, '白色', null, false, 90],
  ['mug', '圆润陶瓷马克杯', 'كوب خزفي', 'home', 8.9, 12, 24, '白釉', '', false, 89],
  ['bag', '手提购物袋', 'حقيبة تسوّق', 'fashion', 3.5, 6.2, 50, '牛皮纸色', null, true, 86],
  ['lamp', '可调节阅读灯', 'مصباح قراءة قابل للتعديل', 'office', 31, 46, 10, '灰色', '示例品牌', false, 82],
  ['shoes', '低帮休闲鞋', 'حذاء رياضي منخفض', 'fashion', 68, 78, 5, null, null, null, 80],
  ['chair', '弧背休闲椅', 'كرسي بظهر مقوّس', 'home', 67, 89, 4, '浅灰', '', true, 77],
]
export const assets = sampleRows.map((r) => r[0])
export const active = (p) => !p.takenDown && (!p.expiresAt || Date.parse(p.expiresAt) > Date.now())
export function eligible(p, prefs) {
  return (
    !!p.recommended &&
    active(p) &&
    prefs.categories.includes(p.category) &&
    (prefs.minScore === 0 || (p.score != null && p.score >= prefs.minScore))
  )
}
export function makeCatalog(s, cfg) {
  const running = new Map()
  function ingest(owner, items, channel = 'manual', withinTransaction = false) {
    strict(Array.isArray(items) && items.length <= 200, 'invalidCSV')
    const isFeed = ['hot', 'supply'].includes(channel)
    const sample = channel === 'sample'
    const prefs = s.user(owner).prefs
    let inserted = 0,
      updated = 0,
      notified = 0
    const commit = withinTransaction ? (fn) => fn() : s.transaction
    commit(() => {
      for (const [index, row] of items.entries()) {
        const bad = () => fail(isFeed ? 'badResponse' : 'invalidRow', { row: index + 1 })
        if (!row || typeof row !== 'object') bad()
        const source = channel === 'supply' ? '1688' : text(row.source, 80)
        const sourceId =
          text(row.sourceId, 240) ||
          (!isFeed && cleanProductUrl(row.url) ? hash(cleanProductUrl(row.url)) : '')
        if (!source || !sourceId) bad()
        const ref = (sample ? 'example:' : '') + idRef(source, sourceId)
        const old = s.byRef(owner, 'product', ref)
        if (row.takenDown === true || row.takenDown === 'true') {
          if (old) {
            s.save(owner, 'product', { ...old, takenDown: true, unread: false })
            s.audit(owner, old.id, 'delisted')
            updated++
          }
          continue
        }
        const name = text(row.name, 180),
          sourceTime = timestamp(row.sourceTime) || (!isFeed && !row.sourceTime ? now() : null)
        const category = row.category || 'other'
        if (!name || !sourceTime || !categories.includes(category)) bad()
        const price = numberOrNull(row.price),
          max = numberOrNull(row.max),
          moq = numberOrNull(row.moq),
          score = numberOrNull(row.score)
        for (const [k, n] of Object.entries({ price, max, moq, score })) {
          if (row[k] != null && row[k] !== '' && (n === null || n < 0 || n > 1e9)) bad()
        }
        if (
          (max !== null && (price === null || max < price)) ||
          score > 100 ||
          (moq !== null && (!Number.isInteger(moq) || moq < 1))
        )
          bad()
        const currency = text(row.currency, 8).toUpperCase()
        if ((currency && !currencies.includes(currency)) || (price !== null && !currency)) bad()
        const oem = String(row.oem) === 'true' ? true : String(row.oem) === 'false' ? false : null
        const reason = text(row.reason, 240)
        const recommended = !!reason && channel !== 'capture'
        if (channel === 'hot' && !reason) bad()
        const expiry = row.expiresAt
          ? new Date(row.expiresAt).getTime()
          : isFeed
            ? Date.parse(sourceTime) + cfg.ttl * 3600000
            : null
        if (expiry !== null && !Number.isFinite(expiry)) bad()
        if (old && channel === 'capture' && old.channel !== 'capture') {
          if (!old.saved) s.save(owner, 'product', { ...old, saved: true })
          s.audit(owner, old.id, 'captured', 'duplicateItem')
          updated++
          continue
        }
        if (old && Date.parse(sourceTime) < Date.parse(old.sourceTime)) continue
        let inputTiers = row.tiers
        if (typeof inputTiers === 'string' && inputTiers) {
          try {
            inputTiers = JSON.parse(inputTiers)
          } catch {
            bad()
          }
        }
        const tiers = []
        if (inputTiers) {
          if (!Array.isArray(inputTiers) || inputTiers.length > 12) bad()
          for (const part of inputTiers) {
            const min = numberOrNull(part?.min),
              cost = numberOrNull(part?.price)
            if (
              !currency ||
              !Number.isInteger(min) ||
              min < 1 ||
              min > 1e8 ||
              min <= (tiers.at(-1)?.min || 0) ||
              cost === null ||
              cost < 0 ||
              cost > 1e9
            )
              bad()
            tiers.push({ min, price: cost })
          }
        }
        const gallery = [
          ...new Set(
            (Array.isArray(row.gallery) ? row.gallery : text(row.gallery, 15000).split(' | '))
              .slice(0, 9)
              .map((link) => safeUrl(link, true))
              .filter((link) => link && link.length <= 1800),
          ),
        ]
        let market = null
        if (row.market != null) {
          try {
            market = marketOf(row.market)
            if (!market) bad()
          } catch {
            bad()
          }
        }
        // A new market snapshot replaces all previous indicators, including missing values.
        const prod = {
          ...old,
          market,
          gallery,
          tiers,
          source,
          sourceId,
          name,
          category,
          price,
          max,
          moq,
          score,
          currency,
          oem,
          brand: row.brand == null ? null : text(row.brand),
          spec: text(row.spec, 240),
          reason,
          recommended,
          sample,
          sourceTime,
          channel,
          takenDown: false,
          expiresAt: expiry === null ? null : new Date(expiry).toISOString(),
          url: cleanProductUrl(row.url).slice(0, 1500),
          image: sample
            ? row.image
            : channel === 'capture' &&
                /^http:\/\/127\.0\.0\.1:47821\/examples\/[a-z]+\.jpg$/.test(row.image)
              ? row.image
              : safeUrl(row.image, true).slice(0, 1800),
          ...(sample ? { arabic: row.arabic, arabicSpec: row.arabicSpec } : {}),
          saved: old?.saved ?? ['capture', 'manual'].includes(channel),
        }
        if (old && channel === 'capture') {
          // Merge only source quotation and media; retain curated copy & reviews.
          const quote = price == null ? {} : { price, currency, max, tiers, moq, sourceTime }
          Object.assign(prod, old, quote, {
            saved: true,
            gallery: gallery.length ? gallery : old.gallery,
            image: prod.image || old.image,
          })
          if (price != null && (price !== old.price || currency !== old.currency))
            prod.previousQuote = { price: old.price, currency: old.currency, at: old.sourceTime }
        }
        if (eligible(prod, prefs) && !prod.pushedAt) {
          prod.pushedAt = now()
          prod.unread = true
          notified++
        }
        const stored = s.save(owner, 'product', prod, ref)
        if (old) updated++
        else inserted++
        if (!old || channel === 'manual')
          s.audit(owner, stored.id, channel === 'capture' ? 'captured' : 'imported', channel)
        if (!old?.pushedAt && prod.pushedAt) s.audit(owner, stored.id, 'pushed')
      }
    })
    return { inserted, updated, notified }
  }
  function samples(owner) {
    const time = now()
    return ingest(
      owner,
      sampleRows.map(([id, name, arabic, category, price, max, moq, spec, brand, oem, score], i) => ({
        name,
        arabic,
        category,
        price,
        max,
        moq,
        spec,
        arabicSpec: ['أسود', 'أخضر مطفي', 'أبيض', 'طلاء أبيض', 'بني فاتح', 'رمادي', null, 'رمادي فاتح'][i],
        brand,
        oem,
        score,
        currency: 'CNY',
        image: id,
        source: '1688',
        sourceId: 'SAMPLE-' + (101 + i),
        sourceTime: time,
        reason: i % 3 === 0 ? 'reasonVolume' : i % 3 === 1 ? 'reasonGrowth' : 'reasonRepeat',
      })),
      'sample',
    )
  }
  function refresh(owner, name) {
    strict(['hot', 'supply'].includes(name) && cfg[name], 'notConfigured')
    const key = owner + name
    if (running.has(key)) return running.get(key)
    const work = (async () => {
      const entry = s.byRef(owner, 'connection', name) || { name }
      try {
        const response = await request(cfg, name, owner, { limit: 200, after: entry.success || null })
        strict(Array.isArray(response?.items), 'badResponse')
        const result = ingest(owner, response.items, name)
        s.save(owner, 'connection', { ...entry, success: now(), error: null }, name)
        s.audit(owner, '', 'feedRefresh', name)
        return result
      } catch (e) {
        const error = e.publicCode || 'badResponse'
        s.save(owner, 'connection', { ...entry, error }, name)
        s.audit(owner, '', 'feedFailed', error)
        fail(error)
      } finally {
        running.delete(key)
      }
    })()
    running.set(key, work)
    return work
  }
  async function poll() {
    for (const { id } of s.rows('SELECT id FROM users')) {
      for (const name of ['hot', 'supply']) {
        if (!cfg[name]) continue
        const last = s.byRef(id, 'connection', name)
        if (last && Date.now() - Date.parse(last.updated) < cfg.interval * 60000) continue
        await refresh(id, name).catch(() => {})
      }
    }
  }
  return { ingest, samples, refresh, poll }
}

import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { openStore, now } from '../server/store.mjs'
import { makeService } from '../server/service.mjs'
import { readConfig } from '../server/config.mjs'
import { categories } from '../src/domain.mjs'
import { eligible } from '../server/connectors.mjs'
import { setTimeout as delay } from 'node:timers/promises'
const shipment = {
  carrier: 'SF',
  tracking: 'SF153781522279',
  order: 'PO-202612-1002',
  warehouse: 'JED-01',
  qty: '3',
}
const product = {
  sourceId: '60139981002',
  name: '可折叠收纳篮',
  source: '1688',
  category: 'home',
  price: '8.2',
  max: '10.5',
  currency: 'CNY',
  brand: '',
  moq: 30,
  oem: true,
  reason: '近一周采购量上升',
  score: 89,
  sourceTime: now(),
}
async function fixture(t, handlers = {}) {
  const s = openStore(':memory:')
  const server = createServer(async (req, res) => {
    const data = []
    for await (const buf of req) data.push(buf)
    const result = await handlers[req.url.slice(1)](JSON.parse(Buffer.concat(data)), req.headers)
    res.writeHead(result.status || 200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(result))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections()
    server.close()
    s.db.close()
  })
  const config = readConfig('config.example.json')
  config.timeout = 300
  for (const k of Object.keys(handlers))
    config[k] = { url: 'http://127.0.0.1:' + server.address().port + '/' + k, token: 'qa-connector-token' }
  const owner = 'qa'
  s.run('INSERT INTO users VALUES(?,?,?,?,?,?)', owner, 'case@test.local', '', '', '{}', now())
  const service = makeService(s, config)
  const { hash } = await import('../server/store.mjs')
  const token = 'a'.repeat(64)
  s.run('INSERT INTO sessions VALUES(?,?,?)', hash(token), owner, Date.now() + 300000)
  return { s, config, service, call: (action, data) => service.call({ action, data, token }) }
}
test('F1 · single and mixed batches, validation, per-row correction, duplicate receipt protection', async (t) => {
  const { s, call } = await fixture(t)
  const items = await call('shipment', {
    items: [shipment, { ...shipment, tracking: 'ZTO010261391' }, { ...shipment, tracking: 'bad!' }],
  })
  const ids = items.map((o) => o.id)
  const single = await call('sync', { ids: [ids[0]] })
  assert.equal(single[0].status, 'synced')
  assert.ok(single[0].local)
  const batch = await call('sync', { ids })
  assert.equal(batch.filter((v) => v.status === 'synced').length, 2)
  assert.equal(batch.find((v) => v.status === 'failed').errors.tracking, 'trackingFormat')
  assert.equal(s.first('SELECT COUNT(*) AS n FROM receipts').n, 2)
  await call('shipment', { ...shipment, id: ids[2], tracking: 'YTO123993100' })
  const retry = await call('sync', { ids: [ids[2]] })
  assert.ok(retry[0].receipt)
  await Promise.all([call('sync', { ids }), call('sync', { ids })])
  assert.equal(s.first('SELECT COUNT(*) AS n FROM receipts').n, 3)
  assert.equal((await call('shipment', { items: [shipment] }))[0].duplicate, true)
  assert.equal((await call('list', { kind: 'shipment' })).length, 3)
  const imported = await call('shipment', {
    csv: 'order,tracking,carrier,warehouse,qty\nPO123,QA2026555,YTO,RUH-01,1',
  })
  assert.equal(imported[0].order, 'PO123')
  await assert.rejects(call('shipment', { csv: 'bad,headers\n1,2' }), /invalidCSV/)
})
test('F1 · external contract, late response, 429, malformed receipt, concurrent submit and safe retry', async (t) => {
  let calls = 0
  const saved = new Map(),
    seen = []
  const { call, config } = await fixture(t, {
    warehouse: async (payload, headers) => {
      calls++
      assert.equal(headers.authorization, 'Bearer qa-connector-token')
      assert.equal(headers['idempotency-key'], payload.idempotencyKey)
      if (payload.tracking === 'QA-LIMIT') return { status: 429 }
      if (payload.tracking === 'QA-BAD') return { ok: true }
      seen.push(payload.idempotencyKey)
      if (!saved.has(payload.idempotencyKey)) {
        saved.set(payload.idempotencyKey, 'receipt-' + calls)
        await delay(500)
      }
      return { ok: true, receipt: saved.get(payload.idempotencyKey) }
    },
  })
  const ids = (
    await call('shipment', {
      items: [shipment, { ...shipment, tracking: 'QA-LIMIT' }, { ...shipment, tracking: 'QA-BAD' }],
    })
  ).map((x) => x.id)
  const run = call('sync', { ids })
  const concurrent = await call('sync', { ids: [ids[0]] })
  assert.equal(concurrent[0].status, 'syncing')
  const out = await run
  assert.deepEqual(out.map((r) => r.error).sort(), ['badReceipt', 'rateLimited', 'timeout'])
  assert.equal(calls, 3)
  const retry = await call('sync', { ids: [ids[0]] })
  assert.equal(retry[0].status, 'synced')
  assert.equal(seen[0], seen[1])
  assert.equal(saved.size, 1)
  assert.equal(retry[0].local, false)
  await call('sync', { ids: [ids[0]] })
  assert.equal(calls, 4)
  const state = await call('state')
  assert.ok(!JSON.stringify(state).includes(config.warehouse.token))
  const demo = await call('examples')
  const sample = (await call('state')).shipments.find((x) => x.sample && x.tracking)
  assert.equal((await call('sync', { ids: [sample.id] }))[0].local, true)
  assert.equal(calls, 4)
})
test('F5 + F6 · scheduled connector, dedup, eligibility, unsubscribe, delisting, expiry and cached fallback', async (t) => {
  let status = 200,
    items = [product, product],
    requests = 0
  const { call, service, s } = await fixture(t, {
    supply: () => {
      requests++
      return { status, items }
    },
  })
  await service.poll()
  await service.poll()
  assert.equal(requests, 1)
  let state = await call('state')
  assert.equal(state.products.length, 1)
  assert.equal(state.products[0].price, 8.2)
  assert.equal(state.products[0].source, '1688')
  assert.equal((await call('badge')).count, 1)
  await call('readAll')
  const id = state.products[0].id
  await call('mark', { id, saved: true, review: 'no' })
  await call('refresh', { name: 'supply' })
  assert.equal((await call('badge')).count, 0)
  assert.equal((await call('detail', { kind: 'product', id })).review, 'no')
  assert.equal((await call('detail', { kind: 'product', id })).saved, true)
  await call('prefs', { categories: categories.filter((c) => c !== 'home') })
  items = [{ ...product, sourceId: 'new-id', price: null, max: null, brand: null, oem: null, moq: null }]
  await call('refresh', { name: 'supply' })
  state = await call('state')
  assert.equal((await call('badge')).count, 0)
  assert.equal(state.products.filter((p) => eligible(p, state.user.prefs)).length, 0)
  assert.equal(state.products.find((p) => p.sourceId === 'new-id').price, null)
  status = 429
  await assert.rejects(call('refresh', { name: 'supply' }), /rateLimited/)
  assert.equal((await call('state')).connections[0].error, 'rateLimited')
  assert.equal((await call('state')).products.length, 2)
  status = 200
  items = [
    { sourceId: product.sourceId, takenDown: true },
    { ...product, sourceId: 'expired', expiresAt: '2025-01-01T00:00:00Z' },
  ]
  await call('refresh', { name: 'supply' })
  assert.equal((await call('state')).products.length, 1)
  await assert.rejects(call('detail', { kind: 'product', id }), /delisted/)
  await call('prefs', { categories })
  assert.equal((await call('badge')).count, 1)
  assert.equal(s.first("SELECT COUNT(*) AS n FROM audit WHERE action='pushed'").n, 2)
})
test('F2 / F5 · rate provider and hot feed reject malformed data, fail closed on import', async (t) => {
  let bad = false
  const { call } = await fixture(t, {
    exchange: ({ from, to }) => ({ from, to, source: 'QA Bank', time: now(), rate: bad ? -1 : 0.51 }),
    hot: () => ({ items: [bad ? { ...product, reason: '' } : product] }),
  })
  assert.equal((await call('quote', { from: 'CNY', to: 'SAR' })).rate, '0.51')
  assert.equal((await call('refresh', { name: 'hot' })).notified, 1)
  bad = true
  await assert.rejects(call('quote', { from: 'CNY', to: 'SAR' }), /badResponse/)
  await assert.rejects(call('refresh', { name: 'hot' }), /badResponse/)
  await assert.rejects(call('import', { items: [{ ...product, sourceId: 'ABC' }, {}] }), /invalidRow/)
  assert.equal((await call('state')).products.length, 1)
  await assert.rejects(call('refresh', { name: 'supply' }), /notConfigured/)
})
test('F1 · private test records require an explicit transfer, built-in samples never leave the device', async (t) => {
  let calls = 0
  const { call, config } = await fixture(t, {
    warehouse: () => {
      calls++
      return { ok: true, receipt: 'accepted' }
    },
  })
  const remote = config.warehouse
  delete config.warehouse
  const [row] = await call('shipment', { items: [shipment] })
  const ids = [row.id]
  await call('sync', { ids })
  await assert.rejects(call('transfer', { id: row.id }), /locked/)
  config.warehouse = remote
  await call('sync', { ids })
  assert.equal(calls, 0)
  assert.equal((await call('transfer', { id: row.id })).status, 'unsynced')
  assert.equal(calls, 0)
  assert.equal((await call('sync', { ids }))[0].receipt, 'accepted')
  assert.equal(calls, 1)
  await call('examples')
  const sample = (await call('state')).shipments.find((r) => r.sample && r.tracking)
  await call('sync', { ids: [sample.id] })
  await assert.rejects(call('transfer', { id: sample.id }), /locked/)
  assert.equal(calls, 1)
})

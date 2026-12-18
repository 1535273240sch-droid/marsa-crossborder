import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID, generateKeyPairSync, verify } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openStore } from '../server/store.mjs'
import { makeService } from '../server/service.mjs'
import { start } from '../server/http.mjs'
import { readConfig } from '../server/config.mjs'
import { loadBindings } from '../server/noon-api.mjs'
import { orderStatus, urgency, stockState, workSummary } from '../src/fulfillment.mjs'
const pair = generateKeyPairSync('rsa', { modulusLength: 2048 })
const profile = {
  country: 'SA',
  store: 'STR-1',
  project: 'PRJ-1',
  warehouse: 'WH-01',
  partner: '00123',
  model: 'noon',
  fulfillment: 'FBP',
}
const initial = {
  country_code: 'SA',
  id_partner: '00123',
  store: 'STR-1',
  warehouse_code: 'WH-01',
  order_nr: 'F1',
  mp_order_nr: 'M1',
  order_created_at: '2026-01-01T00:00:00Z',
  mp_item_nr: 'L1',
  partner_sku: '0001',
  status: 'ready',
}
const shipment = { nr: 'B1', carrier: 'noon', awb: 'AA001', lines: ['L1'], order: 'F1' }
const success = { status_id: 0, status_code: 'OK' }
const reject = (promise, expected) => assert.rejects(promise, (e) => e.publicCode === expected)
const reply = (obj = {}, status = 200, headers = {}) =>
  new Response(obj === null ? null : JSON.stringify(obj), { status, headers })
const line = (nr) => ({
  mp_item_nr: nr,
  partner_sku: '0001',
  mp_status: 'MP_ITEM_STATUS_CONFIRMED',
  integration_status: 'INTEGRATION_ITEM_STATUS_ACKNOWLEDGED',
  estimated_shipping_date: '2030-12-18T20:00:00Z',
})
const raw = (nr = 'F1') => ({
  fbpi_order_nr: nr,
  mp_order_nr: 'M' + nr.slice(1),
  mp_code: 'noon',
  merchant_code: 'STR-1',
  warehouse_code: 'WH-01',
  currency_code: 'SAR',
  mp_country_code: 'sa',
  order_created_at: initial.order_created_at,
  items: [line('L1'), line('L2')],
})
const wh = {
  warehouse_code: 'WH-01',
  is_active: true,
  display_name: 'Test',
  fulfillment_system_code: 'fbpi',
}
async function make(t, { http = false } = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'marsa-ops-'))
  const calls = [],
    routes = {},
    accounts = []
  const send = async (url, init) => {
    const u = new URL(url)
    assert.equal(u.origin, 'https://noon-api-gateway.noon.partners')
    const name = u.pathname,
      body = init.body && JSON.parse(init.body)
    calls.push({ name, body, search: u.search, method: init.method })
    if (name === '/identity/public/v1/api/login') {
      assert.equal(body.default_project_code, profile.project)
      const [header, payload, sig] = body.token.split('.')
      assert.equal(JSON.parse(Buffer.from(payload, 'base64url')).sub, 'key-test')
      assert.ok(
        verify(
          'RSA-SHA256',
          Buffer.from(header + '.' + payload),
          pair.publicKey,
          Buffer.from(sig, 'base64url'),
        ),
      )
      return reply({}, 200, { 'Set-Cookie': 'test-session=session-fixture; Path=/; HttpOnly; Secure' })
    }
    assert.equal(init.headers.Cookie, 'test-session=session-fixture')
    const mock = routes[name]
    if (mock) return mock(body, u)
    if (name.includes('warehouses/list')) return reply({ warehouses: [wh] })
    if (name.endsWith('/F1/get')) return reply(raw())
    if (name.endsWith('/fbpi-orders/list')) return reply({ orders: [raw()] })
    if (name.endsWith('/stock-list'))
      return reply({
        items: body.items.map((x) => ({
          ...x,
          status: success,
          qty: 8,
          stock_updated_at: initial.order_created_at,
        })),
      })
    if (name.endsWith('/shipment/get'))
      return reply({
        fbpi_order_nr: 'F1',
        items: [{ mp_item_nr: 'L1', partner_sku: '0001' }],
        awbs: [{ courier: 'noon', awb_nr: 'AA001' }],
      })
    if (name.endsWith('awbs/get')) return reply({ awb_nrs: ['AA001'] })
    if (name.endsWith('sandbox-order/create')) return reply({ fbpi_order_nr: 'F1' })
    return reply(null)
  }
  const cfg = {
    ...readConfig('config.example.json', { isolated: true }),
    noonAccounts: accounts,
    noonFetch: send,
  }
  const app = http ? await start({ dir, config: cfg, port: 0, schedule: false }) : null
  const s = app?.store || openStore(':memory:'),
    svc = app?.service || makeService(s, cfg)
  t.after(async () => {
    if (app) await app.stop()
    else s.db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const user = async () =>
    svc.call({ action: 'register', data: { email: randomUUID() + '@qa.test', password: randomUUID() } })
  const auth = await user(),
    owner = auth.user.id
  const call = (action, data) => svc.call({ action, token: auth.token, data })
  const shop = await call('commerce', {
    op: 'shop',
    name: 'TEST',
    code: 'SA-1',
    currency: 'SAR',
    platform: 'Noon',
  })
  await call('noon', { op: 'bind', shop: shop.id, rev: 0, profile })
  const b = {
    ...profile,
    owner,
    shop: shop.id,
    privateKey: pair.privateKey,
    keyId: 'key-test',
    system: 'FBPI',
    writes: ['stock', 'oos', 'ship', 'awb', 'addAwb', 'cancel'],
    intervalMinutes: 10,
    secret: randomUUID(),
    destination: 'dest',
  }
  accounts.push(b)
  const ops = (channel = 'official') => {
    let rev = 0
    return async (op, other = {}) => {
      const r = await call('fulfillment', {
        op,
        channel,
        shop: shop.id,
        scope: 1,
        rev,
        confirm: true,
        approve: 'SA-1',
        operation: op,
        ...other,
      })
      rev = r.rev
      return r
    }
  }
  return { dir, s, svc, app, user, owner, call, ops, act: ops(), routes, calls, b, shop }
}
test('Ops 01 · credential file, scoped service, no secret in state, viewer and stale revision blocked', async (t) => {
  const { b, dir, act, call, s, user, svc, shop } = await make(t)
  const name = 'MARSA_TEST_KEY_' + process.pid
  const file = path.join(dir, 'test.json')
  writeFileSync(
    file,
    JSON.stringify({
      key_id: 'key-test',
      project_code: b.project,
      private_key: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }),
    }),
  )
  process.env[name] = file
  t.after(() => delete process.env[name])
  const { privateKey, secret, fulfillment, keyId, destination, ...sample } = b
  const item = { ...sample, keyFileEnv: name }
  assert.equal(loadBindings([item])[0].keyId, 'key-test')
  assert.throws(() => loadBindings([{ ...item, project: 'wrong' }]))
  assert.throws(() => loadBindings([{ ...item, system: 'DirectShip' }]))
  assert.equal((await act('verify')).verified.name, 'Test')
  assert.doesNotMatch(
    JSON.stringify([await act('read'), await call('state')]),
    /key-test|private_key|session-fixture/,
  )
  await reject(act('verify', { rev: 0 }), 'conflict')
  const auth = await user()
  await reject(
    svc.call({
      action: 'fulfillment',
      token: auth.token,
      data: { shop: shop.id, channel: 'demo', op: 'read', scope: 1 },
    }),
    'forbidden',
  )
  await reject(call('commerce', { op: 'removeShop', id: shop.id }), 'locked')
  const team = await call('team', { op: 'create', title: 'QA' })
  s.run("UPDATE membership SET role='viewer' WHERE user_id=?", b.owner)
  await reject(act('orders'), 'forbidden')
  assert.ok(team)
})
test('Ops 02 · pagination, cursor encoding, wrong country and duplicate page rollback', async (t) => {
  const { act, routes, calls } = await make(t)
  const key = '/fbpi/v1/fbpi-orders/list'
  routes[key] = (body, u) =>
    reply(u.search ? { orders: [raw('F2')] } : { orders: [raw()], next_token: 'x? +/=' })
  const result = await act('orders', { days: 30 })
  assert.equal(result.orders.length, 2)
  assert.equal(calls.at(-1).search, '?next_token=x%3F%20%2B%2F%3D')
  assert.deepEqual(calls.at(-1).body, calls.at(-2).body)
  routes[key] = () => reply({ orders: [raw('F3'), { ...raw('F4'), mp_country_code: 'ae' }] })
  await reject(act('orders'), 'nScope')
  routes[key] = () => reply({ orders: [], next_token: 'x' })
  await reject(act('orders'), 'fPages')
  assert.equal((await act('read')).orders.length, 2)
})
test('Ops 03 · split order, carrier + AWB scope, manifest, partial return and inspection never restock', async (t) => {
  const { ops, act } = await make(t)
  const demo = ops('demo'),
    start = await demo('seed')
  assert.deepEqual(workSummary(start, Date.now()), [5, 2, 2, 0, 0])
  assert.deepEqual(
    start.orders.map((o) => urgency(o)),
    ['soon', 'late', 'today', 'later', 'undated'],
  )
  const one = { ...shipment, order: 'TEST-1000', lines: ['I00'] }
  let d = await demo('ship', one)
  assert.equal(orderStatus(d.orders[0]), 'partial')
  await reject(demo('ship', { ...one, nr: 'B2', lines: ['I01'] }), 'duplicate')
  await demo('ship', { ...one, nr: 'B2', carrier: 'local', lines: ['I01', 'I02'] })
  await demo('manifest', { nr: 'M1', shipments: ['B1', 'B2'] })
  d = await demo('handover', { nr: 'M1' })
  assert.equal(orderStatus(d.orders[0]), 'sent')
  assert.ok(d.manifests[0].closed)
  await reject(demo('manifest', { nr: 'M2', shipments: ['B2'] }), 'locked')
  const r = { shipment: 'B2', nr: 'R1', type: 'delivery', barcode: 'RT-1', lines: ['I01'] }
  await demo('receive', r)
  await reject(demo('receive', { ...r, nr: 'R2' }), 'duplicate')
  await demo('inspect', { nr: 'R1', stage: 'damaged', note: 'dent' })
  d = await demo('inspect', { nr: 'R1', stage: 'closed' })
  assert.deepEqual(d.stock, start.stock)
  assert.equal(d.returns[0].lines.length, 1)
  assert.equal((await act('read')).orders.length, 0)
})
test('Ops 04 · stock partial response, old timestamp, missing row, zero confirmation and write preflight', async (t) => {
  const { act, routes, calls } = await make(t)
  const skus = ['0001', '0002']
  await act('stocks', { skus })
  const items = skus.map((sku, i) => ({ sku, before: 8, qty: i ? 3 : 0 }))
  await reject(act('stock', { items }), 'fApproval')
  routes['/stock/v1/stock-update'] = (body) =>
    reply({
      items: body.items.map((x, i) => ({
        ...x,
        status: i ? { status_id: 5, status_code: 'ERROR' } : success,
      })),
    })
  const d = await act('stock', { items, zero: true })
  assert.deepEqual(d.history[0].detail, { ok: 1, failed: 1, failedSkus: ['0002'], changes: items })
  assert.equal(d.stock[1].qty, 8)
  assert.equal(stockState(d.stock[0], 2), 'unverified')
  assert.equal(calls.at(-1).body.items[0].qty, 0)
  routes['/stock/v1/stock-list'] = () =>
    reply({
      items: [
        {
          warehouse_code: profile.warehouse,
          partner_sku: '0002',
          qty: 1,
          status: success,
          stock_updated_at: '2023-01-01T00:00:00Z',
        },
      ],
    })
  const old = await act('stocks', { skus })
  assert.equal(old.stock[1].qty, 8)
  assert.equal(old.history[0].detail.failed, 2)
  await reject(act('stock', { items, zero: true }), 'conflict')
})
test('Ops 05 · shipment creation, no implicit replay, AWB checks, cancellation and out of stock', async (t) => {
  const { act, calls, b } = await make(t)
  await act('orders')
  await reject(act('ship', { ...shipment, approve: 'wrong' }), 'fApproval')
  b.writes = []
  await reject(act('ship', shipment), 'forbidden')
  b.writes = ['awb', 'ship', 'addAwb', 'cancel', 'oos']
  assert.equal((await act('awb')).awbs[0], 'AA001')
  await act('ship', shipment)
  assert.deepEqual(calls.at(-1).body, {
    warehouse_code: 'WH-01',
    integration_shipment_nr: 'B1',
    fbpi_order_nr: 'F1',
    awbs: [{ courier: 'noon', awb_nr: 'AA001' }],
    items: [{ mp_item_nr: 'L1' }],
  })
  await act('addAwb', { nr: 'B1', awb: 'BBB', carrier: 'test' })
  await reject(act('cancel', { nr: 'B1' }), 'fApproval')
  await act('cancel', { nr: 'B1', cancelOrder: 'B1' })
  const d = await act('oos', { order: 'F1', lines: ['L2'] })
  assert.equal(orderStatus(d.orders[0]), 'cancelled')
  assert.equal(calls.at(-1).body.items[0].status, 'UPDATE_ORDER_REQUEST_ITEM_STATUS_OUT_OF_STOCK')
})
test('Ops 06 · uncertain write persists through read, blocked replay, reconcile via GetShipment', async (t) => {
  const { act, routes, calls } = await make(t)
  await act('orders')
  routes['/fbpi/v1/shipment/create'] = () => {
    throw Error('socket failed')
  }
  await reject(act('ship', shipment), 'fUncertain')
  const d = await act('read')
  assert.ok(d.pending)
  await reject(act('ship', shipment), 'fUncertain')
  await act('checkShip', { nr: shipment.nr })
  const end = await act('resolve', { key: d.pending.key, applied: true, note: 'verified with seller' })
  assert.equal(end.pending, null)
  assert.equal(end.shipments.length, 1)
  assert.equal(calls.filter((x) => x.name.endsWith('/shipment/create')).length, 1)
})
test('Ops 07 · return lookup only against the bound merchant, local matching and no automatic refunds', async (t) => {
  const { routes, act, calls } = await make(t)
  await act('orders')
  await act('ship', shipment)
  const ref = {
    mp_code: 'noon',
    partner_sku: '0001',
    merchant_code: profile.store,
    order_nr: 'M1',
    purchase_item_nr: 'L1',
    references: [{ barcode: 'AB01' }],
  }
  routes['/returns/v1/return-references/list'] = () => reply({ items: [ref] })
  const r = await act('lookup', { barcode: 'AB01' })
  assert.equal(r.lookup.items[0].shipment, 'B1')
  assert.deepEqual(calls.at(-1).body.merchant_codes, ['STR-1'])
  const n = calls.length
  const received = await act('receive', {
    verified: true,
    nr: 'R1',
    type: 'customer',
    shipment: 'B1',
    barcode: 'AB01',
    lines: ['L1'],
  })
  assert.deepEqual(received.returns[0].purchases, ['L1'])
  assert.equal(n, calls.length)
  ref.merchant_code = 'OTHER'
  await reject(act('lookup', { barcode: 'AB01' }), 'nScope')
})
test('Ops 08 · actual HTTP webhook, authentication, durable deduplication, retry and order reconciliation', async (t) => {
  const { app, b, svc, act, calls, routes } = await make(t, { http: true })
  const event = {
    event_type: 'FBPI::ORDER_SYNC',
    event_schema_version: 1,
    metadata: { message_id: 'MSG1', destination_id: b.destination, project_code: b.project },
    payload: { order_nr: 'F1' },
  }
  const notify = async (secret) =>
    (
      await fetch(app.base + '/hooks/noon/fbpi', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-marsa-hook': secret },
        body: JSON.stringify(event),
      })
    ).status
  assert.equal(await notify('bad'), 403)
  assert.equal(await notify(b.secret), 200)
  assert.equal(await notify(b.secret), 200)
  assert.equal(calls.length, 0)
  assert.equal((await act('read')).events.length, 1)
  routes['/fbpi/v1/fbpi-order/F1/get'] = () => reply({}, 503)
  await svc.pollNoon()
  const e = app.store.list(b.owner, 'noonEvent')[0]
  assert.ok(e.next > Date.now())
  app.store.save(b.owner, 'noonEvent', { ...e, next: 0 })
  delete routes['/fbpi/v1/fbpi-order/F1/get']
  await svc.pollNoon()
  const d = await act('read')
  assert.equal(d.events[0].stage, 'done')
  assert.equal(d.orders.length, 1)
  assert.equal(await notify(b.secret), 200)
  assert.equal((await act('read')).events.length, 1)
})
test('Ops 09 · DirectShip file, atomic invalid import, no FBPI requests and no duplicate packages', async (t) => {
  const { ops, calls, b, act } = await make(t)
  const file = ops('file')
  const row = { ...initial, status: 'sent', shipment_nr: 'B1', courier: 'noon', awb_nr: 'AWB' }
  await reject(file('import', { rows: [row, { ...initial, store: 'OTHER' }] }), 'nScope')
  assert.equal((await file('read')).orders.length, 0)
  await file('import', { rows: [row] })
  assert.equal((await file('import', { rows: [row] })).shipments.length, 1)
  await reject(file('ship', shipment), 'forbidden')
  b.system = 'DirectShip'
  await reject(act('orders'), 'fManual')
  assert.equal(calls.length, 0)
})
test('Ops 10 · automatic refresh, offer country and model filtering, invalid warehouse, pause', async (t) => {
  const { act, svc, call, shop, calls, routes } = await make(t)
  const offer = {
    country_code: 'sa',
    business_model: 'noon',
    offer_code: 'SA',
    is_active: true,
    live_status: false,
    active_net_stock: 3,
    offer_issues: [{ reason: 'QC' }],
    price: { amount: 45.23, currency: 'SAR' },
  }
  routes['/offer/v1/product/0001'] = () =>
    reply({ partner_sku: '0001', sku: 'NSKU', offers: [offer, { ...offer, country_code: 'ae' }] })
  await act('offers', { skus: ['0001'] })
  assert.equal((await call('noon', { shop: shop.id, op: 'read' })).offers[0].offer_issues, 'QC')
  await act('stocks', { skus: ['0001'] })
  await act('automatic', { enabled: true })
  await svc.pollNoon()
  const d = await act('read')
  assert.equal(d.orders.length, 1)
  assert.ok(d.lastStock)
  await act('automatic', { enabled: false })
  const n = calls.length
  await svc.pollNoon()
  assert.equal(calls.length, n)
  routes['/warehouse-platform/v1/warehouses/list'] = () =>
    reply({ warehouses: [{ ...wh, is_active: false }] })
  await reject(act('ship', shipment), 'fWarehouse')
})
test('Ops 11 · sandbox order creation, expired session refresh, 429 and wrong-order guard', async (t) => {
  const { act, b, routes, calls } = await make(t)
  b.writes = ['sandboxOrder', 'ship']
  const d = await act('sandboxOrder', { sku: '0001' })
  assert.equal(d.testOrder, 'F1')
  assert.ok(calls.at(-1).body.idempotency_key)
  let seen = 0
  routes['/fbpi/v1/fbpi-orders/list'] = () =>
    seen++ ? reply({ orders: [raw(), raw('F2')] }) : reply({}, 401)
  await act('orders')
  assert.equal(calls.filter((x) => x.name.includes('/login')).length, 2)
  await reject(act('ship', { ...shipment, order: 'F2' }), 'forbidden')
  routes['/fbpi/v1/shipment/create'] = () => reply({}, 429)
  await reject(act('ship', shipment), 'rateLimited')
  assert.equal((await act('read')).pending, null)
})

test('Ops 12 · inventory receipt is separate from the last verified quantity until a fresh read', async (t) => {
  const { act, routes } = await make(t)
  const skus = ['0001']
  await act('stocks', { skus })
  routes['/stock/v1/stock-update'] = (body) =>
    reply({ items: body.items.map((x) => ({ ...x, status: success })) })
  const r = await act('stock', { items: [{ sku: skus[0], before: 8, qty: 12 }] })
  assert.equal(r.stock[0].qty, 8)
  assert.equal(r.stock[0].requested, 12)
  assert.equal((await act('stocks', { skus })).stock[0].error, 'fReadBack')
  routes['/stock/v1/stock-list'] = (body) =>
    reply({
      items: body.items.map((x) => ({
        ...x,
        status: success,
        qty: 12,
        stock_updated_at: '2026-01-02T00:00:00Z',
      })),
    })
  const end = await act('stocks', { skus })
  assert.equal(end.stock[0].qty, 12)
  assert.equal(end.stock[0].requested, undefined)
})
test('Ops 13 · no credential fallback, FBN protected, concurrent submissions and retry across service restart', async (t) => {
  const { act, call, b, routes, s, shop } = await make(t)
  const second = await call('commerce', {
    op: 'shop',
    platform: 'Noon',
    code: 'AE',
    name: 'Test',
    currency: 'AED',
  })
  await call('noon', {
    op: 'bind',
    shop: second.id,
    profile: { ...profile, country: 'AE', store: 'STR-2' },
    rev: 0,
  })
  await reject(act('read', { channel: 'official', shop: second.id }), 'notConfigured')
  await call('noon', {
    op: 'bind',
    shop: second.id,
    profile: { ...profile, country: 'AE', store: 'STR-2', warehouse: '', fulfillment: 'FBN' },
    rev: 1,
  })
  await reject(act('read', { channel: 'demo', shop: second.id, scope: 2 }), 'nScope')
  await act('orders')
  let finish
  routes['/fbpi/v1/shipment/create'] = () =>
    new Promise((ok) => {
      finish = ok
    })
  const pending = act('ship', shipment)
  await new Promise((ok) => setImmediate(ok))
  await reject(act('ship', shipment), 'fBusy')
  finish(reply({}, 408))
  await reject(pending, 'fUncertain')
  const stored = s.list(b.owner, 'fulfillment').find((r) => r.shop === shop.id)
  assert.equal(stored.pending.op, 'ship')
  const { fulfillmentService } = await import('../server/fulfillment.mjs')
  const restarted = fulfillmentService(s, { noonAccounts: [b] })
  await reject(
    restarted.run(b.owner, {
      shop: b.shop,
      scope: 1,
      channel: 'official',
      op: 'ship',
      rev: stored.rev,
      confirm: true,
      ...shipment,
    }),
    'fUncertain',
  )
})

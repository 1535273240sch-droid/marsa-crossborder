import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { openStore } from '../server/store.mjs'
import { makeService } from '../server/service.mjs'
import { readConfig } from '../server/config.mjs'
import { columns, checkRow, margin, diagnose, suggest, parseHeaders } from '../src/noon.mjs'
import { readTable, delimited } from '../src/noon-files.mjs'
import { createServer } from 'node:http'
const profile = {
  project: 'DEMO',
  store: 'SA-DEMO',
  country: 'SA',
  partner: '00123',
  model: 'noon',
  fulfillment: 'FBP',
  warehouse: 'W1',
}
const data = {
  source: '1688',
  name: 'Water Bottle',
  sourceId: 'F1',
  price: '19',
  currency: 'CNY',
  gallery: Array.from({ length: 9 }, (_, i) => 'https://example.org/' + i + '.jpeg'),
}
const product = {
  ...suggest(data.name),
  partner_sku: '001',
  images: data.gallery,
  brandState: 'none',
  reviewed: true,
  mode: 'new',
  rights: true,
  price: '50',
  stock_gross: '8',
}
const offer = {
  partner_sku: '001',
  country_code: 'sa',
  id_partner: '00123',
  currency: 'SAR',
  live_status: 'false',
  is_active: 'yes',
  sku: 'NOON-1',
  price: '45',
  active_net_stock: '0',
  observed_at: '2025-01-01T12:20:00Z',
}
const error = (p, code) => assert.rejects(p, (e) => e.publicCode === code)
async function fixture(t, options = {}) {
  const s = openStore(':memory:')
  const svc = makeService(s, { ...readConfig('config.example.json', { isolated: true }), ...options })
  t.after(() => s.db.close())
  async function user() {
    const auth = await svc.call({
      action: 'register',
      data: { email: randomUUID() + '@marsa.test', password: randomUUID() },
    })
    const call = (action, data) => svc.call({ action, data, token: auth.token })
    const shop = await call('commerce', {
      op: 'shop',
      platform: 'Noon',
      name: 'Sample',
      code: 'DEMO-SA',
      currency: 'SAR',
    })
    const noon = (op, d = {}) => call('noon', { op, shop: shop.id, scope: 1, ...d })
    await noon('bind', { profile, rev: 0 })
    await call('capture', { items: [data] })
    const p = (await call('state')).products[0]
    const save = (extra = {}, old = {}) =>
      noon('save', { product: p.id, values: { ...product, ...extra }, id: old.id, rev: old.rev })
    const batch = (items, kind = 'nis', extra = {}) =>
      noon('batch', {
        kind,
        confirm: true,
        header: columns[kind],
        selection: items.map(({ id, rev }) => ({ id, rev })),
        ...extra,
      })
    return { call, shop, noon, save, batch, p, owner: auth.user.id }
  }
  return { s, user, ...(await user()) }
}
test('NOON 01 · site binding, tenant checks, viewer and immutable revisions', async (t) => {
  const { noon, shop, call, batch, save, user } = await fixture(t)
  const b = await user()
  await error(b.noon('read', { shop: shop.id }), 'forbidden')
  await error(noon('bind', { rev: 1, profile: { ...profile, country: 'AE' } }), 'nScope')
  const item = await save()
  await error(save(), 'duplicate')
  await error(b.batch([item]), 'forbidden')
  await error(noon('bind', { rev: 1, profile }), 'locked')
  const changed = await save({ price: '12' }, item)
  await error(batch([item]), 'conflict')
  const ae = await call('commerce', {
    op: 'shop',
    platform: 'Noon',
    name: 'Sample',
    code: 'DEMO-AE',
    currency: 'AED',
  })
  await noon('bind', { shop: ae.id, rev: 0, profile: { ...profile, store: 'AE-DEMO', country: 'AE' } })
  await error(batch([changed], 'nis', { shop: ae.id }), 'nScope')
  assert.equal((await noon('read', { shop: ae.id })).items.length, 0)
  const team = await b.call('team', { op: 'create', title: 'A' })
  const invite = await b.call('team', { op: 'invite', team, role: 'viewer' })
  await call('team', { op: 'join', ...invite })
  await error(batch([changed]), 'forbidden')
  await error(save({ partner_sku: 'a' }), 'forbidden')
})
test('NOON 02 · nine JPEG columns, language, rights, prices, zero and FBN guards', () => {
  assert.deepEqual(checkRow(profile, product, 'nis').problems, [])
  for (const [attr, k] of [
    [{ brandState: 'unknown' }, 'nBrand'],
    [{ rights: false }, 'nRights'],
    [{ images: ['https://test.invalid/a.png'] }, 'nImages'],
    [{ product_title_ar: '' }, 'nArabic'],
    [{ extra: 'price=123' }, 'nAttrs'],
  ]) {
    assert.ok(checkRow(profile, { ...product, ...attr }, 'nis').problems.includes(k))
  }
  const x = { ...product, mode: 'existing', sku: 'AA' }
  assert.deepEqual(checkRow(profile, x, 'price').problems, [])
  assert.ok(
    checkRow(
      profile,
      { ...x, sale_start: '2025-02-30', sale_end: '2025-03-01', sale_price: '3' },
      'price',
    ).problems.includes('sale_start'),
  )
  assert.ok(checkRow(profile, { ...x, stock_gross: '0' }, 'stock').problems.includes('stock_gross'))
  assert.ok(checkRow({ ...profile, fulfillment: 'FBN' }, x, 'stock').problems.includes('nWarehouse'))
  const m = { ...x, cost: '26', commission: '10', fee: '1', loss: '2', freight: '1', ad: '1' }
  assert.deepEqual(margin(m), { profit: 14, breakEven: 34.45, pct: 28 })
  assert.ok(checkRow(profile, { ...m, price: '25' }, 'price').problems.includes('nLoss'))
  assert.equal(checkRow(profile, x, 'price').cells.at(-1), '')
})
test('NOON 03 · 10 rows, 8 succeeded, 2 failed, retry only failed and atomic scope validation', async (t) => {
  const { noon, save, batch } = await fixture(t)
  const items = await Promise.all(Array.from({ length: 10 }, (_, i) => save({ partner_sku: '00' + i })))
  const { batch: b, cells } = await batch(items)
  assert.equal(cells.length, 10)
  assert.equal(cells[0].at(-1), product.images[8])
  const rows = items.map((x, i) => ({
    partner_sku: x.partner_sku,
    status: i < 8 ? 'success' : 'failed',
    country_code: 'SA',
    id_partner: '00123',
    batch_id: b.id,
  }))
  const receipt = (rows) => noon('receipt', { rows, id: b.id, confirm: true, rev: 1 })
  await error(receipt([...rows.slice(0, -1), { ...rows.at(-1), country_code: 'AE' }]), 'nScope')
  assert.ok((await noon('read')).batches[0].lines.every((x) => x.status === 'pending'))
  await error(batch(items), 'locked')
  const res = await receipt(rows)
  assert.equal(res.lines.filter((r) => r.status === 'ok').length, 8)
  await error(receipt(rows), 'conflict')
  await error(batch(items, 'nis', { retry: b.id }), 'locked')
  const retry = await batch(items.slice(8), 'nis', { retry: b.id })
  assert.equal(retry.cells.length, 2)
  await error(batch(items.slice(8), 'nis', { retry: b.id }), 'locked')
})
test('NOON 04 · offer status independent of processing, scope and time checks, stock and price files', async (t) => {
  const { noon, batch, save } = await fixture(t)
  const put = (rows) => noon('offers', { rows, confirm: true })
  await error(put([offer, { ...offer, currency: 'AED' }]), 'nScope')
  await put([offer])
  const item = await save()
  const actual = (await noon('read')).offers[0]
  assert.equal(diagnose(actual), 'nOut')
  assert.equal(diagnose({ ...actual, offer_issues: 'QC' }), 'nIssue')
  await error(put([{ ...offer, observed_at: '2024-12-01' }]), 'conflict')
  await error(batch([item]), 'nLinked')
  assert.deepEqual((await batch([item], 'stock')).cells[0], ['SA', '00123', '001', 'W1', '8'])
  assert.deepEqual((await batch([item], 'price')).cells[0], ['SA', '00123', '001', '50', '', '', '', ''])
})
test('NOON 05 · CSV and TSV, aliases, malformed, cross-purpose, empty and duplicate headers', async () => {
  for (const ext of ['csv', 'tsv']) {
    const h = columns.price.map((k) => (k === 'sale_start' ? 'sale_start_date' : k))
    const file = new File([delimited([h], ext === 'csv' ? ',' : '\t')], 'template.' + ext)
    const a = await readTable(file, 'price')
    assert.deepEqual(a.keys, columns.price)
    assert.ok(a.write([['AE', '001', '001', '11', '', '', '', '']]).includes('"001"'))
    await assert.rejects(readTable(new File([a.write([['x']])], 'test.' + ext), 'price'), /nBlank/)
  }
  assert.throws(() => parseHeaders([...columns.price, 'sale_start_date'], 'price'))
  assert.throws(() => parseHeaders([...columns.price, 'stock_gross'], 'price'))
  await assert.rejects(readTable(new File(['bad'], 'file.csv'), 'stock'), /nHeader/)
})
test('NOON 06 · re-capture quotation, carrier scope and nine images', async (t) => {
  const { p, call } = await fixture(t)
  assert.equal(p.gallery.length, 9)
  await call('capture', { items: [{ ...data, name: 'New copy', price: '25' }] })
  const after = (await call('state')).products[0]
  assert.equal(after.price, 25)
  assert.equal(after.previousQuote.price, 19)
  assert.equal(after.name, p.name)
  const rows = await call('shipment', {
    items: ['a', 'b', 'A'].map((carrier) => ({
      order: 'ABC',
      tracking: 'TRACK0001',
      warehouse: 'WH',
      qty: 1,
      carrier,
    })),
  })
  assert.notEqual(rows[0].id, rows[1].id)
  assert.equal(rows[2].duplicate, true)
})
test('NOON 07 · optional read-only gateway scopes and confirmation', async (t) => {
  let n = 0,
    body
  const http = createServer(async (req, res) => {
    let raw = ''
    for await (const part of req) raw += part
    body = JSON.parse(raw)
    n++
    res.end(JSON.stringify({ ok: true, rows: [offer] }))
  })
  await new Promise((done) => http.listen(0, '127.0.0.1', done))
  t.after(() => http.close())
  const { noon, save } = await fixture(t, { noon: { url: 'http://127.0.0.1:' + http.address().port } })
  await save()
  await error(noon('pull'), 'invalid')
  assert.equal(await noon('pull', { confirm: true }), 1)
  assert.deepEqual(body.partner_skus, ['001'])
  assert.equal(body.operation, 'offers')
  assert.equal(n, 1)
})

test('NOON 08 · never-uploaded batch can be voided but received rows cannot be reopened', async (t) => {
  const { noon, batch, save } = await fixture(t)
  const r = await save()
  const first = await batch([r])
  const cancel = (b) => noon('void', { id: b.id, rev: b.rev, confirm: true })
  assert.equal((await cancel(first.batch)).lines[0].status, 'void')
  const second = await batch([r])
  const complete = await noon('receipt', {
    id: second.batch.id,
    rev: 1,
    confirm: true,
    rows: [{ ...offer, status: 'success' }],
  })
  await error(cancel(complete), 'locked')
  await error(batch([r]), 'locked')
})

test('NOON 09 · cross-site duplicate NIS blocked and sandbox only returns local offers', async (t) => {
  const { startSandbox } = await import('../scripts/sandbox.mjs')
  const lab = await startSandbox({ port: 0 })
  t.after(() => lab.stop())
  const { batch, save, call, noon, p } = await fixture(t, { ...lab.endpoints, sandbox: true })
  const sa = await save()
  assert.ok((await batch([sa])).batch.demo)
  const ae = await call('commerce', {
    op: 'shop',
    platform: 'Noon',
    name: 'Sample',
    code: 'DEMO-AE',
    currency: 'AED',
  })
  await noon('bind', { shop: ae.id, rev: 0, profile: { ...profile, store: 'AE-DEMO', country: 'AE' } })
  const other = await noon('save', { shop: ae.id, product: p.id, values: product })
  await error(batch([other], 'nis', { shop: ae.id }), 'nLinked')
  assert.equal(await noon('pull', { confirm: true }), 1)
  assert.equal((await noon('read')).offers[0].qc_status, 'SANDBOX')
})

test('NOON 10 · checklist is site-specific, rejects stale changes and stores no private fields', async (t) => {
  const { noon, call, shop } = await fixture(t)
  const values = { entity: 'done', catalog: 'denied', fulfillment: 'missing', secret: 'ignore' }
  const check = (rev, v = values) => noon('checklist', { rev, values: v })
  assert.deepEqual(await check(0), { entity: 'done', catalog: 'denied', fulfillment: 'missing', rev: 1 })
  await error(check(0), 'conflict')
  await error(check(1, { ...values, entity: 'file' }), 'nFields')
  const current = async () => (await call('state')).shops.find((x) => x.id === shop.id)
  assert.equal((await current()).readiness.rev, 1)
  await noon('bind', { profile: { ...profile, store: 'OTHER' }, rev: 1 })
  assert.equal((await current()).readiness, undefined)
  await error(check(1), 'nScope')
})

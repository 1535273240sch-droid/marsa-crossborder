import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanModuleRow, cleanModules, isModuleId, moduleKinds } from '../src/noon-modules.mjs'

const at = Date.now()
const ready = (...rows) => ({ status: 'ready', rows, at })
const sku = 'TEST-01'
const product = { sku, stock: 0, status: 'Not Live', price: 12.5, currency: 'AED' }
const sample = {
  products: ready(product),
  orders: ready({ order: 'O-1', shipment: 'S-1', sku, status: 'Ready to Ship', qty: 2, amount: 25 }),
  inventory: ready({ sku, stock: 0, status: 'Out of Stock' }),
  shipments: ready({ shipment: 'S-1', order: 'O-1', qty: 2, date: '2024-02-29', status: 'In Transit' }),
  returns: ready({ reference: 'R-1', sku, amount: 0, currency: 'AED', status: 'Received' }),
  finance: ready({ amount: -12.5, currency: 'AED', date: '2024-03-01', status: 'Settled' }),
}

test('six module snapshots preserve observed values, including zero, and copy every level', () => {
  assert.deepEqual(moduleKinds, Object.keys(sample))
  const result = cleanModules(sample, 'AE')
  assert.deepEqual(result, sample)
  assert.notEqual(result.products, sample.products)
  assert.notEqual(result.products.rows, sample.products.rows)
  assert.notEqual(result.products.rows[0], product)
  assert.deepEqual(cleanModules({}, 'SA'), {})
  const subset = {
    finance: ready({ amount: 0, currency: 'SAR', reference: 'B.2/SA' }),
    returns: ready({ order: 'ORD_1' }),
  }
  assert.deepEqual(cleanModules(subset, 'SA'), subset)
  assert.equal(cleanModules(subset, 'AE'), null)
  assert.equal(cleanModules(sample, 'SA'), null)
  for (const country of [undefined, null, 'sa', 'EG', {}, ['AE']])
    assert.equal(cleanModules({}, country), null)
})

test('no empty, unknown or inaccessible module masquerades as a successful read', () => {
  const check = (entry) => cleanModules({ products: entry }, 'AE')
  for (const status of [
    'pending',
    'loading',
    'denied',
    'login',
    'unknown',
    'unavailable',
    'scope',
    'timeout',
    'missing',
    'closed',
    'failed',
  ]) {
    const entry = { status, rows: [], at }
    assert.deepEqual(check(entry), { products: entry })
    assert.equal(check({ ...entry, total: 0 }), null)
    assert.equal(check({ ...entry, total: 9 }), null)
    assert.equal(check({ ...entry, rows: [product] }), null)
  }
  const empty = { status: 'empty', rows: [], at }
  for (const status of ['warehouse', 'noWarehouse']) {
    const entry = { status, rows: [], at }
    assert.equal(check(entry), null)
    assert.deepEqual(cleanModules({ orders: entry, shipments: entry }, 'AE'), {
      orders: entry,
      shipments: entry,
    })
    assert.equal(cleanModules({ orders: { ...entry, total: 0 } }, 'AE'), null)
  }
  assert.deepEqual(check(empty), { products: empty })
  assert.deepEqual(check({ ...empty, total: 0 }), { products: { ...empty, total: 0 } })
  assert.equal(check({ ...empty, total: 1 }), null)
  assert.equal(check({ ...empty, rows: [product] }), null)
  for (const status of ['ready', 'limited']) {
    const rows = Array(100).fill(product)
    const entry = { status, rows, at, total: 1023 }
    assert.deepEqual(check(entry), { products: entry })
    assert.equal(check({ ...entry, rows: [...rows, product] }), null)
    assert.equal(check({ ...entry, rows: [] }), null)
    for (const total of [
      undefined,
      null,
      0,
      -1,
      99,
      '100',
      100.5,
      Infinity,
      NaN,
      Number.MAX_SAFE_INTEGER + 1,
    ])
      assert.equal(check({ ...entry, total }), null)
  }
})

test('invalid module envelopes fail the entire snapshot', () => {
  for (const input of [null, 0, '[]', [], new Date(), { account: sample.orders }])
    assert.equal(cleanModules(input, 'AE'), null)
  for (const entry of [
    undefined,
    [],
    { rows: [], at },
    { status: 'empty', at },
    { status: 'empty', rows: [] },
    { status: 'error', rows: [], at },
    { status: 'ready', rows: { length: 1, 0: product }, at },
    { ...sample.products, url: 'https://example.invalid' },
    ...[0, -1, at + 60000, 0.5, NaN, Infinity, String(at)].map((at) => ({ ...sample.products, at })),
  ])
    assert.equal(cleanModules({ ...sample, products: entry }, 'AE'), null)
  const nearFuture = { products: { ...sample.products, at: Date.now() + 5000 } }
  assert.deepEqual(cleanModules(nearFuture, 'AE'), nearFuture)
})

test('required business identifiers and field allowlists differ by module', () => {
  for (const [kind, row] of [
    ['products', { stock: 1 }],
    ['products', { sku, order: 'O' }],
    ['orders', { sku }],
    ['inventory', { sku }],
    ['inventory', { stock: 5 }],
    ['shipments', { order: 'O' }],
    ['returns', { shipment: 'S' }],
    ['finance', { amount: 1, currency: 'AED' }],
    ['finance', { reference: 'R', currency: 'AED' }],
    ['finance', { reference: 'R', amount: 1 }],
  ])
    assert.equal(cleanModules({ [kind]: ready(row) }, 'AE'), null)
  for (const field of ['name', 'email', 'phone', 'address', 'payload', 'cookie', 'password', 'url', 'raw'])
    assert.equal(cleanModules({ products: ready(product, { sku, [field]: 'private' }) }, 'AE'), null)
})

test('identifiers exclude contact details, credentials, account numbers, URLs and arbitrary text', () => {
  for (const id of ['ABC-1/2_3.4', '12345678', 'A'.repeat(80)]) assert.equal(isModuleId(id), true)
  for (const id of [
    '',
    '/..',
    'A'.repeat(81),
    'A B',
    'A\nB',
    'a@example.invalid',
    '123456789',
    '1234567890123456',
    '971-50-000-0000',
    'AE' + '1'.repeat(21),
    'SA' + '1'.repeat(22),
    'https://example.invalid',
    '//example.invalid',
    'noon-store.noon.partners/page',
    'password123',
    'access_token',
    'auth-token',
    'cookie=abc',
    'sessionId',
    'eyJhbGciOi.abc.test',
    null,
    123,
    { toString: () => 'SKU' },
  ]) {
    assert.equal(isModuleId(id), false)
    assert.equal(cleanModules({ products: ready({ sku: id }) }, 'AE'), null)
  }
})

test('dates, statuses, counts, monetary values and currency must be typed and consistent', () => {
  const check = (fields) => cleanModuleRow('orders', { order: 'O1', ...fields }, 'AE')
  for (const date of ['2023-02-29', '2024-04-31', '12/01/2025', '2024-1-2', '2024-02-29T12:00', 1])
    assert.equal(check({ date }), null)
  for (const status of ['pending', 'customer text', '', null, ['Live']])
    assert.equal(check({ status }), null)
  for (const n of [-1, 0.01, NaN, Infinity, '1', null, true, 2 ** 53]) {
    assert.equal(check({ qty: n }), null)
    assert.equal(cleanModuleRow('inventory', { sku, stock: n }), null)
  }
  for (const value of [Infinity, -Infinity, NaN, '2.50', {}, null]) {
    assert.equal(check({ amount: value }), null)
    assert.equal(cleanModuleRow('products', { sku, price: value }), null)
  }
  assert.equal(cleanModuleRow('products', { sku, price: -1 }), null)
  assert.equal(check({ currency: 'AED' }), null)
  assert.equal(check({ amount: 1, currency: 'SAR' }), null)
  assert.equal(cleanModuleRow('products', { ...product, currency: 'USD' }), null)
  assert.deepEqual(cleanModuleRow('products', product), product)
})

test('inherited fields, polluted keys, accessors and sparse arrays are rejected without reading getters', () => {
  const inherited = (data) => Object.assign(Object.create({ secret: 'x' }), data)
  const hidden = (data) => Object.defineProperty({ ...data }, 'payload', { value: 'x' })
  const getter = () => assert.fail('must not evaluate accessors')
  for (const input of [
    inherited(sample),
    { products: inherited(sample.products) },
    { products: ready(inherited(product)) },
    JSON.parse('{"__proto__":{}}'),
    { products: ready(JSON.parse('{"sku":"A","__proto__":{}}')) },
    { products: ready({ sku, constructor: 'x' }) },
    { products: ready({ sku, prototype: 'x' }) },
    { products: ready({ sku, [Symbol()]: 1 }) },
    { products: ready(hidden(product)) },
    Object.defineProperty({}, 'orders', { enumerable: true, get: getter }),
    { products: ready(Object.defineProperty({}, 'sku', { enumerable: true, get: getter })) },
    {
      products: {
        ...sample.products,
        rows: Object.defineProperty([], 0, { enumerable: true, get: getter }),
      },
    },
    { products: { ...sample.products, rows: Array(1) } },
    { products: { ...sample.products, rows: Object.setPrototypeOf([product], { payload: 'x' }) } },
    { products: { ...sample.products, rows: Object.assign([product], { raw: 'x' }) } },
  ])
    assert.equal(cleanModules(input, 'AE'), null)
})

test('even an ordinary object is rejected while inheriting an unexpected enumerable field', () => {
  const key = 'unexpectedNoonModuleKey'
  assert.equal(Object.hasOwn(Object.prototype, key), false)
  try {
    Object.defineProperty(Object.prototype, key, { configurable: true, enumerable: true, value: true })
    assert.equal(cleanModules(sample, 'AE'), null)
  } finally {
    delete Object.prototype[key]
  }
})

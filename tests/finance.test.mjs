import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID, generateKeyPairSync } from 'node:crypto'
import { openStore } from '../server/store.mjs'
import { makeService } from '../server/service.mjs'
import { readConfig } from '../server/config.mjs'
import { normalizeFinancial, calculateFinance, day, entries, ratio, reportKinds } from '../src/finance.mjs'
import { mapReport, reportFile, safeCsv } from '../src/finance-files.mjs'

const profile = {
  country: 'SA',
  store: 'STR-1',
  project: 'PRJ-1',
  warehouse: 'WH-01',
  partner: '00123',
  model: 'noon',
  fulfillment: 'FBP',
}
const date = '2026-03-01',
  local = { currency_code: 'SAR', id_partner: '00123' }
const doc = { ...local, statement_nr: 'S01', statement_date: date }
const sale = {
  ...doc,
  item_nr: 'I1',
  partner_sku: 'D01',
  order_nr: 'O01',
  ordered_date: '2026-02-27',
  net_proceeds: '100',
  referral_fee: -10,
  fulfillment_fee: -5,
  total_payment: 85,
}
const charge = {
  ...doc,
  reference_nr: 'X1',
  fee_name: 'Advertising Fee',
  other_amounts: -8,
  total_payment: -8,
}
const header = {
  ...doc,
  opening_balance: 0,
  statement_amount: 77,
  statement_vat: -2,
  payout: 75,
  closing_balance: 0,
  expected_payout: 125,
}
const payment = {
  ...local,
  statement_nr: 'S01',
  bank_reference: 'B01',
  received_date: '2026-03-06',
  net_received: 74,
  bank_fee: 1,
}
const purchase = {
  cost_ref: 'P01',
  cost_date: '2026-01-15',
  kind: 'purchase',
  item_nr: 'I1',
  partner_sku: 'D01',
  unit_cost: 50,
  logistics: 8,
  other_cost: 2,
  currency_code: 'CNY',
  fx_rate: '0.5',
  source: 'test',
}
const ad = {
  ...local,
  report_date: date,
  campaign_id: 'A',
  billing: 'statement',
  spend: 8,
  attributed_sales: 40,
  impressions: 1000,
  clicks: 40,
  ad_orders: 2,
}
const ext = {
  ...ad,
  campaign_id: 'B',
  billing: 'external',
  spend: 3,
  attributed_sales: 15,
  impressions: 100,
  clicks: 10,
  ad_orders: 1,
}
const traffic = { ...local, report_date: date, visits: 120, store_orders: 4, units: 5, gmv: '120.02' }
const rate = {
  ...local,
  effective_from: '2026-02-01',
  partner_sku: 'D01',
  fulfillment: 'FBP',
  commission_pct: 8,
  fixed_fee: 5,
  fee_vat_pct: 5,
  source: 'test',
}
const reject = (promise, expected) => assert.rejects(promise, (e) => e.publicCode === expected)
async function make(
  t,
  send = () => {
    throw Error('unexpected network')
  },
) {
  const s = openStore(':memory:'),
    noonAccounts = []
  t.after(() => s.db.close())
  const svc = makeService(s, {
    ...readConfig('config.example.json', { isolated: true }),
    noonAccounts,
    noonFetch: send,
  })
  const register = () =>
    svc.call({ action: 'register', data: { email: randomUUID() + '@qa.test', password: randomUUID() } })
  const auth = await register(),
    owner = auth.user.id
  const call = (action, data) => svc.call({ action, data, token: auth.token })
  const shop = await call('commerce', {
    op: 'shop',
    name: 'TEST',
    code: 'SA-1',
    currency: 'SAR',
    platform: 'Noon',
  })
  await call('noon', { op: 'bind', shop: shop.id, rev: 0, profile })
  let rev = 0
  async function act(op, more = {}) {
    const r = await call('finance', {
      shop: shop.id,
      scope: 1,
      demo: false,
      op,
      rev,
      confirm: true,
      ...more,
    })
    if (r.rev != null && !r.demo) rev = r.rev
    return r
  }
  const preview = (kind, ...rows) => act('preview', { kind, rows })
  const post = async (kind, ...rows) => {
    const pre = await preview(kind, ...rows)
    assert.deepEqual(pre.issues, [])
    return act('commit', { kind, rows, receipt: pre.receipt })
  }
  const full = async () => {
    await post('detail', sale, charge)
    await post('statement', header)
    await post('bank', payment)
    await post('cost', purchase)
    await post('ads', ad, ext)
    await post('rate', rate, { ...rate, effective_from: date, commission_pct: 16 })
    return post('traffic', traffic)
  }
  return { s, svc, shop: shop.id, call, register, owner, act, preview, post, full, noonAccounts }
}
test('Finance 01 · independent reconciliation, FX, ad attribution, weighted KPIs, rate and journal invariants', async (t) => {
  const { s, owner, shop, full } = await make(t)
  s.save(owner, 'noonItem', {
    shop,
    partner_sku: 'D01',
    rev: 4,
    price: '100',
    cost: '32',
    freight: '3',
    ad: '5',
    fee: '5',
    commission: '10',
    loss: '0',
  })
  const book = await full()
  const f = calculateFinance(book)
  assert.deepEqual(f.problems, [])
  const o = f.overview
  assert.equal(o.profit, 4100) // 85 - 8 - 2 - 30 - 1 - 3
  assert.equal(o.margin, 41)
  assert.equal(o.received, 7400)
  assert.equal(o.payout, 7500)
  assert.equal(o.adExpense, 1100)
  assert.equal(o.adGap, 0)
  assert.deepEqual(o.ad, {
    spend: 1100,
    attributed: 5500,
    clicks: 50,
    impressions: 1100,
    orders: 3,
    roas: 5,
    acos: 20,
    ctr: 4.55,
    cvr: 6,
    cpc: 0.22,
    tacos: 11,
  })
  assert.equal(o.conversion, 3.33)
  assert.equal(o.gmv, 12002)
  assert.equal(f.analysis[0].delta, 200)
  assert.equal(f.analysis[0].expectedVat, 65)
  assert.equal(f.skuRows.find((x) => x.sku === 'D01').estimated, 4500)
  assert.equal(
    f.skuRows.reduce((s, r) => s + r.profit, 0),
    o.profit,
  )
  assert.equal(
    f.periods.reduce((s, r) => s + r.profit, 0),
    o.profit,
  )
  assert.equal(f.reconciled[0].ok, true)
  const byDay = calculateFinance(book, date, date)
  assert.equal(byDay.overview.received, 0)
  assert.equal(byDay.overview.profit, 4200)
  assert.equal(byDay.reconciled[0].bankDelta, 0)
  assert.equal(calculateFinance(book, '2026-01-01', '2026-01-31').overview.profit, null)
})
test('Finance 02 · duplicate, changed amount, currency, conflicting date, stale preview, partial file and tampering', async (t) => {
  const { act, preview, post } = await make(t)
  const rows = [sale, { ...charge, currency_code: 'AED' }]
  const bad = await preview('detail', ...rows)
  assert.deepEqual(bad.issues, [{ line: 3, code: 'nScope', field: 'currency_code' }])
  await reject(act('commit', { kind: 'detail', rows, receipt: bad.receipt }), 'mFields')
  assert.equal((await act('read')).batches.length, 0)
  const pre = await preview('detail', sale)
  await reject(
    act('commit', { kind: 'detail', rows: [{ ...sale, total_payment: 84 }], receipt: pre.receipt }),
    'conflict',
  )
  await post('detail', sale)
  await reject(act('commit', { kind: 'detail', rows: [sale], receipt: pre.receipt, rev: 0 }), 'conflict')
  assert.equal((await preview('detail', sale)).duplicate, 1)
  assert.equal((await preview('detail', { ...sale, total_payment: 82 })).issues[0].code, 'mConflict')
  assert.equal(
    (await preview('statement', { ...header, statement_date: '2026-04-01' })).issues[0].code,
    'mDateConflict',
  )
  assert.equal(
    (await preview('cost', purchase, { ...purchase, cost_ref: 'P2' })).issues[0].code,
    'mDoubleCost',
  )
  assert.equal((await preview('ads', ad, { ...ad, partner_sku: 'D01' })).issues[0].code, 'mGrain')
  assert.equal((await preview('cost', { ...purchase, source: '' })).errors, 1)
})
test('Finance 03 · cross-period return, bounded inventory cost recovery and negative sales', async (t) => {
  const { full, post } = await make(t)
  await full()
  const next = { statement_date: '2026-04-10', statement_nr: 'S2' }
  const april = (book) => calculateFinance(book, '2026-04-01', '2026-04-30')
  await post('detail', {
    ...sale,
    ...next,
    net_proceeds: -100,
    referral_fee: 10,
    fulfillment_fee: 0,
    return_fee: -4,
    total_payment: -94,
  })
  const before = await post('statement', {
    ...header,
    ...next,
    statement_amount: -94,
    statement_vat: 0,
    payout: 0,
    closing_balance: -94,
  })
  assert.equal(april(before).overview.profit, -9400)
  const credit = {
    ...purchase,
    kind: 'credit',
    cost_date: '2026-04-12',
    unit_cost: 40,
    other_cost: 0,
    logistics: 0,
    cost_ref: 'C01',
  }
  const after = await post('cost', credit)
  assert.equal(april(after).overview.profit, -7400)
  assert.equal(april(after).overview.margin, null)
  assert.equal(calculateFinance(after).overview.profit, -3300)
  const over = april(await post('cost', { ...credit, cost_date: '2026-04-13', cost_ref: 'C02' }))
  assert.equal(over.overview.profit, null)
  assert.equal(over.overview.calculated, -7400)
  assert.equal(over.problems[0].reason, 'creditReview')
})
test('Finance 04 · unexplained charge, review note, reversible classification, batch tombstone and re-import', async (t) => {
  const { act, post } = await make(t)
  const unknown = { ...charge, fee_name: 'Other invoice 27', _line: 18 }
  const book = await post('detail', unknown)
  const batch = book.batches[0].id
  const note = { batch, line: 18, note: 'verified invoice' }
  assert.ok(calculateFinance(await act('note', note)).problems.find((x) => x.reason === 'unclassified'))
  const labeled = calculateFinance(await act('label', { ...note, category: 'storage' }))
  assert.equal(labeled.fees.storage, -800)
  assert.equal(labeled.overview.payment, -800)
  assert.equal(labeled.fees.other, 0)
  const reset = await act('label', { ...note, category: 'other' })
  assert.equal(calculateFinance(reset).fees.other, -800)
  assert.equal(reset.labels.length, 2)
  const voided = await act('void', note)
  assert.equal(entries(voided).detail.length, 0)
  assert.ok(voided.batches[0].voided)
  assert.equal(entries(await post('detail', unknown)).detail.length, 1)
})
test('Finance 05 · double VAT, missing cost, inconsistent payout, unmatched refund and broken balance block verified profit', async (t) => {
  const { post } = await make(t)
  await post('detail', { ...sale, fee_vat: -2, total_payment: 84 }, charge, {
    ...sale,
    item_nr: 'lost',
    net_proceeds: -100,
    total_payment: -115,
  })
  await post('statement', header, {
    ...header,
    statement_nr: 'S2',
    statement_date: '2026-04-09',
    opening_balance: 5,
  })
  const f = calculateFinance(await post('bank', { ...payment, net_received: 40 }))
  for (const k of [
    'noCost',
    'difference',
    'vatTwice',
    'statementGap',
    'bankGap',
    'orphanRefund',
    'balanceGap',
    'carryGap',
    'adGap',
  ])
    assert.ok(
      f.problems.some((x) => x.reason === k),
      k,
    )
  assert.equal(f.overview.profit, null)
  assert.equal(f.fees.vat, -400) // one detail VAT from S01 and one statement VAT from S2
  assert.deepEqual(Object.fromEntries(f.reconciled.map((x) => [x.statement, x.vat])), { S01: 0, S2: -200 })
  assert.equal(f.overview.other, -200)
})
test('Finance 06 · Chinese header, CSV/TSV, formula defence, numeric rounding, signs, identifiers and missing metrics', async () => {
  const file = new File(
    [
      '\ufeff说明\n\n账单号\t账单日期\t合作伙伴编号\t币种\tReference Number\t结算金额\tReferral Fee\tNet Proceeds\nS01\t2026/3/1\t00123\tSAR\t0001\t90\t10\t100',
    ],
    'test.tsv',
  )
  const [table] = await reportFile(file, 'detail')
  const rows = mapReport(table, table.mapping, 'detail')
  assert.equal(rows[0]._line, 4)
  const normalized = normalizeFinancial('detail', rows[0], profile, 'positive')
  assert.equal(normalized.ref, '0001')
  assert.equal(normalized.diff, 0)
  assert.equal(normalizeFinancial('detail', { ...sale, net_proceeds: '1,200.005' }, profile).sales, 120001)
  assert.equal(
    normalizeFinancial('detail', { ...sale, referral_fee: '(10.55)' }, profile).parts.commission,
    -1055,
  )
  for (const other of [
    { store: 'other' },
    { currency_code: 'USD' },
    { country_code: 'AE' },
    { id_partner: '123' },
    { net_proceeds: '1,00' },
    { total_payment: '=1' },
  ])
    assert.throws(() => normalizeFinancial('detail', { ...sale, ...other }, profile))
  assert.match(safeCsv([['=1', '+cmd', '-8', '@x']]), /'=1.*'\+cmd.*"-8".*'@x/)
  assert.equal(day('2026-02-29'), '')
  assert.equal(day('44927.5'), '2023-01-01')
  assert.equal(ratio(null, 1), null)
  assert.equal(ratio(1, 0), null)
  const item = normalizeFinancial('ads', { ...ext, clicks: '', spend: 0 }, profile)
  const f = calculateFinance({ batches: [{ kind: 'ads', rows: [item] }] })
  assert.equal(f.overview.ad.ctr, null)
  assert.equal(f.overview.ad.roas, null)
  assert.equal(f.overview.ad.cpc, null)
})
test('Finance 07 · demo, owner, role, rebinding, stale scope and real ledger isolation', async (t) => {
  const { act, call, svc, shop, s, owner, register } = await make(t)
  await reject(act('seed'), 'locked')
  const d = await act('seed', { demo: true })
  assert.equal(d.batches.length, reportKinds.length)
  const f = calculateFinance(d)
  assert.equal(f.overview.profit, 297500)
  assert.equal(f.reconciled.length, 6)
  assert.deepEqual(f.problems, [])
  assert.equal((await act('read')).batches.length, 0)
  await reject(act('read', { scope: 2 }), 'nScope')
  await reject(act('catalog'), 'notConfigured')
  await reject(call('commerce', { op: 'removeShop', id: shop }), 'locked')
  await reject(call('noon', { op: 'bind', shop, rev: 1, profile }), 'locked')
  const other = await register()
  await reject(
    svc.call({ action: 'finance', token: other.token, data: { shop, scope: 1, demo: false, op: 'read' } }),
    'forbidden',
  )
  await call('team', { op: 'create', title: 'Test' })
  s.run("UPDATE membership SET role='viewer' WHERE user_id=?", owner)
  await reject(act('read'), 'forbidden')
})
test('Finance 08 · Reports API mock, project allowlist, single export, pause/resume and ephemeral HTTPS link', async (t) => {
  const calls = []
  let host = 'bad.example',
    project = profile.project
  const send = async (url, init) => {
    const u = new URL(url)
    assert.equal(u.origin, 'https://noon-api-gateway.noon.partners')
    const body = init.body ? JSON.parse(init.body) : null
    const path = u.pathname
    calls.push({ path, body })
    if (path.endsWith('/login'))
      return new Response('{}', { headers: { 'Set-Cookie': 'test=fake; Path=/' } })
    const ok = (obj) => new Response(JSON.stringify(obj))
    if (path === '/impex/v1/export/category/list') {
      assert.equal(init.method, 'GET')
      return ok({ export_categories: [{ export_category_code: 'TEST-DETAIL' }] })
    }
    if (path === '/impex/v1/export/create') return ok({ export_code: 'EXP-01' })
    if (path === '/impex/v1/export/status')
      return ok({
        export_code: 'EXP-01',
        project_code: project,
        export_category_code: 'TEST-DETAIL',
        export_status: 'done',
        download_url: 'https://' + host + '/qa?sig=fake',
      })
    throw Error('unexpected request')
  }
  const { act, svc, owner, shop, noonAccounts } = await make(t, send)
  const key = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const report = {
    kind: 'detail',
    code: 'TEST-DETAIL',
    hosts: ['dl.example'],
    params: { from: '$from', to: '$to', client: 1 },
  }
  const account = {
    owner,
    shop,
    ...profile,
    privateKey: key.privateKey,
    keyId: 'fake',
    financeCatalog: true,
    financeReports: [],
  }
  noonAccounts.push(account)
  assert.deepEqual((await act('catalog')).available, ['TEST-DETAIL'])
  account.financeReports.push(report)
  await reject(act('request', { code: 'UNKNOWN' }), 'forbidden')
  const range = { code: report.code, from: date, to: '2026-03-31' }
  const book = await act('request', range)
  const job = book.jobs[0].id
  assert.equal(book.paused, true)
  assert.deepEqual(calls.at(-1).body, {
    export_category_code: report.code,
    params: { from: date, to: range.to, client: 1 },
  })
  await reject(act('request', range), 'locked')
  await svc.poll()
  assert.equal(calls.filter((x) => x.path.endsWith('/export/status')).length, 0)
  await reject(act('status', { job }), 'nScope')
  host = 'dl.example'
  project = 'OTHER'
  await reject(act('status', { job }), 'nScope')
  project = profile.project
  await act('pause', { paused: false })
  await svc.poll()
  const read = await act('read')
  assert.ok(read.jobs[0].complete)
  assert.equal(read.download, undefined)
  assert.equal((await act('status', { job })).download.link, 'https://dl.example/qa?sig=fake')
  assert.doesNotMatch(JSON.stringify(await act('read')), /sig=fake|privateKey|keyId|test=fake/)
  assert.equal(calls.filter((x) => x.path.endsWith('/export/create')).length, 1)
})
test('Finance 09 · seven shipped example CSVs reconstruct 41.00 SAR from an empty ledger and reject wrong site', async (t) => {
  const { call } = await make(t)
  const { readFileSync } = await import('node:fs')
  const shop = await call('commerce', {
    op: 'shop',
    name: 'Sample',
    code: 'SA-2',
    currency: 'SAR',
    platform: 'Noon',
  })
  await call('noon', {
    op: 'bind',
    shop: shop.id,
    rev: 0,
    profile: { ...profile, partner: '80123', store: 'SAMPLE', warehouse: 'TEST-W' },
  })
  let book = { rev: 0 }
  for (const kind of reportKinds) {
    const name = kind + '.csv'
    const file = new File([readFileSync(new URL('../docs/finance-sample/' + name, import.meta.url))], name)
    const [table] = await reportFile(file, kind)
    assert.ok(table.mapping.every(Boolean))
    const rows = mapReport(table, table.mapping, kind)
    const payload = { kind, rows, source: name, rev: book.rev, shop: shop.id, demo: false, scope: 1 }
    const preview = await call('finance', { ...payload, op: 'preview' })
    assert.deepEqual(preview.issues, [])
    book = await call('finance', { ...payload, op: 'commit', receipt: preview.receipt, confirm: true })
  }
  const f = calculateFinance(book)
  assert.deepEqual(f.problems, [])
  assert.equal(f.overview.profit, 4100)
  assert.equal(f.analysis[0].delta, 200)
  const ae = { ...profile, country: 'AE', fulfillment: 'FBN' }
  assert.throws(() => normalizeFinancial('detail', sale, ae))
  const r = normalizeFinancial(
    'detail',
    { ...sale, currency_code: 'AED', fulfillment_fee: '', fbn_outbound_fee: -5 },
    ae,
  )
  assert.equal(r.model, 'FBN')
  assert.equal(r.diff, 0)
})

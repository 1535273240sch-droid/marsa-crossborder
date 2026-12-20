import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { cleanObservation, observationFrom } from '../src/noon-observation.mjs'
import { moduleKinds } from '../src/noon-modules.mjs'
import {
  dashboardProof,
  verifiedRoute,
  moduleURL,
  pageScope,
  noWarehouseNotice,
} from '../src/noon-routes.mjs'
import { blankModules } from '../src/noon-collect.mjs'
const store = 'STR112233-NAE',
  project = 'PRJ654321'
const dashboard = { view: 'store', store, project, metrics: { sales: 0 } }
const catalog = moduleURL('products', store, project)
test('FBN stock totals require the four labelled values, a reconciled sum and an update date', () => {
  const result = (body) =>
    pageScope('inventory', store, project, body, '', { status: 'unknown', rows: [] }, true)
  const visible =
    'My Inventory Total Stock 0 items 0 SKUs Saleable Stock 0 items Non-Saleable Stock 0 items All Warehouses 0 Last Updated: 20 Dec 2026'
  const summary = { stock: 0, skus: 0, saleable: 0, unsaleable: 0 }
  assert.deepEqual(result(visible), { status: 'empty', rows: [], total: 0, summary })
  assert.equal(result(visible.replace('Total Stock 0', 'Total Stock 10')).status, 'unknown')
  assert.equal(result(visible.replace('Last Updated', 'Last seen')).status, 'unknown')
  assert.equal(result(visible.replace('All Warehouses 0', 'All Warehouses 10')).status, 'summary')
  const data = result(
    '我的库存 总库存 10 个项目 3 个 SKU 可售库存 6 个项目 非销售库存 4 个项目 所有仓库 3 最后更新时间 ： 2026年12月20日',
  )
  assert.deepEqual(data, {
    status: 'summary',
    rows: [],
    summary: { stock: 10, skus: 3, saleable: 6, unsaleable: 4 },
  })
  assert.ok(cleanObservation({ ...dashboard, modules: { inventory: { ...data, at: Date.now() } } }))
  assert.equal(cleanObservation({ ...dashboard, modules: { orders: { ...data, at: Date.now() } } }), null)
  data.summary.stock = 0
  assert.equal(
    cleanObservation({ ...dashboard, modules: { inventory: { ...data, at: Date.now() } } }),
    null,
  )
})
test('translated empty illustrations require multiple independent cues and no data cells', () => {
  const result = (kind, text, empty = true) =>
    pageScope(kind, store, project, text, '', { status: 'unknown', rows: [] }, empty).status
  const stock = '我的库存 总库存 0 个项目 可售库存 0 个项目 产品 SKU 总库存 无数据'
  const finance =
    'Statements Contract Reference Number Net Proceeds Fees No statements found Closing balance 0.00 AED'
  assert.equal(result('inventory', stock), 'empty')
  assert.equal(result('inventory', stock, false), 'unknown')
  assert.equal(result('inventory', stock.replace('无数据', '')), 'unknown')
  assert.equal(result('finance', finance), 'empty')
  assert.equal(result('finance', finance, false), 'unknown')
  assert.equal(result('finance', finance.replace('No statements found', '')), 'unknown')
  assert.equal(result('finance', finance.replace('AED', 'SAR')), 'scope')
  assert.equal(result('orders', '🏳️ Select WH No orders'), 'warehouse')
  assert.equal(result('shipments', 'Handover 选择仓库'), 'warehouse')
})
test('official page defaults after navigation stay in scope and conflicting filters are rejected', () => {
  for (const [kind, tail] of Object.entries({
    products: '&tab=noon',
    orders: '&page=1&pageSize=10',
    shipments: '&activeTab=give&page=1&pageSize=10',
    finance: '&perPage=10&page=1&fromDate=2026-12-01&toDate=2026-12-20',
  })) {
    const u = moduleURL(kind, store, project) + tail
    assert.equal(verifiedRoute(u, kind, store, project), true)
    for (const extra of [
      '&redirect=elsewhere',
      '&tab=unknown',
      '&country_code=SA',
      '&project=PRJ1',
      '&page=2',
    ]) {
      assert.equal(verifiedRoute(u + extra, kind, store, project), false)
    }
  }
  const u = moduleURL('finance', store, project)
  assert.match(u, /country_code=AE/)
  assert.equal(verifiedRoute(u, 'finance', 'STR112233-NSA', project), false)
})
test('warehouse configuration is only inferred from an explicit empty prompt', () => {
  assert.ok(noWarehouseNotice('暂无可用仓库。请创建新仓库以开始使用。', project))
  assert.ok(
    noWarehouseNotice('No warehouses available. Please create a new warehouse to get started.', project),
  )
  for (const label of [
    'Select a Warehouse',
    'No warehouses',
    'Create a new warehouse',
    'PRJ999 暂无可用仓库。请创建新仓库以开始使用。',
    'Access denied. No warehouses available. Create a new warehouse.',
  ]) {
    assert.equal(noWarehouseNotice(label, project), false)
  }
})
test('Only the six scoped lists and warehouse status can be navigated, no arbitrary paths or forwarded parameters', () => {
  const permitted = JSON.parse(fs.readFileSync('public/manifest.json', 'utf8')).content_scripts[1].matches
  const actual = new Set()
  for (const k of [...moduleKinds, 'warehouse']) {
    for (const site of [store, 'STR112233-NSA']) {
      const url = moduleURL(k, site, project)
      assert.equal(verifiedRoute(url, k, site, project), true)
      const base = url.split('?')[0]
      actual.add(base + '*')
      actual.add(base.replace('/en', '/ar') + '*')
      assert.ok(verifiedRoute(url.replace('?', '/?').replace('/en', '/ar'), k, site, project))
      for (const bad of [
        url.replace('https:', 'http:'),
        url.replace('partners', 'partners.example'),
        url.replace('https://', 'https://test@'),
        url + '&project=' + project,
        url + '&token=excluded',
        url.replace('?', '/create?'),
        url.replace('?', '/login?'),
        url + '#edit',
        url.replace(project, 'PRJ777777'),
      ]) {
        assert.equal(verifiedRoute(bad, k, site, project), false)
      }
    }
  }
  assert.deepEqual(new Set(permitted), actual)
  assert.equal(moduleURL('new', store, project), null)
  assert.equal(moduleURL('orders', store, project + '&x=y'), null)
  assert.equal(moduleURL('orders', 'STR123-NEG', project), null)
  assert.equal(
    verifiedRoute(moduleURL('inventory', store, project), 'inventory', 'STR112233-NSA', project),
    false,
  )
})
test('Wrong dashboard context cannot trigger a request, filtered link authorizes only the unfiltered menu entry', () => {
  assert.equal(dashboardProof([], dashboard), false)
  const home = 'https://noon-store.noon.partners/en/' + store + '/home?project=' + project
  const complete = { ...dashboard, metrics: { sales: 0, live: 0, impressions: 0, pending: 0 } }
  assert.ok(dashboardProof([], complete, home))
  assert.equal(dashboardProof([], dashboard, home), false)
  assert.equal(dashboardProof([], complete, home.replace(project, 'PRJ2')), false)
  assert.equal(dashboardProof([catalog.replace(project, 'PRJ987')], complete, home), false)
  assert.equal(dashboardProof([catalog.replace(project, 'PRJ987')], dashboard), false)
  assert.equal(dashboardProof([catalog.replace('.partners', '.partners.invalid')], dashboard), false)
  assert.equal(dashboardProof([catalog + '&tab=live&page=1'], dashboard), true)
  assert.equal(
    dashboardProof([catalog, 'https://fbp.noon.partners/en-sa/directship/?project=' + project], dashboard),
    false,
  )
  assert.equal(
    dashboardProof(['https://fbp.noon.partners/en-ae/directship/?project=' + project], dashboard),
    true,
  )
})
test('Missing warehouse, denial, wrong account and currency cannot become empty sales or authorized data', () => {
  const empty = { status: 'empty', rows: [] }
  const ready = { status: 'ready', rows: [{ order: 'N-1111' }] }
  const result = (kind, body, selection = '', data = empty) =>
    pageScope(kind, store, project, body, selection, data)
  assert.equal(result('orders', '暂无订单', '🏳️ 选择仓库').status, 'warehouse')
  assert.equal(result('shipments', 'No handovers', 'Select a warehouse').status, 'warehouse')
  assert.equal(result('orders', '当前邮箱不属于任何卖家', '选择仓库').status, 'denied')
  assert.equal(result('orders', 'PRJ666666', 'AE', ready).status, 'scope')
  assert.equal(result('finance', '0.00 SAR').status, 'scope')
  assert.equal(result('finance', '0.00 阿联酋迪拉姆').status, 'empty')
  assert.equal(result('orders', '', '', ready).status, 'scope')
  assert.equal(result('orders', '', 'AE', ready).status, 'ready')
  assert.equal(result('orders', '', 'SA', ready).status, 'scope')
})
test('The active dashboard cannot invent a module, combined workbench snapshots reject extra details', () => {
  const value = { ...dashboard, modules: blankModules('pending') }
  value.modules.orders = { status: 'ready', rows: [{ order: 'N-111', qty: 0 }], at: Date.now() }
  assert.deepEqual(cleanObservation(value), value)
  assert.equal(observationFrom('https://noon-store.noon.partners/en/' + store + '/home', value), null)
  value.modules.orders.rows[0].email = 'invalid@example.invalid'
  assert.equal(cleanObservation(value), null)
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readNoonPage } from '../src/noon-page.mjs'
import { updateDrafts, exportDrafts } from '../src/local-drafts.mjs'
import { parseRows } from '../server/connectors.mjs'

test('extension-only drafts whitelist fields, strip query strings, preserve leading zeroes and round trip to the importer', () => {
  const sample = {
    name: 'كوب',
    source: 'Local QA',
    sourceId: '004',
    url: 'https://example.invalid/a?id=88&session=private#secret',
    image: 'https://img.example.invalid/p.png?shared=private',
    category: 'other',
    price: '12',
    currency: 'AED',
    internal: 'private',
  }
  const a = updateDrafts([], [sample])
  const b = updateDrafts(a, [{ ...sample, name: '=SUM(1,2)', price: '13.5' }])
  assert.equal(b.length, 1)
  assert.notEqual(a[0].id, b[0].id)
  assert.doesNotMatch(JSON.stringify(b), /secret|private|session|internal/)
  const [row] = parseRows({ csv: exportDrafts(b) })
  assert.equal(row.url, 'https://example.invalid/a?id=88')
  assert.equal(row.name, "'=SUM(1,2)")
  assert.equal(row.sourceId, '004')
  assert.equal(row.price, '13.5')
  assert.deepEqual(updateDrafts(b, [], [a[0].id]), b)
  assert.deepEqual(updateDrafts(b, [], [b[0].id]), [])
  assert.throws(
    () =>
      updateDrafts(
        [],
        Array.from({ length: 101 }, (_, i) => ({ ...sample, sourceId: String(i) })),
      ),
    { code: 'draftFull' },
  )
  for (const bad of [
    { name: '' },
    { max: '1' },
    { price: 'invalid' },
    { price: '-1' },
    { sourceId: '', url: 'http://x:y@example.invalid' },
  ]) {
    assert.throws(() => updateDrafts([], [{ ...sample, ...bad }]), { code: 'invalid' })
  }
})
// Like the MV3 isolated world, this fixture exposes only rendered text, headings and visible links.
function inspect(path, text = '', { links = [], busy = false, tables = [] } = {}) {
  const visible = { getClientRects: () => [{}], closest: () => null }
  globalThis.location = new URL(path)
  globalThis.document = {
    body: { innerText: text },
    querySelectorAll(sel) {
      if (sel === 'a[href]') return links.map((x) => Object.assign(new URL(x), visible))
      if (sel === '[aria-busy="true"]') return busy ? [visible] : []
      if (sel.startsWith('table'))
        return tables.map(({ cols, rows }) => ({
          ...visible,
          querySelectorAll(k) {
            if (k.startsWith('thead')) return cols.map((innerText) => ({ innerText }))
            return rows.map((row) => ({
              ...visible,
              querySelectorAll: () => row.map((innerText) => ({ innerText })),
            }))
          },
        }))
      return []
    },
  }
  try {
    return readNoonPage()
  } finally {
    delete globalThis.document
    delete globalThis.location
  }
}
test('seller welcome and dashboard read only allowlisted aggregate fields, including zeroes and Arabic numerals', () => {
  const base = 'https://noon-store.noon.partners/'
  assert.deepEqual(
    inspect('https://welcome.noon.partners/', 'private', {
      links: [base + 'abc-NAE/home', base + 'xyz-NSA/home', 'https://invalid.example/a-NAE/home'],
    }),
    { page: 'nPanel', view: 'welcome', markets: ['AE', 'SA'] },
  )
  const ae = inspect(
    base + 'abc-NAE/home',
    'private@example.invalid\n销售\n0 迪拉姆\n广告销售额\nAED 0\n实时库存单位\n0\n产品印象\n3,212\n转化率\n1.8%\n销量\n21\n待处理订单\n0',
  )
  assert.deepEqual(ae, {
    page: 'nPanel',
    country: 'AE',
    view: 'dashboard',
    metrics: { sales: 0, adSales: 0, live: 0, impressions: 3212, conversion: 1.8, units: 21, pending: 0 },
  })
  assert.deepEqual(
    inspect(base + 'abc-NSA/home', 'المبيعات\nSAR ١٬٢٥٠٫٥٠\nمعدل التحويل\n٣٪\nPending orders\n0').metrics,
    { sales: 1250.5, conversion: 3, pending: 0 },
  )
  assert.deepEqual(inspect(base + 'abc-NSA/home', 'Sales\nAED 9\nUnits sold\n–\nConversion rate\n101%'), {
    page: 'nPanel',
    country: 'SA',
    unknown: true,
  })
  assert.equal(inspect(base + 'abc-NAE/home', '销售额\nAED 21', { busy: true }).busy, true)
  assert.equal(inspect('https://login.noon.partners/'), null)
  assert.equal(inspect('https://noon-store.noon.partners.evil.example/home'), null)
  assert.equal(inspect('http://noon-store.noon.partners/home'), null)
})
test('seller page never treats a denied, loading or unrecognized view as zero orders', () => {
  const url = 'https://directship.noon.partners/en/orders'
  const tables = [{ cols: ['订单号', '状态', '客户电话'], rows: [] }]
  assert.deepEqual(inspect(url, 'private@example.invalid 不属于任何卖家', { tables }), {
    page: 'nOrder',
    denied: true,
  })
  assert.equal(inspect(url, '', { tables }).unknown, true)
  assert.deepEqual(inspect(url, '暂无订单', { tables }), {
    page: 'nOrder',
    cols: ['订单号', '状态'],
    count: 0,
  })
  tables[0].rows = [['private', 'active', 'private']]
  assert.deepEqual(inspect(url, '', { tables }), { page: 'nOrder', cols: ['订单号', '状态'], count: 1 })
  assert.equal(
    inspect(
      'https://mp-partners-fbp-returns.noon.partners/en/returns',
      'Customer Returns\nShowing 0 - 0 of 0',
    ).metrics.returns,
    0,
  )
  assert.equal(inspect('https://admanager.noon.partners/', '启动您的第一个营销活动').view, 'adsSetup')
  assert.equal(inspect('https://vantage.noon.partners/', '选择您的运营国家').view, 'chooseMarket')
  assert.deepEqual(
    inspect(
      'https://noon-store.noon.partners/abc-NSA/guide',
      '提交您的法人实体\n已完成\n添加产品\n必填\n建立履行方式\n必填',
    ).checks,
    { entity: 'complete', product: 'required', fulfillment: 'required' },
  )
})

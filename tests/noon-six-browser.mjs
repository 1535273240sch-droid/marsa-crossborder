import assert from 'node:assert/strict'
import fs from 'node:fs'
import { harness } from './harness.mjs'
import { moduleKinds } from '../src/noon-modules.mjs'
import { moduleURL } from '../src/noon-routes.mjs'

const home = 'https://noon-store.noon.partners/en/'
const project = 'PRJ123321'
const store = 'STR112233-NAE'
const pageMarkup = (currency = 'AED') =>
  '<main><h1>Store dashboard</h1><button>Example (' +
  project +
  ')</button><div>Sales</div><div>' +
  currency +
  ' 16.75</div><div>Pending orders</div><div>0</div><a href="https://noon-catalog.noon.partners/en/catalog?project=' +
  project +
  '&live_status=live&tracking=excluded">View all</a><a href="https://unrelated.invalid/delete">Ignore</a></main>'
const table = (heading, columns, values) =>
  '<main><h1>' +
  heading +
  '</h1><table><thead><tr>' +
  columns
    .split('|')
    .map((x) => '<th>' + x + '</th>')
    .join('') +
  '</tr></thead><tbody><tr>' +
  values
    .split('|')
    .map((x) => '<td>' + x + '</td>')
    .join('') +
  '</tr></tbody></table></main>'
const demos = {
  products: table('My Catalog', 'SKU|Price|Live Status', 'DEMO-1|AED 20.5|Live') + '<p>1 - 1 of 500</p>',
  orders:
    '<button>AE</button>' +
    table(
      'Directship Orders',
      'Order Number|Quantity|Status|Customer',
      'N-ORDER-1|2|Packed|Somebody@example.invalid',
    ),
  inventory:
    '<section>My Inventory Total Stock 9 items 1 SKU Saleable Stock 5 items Non-Saleable Stock 4 items All Warehouses 1 Last Updated: 2026-12-20</section>' +
    table('My Inventory', 'SKU|Total Stock|Saleable', 'DEMO-1|9|5'),
  shipments:
    '<button>AE</button>' +
    table('Handover History', 'Manifest Number|Shipment Count|Created By', 'MANIFEST-1|2|Private example'),
  returns: table('Customer Returns', 'Return ID|Order ID|Status', 'RMA-1|N-ORDER-1|Completed'),
  finance: table('Statements', 'Reference Number|Total|Fees', 'STAT-1|AED -5.25|AED 3'),
}
const fail = {
  warehouse: '<main>暂无可用仓库。请创建新仓库以开始使用。</main>',
  products: '<h1>My Catalog</h1><div>No data</div><div>Showing 0 to 0 of 0 records</div>',
  orders: '<button>Select Warehouse</button><h1>Directship Orders</h1><div>No orders</div>',
  inventory: '<h1>Access denied</h1>',
  shipments: '<input type=password>',
  returns: '<h1>Customer Returns</h1><div>1 - 0 of 0</div>',
  finance: '<h1>Statements</h1><div>No statements found</div><span>AED</span>',
}

await harness(
  async ({ page, ctx, worker, app, shot, errors }) => {
    const state = () =>
      worker.evaluate(
        async () =>
          (await chrome.storage.session.get('marsa-noon-current-v1'))['marsa-noon-current-v1']?.value,
      )
    const wait = async (fn, ms = 35000) => {
      const until = Date.now() + ms
      do {
        const v = await state()
        if (fn(v)) return v
        await new Promise((done) => setTimeout(done, 120))
      } while (Date.now() < until)
      throw Error('Unexpected simulated snapshot ' + JSON.stringify(await state()))
    }
    const completed = (v) =>
      moduleKinds.every((k) => v?.modules?.[k] && !['pending', 'loading'].includes(v.modules[k].status))
    const urls = [],
      unexpected = []
    let mode = 'normal',
      peak = 0
    const merchant = await ctx.newPage()
    const resolveRoute = async (r) => {
      const url = r.request().url()
      let html
      if (url.startsWith(home)) html = pageMarkup()
      else {
        const kind = [...moduleKinds, 'warehouse'].find((k) =>
          ['AE', 'SA'].some((c) => moduleURL(k, store.slice(0, -2) + c, project) === url),
        )
        if (!kind || r.request().method() !== 'GET') {
          unexpected.push(url)
          return r.abort()
        }
        urls.push(kind)
        peak = Math.max(
          peak,
          ctx.pages().filter((p) => p !== page && p !== merchant && p.url() !== app.base + '/#stores')
            .length,
        )
        html =
          mode === 'normal'
            ? demos[kind]
            : mode === 'blocks'
              ? fail[kind]
              : '<main aria-busy="true"></main>'
      }
      return r.fulfill({
        contentType: 'text/html;charset=utf-8',
        body: '<!doctype html><html><body>' + html + '</body></html>',
      })
    }
    await ctx.route('https://**/*', resolveRoute)
    // Chromium can begin a tabs.create navigation before Playwright attaches its mock.
    // Use blank initial tabs in the test profile and navigate after interception is attached.
    await worker.evaluate(() => {
      const create = chrome.tabs.create.bind(chrome.tabs)
      chrome.tabs.create = async ({ url, ...args }) => {
        const tab = await create({ ...args, url: 'about:blank' })
        await new Promise((resolve) => setTimeout(resolve, 350))
        return chrome.tabs.update(tab.id, { url })
      }
    })
    await merchant.goto(home + store + '/home?project=' + project)
    const first = await wait(completed)
    assert.deepEqual(
      moduleKinds.map((k) => first.modules[k].status),
      ['limited', 'ready', 'ready', 'ready', 'ready', 'ready'],
      JSON.stringify(first),
    )
    assert.equal(first.modules.inventory.rows[0].stock, 9)
    assert.equal(first.modules.inventory.summary.saleable, 5)
    assert.equal(first.modules.finance.rows[0].amount, -5.25)
    assert.equal(first.modules.shipments.rows[0].shipment, 'MANIFEST-1')
    assert.doesNotMatch(JSON.stringify(first), /Somebody|@|Private|excluded|https:|tracking/)
    assert.deepEqual(urls.slice().sort(), [...moduleKinds].sort())
    assert.deepEqual(unexpected, [])
    assert.ok(peak <= 2)
    assert.equal(ctx.pages().length, 2)
    assert.equal(await merchant.evaluate(() => document.visibilityState), 'visible')
    assert.equal(app.store.first("SELECT COUNT(*) n FROM records WHERE kind='shop'").n, 0)
    console.log('PASS six read-only lists triggered by one dashboard, no PII, bounded tabs, no writes')
    await page.bringToFront()
    await page.locator('[data-page=stores]').click()
    await page.locator('[data-noon-module=orders][data-status=ready]').click()
    await page
      .locator('[data-noon-inventory-summary]')
      .filter({ hasText: /可售 5 件/ })
      .waitFor()
    await page.locator('[data-noon-detail=orders]').getByText('N-ORDER-1').waitFor()
    await shot('noon-six-simulated', page)
    const web = await ctx.newPage()
    await web.goto(app.base + '/#stores')
    await web.locator('[data-noon-module=finance][data-status=ready]').click()
    await web.locator('[data-noon-detail=finance]').getByText('STAT-1').waitFor()
    const [file] = await Promise.all([
      web.waitForEvent('download'),
      web.locator('[data-noon-detail=finance] button').click(),
    ])
    const csv = fs.readFileSync(await file.path(), 'utf8')
    assert.match(csv, /STAT-1/)
    assert.match(csv, /-5.25/)
    assert.doesNotMatch(csv, /Private|Somebody|@/)
    await merchant.bringToFront()
    await merchant.evaluate(() => document.querySelector('main').append('refocus'))
    await page.bringToFront()
    assert.equal(urls.length, 6)
    console.log(
      'PASS browser extension and independent loopback workbench share typed results and filtered CSV; focus does not duplicate requests',
    )
    mode = 'blocks'
    const change = async (country) => {
      await merchant.bringToFront()
      await merchant.evaluate(
        ({ country, html, project }) => {
          history.pushState(null, '', '/en/STR112233-N' + country + '/home?project=' + project)
          document.body.innerHTML = html
        },
        { country, html: pageMarkup(country === 'SA' ? 'SAR' : 'AED'), project },
      )
    }
    await change('SA')
    const second = await wait((v) => v?.store.endsWith('SA') && completed(v))
    assert.deepEqual(
      moduleKinds.map((k) => second.modules[k].status),
      ['empty', 'noWarehouse', 'denied', 'login', 'empty', 'scope'],
      JSON.stringify(second),
    )
    assert.doesNotMatch(JSON.stringify(second), /DEMO-1|STAT-1|N-ORDER-1/)
    assert.equal(urls.length, 13)
    assert.equal(urls.filter((k) => k === 'warehouse').length, 1)
    assert.ok(peak <= 2)
    await web.bringToFront()
    await web.locator('[data-noon-module=finance][data-status=scope]').waitFor()
    assert.equal(await web.locator('[data-noon-detail]').count(), 0)
    console.log(
      'PASS store switch removes previous data, blocked warehouse, scope, login and permissions are distinct from real empty pages',
    )
    mode = 'waiting'
    await change('AE')
    await wait((v) => v?.store.endsWith('AE') && v.modules?.orders?.status === 'loading')
    await wait(() => ctx.pages().some((p) => p.url().startsWith('https://directship.noon.partners/')), 6500)
    const held = ctx.pages().find((p) => p.url().startsWith('https://directship.noon.partners/'))
    assert.ok(held)
    await held.bringToFront()
    await page.bringToFront()
    await page.getByText('暂停识别', { exact: true }).click()
    await wait((v) => !v)
    await web.bringToFront()
    await web.locator('[data-noon-session=idle]').waitFor({ timeout: 9000 })
    assert.equal(held.isClosed(), false)
    assert.equal(ctx.pages().length, 4)
    assert.deepEqual(unexpected, [])
    assert.deepEqual(errors, [])
    console.log(
      'PASS pause cancels a batch, clears workbench, only closes background pages still owned by extension',
    )
  },
  {},
  { device: true, offline: true },
)

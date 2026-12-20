import { harness } from './harness.mjs'
import assert from 'node:assert/strict'
const home = 'https://noon-store.noon.partners/en/'
const fake = (id, sign, amount) =>
  '<main><h1>Store dashboard</h1><button>Demo LLC (PRJ' +
  id +
  ')</button><div>Sales</div><div>' +
  sign +
  ' ' +
  amount +
  '</div><div>Live SKUs</div><div>12</div><div>Pending orders</div><div>0</div><p>Private unrelated demo@example.invalid</p></main>'
await harness(
  async ({ page, ctx, base, app, errors, worker, shot }) => {
    const merchant = await ctx.newPage()
    const storePage = async (p, url, content) => {
      await p.unroute('**/*')
      await p.route('**/*', (route) =>
        route.fulfill({ contentType: 'text/html;charset=utf-8', body: content }),
      )
      await p.bringToFront()
      await p.goto(url)
    }
    const go = (p, route) => p.locator('[data-page=' + route + ']').click()
    const state = () =>
      worker.evaluate(
        async () =>
          (await chrome.storage.session.get('marsa-noon-current-v1'))['marsa-noon-current-v1']?.value ||
          null,
      )
    async function expectShop(test) {
      const end = Date.now() + 6500
      do {
        const v = await state()
        if (test(v)) return v
        await new Promise((resolve) => setTimeout(resolve, 90))
      } while (Date.now() < end)
      throw new Error('Unexpected simulated store state ' + JSON.stringify(await state()))
    }
    await storePage(
      merchant,
      'https://welcome.noon.partners/en/',
      '<a href="' +
        home +
        'STR123456-NAE/home?trace=skip">Visit AE</a> <a href="' +
        home +
        'STR123456-NSA/home">Visit SA</a> <a href="https://unknown.invalid/en/STR44444-NAE/home">Unknown</a>',
    )
    const welcome = await expectShop((v) => v?.view === 'welcome')
    assert.deepEqual(welcome.stores, ['STR123456-NAE', 'STR123456-NSA'])
    assert.equal(welcome.store, undefined)
    await page.bringToFront()
    await go(page, 'stores')
    await page.locator('[data-noon-session=welcome]').waitFor()
    assert.equal(await page.getByText('前往 NOON 登录授权').isVisible(), false)
    console.log('PASS before opening popup, welcome lists two distinct markets without selecting either')
    await storePage(
      merchant,
      home + 'STR123456-NAE/home?project=PRJ987654&tracking=skip',
      fake('987654', 'AED', '15.5').replace('(PRJ987654)', ''),
    )
    const first = await expectShop((v) => v?.store === 'STR123456-NAE')
    assert.deepEqual(first, {
      view: 'store',
      store: 'STR123456-NAE',
      project: 'PRJ987654',
      metrics: { sales: 15.5, live: 12, pending: 0 },
    })
    assert.equal(app.store.first("SELECT COUNT(*) n FROM records WHERE kind='shop'").n, 0)
    await page.bringToFront()
    const session = (p) => p.locator('[data-noon-session=store]')
    await session(page).getByText('PRJ987654').waitFor()
    await session(page).getByText('15.5 AED').waitFor()
    await shot('auto-store-simulated', page)
    const web = await ctx.newPage()
    await web.goto(app.base + '/#stores')
    await session(web).getByText('STR123456-NAE', { exact: true }).waitFor()
    const pop = await ctx.newPage()
    await pop.setViewportSize({ width: 400, height: 600 })
    await pop.goto(base + '/popup.html')
    await session(pop).getByText('STR123456-NAE').waitFor()
    await shot('auto-popup-simulated', pop)
    assert.equal(await pop.locator('input[type=password]').count(), 0)
    console.log(
      'PASS dashboard to real MV3 worker, popup, extension and web workbench with no account writes or OAuth',
    )
    await merchant.bringToFront()
    await merchant.evaluate(
      (html) => {
        history.pushState(null, '', '/en/STR123456-NSA/home')
        document.body.innerHTML = html
      },
      fake('987654', 'SAR', 42),
    )
    await expectShop((v) => v?.store === 'STR123456-NSA' && v.metrics.sales === 42)
    await page.bringToFront()
    await session(page).getByText('42 SAR').waitFor()
    assert.doesNotMatch(await session(page).innerText(), /NAE|15.5|example|tracking/)
    await go(page, 'noon')
    await page.getByText('用此店铺准备刊登').click()
    await page.locator('input[name=store]').waitFor()
    assert.equal(await page.locator('input[name=store]').inputValue(), 'STR123456-NSA')
    assert.equal(await page.locator('input[name=project]').inputValue(), 'PRJ987654')
    assert.equal(await page.locator('input[name=partner]').inputValue(), '')
    assert.equal(app.store.first("SELECT COUNT(*) n FROM records WHERE kind='shop'").n, 1)
    console.log(
      'PASS single-page store switch, local preparation uses correct codes, no partner or warehouse guessed',
    )
    await page.getByText('暂停识别', { exact: true }).click()
    await expectShop((v) => v === null)
    await web.bringToFront()
    await web.locator('[data-noon-session=idle]').waitFor({ timeout: 9500 })
    await merchant.bringToFront()
    await merchant.evaluate((html) => (document.body.innerHTML = html), fake('987654', 'SAR', 65))
    await page.bringToFront()
    await page.getByText('恢复识别', { exact: true }).click()
    await merchant.bringToFront()
    await expectShop((v) => v?.metrics?.sales === 65)
    await merchant.evaluate(() => {
      document.body.innerHTML = '<p>Session expired</p><input type=password>'
    })
    await expectShop((v) => v === null)
    console.log('PASS pause, resume and removal of the previous store when a login form appears')
    await storePage(merchant, home + 'STR123456-NAE/home', fake('987654', 'AED', 91))
    await expectShop((v) => v?.metrics.sales === 91)
    const other = await ctx.newPage()
    await storePage(other, home + 'STR654321-NSA/home', fake('222222', 'SAR', 43))
    await expectShop((v) => v?.store === 'STR654321-NSA')
    await merchant.close()
    assert.equal((await state()).project, 'PRJ222222')
    await other.close()
    await expectShop((v) => v === null)
    assert.deepEqual(errors, [])
    console.log(
      'PASS multiple stores, closing the previous tab keeps current store, closing current clears it',
    )
  },
  {},
  { device: true },
)

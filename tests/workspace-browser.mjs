import assert from 'node:assert/strict'
import { harness } from './harness.mjs'
import { readPage } from '../src/capture.mjs'
import { unzipSync } from 'fflate'
import fs from 'node:fs'

await harness(async ({ ctx, app, page: p, base, shot, errors }) => {
  const btn = (name, root = p) => root.getByRole('button', { name, exact: true })
  const nav = (name, page = p) => page.locator('[data-page=' + name + ']').click()
  const popup = () => p.locator('dialog')
  const register = async (page, email, samples = false) => {
    await btn('注册账号', page).click()
    await page.locator('input[type=email]').fill(email)
    await page.locator('input[type=password]').fill('Private.QaOnly.test.986')
    await page.locator('button[type=submit]').click()
    if (samples) await page.locator('input[type=checkbox]').check()
    await btn('已保存，进入工作台', page).click()
    await page.locator('.sidebar').waitFor()
  }
  const sample = await ctx.newPage()
  const templates = [
    [
      '/offer/60123456.html',
      '60123456',
      '<h1 class="offer-title">A</h1><span class="price-num">38.50</span>',
    ],
    [
      '/dp/B0TEST2310',
      'B0TEST2310',
      '<div id="productTitle">B</div><div id="corePriceDisplay_desktop_feature_div"><span class="a-offscreen">38.50</span></div>',
    ],
    [
      '/100012345.html',
      '100012345',
      '<div class="sku-name">C</div><div class="p-price"><i class="price">38.50</i></div>',
    ],
    [
      '/item.htm?id=100201',
      '100201',
      '<div class="tb-main-title">D</div><span class="tm-price">38.50</span>',
    ],
    [
      '/item/10030040.html',
      '10030040',
      '<div class="product-title-text">E</div><b class="product-price-value">38.50</b>',
    ],
    [
      '/product/earbuds-200301/',
      '200301',
      '<div data-widget="webProductHeading"><h1>F</h1></div><div data-widget="webPrice"><span>38.50</span></div>',
    ],
    [
      '/itm/183137672',
      '183137672',
      '<div class="x-item-title__mainTitle">G</div><div class="x-price-primary">38.50</div>',
    ],
    [
      '/goods.html?goods_id=75012',
      '75012',
      '<meta property="og:title" content="H"><meta property="og:price:amount" content="38.50">',
    ],
    [
      '/products/cup?variant=234551',
      '234551',
      '<span itemprop="name">I</span><span itemprop="price">38.50</span>',
    ],
    ['/catalog/762914/detail.aspx', '762914', '<h1>J</h1><span class="price-text">38.50</span>'],
  ]
  let markup = ''
  await sample.route('**/*', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html;charset=utf-8', body: markup }),
  )
  for (const lang of ['zh', 'ar']) {
    for (const [i, [path, id, html]] of templates.entries()) {
      const currency = lang === 'ar' ? 'SAR' : 'CNY'
      markup =
        '<meta property="product:price:currency" content="' +
        currency +
        '">' +
        (lang === 'ar' ? html.replace('38.50', '٣٨٫٥٠') : html)
      await sample.goto('https://fixture.invalid' + path)
      const list = await sample.evaluate(readPage)
      assert.equal(list.length, 1, path)
      assert.deepEqual(
        [list[0].name, list[0].sourceId, list[0].price, list[0].currency],
        [String.fromCharCode(65 + i), id, '38.50', currency],
        path,
      )
    }
  }
  await sample.close()
  console.log(
    'PASS V2 marketplace selectors and identifiers across 20 offline page fixtures (10 templates x 2 numeral systems)',
  )
  await register(p, 'merch@local.test', true)
  await nav('team')
  await p.getByLabel('团队名称').fill('利雅得选品组')
  await btn('创建团队').click()
  await p.locator('.v2-lane').first().waitFor()
  await p.getByRole('button', { name: /团队成员/ }).click()
  await btn('生成邀请码').click()
  const code = await p.locator('.v2-code bdi').textContent()
  await btn('关闭', popup()).click()
  const friend = await ctx.newPage()
  await friend.goto(app.base)
  await register(friend, 'review@local.test')
  await nav('team', friend)
  await friend.getByLabel('团队邀请码').fill(code)
  await btn('加入团队', friend).click()
  await friend.locator('.v2-board').waitFor()
  await p.bringToFront()
  await btn('获取更新').click()
  await p.getByRole('button', { name: /团队成员.*2/ }).waitFor()
  for (const [i, sku] of ['101', '102', '106', '107'].entries()) {
    await btn('分享商品').click()
    const option = await popup()
      .locator('select option')
      .filter({ hasText: 'SAMPLE-' + sku })
      .getAttribute('value')
    await popup().locator('select').selectOption(option)
    await btn('确认分享到团队').click()
    await p.locator('.v2-card').nth(i).waitFor()
  }
  await friend.bringToFront()
  await btn('获取更新', friend).click()
  await friend.locator('.v2-card').filter({ hasText: 'SAMPLE-101' }).click()
  await friend.locator('dialog select').first().selectOption('checking')
  await friend.locator('dialog select').last().selectOption({ label: 'review@local.test' })
  await friend.locator('dialog textarea').fill('核对耳罩材质和外包装尺寸')
  await btn('保存', friend.locator('dialog')).click()
  await friend.locator('.checking .v2-card').waitFor()
  await friend.close()
  await p.bringToFront()
  await btn('获取更新').click()
  await p.getByText('核对耳罩材质和外包装尺寸').waitFor()
  await p.locator('.v2-card').filter({ hasText: 'SAMPLE-102' }).click()
  await popup().locator('select').first().selectOption('approved')
  await popup().locator('select').last().selectOption({ label: 'merch@local.test' })
  await popup().locator('textarea').fill('已完成成本试算，安排首批样品')
  await btn('保存', popup()).click()
  await p.locator('.approved .v2-card').waitFor()
  await shot('team-board')
  for (const dir of ['rtl', 'ltr']) {
    if (dir === 'rtl') {
      await p.locator('[data-test=language]:visible').first().click()
      await p.locator('html[dir=rtl]').waitFor()
      await shot('board-ar')
    }
    for (const width of [1440, 1120, 768, 390]) {
      await p.setViewportSize({ width, height: 940 })
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2))
    }
    await p.setViewportSize({ width: 1440, height: 960 })
    if (dir === 'rtl') {
      await p.locator('[data-test=language]:visible').first().click()
      await p.locator('html[dir=ltr]').waitFor()
    }
  }
  console.log(
    'PASS V2 owner + independent web member, single invite, four shared products, assignments and RTL board',
  )
  await nav('stores')
  for (const [code, name] of [
    ['RUH-01', '利雅得旗舰店'],
    ['JED-02', '吉达生活馆'],
  ]) {
    await btn('添加店铺').click()
    await popup().locator('input').first().fill(name)
    await popup().locator('input').last().fill(code)
    if (code === 'JED-02') await popup().locator('select').first().selectOption('Noon')
    await btn('保存', popup()).click()
    await popup().waitFor({ state: 'hidden' })
    await p.locator('.v2-shop').filter({ hasText: name }).waitFor()
  }
  for (const [i, price] of ['129', '49', '65'].entries()) {
    await btn('新建刊登草稿').click()
    await popup()
      .locator('select')
      .first()
      .selectOption({ index: i % 2 })
    await popup().locator('select').last().selectOption({ index: i })
    await popup().locator('input').first().fill(price)
    await popup().locator('input').last().fill('120')
    await btn('保存草稿').click()
    await p.locator('.v2-list').nth(i).waitFor()
  }
  await btn('模拟提交').first().click()
  await btn('生成测试回执').click()
  await p.getByText(/^TEST-/).waitFor()
  const csv = p.waitForEvent('download')
  await btn('导出 CSV').click()
  const file = fs.readFileSync(await (await csv).path(), 'utf8')
  assert.ok(file.includes('RUH-01') && file.includes('JED-02') && file.includes('TEST-'))
  await shot('store-drafts')
  console.log('PASS V2 store setup, listing drafts, simulated receipt and CSV')
  await nav('studio')
  await btn('批量制图').click()
  await popup()
    .locator('input[type=file]')
    .setInputFiles(['assets/examples/bag.jpg', 'assets/examples/mug.jpg'])
  await btn('批量生成 (2)').click()
  const zip = popup().getByRole('button', { name: '下载成图 ZIP' })
  await zip.waitFor({ timeout: 30000 })
  const zipped = p.waitForEvent('download', { timeout: 60000 })
  await zip.click({ timeout: 55000 })
  const output = unzipSync(fs.readFileSync(await (await zipped).path()))
  assert.equal(Object.keys(output).length, 2)
  await shot('batch-zip')
  await btn('关闭', popup()).click()
  console.log('PASS V2 multi-image batch with two separate files in ZIP')
  const ext = await ctx.newPage()
  await ext.goto(base + '/popup.html')
  await ext.locator('.popup').waitFor()
  const product = await ctx.newPage()
  await product.goto(app.base + '/sample.html')
  await product.evaluate(() => {
    document.querySelector('script[type="application/ld+json"]').textContent = JSON.stringify({
      '@type': 'ProductGroup',
      name: '分级报价测试杯',
      hasVariant: ['绿', '白'].map((color, i) => ({
        '@type': 'Product',
        sku: 'TEST-TIER-' + i,
        color,
        image: ['https://example.invalid/test.png', 'https://example.invalid/test2.png'],
        offers: [
          { eligibleQuantity: { minValue: 10 }, price: 18, priceCurrency: 'CNY' },
          { eligibleQuantity: { minValue: 50 }, price: 13, priceCurrency: 'CNY' },
        ],
      })),
    })
  })
  await product.bringToFront()
  await btn('读取当前页', ext).evaluate((b) => b.click())
  await ext.getByText('图片 2 张 · 阶梯报价 2 档').waitFor()
  await btn('全部入库 (2)', ext).evaluate((b) => b.click())
  await ext.getByText('新增 2 条，已有 0 条').waitFor()
  await product.close()
  await ext.close()
  await p.bringToFront()
  await p.reload()
  await nav('library')
  await p.locator('input[type=search]').fill('TEST-TIER')
  await p.locator('.item').nth(1).waitFor()
  await p.locator('.product-name').first().click()
  await popup().getByText('50+ · 13 CNY').waitFor()
  await btn('核算成本', popup()).click()
  await p.locator('input[name=qty]').waitFor()
  assert.equal(await p.locator('input[name=price]').inputValue(), '18')
  await p.locator('input[name=qty]').fill('50')
  assert.equal(await p.locator('input[name=price]').inputValue(), '13')
  assert.equal(errors.length, 0, errors.join('\n'))
  console.log('PASS V2 MV3 ProductGroup, variants, tier quantities, gallery and saved detail')
})

import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import { harness, shots } from './harness.mjs'
import { messages } from '../src/i18n.mjs'
await harness(async ({ ctx, base, page: p, app, shot, errors, worker }) => {
  const btn = (name, root = p) => root.getByRole('button', { name, exact: true })
  const nav = (key) => p.locator('[data-page=' + key + ']').click()
  const count = async (selector, n, timeout) => {
    await p.waitForFunction(
      ([sel, want]) => document.querySelectorAll(sel).length === want,
      [selector, n],
      { timeout },
    )
  }
  const fill = async (vals) => {
    for (const [k, v] of Object.entries(vals)) await p.locator('input[name=' + k + ']').fill(String(v))
  }
  const switchLang = async (direction) => {
    await p.locator('[data-test=language]:visible').first().click()
    await p.locator('html[dir=' + direction + ']').waitFor()
  }
  const close = async () => p.keyboard.press('Escape')
  const done = (name) => console.log('PASS', name)
  const sign = async () => {
    await p.locator('input[type=email]').fill('buyer@local.test')
    await p.locator('input[type=password]').fill('Marsa.Qa-only-2026')
    await p.locator('button[type=submit]').click()
  }
  await shot('login')
  await btn('注册账号').click()
  await sign()
  await p.getByText('请保存恢复码').waitFor()
  await p.locator('[type=checkbox]').check()
  await btn('已保存，进入工作台').click()
  await count('.item', 8)
  await shot('catalog')
  assert.equal(
    (await worker.evaluate(() => chrome.runtime.getManifest().permissions)).includes('cookies'),
    false,
  )
  done('MV3 registration, recovery, optional examples')
  await btn('订阅设置').click()
  await p.locator('dialog label').filter({ hasText: '数码电子' }).locator('input').uncheck()
  await btn('保存').click()
  await count('.item', 7)
  await btn('订阅设置').click()
  await p.locator('dialog label').filter({ hasText: '数码电子' }).locator('input').check()
  await btn('保存').click()
  await count('.item', 8)
  await btn('家居生活').click()
  await count('.item', 2)
  await p.locator('.categories button').first().click()
  await btn('收藏到商品库').first().click()
  await nav('library')
  await btn('已收藏').click()
  await count('.item', 1)
  await nav('supply')
  await count('.item', 5)
  await btn('白牌规则').click()
  await p.locator('dialog label').filter({ hasText: '无品牌且支持贴牌' }).click()
  await btn('保存').click()
  await count('.item', 3)
  await btn('待复核').click()
  await p.locator('.product-name').first().click()
  await btn('白牌', p.locator('dialog')).click()
  await p.locator('dialog').getByText('人工已复核').waitFor()
  await close()
  await nav('hot')
  await p.locator('.item').first().getByText('核算成本').click()
  assert.equal(await p.locator('input[name=price]').inputValue(), '36')
  done('F5/F6 category subscription, filtering, review, favorites and product handoff')
  await btn('保存方案').click()
  await p.locator('.field.bad').first().waitFor()
  await fill({
    name: '桌面配件 · 首批试算',
    price: 30,
    qty: 10,
    length: 30,
    width: 20,
    height: 15,
    weight: 0.75,
    perKg: 12,
    base: 5,
    rate: 0.5,
    other: 10,
    duty: 3,
    commission: 10,
    sale: 35,
  })
  await p.locator('select[name=lengthUnit]').selectOption('mm')
  assert.equal(await p.locator('[name=length]').inputValue(), '300')
  await p.locator('select[name=lengthUnit]').selectOption('cm')
  assert.match(await p.locator('.total-block').innerText(), /252/)
  await btn('保存方案').click()
  await p.getByText('历史方案 (1)').waitFor()
  await p.locator('.toast .icon').click()
  await p.evaluate(() => window.scrollTo(0, 0))
  await shot('calculator')
  await btn('新建方案').click()
  await btn('历史方案 (1)').click()
  await p.getByText('桌面配件 · 首批试算').click()
  await switchLang('rtl')
  assert.match(await p.locator('.total-block').innerText(), /٢٥٢/)
  await switchLang('ltr')
  assert.equal(await p.locator('[name=qty]').inputValue(), '10')
  done('F2 / F7 validation, units, cost, saved plan, RTL parity')
  await nav('shipping')
  await p.locator('thead input').check()
  await btn('同步所选 (3)').click()
  await count('tbody .tag.ok', 2)
  await count('tbody .tag.err', 1)
  await shot('shipping-mixed')
  await btn('编辑').first().click()
  await p.locator('input[name=tracking]').fill('YTO88861999921')
  await btn('保存').click()
  await btn('同步').first().click()
  await count('tbody .tag.ok', 3)
  await btn('同步日志').first().click()
  await p.locator('dialog').getByText('同步完成').waitFor()
  await close()
  const download = p.waitForEvent('download')
  await btn('导出 CSV').click()
  const file = await download
  assert.match(fs.readFileSync(await file.path(), 'utf8'), /YTO88861999921/)
  done('F1 mixed batch, edit, retry, receipts, logs, download')
  await nav('studio')
  const pick = async (i) => {
    await btn('选择样例图').click()
    await p.locator('.samples button').nth(i).click()
  }
  const submit = async (n) => {
    await btn('生成图片').click()
    // First CPU inference also loads the local segmentation model.
    await count('.job .tag.ok', n, 45000)
  }
  await pick(0)
  await submit(1)
  await btn('场景图').click()
  await submit(2)
  await btn('卖点图').click()
  await p.locator('textarea').fill('磨砂随行水杯')
  await btn('生成图片').click()
  await p.locator('.notice.warn').waitFor()
  await p.locator('.check input').check()
  await submit(3)
  await btn('规格拼接').click()
  await pick(2)
  await p.locator('.file-row input').first().fill('雾绿 · 水杯')
  await p.locator('.file-row input').nth(1).fill('白釉 · 马克杯')
  await submit(4)
  await p.locator('.thumb img').first().waitFor()
  if (await p.locator('.toast').isVisible()) await p.locator('.toast .icon').click()
  await shot('studio')
  await btn('预览').first().click()
  await p.locator('.preview img').waitFor()
  const image = p.waitForEvent('download')
  await btn('下载原尺寸', p.locator('dialog')).click()
  assert.ok((await image).suggestedFilename().endsWith('.png'))
  await close()
  await btn('复用图片与设置').last().click()
  await p.locator('.file-row').first().waitFor()
  await btn('修整抠图').first().click()
  await p.locator('dialog .primary:enabled').waitFor()
  await shot('retouch')
  const canvas = p.locator('canvas')
  const box = await canvas.boundingBox()
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await p.mouse.down()
  await p.mouse.move(box.x + box.width / 2 + 5, box.y + box.height / 2 + 5, { steps: 4 })
  await p.mouse.up()
  const alpha = () =>
    canvas.evaluate(
      (c) =>
        c.getContext('2d', { willReadFrequently: true }).getImageData(c.width / 2, c.height / 2, 1, 1)
          .data[3],
    )
  assert.equal(await alpha(), 0)
  await btn('撤销').click()
  assert.ok((await alpha()) > 200)
  await btn('应用到原图副本').click()
  await submit(5)
  done('F4 all layouts, copy confirmation, image history, preview and download')
  await nav('hot')
  await switchLang('rtl')
  const mainPages = [
    'hot',
    'supply',
    'library',
    'cost',
    'shipping',
    'studio',
    'team',
    'stores',
    'logs',
    'settings',
  ]
  const audit = []
  for (const lang of ['ar', 'zh']) {
    if (lang === 'zh') await switchLang('ltr')
    for (const name of mainPages) {
      await nav(name)
      await p.locator('.page-head').waitFor()
      for (const width of [1440, 1120, 768, 390]) {
        await p.setViewportSize({ width, height: 940 })
        const check = await p.evaluate(() => ({
          overflow: document.documentElement.scrollWidth - innerWidth,
          dir: document.documentElement.dir,
          clipped: [...document.querySelectorAll('button, h1, h2,.field>span')]
            .filter((n) => n.scrollWidth > n.clientWidth + 3 && !n.matches('.product-name,.profile button'))
            .map((n) => n.innerText.slice(0, 60)),
          crushed: [...document.querySelectorAll('td button')]
            .filter((n) => n.clientHeight > 68)
            .map((n) => n.innerText),
          rtl: document.querySelector('.sidebar').getBoundingClientRect().left,
          heading: document.querySelector('h1').innerText,
        }))
        audit.push({ lang, name, width, ...check })
        if (width === 1440) await shot(name + '-' + lang)
        if (width === 390 && ['shipping', 'studio', 'hot'].includes(name))
          await shot(name + '-' + lang + '-narrow')
      }
      await p.setViewportSize({ width: 1440, height: 960 })
    }
  }
  fs.writeFileSync(path.join(shots, 'layout.json'), JSON.stringify(audit, null, 2))
  for (const r of audit) {
    assert.equal(r.dir, r.lang === 'ar' ? 'rtl' : 'ltr')
    assert.ok(r.overflow <= 2, JSON.stringify(r))
    assert.equal(r.heading, messages[r.name][r.lang === 'ar' ? 1 : 0])
    assert.equal(r.crushed.length, 0, JSON.stringify(r))
    assert.deepEqual(r.clipped, [], JSON.stringify(r))
  }
  done('F7 all 10 pages in both languages at 4 viewport widths')
  const popup = await ctx.newPage()
  await popup.goto(base + '/popup.html')
  await popup.locator('.popup').waitFor()
  await popup.locator('.popup').screenshot({ path: path.join(shots, 'popup.png') })
  await btn('单位换算', popup).click()
  assert.match(await popup.locator('body').innerText(), /1,000/)
  await btn('利润速算', popup).click()
  await popup.locator('.grid input').nth(0).fill('100')
  await popup.locator('.grid input').nth(1).fill('45')
  assert.match(await popup.locator('.strong').innerText(), /55/)
  await btn('采集商品', popup).click()
  const product = await ctx.newPage()
  await product.goto(app.base + '/sample.html')
  await product.bringToFront()
  await btn('读取当前页', popup).evaluate((button) => button.click())
  await popup.getByText('QA-BOTTLE-002').waitFor()
  assert.equal(await popup.locator('.grid input').first().inputValue(), '13.5')
  await btn('加入商品库', popup).evaluate((button) => button.click())
  await popup.getByText('商品已入库').waitFor()
  await popup.locator('.popup').screenshot({ path: path.join(shots, 'popup-captured.png') })
  await btn('加入商品库', popup).evaluate((button) => button.click())
  await popup.getByText('新增 0 条，已有 1 条').waitFor()
  await product.evaluate(() => {
    const script = document.querySelector('script[type="application/ld+json"]')
    const original = JSON.parse(script.textContent)
    script.textContent = JSON.stringify({
      '@graph': [original, { ...original, name: '样例水杯 B', sku: 'QA-BOTTLE-003' }],
    })
  })
  await btn('读取当前页', popup).evaluate((button) => button.click())
  await btn('全部入库 (2)', popup).evaluate((button) => button.click())
  await popup.getByText('新增 1 条，已有 1 条').waitFor()
  await btn('手动添加', popup).evaluate((button) => button.click())
  for (const [label, value] of [
    ['来源', '1688'],
    ['商品编号', 'TEST-SKU-01'],
    ['商品名称', '收纳篮'],
  ])
    await popup.getByLabel(label, { exact: true }).fill(value)
  await btn('加入商品库', popup).click()
  await popup.getByText('商品已入库').waitFor()
  await popup.close()
  await product.close()
  await p.bringToFront()
  await p.reload()
  await nav('library')
  await count('.item', 11)
  await p.locator('input[type=search]').fill('QA-BOTTLE')
  await count('.item', 2)
  done('MV3 popup, unit/profit tools, active tab single, duplicate, multi-product, manual capture')
  await btn('退出登录').click()
  await p.locator('input[type=email]').waitFor()
  await sign()
  await count('.item', 11)
  await switchLang('rtl')
  await p.reload()
  await p.locator('html[dir=rtl] .sidebar').waitFor()
  assert.equal(errors.length, 0, errors.join('\n'))
  done('relogin, language preference, no page exceptions')
})

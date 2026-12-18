import { harness } from './harness.mjs'
import { columns, offerCols } from '../src/noon.mjs'
import { readNoonPage } from '../src/noon-page.mjs'
import { delimited } from '../src/noon-files.mjs'
import { zipSync, unzipSync, strFromU8, strToU8 } from 'fflate'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
function workbook() {
  const row = columns.nis
    .map(
      (v, i) => '<c r="' + String.fromCharCode(65 + i) + '2" t="inlineStr"><is><t>' + v + '</t></is></c>',
    )
    .join('')
  const files = {
    '[Content_Types].xml':
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    '_rels/.rels':
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml':
      '<workbook xmlns="' +
      ns +
      '" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet sheetId="1" name="Instructions" r:id="r1"/><sheet sheetId="2" name="NIS" r:id="r2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      [1, 2]
        .map(
          (n) =>
            '<Relationship Id="r' +
            n +
            '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' +
            n +
            '.xml"/>',
        )
        .join('') +
      '</Relationships>',
    'xl/worksheets/sheet1.xml':
      '<worksheet xmlns="' +
      ns +
      '"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Keep this note</t></is></c></row></sheetData></worksheet>',
    'xl/worksheets/sheet2.xml':
      '<worksheet xmlns="' +
      ns +
      '"><dimension ref="A1:U3"/><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Sample</t></is></c></row><row r="2">' +
      row +
      '</row><row r="3"><c r="A3"/></row></sheetData></worksheet>',
  }
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))))
}
await harness(async ({ page: p, ctx, shot, errors }) => {
  p.setDefaultTimeout(14000)
  const button = (name, root = p) => root.getByRole('button', { name, exact: true })
  const click = (name, root) => button(name, root).click()
  const nav = (key) => p.locator('[data-page=' + key + ']').click()
  const field = (k) => p.locator('[name="' + k + '"]')
  const upload = (name, buffer) =>
    p
      .locator('.noon input[type=file]')
      .setInputFiles({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(buffer) })
  const waitFor = (s) => p.getByText(s, { exact: true }).first().waitFor()
  const downloaded = async (name) => {
    const [file] = await Promise.all([p.waitForEvent('download'), click(name)])
    return fs.readFileSync(await file.path())
  }
  const widthCheck = async () => {
    for (const w of [380, 768, 1440]) {
      await p.setViewportSize({ width: w, height: 960 })
      assert.equal(
        await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
        false,
        'overflow ' + w,
      )
    }
  }
  await click('注册账号')
  await p.locator('input[type=email]').fill('noon-qa@marsa.test')
  await p.locator('input[type=password]').fill('Synthetic-browser-test-21')
  await p.locator('button[type=submit]').click()
  await p.locator('input[type=checkbox]').check()
  await click('已保存，进入工作台')
  await nav('stores')
  for (const c of ['AED', 'SAR']) {
    await click('添加店铺')
    const form = p.locator('dialog')
    await form.locator('input').first().fill('演示店铺')
    await form
      .locator('input')
      .last()
      .fill('DEMO-' + c)
    await form.locator('select').first().selectOption('Noon')
    await form.locator('select').last().selectOption(c)
    await click('保存', form)
    await form.waitFor({ state: 'hidden' })
  }
  await nav('noon')
  await field('project').fill('DEMO')
  await field('store').fill('SA-TEST')
  await field('partner').fill('00123')
  await field('warehouse').fill('TEST-W')
  await p.locator('.noon input[type=checkbox]').check()
  await click('确认绑定')
  await field('entity').selectOption('done')
  await field('catalog').selectOption('denied')
  await click('保存核对进度')
  await waitFor('开店核对清单 · 1 / 3')
  await click('准备商品')
  const mug = await p
    .getByLabel('选择货源商品', { exact: true })
    .locator('option')
    .filter({ hasText: '马克杯' })
    .getAttribute('value')
  await p.getByLabel('选择货源商品', { exact: true }).selectOption(mug)
  await field('mode').selectOption('new')
  await field('partner_sku').fill('0007')
  await field('brandState').selectOption('none')
  await p.getByLabel('品名词 · EN', { exact: true }).fill('Mug')
  await p.getByLabel('品名词 · AR', { exact: true }).fill('كوب')
  await click('建议类目和英阿文案')
  await field('family').fill('home_kitchen')
  await field('product_type').fill('drinkware')
  await field('product_subtype').fill('mug')
  assert.ok(await field('product_title_ar').inputValue())
  await field('barcode').fill('00000071')
  await click('添加图片链接')
  await p.getByLabel('JPEG 1', { exact: true }).fill('https://example.org/front.jpeg')
  await field('rights').check()
  await field('price').fill('59')
  await field('stock_gross').fill('15')
  await field('cost').fill('26')
  await field('commission').fill('10')
  await field('reviewed').check()
  await widthCheck()
  await p.evaluate(() => window.scrollTo(0, 0))
  await shot('noon-editor')
  await click('保存', p.locator('.noon'))
  await waitFor('编辑')
  console.log('PASS SA / AE storefront setup, English and Arabic draft, GTIN, image and profit')
  await click('批量出表')
  await upload('nis.xlsx', workbook())
  await waitFor('选取 · 可生成 1')
  await click('选取 · 可生成 1')
  await p.locator('.noon input[type=checkbox]').last().check()
  await widthCheck()
  await p.evaluate(() => window.scrollTo(0, 0))
  await shot('noon-nis')
  const book = unzipSync(await downloaded('生成并下载副本'))
  assert.match(strFromU8(book['xl/worksheets/sheet1.xml']), /Keep this note/)
  const sheet = strFromU8(book['xl/worksheets/sheet2.xml'])
  for (const text of ['00000071', '0007', 'كوب', 'https://example.org/front.jpeg'])
    assert.ok(sheet.includes(text), text)
  await upload(
    'receipt.csv',
    'country_code,id_partner,partner_sku,status,reason\nSA,00123,0007,failed,Check image',
  )
  await p.locator('.noon input[type=checkbox]').last().check()
  await click('回导处理结果')
  await waitFor('Check image')
  await click('只重做失败行 · 1')
  await waitFor('逐行预览 · 1 / 1')
  console.log(
    'PASS XLSX template roundtrip preserves instructions, Unicode, leading zeroes, batch + failed-only retry',
  )
  await click('在售诊断')
  await upload(
    'offers.csv',
    delimited([
      offerCols,
      [
        'SA',
        '00123',
        '0007',
        'TEST-NSKU',
        'noon',
        'O1',
        'SAR',
        '51',
        'true',
        'false',
        '3',
        'Review needed',
        'Pending',
      ],
    ]),
  )
  await p.locator('.noon input[type=checkbox]').last().check()
  await click('读取报价文件')
  await waitFor('Review needed')
  await waitFor('已启用')
  await p.getByLabel('诊断筛选').selectOption('nLive')
  assert.equal(await p.getByText('Review needed', { exact: true }).count(), 0)
  await p.getByLabel('诊断筛选').selectOption('nOffline')
  await waitFor('Review needed')
  for (const [k, type, pattern] of [
    ['price', 'csv', /"59"/],
    ['stock', 'tsv', /"TEST-W"\t"15"/],
  ]) {
    await click('批量出表')
    await p.locator('.noon select').last().selectOption(k)
    await upload(k + '.' + type, delimited([columns[k]], type === 'csv' ? ',' : '\t'))
    await click('选取 · 可生成 1')
    await p.locator('.noon input[type=checkbox]').last().check()
    const output = await downloaded('生成并下载副本')
    assert.match(output.toString(), pattern)
  }
  await click('商品与报价')
  await waitFor('报价异常')
  await waitFor('开店核对清单 · 1 / 3')
  await waitFor('待回读行数 · 2 / 待修正行数 · 1')
  await shot('noon-home')
  await p.locator('[data-test=language]:visible').first().click()
  await p.locator('html[dir=rtl]').waitFor()
  await widthCheck()
  await shot('noon-ar')
  await p.locator('.n-banner select').selectOption({ index: 1 })
  await field('project').waitFor()
  assert.ok(!(await p.locator('.noon').innerText()).includes('0007'))
  console.log('PASS CSV prices, TSV FBP quantity, offer diagnostics, RTL, 3 widths and scope change')
  const mock = await ctx.newPage()
  await mock.route('**/*', (r) =>
    r.fulfill({
      contentType: 'text/html;charset=utf-8',
      body: '<table><thead><tr><th>Live Status</th><th>价格</th><th>卖家状态</th><th>产品详情</th></tr></thead><tbody><tr><td>Not Live</td><td>9</td><td>Active</td><td>Example</td></tr></tbody></table>',
    }),
  )
  await mock.goto('https://noon-catalog.noon.partners/en/catalog')
  const peek = await mock.evaluate(readNoonPage)
  assert.equal(peek.count, 1)
  assert.equal(peek.needsAttention, 1)
  assert.ok(!JSON.stringify(peek).includes('Example'))
  await mock.close()
  console.log('PASS isolated seller-page fixture, reordered bilingual headers, no private row data')
  assert.deepEqual(errors, [])
})

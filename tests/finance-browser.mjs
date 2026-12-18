import { zipSync, strToU8 } from 'fflate'
function xlsx(formula) {
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const rows = [
    ['report_date', 'visits', 'store_orders', 'units', 'gmv', 'currency_code'],
    ['46082', '240', '6', '7', '435.11', 'SAR'],
  ]
  const grid = rows
    .map(
      (row, index) =>
        '<row r="' +
        (index + 1) +
        '">' +
        row
          .map(
            (v, i) =>
              '<c r="' +
              String.fromCharCode(65 + i) +
              (index + 1) +
              '" t="inlineStr">' +
              (formula && i === 1 && index === 1 ? '<f>120+120</f>' : '') +
              '<is><t>' +
              v +
              '</t></is></c>',
          )
          .join('') +
        '</row>',
    )
    .join('')
  return Buffer.from(
    zipSync({
      'xl/workbook.xml': strToU8(
        '<workbook xmlns="' +
          ns +
          '" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Traffic" r:id="r1"/></sheets></workbook>',
      ),
      'xl/_rels/workbook.xml.rels': strToU8(
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>',
      ),
      'xl/worksheets/sheet1.xml': strToU8(
        '<worksheet xmlns="' + ns + '"><sheetData>' + grid + '</sheetData></worksheet>',
      ),
    }),
  )
}
import { harness } from './harness.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { delimited } from '../src/noon-files.mjs'
await harness(async ({ page: p, shot, errors }) => {
  p.setDefaultTimeout(18000)
  const click = (name, root = p) => root.getByRole('button', { name, exact: true }).click()
  const field = (k) => p.locator('[name="' + k + '"]')
  const nav = (k) => p.locator('[data-page=' + k + ']').click()
  const label = (name) => p.getByLabel(name, { exact: true })
  const seen = (txt) => p.getByText(txt, { exact: true }).first().waitFor()
  const layout = async () => {
    for (const width of [390, 768, 1440]) {
      await p.setViewportSize({ width, height: 960 })
      assert.ok(
        await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        'overflow at ' + width,
      )
    }
    await p.evaluate(() => window.scrollTo(0, 0))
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

  await seen('准备商品')

  await nav('finance')
  const tab = (k) => p.locator('[data-fin-tab=' + k + ']').click()
  const metric = (k) => p.locator('[data-finance=' + k + ']').first()
  const val = async (k) => (await metric(k).innerText()).replace(/[^0-9.-]/g, '')
  await seen('从账单明细开始')
  await label('账本').selectOption('demo')
  await click('载入六个月练习数据')
  await metric('profit').waitFor()
  assert.ok(+(await val('profit')) > 0)
  await layout()
  await shot('fin-dashboard')
  await click('上月')
  await p.locator('.m-trend svg g').first().waitFor()
  assert.equal(await p.locator('.m-trend svg g').count(), 1)
  await click('全部期间')
  await tab('recon')
  await layout()
  await shot('fin-recon')
  await tab('profits')
  await layout()
  await shot('fin-profit')
  await tab('fees')
  await label('分类').selectOption('storage')
  await layout()
  await shot('fin-fees')
  await tab('adTab')
  assert.equal(await val('spend'), '342.00')
  await label('广告活动').selectOption('C-1')
  await layout()
  await shot('fin-ads')
  await p.locator('[data-test=language]:visible').first().click()
  await p.locator('html[dir=rtl]').waitFor()
  await layout()
  await shot('fin-ar')
  await p.locator('[data-test=language]:visible').first().click()
  await label('账本').selectOption('live')
  await seen('从账单明细开始')
  console.log('PASS finance demo separation, periods, fees, campaigns, Arabic RTL and 390/768/1440 layout')
  await tab('files')
  const upload = async (kind, header, row) => {
    await label('类型').first().selectOption(kind)
    await p.locator('.finance input[type=file]').setInputFiles({
      name: kind + '.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(delimited([header.split(' '), row.split(' ')])),
    })
    await click('预检报表')
    await metric('errors').waitFor()
  }
  const post = async (...args) => {
    await upload(...args)
    assert.equal(await val('errors'), '0')
    await p.locator('.finance input[type=checkbox]').check()
    await click('确认导入')
    await seen('已导入 · 1')
  }
  const sale = [
    'detail',
    'id_partner currency_code statement_nr statement_date item_nr partner_sku order_nr net_proceeds referral_fee fulfillment_fee total_payment',
    '00123 SAR S1 2026-03-01 I1 SKU-01 O1 100 -10 -5 85',
  ]
  await upload(...sale.slice(0, 2), sale[2].replace('SAR', 'AED'))
  assert.equal(await val('errors'), '1')
  assert.equal(await p.getByRole('button', { name: '确认导入' }).count(), 0)
  await post(...sale)
  await upload(...sale)
  assert.equal(await val('dup'), '1')
  await post(
    'statement',
    'statement_nr statement_date opening_balance statement_amount statement_vat payout closing_balance currency_code',
    'S1 2026-03-01 0 85 -2 83 0 SAR',
  )
  await post(
    'bank',
    'statement_nr bank_reference received_date net_received bank_fee currency_code',
    'S1 B1 2026-03-02 82 1 SAR',
  )
  await post(
    'cost',
    'cost_ref cost_date kind item_nr partner_sku unit_cost fx_rate source currency_code',
    'P1 2026-02-27 purchase I1 SKU-01 60 0.5 QA CNY',
  )
  await post(
    'ads',
    'report_date campaign_id billing spend attributed_sales impressions clicks ad_orders currency_code',
    '2026-03-01 AD1 external 3 60 100 10 1 SAR',
  )
  await tab('profits')
  assert.equal(await val('profit'), '49.00')
  const down = p.waitForEvent('download')
  await p.locator('.finance').getByRole('button', { name: '下载 CSV' }).first().click()
  const file = await down
  assert.match(fs.readFileSync(await file.path(), 'utf8'), /"SKU-01","1","100.00","85.00","30.00"/)
  await tab('files')
  await p.locator('.finance').getByRole('button', { name: '作废批次' }).first().click()
  await label('备注或修正依据').fill('测试作废')
  await click('作废批次', p.locator('dialog'))
  await seen('已作废')
  await tab('profits')
  assert.equal(await val('profit'), '52.00')
  await tab('files')
  await label('类型').first().selectOption('traffic')
  const excel = async (formula) =>
    p.locator('.finance input[type=file]').setInputFiles({
      name: 'stats.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: xlsx(formula),
    })
  await excel(true)
  await p.locator('.finance [role=alert]').waitFor()
  await excel(false)
  await click('预检报表')
  await metric('errors').waitFor()
  assert.equal(await val('errors'), '0')
  await p.locator('.finance input[type=checkbox]').check()
  await click('确认导入')
  await seen('已导入 · 1')
  await tab('dashboard')
  assert.equal(await val('visits'), '240')
  assert.equal(await val('conversion'), '2.5')
  console.log('PASS finance XLSX formula blocked and daily traffic conversion validated')
  await tab('jobs')
  await seen('未配置报表权限，可使用文件导入。')
  assert.deepEqual(errors, [])
  console.log(
    'PASS finance scope rejection, previews, duplicate, CSV export, actual profit 49.00 SAR and reversal to 52.00',
  )
})

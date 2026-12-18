import { harness } from './harness.mjs'
import { csvColumns } from '../src/fulfillment.mjs'
import { delimited } from '../src/noon-files.mjs'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
const accounts = []
const calls = []
const fake = async (url, init) => {
  const path = new URL(url).pathname
  const body = JSON.parse(init.body || '{}')
  calls.push({ path, body })
  const ok = (obj) => new Response(JSON.stringify(obj))
  if (path.endsWith('/login')) return new Response('{}', { headers: { 'Set-Cookie': 'nop=demo; Path=/' } })
  if (path.endsWith('/warehouses/list'))
    return ok({
      warehouses: [
        {
          warehouse_code: 'TEST-W',
          is_active: true,
          fulfillment_system_code: 'fbpi',
          display_name: 'Warehouse',
        },
      ],
    })
  if (path.endsWith('/stock-list'))
    return ok({ items: body.items.map((x) => ({ ...x, qty: 7, status: { status_code: 'OK' } })) })
  if (path.endsWith('/stock-update'))
    return ok({ items: body.items.map((x) => ({ ...x, status: { status_code: 'OK' } })) })
  throw Error('Unsupported fixture')
}
import fs from 'node:fs'
await harness(
  async ({ page: p, shot, errors, app }) => {
    p.setDefaultTimeout(18000)
    const click = (name, root = p) => root.getByRole('button', { name, exact: true }).click()
    const field = (k) => p.locator('[name="' + k + '"]')
    const nav = (k) => p.locator('[data-page=' + k + ']').click()
    const label = (name) => p.getByLabel(name, { exact: true })
    const seen = (txt) => p.getByText(txt, { exact: true }).first().waitFor()
    const review = async () => {
      const modal = p.locator('dialog')
      await modal.locator('input[type=checkbox]').last().check()
      await click('确认执行', modal)
      await modal.waitFor({ state: 'hidden' })
      assert.equal(await p.locator('.fulfillment [role=alert]').count(), 0)
    }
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
    await nav('fulfillment')
    await seen('下载订单表头')
    const row = [
      'SA',
      '00123',
      'SA-TEST',
      'TEST-W',
      'DS01',
      'M01',
      '2026-01-01T00:00:00Z',
      'IT1',
      '001',
      'ready',
      '',
      '',
      '',
      '',
    ]
    await p.locator('.fulfillment input[type=file]').setInputFiles({
      name: 'orders.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(delimited([csvColumns, row])),
    })
    await review()
    await seen('DS01')
    const [output] = await Promise.all([p.waitForEvent('download'), click('导出当前列表')])
    assert.match(fs.readFileSync(await output.path(), 'utf8'), /"001"/)
    await label('数据来源').selectOption('demo')
    await click('载入练习订单')
    await seen('TEST-1000')
    await layout()
    await shot('ops-orders')
    assert.equal(await p.getByText('DS01').count(), 0)
    await label('发货时限').selectOption('late')
    assert.equal(await p.locator('.fulfillment tbody tr').count(), 1)
    await label('发货时限').selectOption('all')
    console.log(
      'PASS DirectShip CSV import/export, isolated demo, five SLA buckets, filter and three viewport widths',
    )
    for (const [nr, items, carrier] of [
      ['P1', ['I00'], 'noon'],
      ['P2', ['I01', 'I02'], 'Other'],
    ]) {
      await click('TEST-1000')
      for (const id of items)
        await p.locator('.f-detail .check').filter({ hasText: id }).locator('input').check()
      await label('包裹编号').fill(nr)
      await label('承运商').fill(carrier)
      await label('运单号').fill('SAME-AWB')
      await click('创建发货包裹')
      await review()
    }
    await click('包裹与交接')
    for (const nr of ['P1', 'P2']) await label(nr).check()
    await label('交接清单号').fill('MAN-001')
    await click('登记交接清单 · 2')
    await review()
    await click('登记已交接')
    await review()
    await layout()
    await shot('ops-packages')
    console.log('PASS split three items into two carriers, same AWB, one manifest and handover')
    await click('库存同步')
    await label('目标数量 CUP-001').fill('0')
    await click('提交库存变更 · 1')
    await p.locator('dialog input[type=checkbox]').last().check()
    assert.ok(await p.locator('dialog').getByRole('button', { name: '确认执行' }).isDisabled())
    await p.locator('dialog input[type=checkbox]').first().check()
    await review()
    await layout()
    await shot('ops-stock')
    await click('退货与质检')
    await label('退货条码或运单号').fill('RETURN-001')
    await label('退回单号').fill('RT-1')
    await label('包裹编号').selectOption('P2')
    await p.locator('.fulfillment .check').filter({ hasText: 'I01' }).locator('input').check()
    await click('登记收到退货')
    await review()
    await click('RT-1')
    await label('备注或核实依据').fill('QA · 包装破损')
    await click('破损')
    await review()
    await click('RT-1')
    await p.getByRole('cell', { name: '破损', exact: true }).waitFor()
    await layout()
    await shot('ops-return')
    console.log(
      'PASS explicit zero confirmation, partial customer return, damage note, stock and return layouts',
    )
    await click('连接与日志')
    await seen('登记质检结果')
    await p.locator('[data-test=language]:visible').first().click()
    await p.locator('html[dir=rtl]').waitFor()
    await layout()
    await shot('ops-ar')
    await p.locator('[data-test=language]:visible').first().click()
    await p.locator('html[dir=ltr]').waitFor()
    const { owner, id } = app.store.first(
      "SELECT owner,id FROM records WHERE kind='shop' AND content like '%TEST-W%'",
    )
    const profile = app.store.get(owner, 'shop', id).noon
    accounts.push({
      ...profile,
      owner,
      shop: id,
      privateKey: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey,
      keyId: 'TEST',
      system: 'FBPI',
      writes: ['stock'],
      intervalMinutes: 15,
    })
    await click('刷新本地记录')
    await label('数据来源').selectOption('official')
    await click('库存同步')
    await p.locator('.fulfillment textarea').fill('SKU01')
    await click('读取仓库库存')
    await label('目标数量 SKU01').fill('10')
    await click('提交库存变更 · 1')
    await p.locator('dialog input[type=checkbox]').check()
    const submit = p.locator('dialog').getByRole('button', { name: '确认执行' })
    assert.ok(await submit.isDisabled())
    await p.locator('dialog').getByRole('textbox').fill('DEMO-SAR')
    await submit.click()
    await seen('已提交，需重新读取库存')
    const updates = calls.filter((x) => x.path.endsWith('/stock-update'))
    assert.equal(updates.length, 1)
    assert.deepEqual(updates[0].body.items, [{ partner_sku: 'SKU01', warehouse_code: 'TEST-W', qty: 10 }])
    console.log(
      'PASS official mode against in-memory transport, shop confirmation, fresh read, single stock write',
    )
    assert.deepEqual(errors, [])
    console.log('PASS operation log and Arabic RTL, no page exceptions')
  },
  { noonAccounts: accounts, noonFetch: fake },
)

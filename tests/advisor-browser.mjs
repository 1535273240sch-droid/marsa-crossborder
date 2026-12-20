import { harness } from './harness.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { delimited } from '../src/noon-files.mjs'
const mock = async (url, init) => {
  const { messages } = JSON.parse(init.body)
  const data = JSON.parse(messages[1].content)
  const values =
    data.task === 'promote'
      ? {
          audience: 'المسافرون',
          keywords: 'كوب سفر',
          headline: 'كوب للسفر',
          body: 'اسأل عن تفاصيل الكوب',
          followup: 'كيف يمكننا مساعدتك؟',
        }
      : data.task === 'copy'
        ? {
            product_title_en: 'Travel Cup',
            product_title_ar: 'كوب سفر',
            long_description_en: 'Travel cup for daily use',
            long_description_ar: 'كوب للاستخدام اليومي',
            feature_bullet_1_en: 'Cup',
            feature_bullet_1_ar: 'كوب',
          }
        : null
  return Response.json({
    choices: [
      {
        message: {
          content: values
            ? JSON.stringify(values)
            : data.task === 'follow'
              ? 'نشكرك على اهتمامك.'
              : '合成测试回复 · 请核对来源时间与目标利润。',
        },
      },
    ],
    usage: { total_tokens: 42 },
  })
}
const fixture = {
  ai: [
    {
      id: 'QA',
      model: 'QA · 模拟模型',
      local: true,
      url: 'http://127.0.0.1:1/v1/chat/completions',
      owners: [],
      maxCalls: 50,
      maxOutput: 300,
      timeout: 8000,
    },
  ],
  aiFetch: mock,
}
await harness(async ({ page: p, shot, errors, app, ctx }) => {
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
  await p.locator('input[type=email]').fill('ai-qa@marsa.test')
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

  await nav('advisor')
  const tab = (k) => p.locator('[data-advisor-tab=' + k + ']').click()
  const area = p.locator('.advisor')
  const fill = (label, v) => area.getByLabel(label, { exact: true }).fill(v)
  await seen('今天想解决什么经营问题？')
  await label('数据类型').selectOption('demo')
  await seen('练习区 · 成本、销量与竞品数据均为合成样例，禁止发布获客页。')
  await layout()
  await shot('ai-chat')
  await fill('管家对话', '推荐商品，找出 2 款采购成本低于 30 元的白牌商品')
  await click('发送问题')
  await seen('本次候选 · 2')
  assert.equal(await p.locator('.a-item').count(), 2)
  await tab('rank')
  await fill('推荐数量 1–50', '3')
  await click('一键选品并推送')
  await seen('已推送到本账号')
  await layout()
  await shot('ai-picks')
  await click('一键选品并推送')
  await seen('结果没有变化，未重复推送')
  await tab('alerts')
  await seen('选品日报 · 1')
  await layout()
  await click('全部标为已读')
  await seen('已保存')
  await tab('settings')
  await click('测试模型连接')
  await p
    .getByText(/已收到模型回复/)
    .first()
    .waitFor()
  console.log(
    'PASS MV3 assistant intent, ranking, inbox, dedupe, model test using synthetic provider and 3 widths',
  )
  await label('数据类型').selectOption('real')
  await seen('今天想解决什么经营问题？')
  await tab('meta')
  await p.locator('[data-fb=disabled]').waitFor()
  assert.equal(await area.getByRole('button', { name: '使用 Facebook 登录并授权' }).count(), 0)
  await tab('settings')
  await p.getByLabel('我确认有权使用这些数据，按来源与编号更新商品').check()
  const csv = delimited([
    [
      'source',
      'sourceId',
      'name',
      'category',
      'currency',
      'price',
      'score',
      'sourceTime',
      'country',
      'sales7',
      'prior7',
      'buyCNY',
      'sell',
      'fx',
      'shipping',
      'feePct',
      'extra',
      'competition',
    ],
    [
      'TEST',
      'C1',
      'Travel Cup',
      'home',
      'CNY',
      12,
      90,
      new Date().toISOString(),
      'SA',
      120,
      60,
      12,
      50,
      0.5,
      6,
      10,
      2,
      30,
    ],
  ])
  await p
    .locator('.advisor input[type=file]')
    .setInputFiles({ name: 'example.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await seen('新增 / 更新 · 1 / 0')
  await tab('rank')
  await click('预览选品')
  await seen('本次候选 · 1')
  await click('获客与文案', p.locator('.a-item'))
  await click('生成英阿刊登文案')
  await seen('带入 NOON 刊登草稿')
  await click('带入 NOON 刊登草稿')
  await field('product_title_en').waitFor()
  assert.equal(await field('product_title_en').inputValue(), 'Travel Cup')
  await nav('advisor')
  await tab('create')
  await click('生成获客方案')
  await p.waitForFunction(
    () => document.querySelector('input[aria-label="推广标题"]')?.value === 'كوب للسفر',
  )
  await fill(
    '联系与隐私说明（含商家、用途、保留时间和退出方式）',
    'TEST · Synthetic QA only. No real contacts.',
  )
  await fill('已花费 SAR', '12')
  await layout()
  await shot('ai-acquire')
  await p.getByLabel(/我已核对商品事实/).check()
  await click('创建获客页')
  await seen('推广活动 · 1')
  const link = await area.getByRole('link', { name: '打开' }).getAttribute('href')
  assert.ok(link.startsWith(app.base + '/interest/'))
  const publicPage = await ctx.newPage()
  await publicPage.setViewportSize({ width: 390, height: 844 })
  await publicPage.goto(link)
  await publicPage.locator('[name=name]').fill('Test')
  await publicPage.locator('[name=contact]').fill('lead@example.test')
  await publicPage.locator('[name=agree]').check()
  await publicPage.locator('button').click()
  await publicPage.getByText(/شكراً/).waitFor()
  await publicPage.close()
  await click('刷新', area)
  await seen('客户线索 · 1')
  await p.locator('.a-lead summary').click()
  await click('生成跟进话术')
  await seen('نشكرك على اهتمامك.')
  await p.locator('.a-lead select').selectOption('won')
  await fill('成交额', '88')
  await click('保存设置', p.locator('.a-lead'))
  await p.locator('.a-lead summary').filter({ hasText: '已成交' }).waitFor()
  assert.match(await area.locator('[data-ai=cac]').innerText(), /12\.00/)
  await layout()
  await click('暂停页面')
  await seen('恢复页面')
  assert.equal((await fetch(link)).status, 404)
  await p.locator('[data-test=language]:visible').first().click()
  await p.locator('html[dir=rtl]').waitFor()
  await layout()
  await tab('chat')
  await layout()
  await shot('ai-ar')
  assert.deepEqual(errors, [])
  console.log(
    'PASS MV3 market CSV to draft, NOON handoff, Arabic landing page, opt-in lead, follow-up, won revenue, pause, RTL',
  )
}, fixture)

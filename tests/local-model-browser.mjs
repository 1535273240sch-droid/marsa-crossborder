// Optional Windows acceptance, entirely local. Not part of CI. Requires 安装本地AI.cmd.
import { harness } from './harness.mjs'
import { providers } from '../server/ai-model.mjs'
import assert from 'node:assert/strict'
const ai = providers([], true)
assert.equal(ai[0]?.id, 'local', 'Install Qwen first')
await harness(
  async ({ page: p, shot, errors, app, ctx }) => {
    p.setDefaultTimeout(195000)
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
    await label('数据类型').selectOption('demo')
    await seen('练习区 · 成本、销量与竞品数据均为合成样例，禁止发布获客页。')
    assert.equal(await label('模型').inputValue(), 'local')
    const tab = (k) => p.locator('[data-advisor-tab=' + k + ']').click()
    const generate = async (name) => {
      const pending = p.waitForResponse(
        (r) => r.url().endsWith('/action') && r.request().method() === 'POST',
      )
      await click(name)
      await pending
      await p.locator('.advisor fieldset:not([disabled])').waitFor()
      const err = p.locator('.advisor [role=alert]')
      if (await err.count()) throw Error(await err.first().innerText())
    }
    console.log('Provider:', ai[0].model, 'on 127.0.0.1, temporary SQLite, no external provider')
    await label('管家对话').fill('沙特找出 2 款采购上限 30 元、利润率至少 35% 的白牌商品')
    await generate('发送问题')
    await seen('本次候选 · 2')
    const summary = await p.locator('.a-report .a-answer').first().innerText()
    assert.match(summary, /\p{Script=Han}/u)
    console.log('PASS local Qwen chat + filtered recommendations, answer length', summary.length)
    await layout()
    await shot('ai-local')
    await tab('create')
    await p
      .locator('.advisor select[aria-label="选择要推广的商品"]')
      .selectOption({ label: '圆润陶瓷马克杯 · 1688' })
    await generate('生成获客方案')
    const headline = await label('推广标题').inputValue()
    assert.match(headline, /\p{Script=Arabic}/u)
    console.log('PASS local Qwen Arabic promotion, title length', headline.length)
    await generate('生成英阿刊登文案')
    await seen('带入 NOON 刊登草稿')
    await click('带入 NOON 刊登草稿')
    const en = await field('product_title_en').inputValue(),
      ar = await field('product_title_ar').inputValue()
    assert.match(en, /[a-z]/i)
    assert.match(ar, /\p{Script=Arabic}/u)
    console.log(
      'PASS local Qwen bilingual listing fields handed to NOON editor, title lengths',
      en.length,
      ar.length,
    )
    assert.deepEqual(errors, [])
  },
  { ai },
)

import assert from 'node:assert/strict'
import fs from 'node:fs'
import { harness } from './harness.mjs'
await harness(
  async ({ page, ctx, base, app, errors, shot }) => {
    const button = (p, name) => p.getByRole('button', { name, exact: true })
    async function noLogin(p) {
      assert.equal(
        await p.locator('.auth,input[type="password"],input[autocomplete="username"]').count(),
        0,
      )
      assert.equal(await p.getByText(/退出登录|注册账号|登录泊岸/).count(), 0)
    }
    await noLogin(page)
    await page.locator('.profile button').click()
    await page.getByText('工作区与连接', { exact: true }).last().waitFor()
    await page.getByText(/插件和工作台共用此电脑的数据/).waitFor()
    await noLogin(page)
    const web = await ctx.newPage()
    await web.goto(app.base)
    await web.locator('.profile').waitFor()
    await noLogin(web)
    assert.equal(app.store.first('SELECT COUNT(*) AS n FROM users').n, 1)
    console.log('PASS local extension and browser opened on one empty workspace')
    const pop = await ctx.newPage()
    await pop.setViewportSize({ width: 400, height: 600 })
    await pop.goto(base + '/popup.html')
    await button(pop, '打开工作台').waitFor()
    await noLogin(pop)
    const layout = await pop.locator('.shortcuts .btn').evaluateAll((buttons) =>
      buttons.map((b) => {
        const range = document.createRange()
        range.selectNodeContents(b.lastChild)
        return [b.offsetHeight, range.getClientRects().length, b.scrollWidth <= b.clientWidth]
      }),
    )
    assert.equal(layout.length, 5)
    assert.ok(
      layout.every(([height, lines, fits]) => height === layout[0][0] && lines === 1 && fits),
      JSON.stringify(layout),
    )
    await shot('device-ready', pop)
    console.log('PASS passwordless popup at 400 px, five aligned single-line shortcuts')
    await pop.route(app.base + '/**', (r) => r.abort('connectionrefused'))
    await pop.goto(base + '/popup.html')
    await pop.getByText('插件独立模式').waitFor()
    await noLogin(pop)
    await button(pop, '利润速算').click()
    await pop.getByLabel('预计单件售价', { exact: true }).fill('100')
    await pop.getByLabel('单件采购成本', { exact: true }).fill('28')
    await pop.getByText('72%', { exact: true }).waitFor()
    await button(pop, '单位换算').click()
    await pop.locator('input').first().fill('125')
    await button(pop, '采集商品').click()
    await button(pop, '手动添加').click()
    for (const [label, value] of [
      ['来源', 'QA'],
      ['商品编号', '007'],
      ['商品名称', '离线测试杯'],
    ])
      await pop.getByLabel(label, { exact: true }).fill(value)
    await button(pop, '保存到插件').click()
    await pop.locator('[data-test=drafts]').waitFor()
    await pop.reload()
    await pop.locator('[data-test=drafts]').waitFor()
    await noLogin(pop)
    await shot('device-standalone', pop)
    const [download] = await Promise.all([pop.waitForEvent('download'), button(pop, '导出 CSV').click()])
    assert.match(fs.readFileSync(await download.path(), 'utf8'), /"QA","007","离线测试杯"/)
    assert.equal(app.store.first("SELECT COUNT(*) AS n FROM records WHERE kind='product'").n, 0)
    console.log('PASS disconnected popup calculator, manual capture, persistent draft and CSV')
    await pop.unroute(app.base + '/**')
    await button(pop, '重新连接').click()
    await button(pop, '导入商品库并更新同款').waitFor()
    await noLogin(pop)
    assert.equal(app.store.first("SELECT COUNT(*) AS n FROM records WHERE kind='product'").n, 0)
    await button(pop, '导入商品库并更新同款').click()
    await pop.locator('[data-test=drafts]').waitFor({ state: 'detached' })
    assert.equal(app.store.first("SELECT COUNT(*) AS n FROM records WHERE kind='product'").n, 1)
    await web.reload()
    await web.locator('[data-page=library]').click()
    await web.getByText('离线测试杯', { exact: true }).first().waitFor()
    await noLogin(web)
    await shot('device-library', web)
    app.store.run('UPDATE sessions SET expires=1')
    await pop.reload()
    await button(pop, '打开工作台').waitFor()
    await noLogin(pop)
    await pop.getByText('离线测试杯', { exact: true }).first().waitFor()
    assert.equal(app.store.first('SELECT COUNT(*) AS n FROM users').n, 1)
    assert.deepEqual(errors, [])
    console.log('PASS explicit import, cross-view persistence, expiry and automatic re-entry')
  },
  {},
  { device: true },
)

import { harness } from './harness.mjs'
import { fixture } from './noon-connect-fixture.mjs'
import { local } from './meta-fixture.mjs'
import assert from 'node:assert/strict'
const f = fixture()
const { oauth: meta, info } = f
await harness(async ({ ctx, page: p, app, errors, shot }) => {
  p.setDefaultTimeout(10000)
  const click = (name, root = p) => root.getByRole('button', { name, exact: true }).click()
  const visible = (name) => p.getByText(name, { exact: true }).first().waitFor()
  const dialog = () => p.locator('dialog[open]')

  let logins = 0
  const blocked = []
  // A browser redirect chain can bypass subsequent Playwright route handlers.
  // End each mock request with a document and begin a separate navigation.
  const navigate = (route, url) =>
    route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<script>location.replace(' + JSON.stringify(url) + ')</script>',
    })
  // Intercept the entire browser context, including new windows. Never call NOON.
  await ctx.route('**/*', async (route) => {
    const req = route.request(),
      u = new URL(req.url())
    if (u.origin === app.base || u.protocol === 'chrome-extension:') return route.continue()
    if (u.origin === meta.origin) {
      const h = await req.allHeaders()
      const headers = {}
      for (const k of ['origin', 'content-type', 'cookie']) if (h[k]) headers[k] = h[k]
      const res = await local(app, u.pathname + u.search, {
        headers,
        body: req.postData() || undefined,
        method: req.method(),
      })
      if (res.code === 303) {
        const jar = res.headers['set-cookie']?.[0]
        if (jar) await ctx.clearCookies({ name: '__Host-marsa-noon' })
        return navigate(route, meta.origin + res.headers.location)
      }
      const out = { 'content-type': res.headers['content-type'], 'cache-control': 'no-store' }
      for (const k of ['content-security-policy', 'location', 'referrer-policy'])
        if (res.headers[k]) out[k] = res.headers[k]
      if (res.headers['set-cookie']) out['set-cookie'] = res.headers['set-cookie'][0]
      return route.fulfill({ status: res.code, headers: out, body: res.body })
    }
    if (u.origin === 'https://oauth.noon.partners' && u.pathname === '/') {
      assert.equal(u.searchParams.get('redirect_uri'), meta.origin + '/noon-auth/callback')
      info.challenge = u.searchParams.get('code_challenge')
      logins++
      return navigate(
        route,
        meta.origin + '/noon-auth/callback?state=' + u.searchParams.get('state') + '&code=synthetic-code',
      )
    }
    if (u.pathname === '/favicon.ico') return route.fulfill({ status: 204 })
    blocked.push(u.hostname)
    return route.abort()
  })
  await click('注册账号')
  await p.locator('input[type=email]').fill('noon-oauth-qa@marsa.test')
  await p.locator('input[type=password]').fill('Synthetic-browser-test-21')
  await p.locator('button[type=submit]').click()
  await p.locator('input[type=checkbox]').check()
  await click('已保存，进入工作台')

  const stores = () => p.locator('[data-page=stores]').click()
  await stores()
  const state = (k) => p.locator('[data-noon-access=' + k + ']').waitFor()
  await state('forbidden')
  f.target.owner = app.store.first('SELECT id FROM users').id
  await click('刷新连接')
  await state('disconnected')
  const opened = ctx.waitForEvent('page')
  await click('前往 NOON 登录授权')
  const pop = await opened
  await pop.waitForURL(meta.origin + '/noon-auth/complete', { timeout: 14000 })
  await pop.close()
  await state('bound')
  await visible('模拟接口 · 非真实店铺')
  assert.equal(logins, 1)
  await click('同步订单、库存并检查报表')
  await p
    .locator('.nc-grid')
    .getByText(/匹配 1 类/)
    .waitFor()
  await p.locator('.nc input[type=date]').first().fill('2026-01-01')
  await p.locator('.nc input[type=date]').last().fill('2026-01-07')
  await click('申请报表并自动入账')
  await click('核对报表进度')
  await visible('本次入账 1 行 · 重复 0 行')
  assert.match(await p.locator('[data-noon-progress="3"]').innerText(), /有数据回执/)
  await shot('noon-connect-qa')
  const web = await ctx.newPage()
  await web.goto(app.base)
  await web.locator('input[type=email]').fill('noon-oauth-qa@marsa.test')
  await web.locator('input[type=password]').fill('Synthetic-browser-test-21')
  await web.locator('button[type=submit]').click()
  await web.locator('[data-page=stores]').click()
  await web.locator('[data-noon-access=bound]').waitFor()
  await web.getByText('本次入账 1 行 · 重复 0 行', { exact: true }).waitFor()
  for (const rtl of [false, true]) {
    if (rtl) {
      await web.locator('[data-test=language]').first().click()
      await web.locator('html[dir=rtl]').waitFor()
    }
    for (const width of [1440, 768, 390]) {
      await web.setViewportSize({ width, height: 960 })
      const card = web.locator('.nc')
      const box = await card.boundingBox()
      assert.ok(box.x >= -1 && box.x + box.width <= width + 1, 'authorization card width ' + width)
      assert.ok(
        await card.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        'authorization overflow ' + width,
      )
    }
  }
  await web.close()
  await click('查看订单与库存')
  await p
    .getByText(/FBPI-1/)
    .first()
    .waitFor()
  assert.equal(await p.getByLabel('数据来源', { exact: true }).inputValue(), 'official')
  await stores()
  await click('查看官方账本')
  await p.locator('[data-fin-tab=dashboard]').waitFor()
  assert.equal(await p.getByLabel('账本', { exact: true }).inputValue(), 'official')
  assert.equal(await p.locator('[data-fin-tab=files]').count(), 0)
  await stores()
  await click('断开本地连接')
  await click('确认断开', dialog())
  await state('disconnected')
  assert.deepEqual(blocked, [])
  assert.deepEqual(info.errors, [])
  assert.deepEqual(errors, [])
  console.log(
    'PASS NOON MV3 offline PKCE popup, auto-binding, receipts, official views, isolated finance, shared web view, RTL, 3 widths, disconnect',
  )
}, f.config)

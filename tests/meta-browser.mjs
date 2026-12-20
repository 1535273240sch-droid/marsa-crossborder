import { harness } from './harness.mjs'
import { metaFixture, local, sign } from './meta-fixture.mjs'
import assert from 'node:assert/strict'
const f = metaFixture()
const { meta, info } = f
await harness(async ({ ctx, page: p, app, errors, shot }) => {
  p.setDefaultTimeout(10000)
  const click = (name, root = p) => root.getByRole('button', { name, exact: true }).click()
  const visible = (name) => p.getByText(name, { exact: true }).first().waitFor()
  const dialog = () => p.locator('dialog[open]')
  const confirm = () => click('确认', dialog())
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
  // Intercept the entire browser context, including new windows. Never call Meta.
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
        if (jar) await ctx.clearCookies({ name: '__Host-marsa-fb' })
        return navigate(route, meta.origin + res.headers.location)
      }
      const out = { 'content-type': res.headers['content-type'], 'cache-control': 'no-store' }
      for (const k of ['content-security-policy', 'location', 'referrer-policy'])
        if (res.headers[k]) out[k] = res.headers[k]
      if (res.headers['set-cookie']) out['set-cookie'] = res.headers['set-cookie'][0]
      return route.fulfill({ status: res.code, headers: out, body: res.body })
    }
    if (u.origin === 'https://www.facebook.com' && u.pathname === '/v27.0/dialog/oauth') {
      assert.equal(u.searchParams.get('redirect_uri'), meta.origin + '/meta/callback')
      logins++
      return navigate(
        route,
        meta.origin + '/meta/callback?state=' + u.searchParams.get('state') + '&code=synthetic-code',
      )
    }
    if (u.pathname === '/favicon.ico') return route.fulfill({ status: 204 })
    blocked.push(u.hostname)
    return route.abort()
  })
  await click('注册账号')
  await p.locator('input[type=email]').fill('meta-qa@marsa.test')
  await p.locator('input[type=password]').fill('Synthetic-browser-test-21')
  await p.locator('button[type=submit]').click()
  await p.locator('input[type=checkbox]').check()
  await click('已保存，进入工作台')
  await p.locator('[data-page=advisor]').click()
  const open = () => p.locator('[data-advisor-tab=meta]').click()
  await open()
  await p.locator('[data-fb=forbidden]').waitFor()
  meta.owners.push(app.store.first('SELECT id FROM users').id)
  await click('刷新状态')
  await p.locator('[data-fb=disconnected]').waitFor()
  const opened = ctx.waitForEvent('page')
  await click('使用 Facebook 登录并授权')
  const pop = await opened
  await pop.waitForURL(meta.origin + '/meta/complete', { timeout: 14000 })
  await pop.close()
  await click('绑定此主页')
  await visible('MARSA Demo Page')
  assert.equal(logins, 1)
  await p.locator('.fb input[type=checkbox]').nth(0).check()
  await p.locator('.fb input[type=checkbox]').nth(1).check()
  await click('更新订阅')
  await confirm()
  await visible('已订阅')
  const raw = JSON.stringify(f.events())
  const res = await local(app, '/meta/webhook', {
    body: raw,
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': 'sha256=' + sign(meta, raw) },
  })
  assert.equal(res.code, 200)
  await app.service.pollMeta()
  await click('刷新状态')
  await p.locator('[name=metaPost]').fill('Mock Page post')
  await click('发布到主页')
  await click('取消', dialog())
  assert.ok(!info.calls.some((x) => x.path.endsWith('/feed')))
  await click('发布到主页')
  await confirm()
  await visible('401_123')
  await click('主页消息')
  await visible('Hello from mock Messenger')
  await click('回复此消息')
  await p.locator('[name=metaReply]').fill('Mock reply')
  await click('确认回复内容')
  await confirm()
  await visible('fake-receipt')
  await click('表单线索')
  await visible('visitor@example.invalid')
  for (const width of [390, 768, 1440]) {
    await p.setViewportSize({ width, height: 950 })
    assert.ok(
      await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      'overflow at ' + width,
    )
  }
  await p.evaluate(() => window.scrollTo(0, 0))
  await shot('meta-demo')
  assert.doesNotMatch(await p.locator('.fb').innerText(), /synthetic-page|synthetic-user|EXCLUDE_THIS/)
  const download = p.waitForEvent('download')
  await p.locator('.fb button').filter({ hasText: '导出本页线索' }).click()
  await confirm()
  assert.match((await download).suggestedFilename(), /Facebook-leads/)
  await p.locator('[data-test="language"]').first().click()
  await visible('عملاء النماذج')
  assert.equal(await p.locator('html').getAttribute('dir'), 'rtl')
  await p.locator('[data-test="language"]').first().click()
  await click('删除本地记录')
  await confirm()
  await visible('暂无广告表单线索')
  await click('仅断开本地连接')
  await confirm()
  await p.locator('[data-fb=disconnected]').waitFor()
  assert.equal(app.store.rows('SELECT * FROM meta_events').length, 0)
  assert.deepEqual(errors, [])
  assert.deepEqual(blocked, [])
  assert.deepEqual(info.problems, [])
  console.log(
    'PASS Facebook MV3 mock login, consent, Page selection, subscriptions, post, reply, leads, CSV, RTL, disconnect and 3 widths',
  )
}, f.config)

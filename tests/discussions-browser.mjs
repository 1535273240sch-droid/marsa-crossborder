import assert from 'node:assert/strict'
import { harness } from './harness.mjs'
import { delimited } from '../src/noon-files.mjs'
import { discussionHeaders } from '../src/discussions.mjs'

await harness(async ({ ctx, page: p, app, shot, errors }) => {
  p.setDefaultTimeout(12000)
  const blocked = []
  await ctx.route('**/*', (r) => {
    const u = new URL(r.request().url())
    if (u.origin === app.base || u.protocol === 'chrome-extension:') return r.continue()
    blocked.push(u.hostname)
    return r.abort()
  })
  const el = (k) => p.locator('[data-social="' + k + '"]')
  const action = (k) => p.locator('[data-insight="' + k + '"]')
  const ready = async () => {
    await p.locator('[data-insight=workspace][aria-busy=false]').waitFor()
    assert.deepEqual(await p.locator('.mi-feedback [role=alert]').allTextContents(), [])
  }
  const press = async (kind, v) => {
    await p.locator('[data-insight-' + kind + '="' + v + '"]').click()
    await ready()
  }
  const tab = (v) => press('tab', v)
  const layout = async () => {
    for (const width of [390, 768, 1440]) {
      await p.setViewportSize({ width, height: 1000 })
      const n = await el('panel').evaluate((x) =>
        Math.max(x.scrollWidth - x.clientWidth, document.documentElement.scrollWidth - innerWidth),
      )
      assert.ok(n <= 1, 'discussion overflow at ' + width + ': ' + n)
    }
  }
  await p.getByRole('button', { name: '注册账号', exact: true }).click()
  await p.locator('input[type=email]').fill('conversation-fixture@qa.invalid')
  await p.locator('input[type=password]').fill('Synthetic-practice-only-28')
  await p.locator('button[type=submit]').click()
  await p.locator('.auth input[type=checkbox]').check()
  await p.getByRole('button', { name: '已保存，进入工作台' }).click()
  await p.locator('[data-page=insights]').click()
  await ready()
  await press('mode', 'demo')
  await action('seed').click()
  await ready()
  await tab('social')
  assert.equal(await p.locator('[data-social-total=mentions]').innerText(), '22')
  assert.equal(await p.locator('[data-social-item]').count(), 4)
  await layout()
  await p.evaluate(() => window.scrollTo(0, 0))
  await shot('discussions-demo')
  await el('category').selectOption('auto')
  assert.equal(await p.locator('[data-social-item]').count(), 1)
  await el('category').selectOption('all')
  await el('sort').selectOption('complaint')
  assert.equal(await p.locator('[data-social-item]').first().getAttribute('data-social-item'), '充电宝')
  await p.locator('[data-social-item="便携风扇"] [data-social=detail]').click()
  await p.locator('dialog .sd-proof').waitFor()
  await p.keyboard.press('Escape')
  const download = p.waitForEvent('download')
  await el('export').click()
  assert.match((await download).suggestedFilename(), /^TEST-social-SA-/)
  await p.locator('[data-test=language]').first().click()
  await p.locator('html[dir=rtl]').waitFor()
  await ready()
  await layout()
  await p.locator('[data-test=language]').first().click()
  await p.locator('html[dir=ltr]').waitFor()
  await ready()
  await press('mode', 'real')
  assert.equal(await p.locator('[data-social-item]').count(), 0)
  assert.ok(await el('feed').isDisabled())
  const day = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10)
  const upload = (text) =>
    el('file').setInputFiles({
      name: 'synthetic.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(delimited([discussionHeaders, ['SA', 'forum', day, text]])),
    })
  await upload('private @handle wants a portable fan')
  await p.locator('.sd-import [role=alert]').waitFor()
  assert.equal(await el('commit').count(), 0)
  await upload('Where to buy a portable fan near the test street?')
  await el('preview').waitFor()
  assert.ok(await el('commit').isDisabled())
  await el('consent').check()
  await el('commit').click()
  await ready()
  await p.locator('[data-social-item="便携风扇"]').waitFor()
  assert.match(await p.locator('.mi-feedback').innerText(), /本批共 1 条讨论，接收 1 条/)
  assert.equal(await p.locator('[data-insight-stat=recommended]').innerText(), '0')
  await tab('rank')
  await action('push').click()
  await ready()
  await tab('inbox')
  await p.locator('.mi-letter .sd-proof').waitFor()
  await tab('social')
  await press('country', 'AE')
  assert.equal(await p.locator('[data-social-item]').count(), 0)
  await press('country', 'SA')
  await tab('sources')
  p.once('dialog', (d) => d.accept())
  await action('remove').click()
  await ready()
  await tab('social')
  assert.equal(await p.locator('[data-social-item]').count(), 0)
  assert.deepEqual(blocked, [])
  assert.deepEqual(errors, [])
  console.log(
    'PASS discussion samples, categories, risk sorting, NOON evidence, CSV export, RTL and 3 widths',
  )
  console.log(
    'PASS offline file preview, contact rejection, consent, watch-only digest, market isolation and batch removal',
  )
})

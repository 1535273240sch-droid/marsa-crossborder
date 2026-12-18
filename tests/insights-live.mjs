// Opt in only. No merchant credentials, no external LLM, no shop writes.
import assert from 'node:assert/strict'
import { harness } from './harness.mjs'
import { providers } from '../server/ai-model.mjs'

const ai = providers([], true)
assert.ok(
  ai.some((m) => m.id === 'local'),
  'Install the local Qwen model first',
)
await harness(
  async ({ page: p, errors, shot, app }) => {
    p.setDefaultTimeout(155000)
    await p.getByRole('button', { name: '注册账号', exact: true }).click()
    await p.locator('input[type=email]').fill('preview@marsa.test')
    await p.locator('input[type=password]').fill('Live-trends-test-only-2026')
    await p.locator('button[type=submit]').click()
    await p.locator('.auth input[type=checkbox]').check()
    await p.getByRole('button', { name: '已保存，进入工作台' }).click()
    await p.locator('[data-page=insights]').click()
    const ready = () => p.locator('[data-insight=workspace][aria-busy=false]').waitFor()
    const action = async (key) => {
      await p.locator('[data-insight=' + key + ']').click()
      await ready()
    }
    const tab = async (key) => {
      await p.locator('[data-insight-tab=' + key + ']').click()
      await ready()
    }
    await ready()
    for (const market of ['SA', 'AE']) {
      await p.locator('[data-insight-country=' + market + ']').click()
      await ready()
      for (let i = 0; i < 3; i++) {
        await action('collect')
        if (!(await p.locator('.mi-feedback [role=alert]').count())) break
      }
      assert.deepEqual(await p.locator('.mi-feedback [role=alert]').allTextContents(), [])
      const raw = app.store.first(
        'SELECT content FROM records WHERE kind=?',
        'insightBatch-' + market + '-real',
      )
      assert.ok(raw, 'No RSS response')
      const data = JSON.parse(raw.content)
      assert.ok(
        data.rows.length > 0 && data.rows.every((r) => r.country === market && r.source === 'google_rss'),
      )
      console.log('PASS Google Trends', market, data.rows.length, 'observations', data.at, data.sourceUrl)
      await tab('topics')
      await shot('insights-real-' + market)
      assert.equal(await p.locator('[data-insight=provider]').inputValue(), 'local')
      await action('push')
      const digest = app.store.first(
        'SELECT content FROM records WHERE kind=?',
        'insightDigest-' + market + '-real',
      )
      assert.ok(digest, 'Digest delivery failed')
      const d = JSON.parse(digest.content)
      console.log('LLM result', market, d.report)
      assert.equal(d.report.engine, 'local')
      assert.ok(d.report.answer.length > 0 && d.report.model === 'Qwen3-1.7B')
      console.log(
        'PASS local Qwen, grouped digest',
        market,
        d.groups.length,
        'groups,',
        d.watchCount,
        'watch topics',
      )
      await tab('inbox')
      await p.locator('[data-insight=letter]').first().waitFor()
      await shot('insights-real-' + market + '-inbox')
      await action('ack')
      await tab('rank')
    }
    const owner = app.store.first('SELECT id FROM users').id
    const access = p.locator('[data-insight-country=SA]')
    await access.click()
    await ready()
    await tab('inbox')
    await p.locator('[data-insight=enabled]').check()
    await p.locator('[data-insight=refresh]').check()
    const hour = p.locator('[data-insight=hour]')
    if (await hour.evaluate((el) => el.tagName === 'SELECT')) await hour.selectOption('0')
    else await hour.fill('0')
    await action('schedule')
    assert.ok(app.store.byRef(owner, 'insightSchedule', 'SA-real')?.refresh)
    await app.service.poll()
    await app.service.poll()
    const messages = app.store.list(owner, 'insightDigest-SA-real').filter((d) => d.scheduled)
    assert.equal(messages.length, 1)
    assert.equal(messages[0].report.engine, 'local')
    console.log('PASS scheduled SA refresh, local Qwen, one inbox delivery after two scheduler scans')
    await action('reload')
    await shot('insights-real-SA-scheduled')
    await tab('rank')
    await p.locator('[data-insight-mode=demo]').click()
    await ready()
    await action('seed')
    await action('analyze')
    const sample = app.store.byRef(owner, 'insightReport', 'SA-demo')
    console.log('Practice signals Qwen result', sample?.report)
    assert.doesNotMatch(sample?.report.answer || '', /eligible demand|evidence by|product category/i)
    assert.equal(sample?.report.engine, 'local')
    await shot('insights-qwen-demo')
    console.log('PASS synthetic commercial topics, local model and product groups')
    assert.deepEqual(errors, [])
  },
  { ai, market: { googleTrends: true } },
)

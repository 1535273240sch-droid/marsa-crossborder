import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { harness, shots } from './harness.mjs'
import { delimited, plainTable } from '../src/noon-files.mjs'

const file = (name, rows) => ({
  name: name + '.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from(delimited(rows)),
})
const ads = file('noon-ads-SA', [
  ['Campaign Name', 'SKU', 'Query', 'Views', 'Clicks', 'Orders', 'Revenue', 'Spend', 'Currency'],
  ['QA', 'SA-FAN-1', 'مروحة محمولة', 500, 21, 3, 150, 12.5, 'SAR'],
  ['QA', 'SA-CAR-2', 'ظلة سيارة', 320, 25, 4, 220, 11, 'SAR'],
])
const search = file('noon-search-SA', [
  ['Search Query', 'Search Query Volume', 'Previous Volume', 'Country'],
  ['portable fan', 500, 400, 'SA'],
  ['car sun shade', 800, 600, 'SA'],
  ['kitchen organizer', 230, 120, 'SA'],
  ['weather forecast', 100000, 80000, 'SA'],
])

await harness(async ({ page: p, shot, errors }) => {
  p.setDefaultTimeout(12000)
  const el = (key) => p.locator('[data-insight="' + key + '"]')
  const nav = (page) => p.locator('[data-page="' + page + '"]').click()
  const stat = async (key) => Number(await p.locator('[data-insight-stat="' + key + '"]').innerText())
  const ready = async () => {
    await p.locator('[data-insight=workspace][aria-busy=false]').waitFor()
    assert.deepEqual(await p.locator('.mi-feedback [role=alert]').allTextContents(), [])
  }
  const select = async (key, value) => {
    await p.locator('[data-insight-' + key + '="' + value + '"]').click()
    await ready()
  }
  const tab = (key) => select('tab', key)
  const act = async (key) => {
    await el(key).click()
    await ready()
  }
  const layout = async (name, mobile = false) => {
    for (const width of [390, 768, 1440]) {
      await p.setViewportSize({ width, height: 960 })
      const overflow = await el('workspace').evaluate((workspace) => {
        window.scrollTo(0, 0)
        return Math.max(
          document.documentElement.scrollWidth - innerWidth,
          workspace.scrollWidth - workspace.clientWidth,
        )
      })
      assert.ok(overflow <= 1, name + ' overflow at ' + width + ': ' + overflow)
      if (mobile && width === 390) await shot(name + '-mobile')
    }
    await shot(name)
  }

  await p.getByRole('button', { name: '注册账号', exact: true }).click()
  await p.locator('input[type=email]').fill('insights-qa@marsa.test')
  await p.locator('input[type=password]').fill('Synthetic-browser-insights-25')
  await p.locator('button[type=submit]').click()
  await p.locator('.auth input[type=checkbox]').check()
  await p.getByRole('button', { name: '已保存，进入工作台' }).click()
  await nav('insights')
  await ready()
  assert.ok(await el('collect').isDisabled(), 'the isolated harness must not request live data')
  await select('mode', 'demo')
  await act('seed')
  assert.ok((await stat('recommended')) >= 8)
  assert.ok((await stat('matched')) >= 1)
  assert.ok((await p.locator('[data-insight-group]').count()) >= 6)
  await p.setViewportSize({ width: 1280, height: 800 })
  await p.evaluate(async () => {
    await document.fonts.ready
    window.scrollTo(0, 0)
  })
  await p.screenshot({
    path: join(shots, 'market-demo-1280x800.png'),
    animations: 'disabled',
    fullPage: false,
  })
  await layout('insights-demo')
  await select('mode', 'real')
  assert.equal(await stat('signals'), 0)
  console.log('PASS MV3 insights demo list and separation from real data')

  // Load one synthetic supplier listing. Other shopping terms must stay sourcing opportunities.
  await nav('advisor')
  await p.locator('[data-advisor-tab=settings]').click()
  await p.getByLabel('我确认有权使用这些数据，按来源与编号更新商品').check()
  await p.locator('.advisor input[type=file]').setInputFiles(
    file('QA-product-SA', [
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
        'buyCNY',
        'sell',
        'fx',
        'shipping',
        'feePct',
        'extra',
        'brand',
      ],
      [
        'QA',
        'SA-FAN-1',
        '折叠式便携风扇',
        'electronics',
        'CNY',
        12,
        85,
        new Date().toISOString(),
        'SA',
        12,
        50,
        0.5,
        6,
        10,
        2,
        '无品牌',
      ],
    ]),
  )
  await p.getByText('新增 / 更新 · 1 / 0', { exact: true }).first().waitFor()
  await nav('insights')
  await ready()
  await tab('sources')
  const day = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10)
  const ingest = async (source, report) => {
    await el('source').selectOption(source)
    await el('from').fill(day)
    await el('to').fill(day)
    await el('file').setInputFiles(report)
    await el('import-form')
      .getByText(/读取 \d+ 行/)
      .waitFor()
    assert.ok(await el('import').isDisabled())
    await el('confirm').check()
    await act('import')
  }
  await ingest('noon_ads', ads)
  assert.equal(await stat('signals'), 2)
  await ingest('noon_ads', ads)
  assert.equal(await stat('signals'), 2)
  await ingest('noon_search', search)
  assert.equal(await p.locator('[data-insight-batch]').count(), 2)
  assert.deepEqual(
    await Promise.all(['signals', 'topics', 'recommended', 'matched'].map(stat)),
    [6, 4, 3, 1],
  )
  await layout('insights-sources')
  await tab('rank')
  assert.equal(await p.locator('[data-insight-status=opportunity]').count(), 2)
  await p.locator('[data-insight-status=matched]').click()
  await el('detail').waitFor()
  assert.equal(await el('detail').locator('.mi-proof').count(), 2)
  const proof = await el('detail').innerText()
  for (const fragment of ['portable fan', 'مروحة محمولة', 'SA-FAN-1', '62', '折叠式便携风扇', day])
    assert.ok(proof.includes(fragment), fragment)
  await shot('insights-detail')
  await p.keyboard.press('Escape')
  await el('detail').waitFor({ state: 'hidden' })
  await tab('topics')
  assert.match(await p.locator('[data-insight-status=watch]').innerText(), /weather forecast/)
  await tab('rank')
  await el('category').selectOption('auto')
  await ready()
  assert.equal(await el('open').count(), 1)
  assert.match(await el('open').innerText(), /car sun shade/)
  await el('category').selectOption('all')
  await ready()
  await act('filters')
  await el('query').fill('مروحة')
  await el('white').check()
  await el('maxCost').fill('12')
  await el('minMargin').fill('62')
  await act('apply')
  assert.equal(await el('open').count(), 1)
  assert.equal(await stat('matched'), 1)
  const downloading = p.waitForEvent('download')
  await act('export')
  const download = await downloading
  const csv = await readFile(await download.path(), 'utf8')
  assert.equal(plainTable(csv).rows.length, 2)
  assert.ok(csv.includes('مروحة محمولة') && csv.includes('portable fan'))
  await act('filters')
  await act('reset')
  await el('provider').selectOption('rules')
  await act('analyze')
  await el('report').waitFor()
  await layout('insights-sa', true)
  console.log(
    'PASS MV3 SA consent, CSV dedupe, Arabic aliases, category, cost, margin, product, evidence, export and watch list',
  )

  await act('push')
  await p.locator('[data-insight-tab=inbox] b').waitFor()
  await act('push')
  await tab('inbox')
  assert.equal(await el('letter').count(), 1)
  assert.ok(await el('ack').isEnabled())
  await el('enabled').check()
  await el('hour').fill('8')
  await el('daily-model').selectOption('rules')
  await act('schedule')
  await el('use-filters').waitFor()
  await layout('insights-inbox')
  await act('ack')
  assert.ok(await el('ack').isDisabled())
  await select('country', 'AE')
  assert.equal(await stat('signals'), 0)
  assert.equal(await el('letter').count(), 0)
  assert.ok(!(await el('enabled').isChecked()))
  await select('country', 'SA')
  assert.equal(await el('letter').count(), 1)
  assert.ok(await el('enabled').isChecked())
  assert.equal(await el('hour').inputValue(), '8')
  assert.ok(await el('ack').isDisabled())
  await el('enabled').uncheck()
  await act('schedule')
  await el('use-filters').waitFor({ state: 'hidden' })
  await tab('rank')
  await p.locator('[data-test=language]:visible').first().click()
  await p.locator('html[dir=rtl]').waitFor()
  await ready()
  assert.equal(await el('open').count(), 3)
  await act('analyze')
  assert.match(await el('report').innerText(), /رصدنا/)
  await layout('insights-ar', true)
  assert.deepEqual(errors, [])
  console.log(
    'PASS MV3 report dedupe, read state, daily scheduling, SA/AE isolation, RTL and 390/768/1440px',
  )
})

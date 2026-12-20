import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { strFromU8, unzipSync, zipSync, strToU8 } from 'fflate'
import { harness, shots } from './harness.mjs'
import { adRows, searchRows, completePlan, selectionNetwork } from './selection-fixture.mjs'
import { publicRows, uniqueListings } from '../server/public-market.mjs'

// Live mode never uses user accounts, an existing browser profile or a live store.
// Only the server-side, allowlisted read-only public data connectors can go online.
const live = process.argv.includes('--public-only') || process.env.MARSA_TEST_PUBLIC_NETWORK === '1'
const network = selectionNetwork()
const config = {
  market: { publicSources: true, googleTrends: true },
  ...(!live && { openFetch: network.fetchImpl }),
}
const marker = 'PRIVATE-PLAN-QA-350'
await harness(
  async ({ page: p, ctx, app, errors, base }) => {
    p.setDefaultTimeout(live ? 55000 : 12000)
    const q = (key, group = 'selection', page = p) => page.locator('[data-' + group + '="' + key + '"]')
    const el = (key) => q(key, 'insight')
    const row = (name, page = p) => q(name, 'selection-row', page)
    const field = (key) => q(key, 'selection-field')
    const ready = async (page = p, allowError = false) => {
      await page.locator('[data-insight=workspace][aria-busy=false]').waitFor()
      if (!allowError)
        assert.deepEqual(await page.locator('.mi-feedback [role=alert]').allTextContents(), [])
    }
    const act = async (key, group = 'selection', allowError = false) => {
      await q(key, group).click()
      await ready(p, allowError)
    }
    const tab = (name) => act(name, 'insight-tab')
    const market = async (code) => {
      await act(code, 'insight-country')
      await p.locator('[data-insight-country=' + code + '][aria-pressed=true]').waitFor()
    }
    const snapshot = async (name) => {
      await p.evaluate(async () => {
        await document.fonts.ready
        window.scrollTo(0, 0)
      })
      await p.screenshot({
        path: path.join(shots, 'selection-350-' + name + '.png'),
        animations: 'disabled',
      })
    }
    const layout = async (name) => {
      for (const width of [390, 768, 1440]) {
        await p.setViewportSize({ width, height: 960 })
        const overflow = await p.evaluate(() => {
          return [
            document.documentElement,
            ...document.querySelectorAll('.sl-board,.sl-item,.sl-editor,dialog[open],.insights'),
          ]
            .filter((n) => n.scrollWidth > n.clientWidth + 2)
            .map((n) => [n.className, n.scrollWidth, n.clientWidth])
        })
        assert.deepEqual(overflow, [], name + ' at ' + width + 'px ' + JSON.stringify(overflow.slice(0, 3)))
        if (width !== 768) await snapshot(name + (width === 390 ? '-mobile' : ''))
      }
    }
    const exportBook = async (suffix, lang = 'zh') => {
      const [download] = await Promise.all([p.waitForEvent('download'), q('book').click()])
      const file = path.join(shots, 'selection-350-' + suffix + '.xlsx')
      await download.saveAs(file)
      assert.match(download.suggestedFilename(), /Selection-(SA|AE)-\d{4}-\d\d-\d\d\.xlsx$/)
      const data = unzipSync(fs.readFileSync(file)),
        xml = Object.values(data)
          .map((x) => strFromU8(x))
          .join('')
      assert.equal(Object.keys(data).filter((x) => /^xl\/worksheets\/sheet\d+\.xml$/.test(x)).length, 6)
      assert.doesNotMatch(xml, /<f[ >]|PRIVATE-PLAN-QA-350|private-author-qa/)
      assert.ok(xml.includes(lang === 'ar' ? 'اختيارات اليوم' : '今日选品'))
      return strFromU8(data['xl/worksheets/sheet1.xml'])
    }

    const exportBrief = async (suffix, demo = false) => {
      await q('brief-open').click()
      await q('brief').waitFor()
      const note = await q('brief-text').inputValue()
      assert.doesNotMatch(note, /PRIVATE-PLAN-QA-350|USB C 20W|private-author-qa|P-20|https?:|@/)
      assert.equal(/练习数据|تدريب/.test(note), demo)
      const [download] = await Promise.all([p.waitForEvent('download'), q('brief-png').click()])
      const file = path.join(shots, 'selection-350-brief-' + suffix + '.png')
      await download.saveAs(file)
      assert.equal(download.suggestedFilename().includes('DEMO-'), demo)
      const bytes = fs.readFileSync(file)
      assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
      assert.equal(bytes.readUInt32BE(16), 1400)
      assert.ok(bytes.readUInt32BE(20) >= 1468)
      assert.ok(bytes.length > 15000)
      await p.keyboard.press('Escape')
      await q('brief').waitFor({ state: 'hidden' })
      return note
    }
    await ready()
    await q('board').waitFor()
    assert.equal(await p.locator('.auth').count(), 0)
    assert.ok(await q('book').isDisabled())
    if (live) {
      const results = []
      for (const country of ['SA', 'AE']) {
        await market(country)
        await act('collect', 'selection', true)
        await q('health').waitFor()
        const entries = app.store
          .rows("SELECT content FROM records WHERE kind='insightOpen'")
          .map((r) => JSON.parse(r.content))
        const { parts } = entries.find((x) => x.country === country)
        const offers = uniqueListings(parts)
        const priced = offers.filter((o) => o.available && o.price > 0)
        const sources = Object.values(parts).map(
          ({ key, name, received, accepted, at, error, missing }) => ({
            key,
            name,
            received,
            accepted,
            at,
            error,
            missing,
          }),
        )
        const prices = publicRows(parts, []).map(
          ({ label, category, low, high, median, priced, mentions, buy, complaint }) => ({
            label,
            category,
            low,
            high,
            median,
            priced,
            mentions,
            buy,
            complaint,
          }),
        )
        const more = p.getByRole('button', { name: '查看更多', exact: true })
        while (await more.isVisible()) await more.click()
        const visit = {
          country,
          sources,
          listed: offers.length,
          priced: priced.length,
          prices,
          currency: country === 'AE' ? 'AED' : 'SAR',
          topics: await p.locator('[data-selection-stat="0"]').innerText(),
          decisions: await p
            .locator('[data-selection-row]')
            .evaluateAll((rows) =>
              rows.map((r) => ({ subject: r.dataset.selectionRow, decision: r.dataset.decision })),
            ),
        }
        results.push(visit)
        console.log(
          'PUBLIC',
          country,
          JSON.stringify({ listed: visit.listed, priced: visit.priced, topics: visit.topics, sources }),
        )
        await snapshot(country)
        fs.writeFileSync(path.join(shots, 'market-live-350.json'), JSON.stringify(results, null, 2) + '\n')
        assert.ok(priced.length > 0 && sources.some((x) => !x.error))
        assert.ok(!visit.decisions.some((d) => d.decision === 'trial'))
        assert.equal(visit.decisions.length, Number(visit.topics))
        await exportBook(country)
        const note = await exportBrief(country)
        assert.ok(note.includes(String(visit.priced)))
        assert.ok(note.includes(visit.currency))
        assert.match(note, /当前未见对应广告记录/)
        console.log('PASS live public market only, no store connections:', country)
      }
      assert.deepEqual(errors, [])
      return
    }
    await snapshot('start')
    await market('AE')
    await act('collect')
    assert.equal(await row('充电宝').getAttribute('data-decision'), 'check')
    assert.equal(await row('婴儿餐椅').getAttribute('data-decision'), 'quote')
    await row('婴儿餐椅').click()
    await p.locator('[data-use-offer]').first().click()
    assert.equal(await field('price').inputValue(), '249')
    assert.equal(await field('confirmed').isChecked(), false)
    p.once('dialog', (d) => d.accept())
    await p.keyboard.press('Escape')
    await q('editor').waitFor({ state: 'hidden' })
    console.log('PASS local MV3 no account, public prices alone do not trigger a sample review')
    await q('import').click()
    const day = new Date(Date.now() + 4 * 3600000).toISOString().slice(0, 10)
    const ingest = async (source, rows) => {
      await el('source').selectOption(source)
      for (const key of ['from', 'to']) await el(key).fill(day)
      await el('file').setInputFiles({
        name: source + '-AE.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from('\uFEFF' + rows.map((r) => r.join(',')).join('\r\n')),
      })
      await el('import-form')
        .getByText(/读取 \d+ 行/)
        .waitFor()
      assert.ok(await el('import').isDisabled())
      await el('confirm').check()
      await act('import', 'insight')
    }
    await ingest('noon_ads', adRows)
    await ingest('noon_search', searchRows)
    await tab('selection')
    assert.equal(await row('充电宝').getAttribute('data-decision'), 'cost')
    assert.equal(await row('耳机').getAttribute('data-decision'), 'risk')
    await row('充电宝').click()
    assert.match(await q('ad-summary').innerText(), /P-20/)
    for (const [key, expected] of Object.entries({
      costPerOrder: 7.5,
      conversion: 17.14,
      roas: 8,
      acos: 12.5,
    })) {
      assert.equal(Number((await q(key, 'selection-ad').innerText()).replace(/[^\d.]/g, '')), expected, key)
    }
    await q('evidence').click()
    assert.match(await q('editor').innerText(), /归因订单\s*6/)
    await q('evidence').click()
    for (const [key, v] of Object.entries({ ...completePlan, note: marker })) {
      if (key === 'stage') await field(key).selectOption(v)
      else if (key === 'confirmed') await field(key).check()
      else await field(key).fill(String(v))
    }
    for (const [key, value] of Object.entries({
      profit: 55,
      ceiling: 104,
      margin: 47.83,
      downside: 46.15,
    })) {
      const output = await q(key, 'selection-result').innerText()
      assert.equal(Number(output.replace(/[^\d.\-]/g, '')), value, key + ' ' + output)
    }
    await layout('cost')
    await act('save')
    await q('editor').waitFor({ state: 'hidden' })
    assert.equal(await row('充电宝').getAttribute('data-decision'), 'trial')
    console.log(
      'PASS NOON synthetic CSV, attribution, losses, stress price, reverse costing, confirmed sample',
    )
    const web = await ctx.newPage()
    await web.goto(app.base + '/?market=AE#insights')
    await ready(web)
    assert.equal(await row('充电宝', web).getAttribute('data-decision'), 'trial')
    await web.close()
    await p.goto(base + '/index.html?market=AE#insights')
    await ready()
    await q('quotes-open').click()
    const [template] = await Promise.all([p.waitForEvent('download'), q('quote-template').click()])
    const files = unzipSync(fs.readFileSync(await template.path()))
    const pathXml = 'xl/worksheets/sheet1.xml'
    let xml = strFromU8(files[pathXml])
    assert.doesNotMatch(xml, /PRIVATE-PLAN-QA-350|USB C 20W|充电宝/)
    const cells = { C: '餐椅 A', D: 115, E: 40, F: 0.5, G: 8.5, H: 5, I: 10, J: 15, K: 20 }
    for (const [column, value] of Object.entries(cells)) {
      const ref = column + '2'
      const from = '<c r="' + ref + '" s="2"/>'
      assert.ok(xml.includes(from))
      xml = xml.replace(from, '<c r="' + ref + '" s="2" t="inlineStr"><is><t>' + value + '</t></is></c>')
    }
    const upload = async (data) => {
      files[pathXml] = strToU8(data)
      await q('quote-file').setInputFiles({
        name: 'quotes.xlsx',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        buffer: Buffer.from(zipSync(files)),
      })
    }
    await upload(xml.replace('<t>0.5</t>', '<t>0</t>'))
    await q('quotes').locator('[role=alert]').waitFor()
    assert.equal(await q('quote-save').count(), 0)
    await upload(xml)
    await q('quote-preview').waitFor()
    assert.match(await q('quote-preview').innerText(), /104/)
    assert.ok(await q('quote-save').isDisabled())
    await q('quote-confirm').check()
    await snapshot('quotes')
    await act('quote-save')
    await q('quotes').waitFor({ state: 'hidden' })
    assert.equal(await p.locator('[data-selection-stat="4"]').innerText(), '2')
    assert.equal(await p.locator('[data-selection-stat="2"]').innerText(), '1')
    console.log(
      'PASS XLSX quote template, invalid row, preview, required confirmation and no auto-approval',
    )
    await layout('zh')
    await q('category').selectOption('baby')
    assert.equal(await row('充电宝').count(), 0)
    assert.ok(await row('婴儿餐椅').isVisible())
    await q('reset').click()
    await q('stage').selectOption('saved')
    assert.equal(await p.locator('[data-selection-row]').count(), 2)
    await q('decision').selectOption('trial')
    assert.equal(await p.locator('[data-selection-row]').count(), 1)
    const filtered = await exportBook('filtered')
    const text = await exportBrief('fixture')
    assert.match(text, /先核样/)
    assert.match(text, /当前筛选\s*1\s*\//)
    assert.doesNotMatch(text, /婴儿餐椅|耳机/)
    assert.match(filtered, /充电宝/)
    assert.match(filtered, /P-20/)
    assert.match(filtered, /每单广告费/)
    assert.match(filtered, /<v>7\.5<\/v>/)
    assert.match(filtered, /<v>17\.14<\/v>/)
    assert.doesNotMatch(filtered, /婴儿餐椅|耳机/)
    await q('reset').click()
    await exportBook('demo-fixture')
    await act('analyze')
    await el('report').waitFor()
    await act('push')
    await act('push')
    await q('schedule').click()
    await ready()
    assert.equal(await el('letter').count(), 1)
    await q('digest').first().waitFor()
    await el('enabled').check()
    await el('public-refresh').check()
    await el('expanded').check()
    await q('baby', 'subscribe').click()
    await q('electronics', 'subscribe').click()
    await act('schedule', 'insight')
    await el('use-filters').waitFor()
    assert.equal(await p.locator('[data-subscribe][aria-pressed=true]').count(), 2)
    await market('SA')
    assert.equal(await el('letter').count(), 0)
    await tab('selection')
    assert.equal(await p.locator('[data-selection-row]').count(), 0)
    await market('AE')
    assert.equal(await row('充电宝').getAttribute('data-decision'), 'trial')
    await tab('inbox')
    assert.equal(await q('baby', 'subscribe').getAttribute('aria-pressed'), 'true')
    await tab('selection')
    console.log(
      'PASS extension and web share plans, filters, six-sheet export, private notes, daily digest and SA/AE isolation',
    )
    await p.locator('[data-test=language]:visible').first().click()
    await p.locator('html[dir=rtl]').waitFor()
    await ready()
    await layout('ar')
    await exportBook('ar', 'ar')
    assert.match(await exportBrief('ar'), /ملخص الاختيار/)
    await row('充电宝').click()
    await q('editor').waitFor()
    assert.equal(await field('note').inputValue(), marker)
    await layout('cost-ar')
    p.once('dialog', (d) => d.accept())
    await act('remove')
    await q('editor').waitFor({ state: 'hidden' })
    assert.equal(await row('充电宝').getAttribute('data-decision'), 'cost')
    await act('demo', 'insight-mode')
    await act('seed', 'insight')
    await tab('selection')
    assert.match(await exportBrief('ar-demo', true), /تدريب/)
    console.log(
      'PASS local management card PNG, summary, redaction, filtered scope, Chinese, Arabic and training label',
    )
    assert.equal(
      await p
        .locator('[data-selection-stat="4"]')
        .innerText()
        .then((n) => Number(n.replace('٠', '0'))),
      0,
    )
    assert.deepEqual(errors, [])
    console.log('PASS plan removal, demo separation, Arabic and Chinese 390/768/1440px')
  },
  config,
  { device: true, offline: true },
)

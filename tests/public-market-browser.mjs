import assert from 'node:assert/strict'
import { harness } from './harness.mjs'
import { sampleNetwork } from './public-market-fixture.mjs'
import fs from 'node:fs'
import { unzipSync, strFromU8 } from 'fflate'
const live = process.env.MARSA_TEST_PUBLIC_NETWORK === '1'
const network = sampleNetwork()

await harness(
  async ({ ctx, page: p, app, shot, errors }) => {
    p.setDefaultTimeout(30000)
    const blocked = []
    await ctx.route('**/*', (r) => {
      const u = new URL(r.request().url())
      if (u.origin === app.base || u.protocol === 'chrome-extension:') return r.continue()
      blocked.push(u.hostname)
      return r.abort()
    })
    const el = (k) => p.locator('[data-open="' + k + '"]')
    const ready = async () => {
      await p.locator('[data-insight=workspace][aria-busy=false]').waitFor()
      assert.deepEqual(await p.locator('.mi-feedback [role=alert]').allTextContents(), [])
    }
    const press = async (kind, v) => {
      await p.locator('[data-insight-' + kind + '="' + v + '"]').click()
      await ready()
    }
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

    await press('country', 'AE')
    await el('go').click()
    await el('panel').waitFor()
    async function collect(count = 5) {
      await el('all').click()
      await ready()
      assert.equal(await p.locator('[data-provider]').count(), count)
      assert.match(await el('panel').innerText(), /20\d{2} · 当地上新/)
      assert.equal(await el('reviews').count(), 0)
      if (!live) assert.equal(await p.locator('.om-warn').count(), 0)
      assert.ok(await p.locator('[data-open-row]').count())
    }
    const csv = async (key) => {
      const pending = p.waitForEvent('download')
      await el(key).click()
      const file = await pending
      return fs.readFileSync(await file.path(), 'utf8')
    }
    const workbook = async (country) => {
      const pending = p.waitForEvent('download')
      await el('book').click()
      const file = await pending
      const bytes = fs.readFileSync(await file.path())
      assert.ok(file.suggestedFilename().endsWith('.xlsx'))
      const contents = unzipSync(bytes)
      const sheets = Object.keys(contents).filter((x) => x.startsWith('xl/worksheets/'))
      assert.equal(sheets.length, 5)
      for (const name of Object.keys(contents)) {
        const xml = strFromU8(contents[name])
        assert.doesNotMatch(xml, /<f>|private-username|expensive in Dubai/)
        assert.equal(
          await p.evaluate(
            (x) =>
              new DOMParser().parseFromString(x, 'application/xml').querySelectorAll('parsererror').length,
            xml,
          ),
          0,
        )
      }
      assert.match(strFromU8(contents[sheets[0]]), new RegExp(country))
      if (live) {
        fs.writeFileSync('qa/run/market-340-' + country + '.xlsx', bytes)
        fs.writeFileSync('qa/run/market-340-' + country + '.csv', await csv('export'))
        await el('panel').screenshot({
          path: 'qa/run/selection-340-' + country + '.png',
          animations: 'disabled',
        })
      }
    }
    await collect()
    await layout()
    await workbook('AE')
    await p.evaluate(() => window.scrollTo(0, 0))
    if (live) await shot('public-market-AE')
    const groups = await csv('export')
    assert.match(groups, /商品主题/)
    await el('offer-list').locator('summary').click()
    const evidence = await csv('evidence')
    if (live) fs.writeFileSync('qa/run/AE-market-evidence.csv', evidence)
    if (!live)
      for (const name of ['Mastodon', 'Hacker News', 'Google Trends', 'Ambly Trading'])
        assert.ok(evidence.includes(name))
    assert.doesNotMatch(evidence, /private-username|expensive in Dubai/)
    const offers = await csv('offer-export')
    assert.match(
      offers,
      live ? /https:\/\/(amblytrading\.ae|as2\.ae)\// : /https:\/\/amblytrading\.ae\/product\//,
    )
    if (!live) {
      assert.equal(network.calls.length, 7)
      assert.match(groups, /充电宝/)
      assert.match(groups, /34.99/)
      await el('global').locator('summary').click()
      await el('query').click()
      await ready()
      await el('world-result').waitFor()
      assert.match(await csv('world-csv'), /全球参考/)
      assert.equal(network.calls.length, 8)
      assert.equal(await p.locator('[data-open-row]').count(), 1)
    }
    await p.locator('[data-test=language]').first().click()
    await p.locator('html[dir=rtl]').waitFor()
    await ready()
    await layout()
    await p.locator('[data-test=language]').first().click()
    await p.locator('html[dir=ltr]').waitFor()
    await ready()
    await press('country', 'SA')
    assert.equal(await p.locator('[data-open-row]').count(), 0)
    if (live) {
      await collect(4)
      await workbook('SA')
      await p.evaluate(() => window.scrollTo(0, 0))
      await shot('public-market-SA')
      for (const part of app.store.rows("SELECT content FROM records WHERE kind='insightOpen'")) {
        const { country, parts } = JSON.parse(part.content)
        assert.ok(!parts.reviews && !parts.popular)
        for (const part of Object.values(parts)) {
          assert.equal(part.policy, 'published-this-year-v1')
          const year = Number(part.at.slice(0, 4))
          if (part.currency) {
            const query = new URL(part.sourceQuery).searchParams
            assert.equal(query.get('after'), year + '-01-01T00:00:00')
            assert.equal(query.get('orderby'), 'date')
          }
          if (part.key === 'trends' && !part.error)
            for (const x of part.items) {
              const diff = Date.parse(part.at) - Date.parse(x.observedAt)
              assert.ok(diff >= 0 && diff <= 86400000)
            }
        }
        const { publicRows } = await import('../server/public-market.mjs')
        fs.writeFileSync(
          'qa/run/observations-' + country + '.json',
          JSON.stringify({ country, parts, groups: publicRows(parts, []) }),
        )
      }
      fs.writeFileSync('qa/run/SA-market-evidence.csv', await csv('evidence'))
      const sa = await csv('export')
      assert.match(sa, /SAR/)
      console.log('PASS opt-in public retrieval for AE and SA, CSV, regional separation and RTL')
    } else {
      await press('country', 'AE')
      p.once('dialog', (d) => d.accept())
      await el('clear').click()
      await ready()
      assert.equal(await p.locator('[data-open-row]').count(), 0)
      assert.equal(network.calls.length, 8)
      console.log(
        'PASS public data mock: collection, product and offer CSVs, separate global lookup, 3 widths, RTL, market switch, clear',
      )
    }
    assert.deepEqual(blocked, [])
    assert.deepEqual(errors, [])
  },
  { market: { googleTrends: true, publicSources: true }, openFetch: live ? fetch : network.fetchImpl },
)

import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright'
import { extractInsightPage } from '../src/insight-page.mjs'
import { parseInsightTable } from '../server/insight-sources.mjs'

const refused = { error: 'insightPage' }
const ads = 'https://admanager.noon.partners'
const vantage = 'https://vantage.noon.partners'
const seller = 'https://noon-store.noon.partners'
const browserPath = [
  process.env.CHROME_FOR_TESTING,
  '.scratch/chrome-158.0.8127.109/chrome-win64/chrome.exe',
  chromium.executablePath(),
].find((file) => file && existsSync(file))

test('page collector checks the exact secure origin before accessing the DOM', () => {
  const collect = new Function('location', 'return (' + extractInsightPage.toString() + ')()')
  for (const url of [
    'http://admanager.noon.partners',
    ads + '.example.org',
    vantage + ':444',
    'https://login.noon.partners',
    'https://other.noon.partners',
    'https://www.noon.com',
  ]) {
    assert.deepEqual(collect(new URL(url)), refused)
  }
})

// The context is offline and every navigation is fulfilled from a local string fixture.
test(
  'page collector reads one rendered NOON report and excludes hidden or unrelated data',
  { skip: browserPath ? false : 'Requires local Chromium for DOM tests' },
  async () => {
    const browser = await chromium.launch({
      executablePath: browserPath,
      headless: true,
      args: ['--disable-background-networking'],
    })
    try {
      const context = await browser.newContext({ offline: true, serviceWorkers: 'block' })
      const page = await context.newPage()
      await context.route('**/*', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'text/html',
          body: '<!doctype html><meta charset="utf-8"><body></body>',
        }),
      )
      async function read(url, markup) {
        await page.goto(url)
        await page.setContent(markup)
        return page.evaluate(extractInsightPage)
      }
      const campaign =
        '<table><thead><tr><th>Campaign Name</th><th>SKU</th><th>Customer Query Term</th><th>Target</th><th>Views</th><th>Spends</th><th>CTR</th></tr></thead><tbody><tr hidden><td>hidden</td></tr><tr><td>private</td><td>001</td><td><a href="/private">شاحن</a></td><td>private</td><td>١٢</td><td>0</td><td>9%</td></tr></tbody></table>'
      const grid =
        '<div role="grid"><div role="row"><span role="columnheader">Search Query</span><span role="columnheader">Search Query Volume</span><span role="columnheader">Rank</span><span role="columnheader">Unrelated</span></div><div role="row"><span role="gridcell">desk fan</span><span role="gridcell">500</span><span role="gridcell">3</span><span role="gridcell">private</span></div></div>'
      const ad = await read(ads, campaign + '<section style="opacity:0">' + campaign + '</section>')
      assert.deepEqual(ad, {
        source: 'noon_ads',
        matrix: [
          ['SKU', 'Query', 'Views', 'Spend'],
          ['001', 'شاحن', '١٢', '0'],
        ],
      })
      assert.equal(parseInsightTable(ad.matrix, { source: ad.source, country: 'SA' })[0].views, 12)
      const search = await read(vantage, grid)
      assert.deepEqual(search, {
        source: 'noon_search',
        matrix: [
          ['Query', 'Search Volume', 'Rank'],
          ['desk fan', '500', '3'],
        ],
      })
      assert.equal(parseInsightTable(search.matrix, { source: search.source, country: 'AE' })[0].rank, 3)
      for (const [url, markup] of [
        [seller, campaign + grid],
        [ads, campaign + campaign],
        [vantage, campaign],
        [ads, grid],
        [ads, campaign.replace('Customer Query Term', 'Target Keyword')],
        [ads, campaign.replace('Campaign Name', 'Customer Email')],
        [ads, campaign.replace('شاحن', 'someone@example.invalid')],
        [ads, campaign.replace('شاحن', '<input value="secret">')],
        [ads, campaign.replace('Views', 'Search Volume')],
        [ads, campaign.replace('<td>001', '<td colspan="2">001')],
        [ads, '<div aria-busy="true">' + campaign + '</div>'],
        [ads, '<section hidden>' + campaign + '</section>'],
        [ads, campaign.replace('<td>001', '<td style="visibility:hidden">001')],
        [ads, '<p>Query, Views, Clicks</p>'],
      ])
        assert.deepEqual(await read(url, markup), refused)
    } finally {
      await browser.close()
    }
  },
)

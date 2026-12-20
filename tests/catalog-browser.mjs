import { harness } from './harness.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import { defaults } from '../src/domain.mjs'
import { now, hash } from '../server/store.mjs'
await harness(async ({ page: p, ctx, app, base, errors }) => {
  await ctx.route('**/*', (r) => {
    const u = new URL(r.request().url())
    return u.origin === app.base || u.protocol === 'chrome-extension:' ? r.continue() : r.abort()
  })
  const token = 'offline-test-only'.padEnd(64, '-'),
    id = randomUUID(),
    db = app.store
  db.run(
    'INSERT INTO users VALUES(?,?,?,?,?,?)',
    id,
    'ui-perf@example.invalid',
    'disabled',
    'disabled',
    JSON.stringify(defaults),
    now(),
  )
  db.run('INSERT INTO sessions VALUES(?,?,?)', hash(token), id, Date.now() + 3600000)
  await app.service.call({ action: 'examples', token })
  const products = db.list(id, 'product')
  await p.evaluate((token) => chrome.storage.session.set({ marsa: token }), token)
  await p.goto(base + '/index.html#cost')
  p.setDefaultTimeout(15000)
  for (const n of [100, 1000, 10000]) {
    db.transaction(() => {
      db.run("DELETE FROM records WHERE kind='product'")
      for (let i = 0; i < n; i++) {
        const temp = { ...products[i % products.length], sourceId: 'QA-' + i }
        delete temp.id
        db.save(id, 'product', temp)
      }
    })
    await p.reload()
    await p.locator('[data-page=cost].current').waitFor()
    const results = []
    for (let i = 0; i < 5; i++) {
      await p.waitForTimeout(250)
      const ms = await p.evaluate(async (n) => {
        const start = performance.now()
        document.querySelector('[data-page=library]').click()
        const frame = () => new Promise((r) => requestAnimationFrame(r))
        do {
          await frame()
          if (performance.now() - start > 12000)
            throw Error('Render timeout: ' + document.querySelectorAll('.cards article.item').length)
        } while (
          document.querySelectorAll('.cards article.item').length !== 24 ||
          Number(document.querySelector('.catalog-grid')?.dataset.total) !== n
        )
        await frame()
        return Math.round(performance.now() - start)
      }, n)
      results.push(ms)
      await p.evaluate(() => document.querySelector('[data-page=cost]').click())
      await p.locator('[data-page=cost].current').waitFor()
    }
    console.log(
      JSON.stringify({
        n,
        results,
        median: results.slice().sort((a, b) => a - b)[2],
        errors: errors.length,
      }),
    )
    await p.locator('[data-page=library]').click()
    await p.locator('.catalog-grid[data-offset="0"]').waitFor()
    await p.getByRole('button', { name: '下一页', exact: true }).click()
    await p.locator('.catalog-grid[data-offset="24"]').waitFor()
    // An initial search timer must never undo quick navigation.
    await p.waitForTimeout(220)
    assert.equal(await p.locator('.catalog-grid').getAttribute('data-offset'), '24')
    if (n === 1000) await p.screenshot({ path: 'qa/run/v26-catalog.png', animations: 'disabled' })
    const q = p.locator('.catalog-tools input[type=search]')
    await q.fill('QA-')
    await q.fill('QA-' + (n - 1))
    await p.locator('.catalog-grid[data-total="1"][data-offset="0"]').waitFor()
    assert.equal(await p.locator('.catalog-grid article.item').count(), 1)
    await q.fill('QA-')
    await p.locator('.catalog-grid[data-total="' + n + '"]').waitFor()
    if (n === 100) {
      const dl = p.waitForEvent('download')
      await p.getByRole('button', { name: '导出 CSV', exact: true }).click()
      const file = fs.readFileSync(await (await dl).path(), 'utf8')
      assert.ok(file.includes('QA-99') && file.includes('QA-0'))
    }
    await p.locator('[data-page=cost]').click()
    await p.locator('[data-page=cost].current').waitFor()
    assert.deepEqual(errors, [])
  }
})

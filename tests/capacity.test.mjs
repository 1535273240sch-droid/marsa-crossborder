import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { randomUUID } from 'node:crypto'
import { openStore, now, hash } from '../server/store.mjs'
import { catalogRead } from '../server/catalog-read.mjs'
import { limits, slots } from '../server/capacity.mjs'
import { defaults, categories } from '../src/domain.mjs'
import { start } from '../server/http.mjs'
import { readConfig } from '../server/config.mjs'
import { transport } from '../src/transport.mjs'
import { session } from './load-server.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

function setup(s) {
  for (const id of ['A', 'B']) {
    s.run(
      'INSERT INTO users VALUES(?,?,?,?,?,?)',
      id,
      id + '@example.invalid',
      'disabled',
      'disabled',
      JSON.stringify(defaults),
      now(),
    )
    s.run('INSERT INTO sessions VALUES(?,?,?)', hash(session(id)), id, Date.now() + 3600000)
  }
}
function fixture(t) {
  const s = openStore(':memory:')
  t.after(() => s.db.close())
  setup(s)
  const read = catalogRead(s)
  const put = (more = {}) =>
    s.save('A', 'product', {
      sample: true,
      brand: '',
      oem: true,
      category: categories[0],
      score: 95,
      source: '1688',
      price: 10,
      currency: 'CNY',
      ...more,
    })
  return { s, read, put }
}
test('V26 · scoped SQL filtering, Unicode search, stable paging, sorting, classification and complete export', (t) => {
  const { s, read, put } = fixture(t)
  s.transaction(() => {
    for (let i = 0; i < 61; i++)
      put({ name: 'Café ' + i, arabic: 'كوب', sourceId: 'a' + i, score: i, saved: i % 2 === 1, price: i })
  })
  s.save('B', 'product', { name: 'Private other user' })
  const paged = [0, 24, 48].flatMap((offset) => read.page('A', { offset }).items)
  assert.equal(new Set(paged.map((x) => x.id)).size, 61)
  assert.equal(read.page('A', { query: 'CAFÉ 12' }).total, 1)
  assert.equal(read.page('A', { query: 'كوب' }).total, 61)
  assert.equal(read.page('A', { query: '%' }).total, 0)
  assert.equal(read.page('A', { query: 'private' }).total, 0)
  assert.equal(read.page('B', {}).total, 1)
  assert.equal(read.page('A', { filter: 'saved' }, true).items.length, 30)
  assert.equal(read.page('A', { category: categories[1] }).total, 0)
  assert.equal(read.page('A', { sort: 'sortPrice' }).items[0].price, 0)
  assert.equal(read.page('A', { sort: 'sortScore' }).items[0].score, 60)
  assert.equal(read.page('A', { view: 'supply', filter: 'yes' }).total, 61)
  assert.equal(read.page('A', { offset: 999 }).offset, 48)
  for (const d of [
    { sort: '-1' },
    { view: 'other' },
    { offset: -1 },
    { query: [] },
    { filter: 'yes' },
    { query: 'x'.repeat(301) },
  ])
    assert.throws(() => read.page('A', d), { publicCode: 'invalid' })
})
test('V26 · cache hits, expiry without writes, rollback, user preferences, upsert and deletion invalidate reads', async (t) => {
  const { s, read, put } = fixture(t)
  const product = put({ name: 'first', recommended: true, unread: true })
  const original = read.page('A', {})
  assert.equal(read.page('A', {}).revision, original.revision)
  assert.ok(read.stats().hits > 0)
  assert.throws(
    () =>
      s.transaction(() => {
        put({ name: 'rolled back' })
        assert.equal(read.page('A', {}).total, 2)
        throw Error('rollback')
      }),
    /rollback/,
  )
  assert.equal(read.page('A', {}).total, 1)
  put({ ...product, name: 'renamed' })
  assert.equal(read.page('A', {}).items[0].name, 'renamed')
  assert.equal(read.page('A', { view: 'hot', filter: 'unread' }).total, 1)
  s.run('UPDATE users SET prefs=? WHERE id=?', JSON.stringify({ ...defaults, categories: [] }), 'A')
  assert.equal(read.page('A', { view: 'hot' }).total, 0)
  s.remove('A', 'product', product.id)
  put({ takenDown: true })
  put({ expiresAt: new Date(Date.now() + 200).toISOString() })
  assert.equal(read.page('A', {}).total, 1)
  await sleep(230)
  assert.equal(read.page('A', {}).total, 0)
  for (let i = 0; i < 2100; i++) read.page('A', { query: 'q' + i })
  assert.ok(read.stats().entries <= 2048 && read.stats().estimatedBytes <= 24 * 1024 * 1024)
})
test('V26 · task progress only, no full refresh on unrelated write, no cross-account invalidation', (t) => {
  const { s, read, put } = fixture(t)
  const job = s.save('A', 'job', { status: 'working', progress: 10 })
  const a = read.activity('A')
  assert.equal(a.jobs.length, 1)
  s.save('B', 'job', { status: 'queued' })
  put()
  assert.equal(read.activity('A', a.revision).unchanged, true)
  s.save('A', 'job', { ...job, status: 'done' })
  const b = read.activity('A', a.revision)
  assert.equal(b.jobs.length, 0)
  assert.notEqual(b.revision, a.revision)
  assert.equal(read.activity('A', null, 'studio').jobs[0].status, 'done')
})
test('V26 · account budgets, recovery, FIFO admission and queue timeout', async () => {
  let clock = 0
  const l = limits(() => clock)
  assert.ok(l.take('A', 1))
  assert.ok(!l.take('A', 1))
  assert.ok(l.take('B', 1))
  clock += 60001
  assert.ok(l.take('A', 1))
  const acquire = slots(1, 1, 40)
  const release = await acquire()
  const next = acquire()
  assert.throws(() => acquire(), { publicCode: 'aBusy' })
  release()
  const done = await next
  await assert.rejects(acquire(), { publicCode: 'aBusy' })
  done()
  ;(await acquire())()
})
test('V26 · shared IP limits distinguish individual users, compact results and safe metrics', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'marsa-capacity-'))
  const config = readConfig(path.join(dir, 'none'), { isolated: true })
  config.publicOrigin = 'https://load.example.invalid'
  const app = await start({ dir, config, port: 0, schedule: false })
  t.after(async () => {
    await app.stop()
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  })
  setup(app.store)
  const call = transport(app.base, { pin: async () => null })
  app.store.save('A', 'product', { name: 'exclusive-A' })
  const a = await call('state', { mode: 'workbench' }, session('A'))
  assert.equal(a.catalog.total, 1)
  assert.deepEqual(a.products, [])
  const picker = await call('state', { mode: 'workbench', picker: true }, session('A'))
  assert.equal(picker.products.length, 1)
  assert.deepEqual(
    (
      await call(
        'state',
        { mode: 'workbench', picker: true, revision: picker.catalog.revision },
        session('A'),
      )
    ).products,
    [],
  )
  const responses = await Promise.allSettled(
    Array.from({ length: 150 }, () => call('me', {}, session('A'))),
  )
  assert.ok(responses.some((r) => r.reason?.code === 'rateLimited'))
  assert.equal((await call('me', {}, session('B'))).id, 'B')
  const health = app.report()
  assert.ok(health.limited > 0)
  assert.doesNotMatch(JSON.stringify(health), /exclusive-A|@example|isolated-load|access_token/)
  assert.equal((await fetch(app.base + '/metrics')).status, 404)
})

import { checkRuntime } from '../scripts/ops.mjs'
import { snapshot, restore } from '../scripts/backup.mjs'
import { fork } from 'node:child_process'
import { once } from 'node:events'

test(
  'V26 · process loss with uncommitted data, restart, verified recovery, snapshots and alert checks',
  { timeout: 18000 },
  async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'marsa-wal-'))
    const child = fork(new URL('./recovery-child.mjs', import.meta.url), ['recovery', dir])
    let app
    t.after(async () => {
      if (child.connected) child.kill()
      await app?.stop()
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
    })
    const [msg] = await once(child, 'message')
    assert.equal(msg, 'ready')
    const gone = once(child, 'exit')
    child.kill('SIGKILL')
    await gone
    const config = readConfig(path.join(dir, 'none'), { isolated: true })
    app = await start({ dir, config, port: 0, schedule: false })
    assert.equal(app.store.first('PRAGMA quick_check').quick_check, 'ok')
    const state = await app.service.call({ token: session('A'), action: 'state' })
    assert.equal(state.products.length, 200)
    assert.ok(state.products.every((p) => p.name.startsWith('committed')))
    assert.equal(state.shipments[0].status, 'failed')
    assert.equal(state.shipments[0].error, 'interrupted')
    const metrics = path.join(dir, 'metrics.json')
    fs.writeFileSync(metrics, JSON.stringify({ ...app.report(), at: Date.now() }))
    assert.ok(checkRuntime(dir).warnings.includes('backup-overdue'))
    const file = await snapshot(dir)
    assert.ok(!checkRuntime(dir).warnings.includes('backup-overdue'))
    assert.ok(checkRuntime(dir, Date.now() + 180000).warnings.includes('metrics-stale'))
    const dest = path.join(dir, 'restored')
    await restore(dest, file)
    const second = openStore(path.join(dest, 'marsa.sqlite'))
    try {
      assert.equal(second.list('A', 'product').length, 200)
      assert.equal(second.first('SELECT count(*) AS n FROM sessions').n, 0)
      assert.equal(second.first('PRAGMA integrity_check').integrity_check, 'ok')
    } finally {
      second.db.close()
    }
  },
)

import assert from 'node:assert/strict'
import test from 'node:test'
import { openStore, hash, now } from '../server/store.mjs'
import { sheetWrites } from '../server/sheet-writes.mjs'
import { makeService } from '../server/service.mjs'
import { defaults, starting } from '../src/domain.mjs'

function fixture(t) {
  const s = openStore(':memory:')
  t.after(() => s.db.close())
  const users = ['A', 'B']
  for (const id of users) {
    s.run(
      "INSERT INTO users VALUES(?,?,'disabled','disabled',?,?)",
      id,
      id + '@example.invalid',
      JSON.stringify(defaults),
      now(),
    )
    s.run('INSERT INTO sessions VALUES(?,?,?)', hash(id.repeat(64)), id, Date.now() + 60000)
  }
  return s
}
test('Cost writes · 130 saves share three transactions, one savepoint failure does not affect other owners', async (t) => {
  const s = fixture(t)
  let commits = 0
  const batch = sheetWrites({
    ...s,
    transaction(fn) {
      const out = s.transaction(fn)
      commits++
      return out
    },
  })
  const results = await Promise.allSettled(
    Array.from({ length: 130 }, (_, i) =>
      batch.save(() => {
        const owner = i % 2 ? 'B' : 'A'
        const item = s.save(owner, 'sheet', { name: 'Q' + i })
        s.audit(owner, item.id, 'sheetSaved')
        if (i === 5) throw Error('fixture rollback')
        return item.id
      }),
    ),
  )
  assert.equal(commits, 3)
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 129)
  assert.equal(results[5].status, 'rejected')
  assert.equal(s.list('A', 'sheet').length, 65)
  assert.equal(s.list('B', 'sheet').length, 64)
  assert.ok(!s.list('B', 'sheet').some((x) => x.name === 'Q5'))
  assert.equal(s.first("SELECT COUNT(*) n FROM audit WHERE action='sheetSaved'").n, 129)
  assert.ok(!s.db.isTransaction)
  batch.close()
})
test('Cost writes · a failed outer commit cannot return partial success, shutdown flushes pending work', async (t) => {
  const s = fixture(t)
  const batch = sheetWrites({
    ...s,
    transaction(fn) {
      s.transaction(() => {
        fn()
        throw Error('synthetic commit failure')
      })
    },
  })
  const jobs = ['A', 'B'].map((owner) => batch.save(() => s.save(owner, 'sheet', { name: 'draft' })))
  batch.close()
  assert.ok((await Promise.allSettled(jobs)).every((r) => r.status === 'rejected'))
  assert.equal(s.first("SELECT count(*) n FROM records WHERE kind='sheet'").n, 0)
  const next = sheetWrites(s)
  const done = next.save(() => s.save('A', 'sheet', { name: 'kept' }))
  next.close()
  assert.equal((await done).name, 'kept')
  assert.throws(
    () => next.save(() => true),
    (e) => e.publicCode === 'offline',
  )
  assert.equal(s.first('PRAGMA integrity_check').integrity_check, 'ok')
})
test('Cost writes · expiry or deletion during queue wait cannot save on another session or restore a removed sheet', async (t) => {
  const s = fixture(t)
  const app = makeService(s, {})
  try {
    const data = {
      ...starting,
      price: 12,
      weight: 1,
      length: 3,
      width: 5,
      height: 10,
      rate: 0.5,
      perKg: 19,
      name: 'Fixture',
    }
    const save = (owner, extra = {}) =>
      app.call({ action: 'saveSheet', data: { ...data, ...extra }, token: owner.repeat(64) })
    const current = await save('A')
    const all = Promise.allSettled([save('A', { id: current.id }), save('B'), save('A')])
    s.remove('A', 'sheet', current.id)
    s.run("DELETE FROM sessions WHERE owner='B'")
    const results = await all
    assert.equal(results[0].reason.publicCode, 'forbidden')
    assert.equal(results[1].reason.publicCode, 'unauthorized')
    assert.equal(results[2].status, 'fulfilled')
    assert.equal(s.list('A', 'sheet').length, 1)
    assert.equal(s.list('B', 'sheet').length, 0)
    assert.notEqual(s.list('A', 'sheet')[0].id, current.id)
  } finally {
    app.shutdown()
  }
})

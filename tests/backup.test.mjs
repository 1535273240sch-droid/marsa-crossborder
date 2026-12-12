import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { openStore, now } from '../server/store.mjs'
import { restore, snapshot } from '../scripts/backup.mjs'
test('Verified backup from running WAL database, session exclusion, integrity guard, rollback and undo', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'marsa-backup-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'marsa.sqlite')
  const s = openStore(file)
  s.run('INSERT INTO users VALUES(?,?,?,?,?,?)', 'u', 'a@example.org', 'hash', 'hash', '{}', now())
  s.run('INSERT INTO sessions VALUES(?,?,?)', 'test', 'u', Date.now() + 60000)
  const m = s.putMedia('u', Buffer.from('test image data'))
  const old = await snapshot(dir)
  s.save('u', 'product', { name: 'after backup' })
  s.db.close()
  const previous = await restore(dir, old)
  const db = openStore(file)
  assert.equal(db.list('u', 'product').length, 0)
  assert.equal(db.rows('SELECT * FROM sessions').length, 0)
  assert.equal(db.media('u', m).bytes.toString(), 'test image data')
  db.db.close()
  await restore(dir, previous)
  fs.appendFileSync(old, 'test')
  await assert.rejects(restore(dir, old), /校验/)
  const undone = openStore(file)
  assert.equal(undone.list('u', 'product').length, 1)
  undone.db.close()
})

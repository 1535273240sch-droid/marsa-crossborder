import { openStore, now, hash } from '../server/store.mjs'
import path from 'node:path'
import { defaults } from '../src/domain.mjs'
import { session } from './load-server.mjs'
if (process.send && process.argv[2] === 'recovery') {
  const db = openStore(path.join(process.argv[3], 'marsa.sqlite'))
  db.run(
    'INSERT INTO users VALUES(?,?,?,?,?,?)',
    'A',
    'a@example.invalid',
    'disabled',
    'disabled',
    JSON.stringify(defaults),
    now(),
  )
  db.run('INSERT INTO sessions VALUES(?,?,?)', hash(session('A')), 'A', Date.now() + 3600000)
  db.transaction(() => {
    for (let i = 0; i < 200; i++) db.save('A', 'product', { name: 'committed ' + i })
    db.save('A', 'shipment', { status: 'syncing' })
  })
  db.db.exec('BEGIN IMMEDIATE')
  db.save('A', 'product', { name: 'uncommitted' })
  process.send('ready')
  setInterval(() => {}, 1000)
}

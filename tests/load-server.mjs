import { start } from '../server/http.mjs'
import { readConfig } from '../server/config.mjs'
import { randomUUID } from 'node:crypto'
import { hash, now } from '../server/store.mjs'
import { defaults } from '../src/domain.mjs'
import { monitorEventLoopDelay } from 'node:perf_hooks'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
export const session = (i) => ('isolated-load-test-only-' + i).padEnd(64, '-')
if (process.send && process.argv[2] === 'fixture') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'marsa-bench-'))
  const config = readConfig(path.join(dir, 'no-config.json'), { isolated: true })
  const app = await start({ port: 0, dir, config, schedule: process.argv[3] === 'scheduled' })
  const db = app.store
  const hist = monitorEventLoopDelay({ resolution: 10 })
  hist.enable()
  let stopped = false
  async function stop() {
    if (stopped) return
    stopped = true
    hist.disable()
    await app.stop()
    if (path.dirname(dir) === path.resolve(os.tmpdir()) && path.basename(dir).startsWith('marsa-bench-'))
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
    process.exit(0)
  }
  process.once('disconnect', stop)
  const accounts = []
  db.transaction(() => {
    for (let i = 0; i < 200; i++) {
      const id = randomUUID()
      db.run(
        'INSERT INTO users VALUES(?,?,?,?,?,?)',
        id,
        'bench-' + i + '@example.invalid',
        'disabled',
        'disabled',
        JSON.stringify(defaults),
        now(),
      )
      db.run('INSERT INTO sessions VALUES(?,?,?)', hash(session(i)), id, Date.now() + 30 * 3600000)
      accounts.push(id)
    }
  })
  await app.service.call({ action: 'examples', token: session(0) })
  const samples = db.list(accounts[0], 'product')
  if (!samples.length) throw Error('Missing samples')
  let peak = 0
  const sample = () => {
    peak = Math.max(peak, process.memoryUsage.rss())
  }
  setInterval(sample, 100).unref()
  process.on('message', (m) => {
    if (m === 'stop') return stop()
    if (m === 'hosted') config.publicOrigin = 'https://load.example.invalid'
    if (m.size) {
      const add = db.db.prepare('INSERT INTO records VALUES(?,?,?,?,?,?,?)')
      db.transaction(() => {
        db.run('DELETE FROM records')
        db.run('DELETE FROM audit')
        const rows = Array.from({ length: m.size }, (_, j) => {
          const data = { ...samples[j % samples.length], sourceId: 'QA-' + j }
          delete data.id
          delete data.created
          delete data.updated
          return JSON.stringify(data)
        })
        for (const id of accounts.slice(0, m.n)) {
          const created = now()
          for (let j = 0; j < m.size; j++)
            add.run(randomUUID(), id, 'product', 'QA-' + j, rows[j], created, created)
        }
      })
    }
    sample()
    process.send({
      sheets: db.first("SELECT COUNT(*) AS n FROM records WHERE kind='sheet'").n,
      peakMiB: Math.ceil(peak / 1048576),
      rssMiB: Math.ceil(process.memoryUsage.rss() / 1048576),
      loopMaxMs: Math.round(hist.max / 1e6),
      cache: app.service.cacheStats?.(),
      ...(m === 'check' ? { integrity: db.first('PRAGMA quick_check').quick_check } : {}),
    })
    hist.reset()
    peak = 0
  })
  process.send(app.base)
}

import { fail, strict } from './store.mjs'

// SQLite FULL sync can take much longer than the cost calculation. Keep one durable
// commit for nearby saves, with a savepoint per work item. Never reply before COMMIT.
// Only synchronous operations over this database may be submitted.
export function sheetWrites(s) {
  let pending = []
  let timer
  let closed = false
  const flush = () => {
    clearTimeout(timer)
    timer = null
    if (!pending.length) return
    const group = pending
    pending = []
    try {
      s.transaction(() => {
        for (const job of group) {
          s.db.exec('SAVEPOINT marsa_sheet')
          try {
            job.result = job.write()
            strict(!job.result?.then, 'invalid')
          } catch (error) {
            s.db.exec('ROLLBACK TO marsa_sheet')
            job.failed = true
            job.error = error
          }
          s.db.exec('RELEASE marsa_sheet')
        }
      })
    } catch (error) {
      for (const job of group) job.reject(error)
      return
    }
    for (const job of group) {
      if (job.failed) job.reject(job.error)
      else job.resolve(job.result)
    }
  }
  const save = (write) => {
    if (closed) fail('offline')
    return new Promise((resolve, reject) => {
      pending.push({ write, resolve, reject })
      if (pending.length >= 64) flush()
      else if (!timer) timer = setTimeout(flush, 12)
    })
  }
  return {
    save,
    close() {
      closed = true
      flush()
    },
  }
}

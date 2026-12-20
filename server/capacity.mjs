import { monitorEventLoopDelay } from 'node:perf_hooks'
import { fail } from './store.mjs'

export function limits(clock = Date.now) {
  const buckets = new Map()
  function take(name, capacity, perMinute = capacity) {
    const now = clock()
    let b = buckets.get(name)
    if (!b) {
      if (buckets.size >= 30000) return false
      b = { left: capacity, at: now }
      buckets.set(name, b)
    }
    b.left = Math.min(capacity, b.left + (Math.max(0, now - b.at) * perMinute) / 60000)
    b.at = now
    if (b.left < 1) return false
    b.left--
    return true
  }
  function sweep() {
    for (const [name, b] of buckets) if (clock() - b.at > 120000) buckets.delete(name)
  }
  return { take, sweep }
}

// External model calls are I/O bound. Limit both active requests and queue age.
export function slots(max, depth, waitMs) {
  let active = 0
  const queue = []
  function release() {
    const head = queue.shift()
    if (head) {
      clearTimeout(head.timer)
      head.resolve(release)
    } else active--
  }
  return () => {
    if (active < max) {
      active++
      return Promise.resolve(release)
    }
    if (queue.length >= depth) fail('aBusy')
    return new Promise((resolve, reject) => {
      const entry = { resolve }
      entry.timer = setTimeout(() => {
        queue.splice(queue.indexOf(entry), 1)
        reject(Object.assign(Error('aBusy'), { publicCode: 'aBusy' }))
      }, waitMs)
      queue.push(entry)
    })
  }
}
export function telemetry() {
  const loop = monitorEventLoopDelay({ resolution: 20 })
  loop.enable()
  let active = 0,
    peak = 0,
    errors = 0,
    limited = 0,
    finished = 0,
    aborted = 0
  const times = new Float64Array(2048)
  function record(res) {
    const start = performance.now()
    peak = Math.max(++active, peak)
    res.once('close', () => {
      active--
      if (!res.writableFinished) aborted++
      if (res.statusCode >= 500) errors++
      if (res.statusCode === 429) limited++
      times[finished++ % times.length] = performance.now() - start
    })
  }
  function report() {
    const sorted = times.slice(0, Math.min(times.length, finished)).sort()
    return {
      active,
      peak,
      finished,
      errors,
      limited,
      aborted,
      p95Ms: Math.round(sorted[Math.ceil(sorted.length * 0.95) - 1] || 0),
      eventLoopP99Ms: Math.round(loop.percentile(99) / 1e6),
      rssMiB: Math.round(process.memoryUsage.rss() / 1048576),
      uptimeSeconds: Math.floor(process.uptime()),
    }
  }
  return { record, report, stop: () => loop.disable() }
}

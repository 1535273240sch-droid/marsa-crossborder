import { fork } from 'node:child_process'
import { strict } from './store.mjs'

// Reuse a single, isolated native image engine to keep memory predictable.
// The durable queue and all database access stay in the service process.
export function renderPool() {
  let worker,
    active,
    idle,
    closed = false
  const waiting = []
  function stop() {
    clearTimeout(idle)
    const w = worker
    worker = null
    if (w) w.kill()
  }
  function settle(error, value) {
    if (!active) return
    clearTimeout(active.timer)
    const task = active
    active = null
    if (error) task.reject(Object.assign(Error(error), { publicCode: error }))
    else task.resolve(value)
    if (!closed) {
      if (waiting.length) queueMicrotask(next)
      else idle = setTimeout(stop, 30000).unref()
    }
  }
  function launch() {
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([k]) =>
        /^(SYSTEMROOT|WINDIR|TEMP|TMP|PATH|HOME|LANG|LD_LIBRARY_PATH|FONTCONFIG_PATH)$/i.test(k),
      ),
    )
    const w = fork(new URL('./render-child.mjs', import.meta.url), [], {
      env,
      execArgv: ['--no-warnings'],
      windowsHide: true,
      serialization: 'advanced',
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    })
    const lost = () => {
      if (w === worker) {
        stop()
        settle('renderError')
      }
    }
    w.on('error', lost)
    w.on('exit', lost)
    w.on('message', (msg) => {
      if (w !== worker || !active) return
      if (msg.progress != null) {
        try {
          active.progress(msg.progress)
        } catch {
          lost()
        }
      } else settle(msg.error, msg.value)
    })
    return w
  }
  function next() {
    if (closed || active || !waiting.length) return
    clearTimeout(idle)
    active = waiting.shift()
    const task = active
    try {
      worker ??= launch()
      task.timer = setTimeout(() => {
        stop()
        settle('timeout')
      }, 90000)
      worker.send({ job: task.job, inputs: task.inputs }, (err) => {
        if (err && active === task) {
          stop()
          settle('renderError')
        }
      })
    } catch {
      stop()
      settle('renderError')
    }
  }
  function submit(job, inputs, progress) {
    strict(!closed && waiting.length < 3, 'queueFull')
    return new Promise((resolve, reject) => {
      waiting.push({ job, inputs, progress, resolve, reject })
      next()
    })
  }
  function close() {
    closed = true
    stop()
    settle('interrupted')
    for (const task of waiting.splice(0))
      task.reject(Object.assign(Error('interrupted'), { publicCode: 'interrupted' }))
  }
  return { submit, close }
}

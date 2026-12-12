import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { directory } from '../server/config.mjs'

// File-based local stop requests apply to this copy and this run only.
const instance = path.join(directory, 'instance.id')
function flag(id) {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw Error('Invalid service identifier')
  return path.join(directory, 'stop-' + id)
}
export function listenForStop(app) {
  const id = randomUUID(),
    request = flag(id)
  fs.writeFileSync(instance, id, { mode: 0o600 })
  let closing = false
  const stop = async () => {
    if (closing) return
    closing = true
    clearInterval(timer)
    await app.stop()
    if (fs.existsSync(instance) && fs.readFileSync(instance, 'utf8') === id) fs.unlinkSync(instance)
    if (fs.existsSync(request)) fs.unlinkSync(request)
    process.exit(0)
  }
  const timer = setInterval(() => {
    if (fs.existsSync(request)) stop()
  }, 1000)
  timer.unref()
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
}
if (import.meta.main) {
  if (!fs.existsSync(instance)) {
    console.log('此目录下没有正在运行的泊岸服务。')
  } else {
    const id = fs.readFileSync(instance, 'utf8')
    fs.writeFileSync(flag(id), 'stop')
    for (let i = 0; i < 80 && fs.existsSync(instance); i++) await delay(100)
    if (fs.existsSync(instance)) {
      console.log('已请求停止。服务可能已退出或仍在处理请求，请检查启动窗口。')
      process.exitCode = 1
    } else console.log('泊岸服务已关闭。')
  }
}

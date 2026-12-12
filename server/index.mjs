import { start } from './http.mjs'
import { listenForStop } from '../scripts/lifecycle.mjs'
try {
  const app = await start()
  console.log('泊岸 MARSA   |   ' + app.base)
  console.log('本地服务已启动。使用期间请保留此窗口，按 Ctrl+C 停止。')
  listenForStop(app)
} catch (e) {
  console.error(
    e.code === 'EADDRINUSE'
      ? '端口 47821 已占用，请检查是否已经启动泊岸服务。'
      : '启动失败，请核对运行环境与配置文件。 ' + (e.code || e.name),
  )
  process.exitCode = 1
}

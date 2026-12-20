import { start } from '../server/http.mjs'
import { execFile } from 'node:child_process'
import path from 'node:path'
import { directory, appVersion, unpackedId } from '../server/config.mjs'
import { listenForStop } from './lifecycle.mjs'
const url = 'http://127.0.0.1:47821/'
const open = () => {
  if (process.platform === 'win32' && !process.argv.includes('--no-open')) {
    execFile(
      path.join(process.env.SystemRoot, 'System32', 'rundll32.exe'),
      ['url.dll,FileProtocolHandler', url],
      { windowsHide: true },
      (e) => {
        if (e) console.log('请在浏览器打开 ' + url)
      },
    )
  }
}
try {
  const app = await start()
  console.log('\n  泊岸 MARSA ' + appVersion + '  ·  本地服务已就绪\n')
  console.log('  工作台   ' + url)
  console.log('  插件目录 ' + path.resolve('dist'))
  console.log('  数据目录 ' + directory)
  console.log('\n  使用过程中请保留此窗口，停止服务请按 Ctrl+C。')
  console.log('  أول استخدام؟ افتح ملف دليل التثبيت المرفق. اترك هذه النافذة مفتوحة.')
  open()
  listenForStop(app)
} catch (e) {
  if (e.code === 'EADDRINUSE') {
    try {
      const response = await fetch(url + 'health', { signal: AbortSignal.timeout(2500), redirect: 'error' })
      if (response.ok && (await response.text()) === 'Marsa/2') {
        if (
          response.headers.get('x-marsa-version') !== appVersion ||
          response.headers.get('x-marsa-install') !== unpackedId()
        ) {
          console.error(
            '检测到其他版本或其他目录的泊岸服务。请先在旧目录备份数据、停止泊岸，再从本目录启动 ' +
              appVersion +
              '。没有切换或更改原服务。',
          )
          console.error(
            'خدمة أخرى قيد التشغيل. انسخ البيانات احتياطياً وأوقف النسخة السابقة ثم شغّل هذا الإصدار.',
          )
          process.exit(1)
        }
        console.log('泊岸本地服务已在运行。 ' + url)
        open()
        process.exit(0)
      }
    } catch {}
    console.error('端口 47821 已被占用。请关闭冲突的程序再启动。')
  } else
    console.error(
      '启动失败，请检查是否完整解压、目录可写，以及 config.local.json 的配置。',
      e.code || e.name,
    )
  process.exitCode = 1
}

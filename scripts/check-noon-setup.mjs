import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { directory, readConfig } from '../server/config.mjs'

// Counts only. Never issue network calls, decode grants or print identifiers/secrets.
function check() {
  console.log('泊岸 · NOON 接入预检（离线）')
  const config = readConfig()
  const cfg = config.noonOAuth
  if (!cfg) {
    console.log('未启用 NOON OAuth。请管理员配置已获批的应用、HTTPS 回调和店铺映射。')
    console.log('已有静态服务账号配置数 ' + config.noonAccounts.length + '，与 OAuth 授权分开。')
    return 2
  }
  console.log('应用配置格式和本机密钥来源检查通过。')
  console.log(
    '登记范围 ' +
      cfg.stores.length +
      ' 项，含财务报表配置 ' +
      cfg.stores.filter((t) => t.financeReports.length).length +
      ' 项。',
  )
  const file = join(directory, 'marsa.sqlite')
  if (!existsSync(file)) {
    console.log('尚未找到本机工作台数据库，请先启动服务并注册账号。')
    return 2
  }
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    const users = [...new Set(cfg.stores.map((x) => x.owner))]
    const user = db.prepare('SELECT 1 FROM users WHERE id=?')
    const valid = users.filter((id) => user.get(id))
    console.log('工作台账号匹配数 ' + valid.length + ' / ' + users.length + '。')
    console.log('请在「店铺管理」由卖家本人授权，按实际回执逐项验收。')
    return valid.length === users.length ? 0 : 2
  } finally {
    db.close()
  }
}
try {
  process.exitCode = check()
} catch {
  console.error('配置或本地文件检查失败。请管理员核对配置结构、所需环境变量和文件权限。')
  process.exitCode = 1
}
console.log('未访问 NOON，无法判断审批、回调连通性或业务权限。详见 docs/NOON授权与同步2.7.md。')

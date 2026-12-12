import { resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { directory } from '../server/config.mjs'
import { openStore } from '../server/store.mjs'
import { initTeams, issueVoucher } from '../server/team.mjs'
const file = resolve(directory, 'marsa.sqlite')
if (!existsSync(file)) throw Error('请先启动服务创建数据库')
const s = openStore(file)
try {
  initTeams(s)
  const days = Number(process.argv[2] || 30)
  const voucher = issueVoucher(s, days)
  console.log('商业版天数', days, '· 兑换码 7 天内一次有效，请单独安全保存')
  console.log(voucher)
} finally {
  s.db.close()
}

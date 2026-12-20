import fs from 'node:fs'
import path from 'node:path'
import net from 'node:net'
import crypto from 'node:crypto'
import { DatabaseSync, backup } from 'node:sqlite'
import { directory } from '../server/config.mjs'
async function digest(file) {
  const sha = crypto.createHash('sha256')
  for await (const block of fs.createReadStream(file)) sha.update(block)
  return sha.digest('hex')
}
function check(db) {
  if (
    db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
    db.prepare('PRAGMA user_version').get().user_version !== 1 ||
    db.prepare('PRAGMA foreign_key_check').get() ||
    db.prepare("SELECT name FROM sqlite_master WHERE type='trigger'").get()
  )
    throw Error('备份格式或数据完整性错误')
  for (const table of ['users', 'sessions', 'records', 'media', 'audit', 'receipts'])
    db.prepare('SELECT 1 FROM ' + table + ' LIMIT 1').get()
}
export async function snapshot(dir = directory) {
  const source = path.join(dir, 'marsa.sqlite')
  if (!fs.existsSync(source)) throw Error('尚未创建数据库')
  const folder = path.join(dir, 'backups')
  fs.mkdirSync(folder, { recursive: true })
  const target = path.join(
    folder,
    'marsa-' +
      new Date().toISOString().replace(/[:.]/g, '-') +
      '-' +
      crypto.randomBytes(2).toString('hex') +
      '.sqlite',
  )
  const input = new DatabaseSync(source, { readOnly: true })
  try {
    await backup(input, target)
  } finally {
    input.close()
  }
  const output = new DatabaseSync(target)
  try {
    output.exec('PRAGMA journal_mode=DELETE; DELETE FROM sessions;')
    if (output.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='invites'").get())
      output.exec('DELETE FROM invites; DELETE FROM vouchers WHERE used_at IS NULL;')
    // Meta credentials and personal data cannot be restored after revocation.
    output.exec(
      'DROP TABLE IF EXISTS meta_events; DROP TABLE IF EXISTS meta_accounts; DROP TABLE IF EXISTS meta_revocations; DROP TABLE IF EXISTS noon_grants; VACUUM;',
    )
    check(output)
  } finally {
    output.close()
  }
  fs.writeFileSync(target + '.sha256', (await digest(target)) + '\n', { flag: 'wx' })
  return target
}
export async function restore(dir, source) {
  const file = path.resolve(source)
  if (
    !file.endsWith('.sqlite') ||
    (await digest(file)) !== fs.readFileSync(file + '.sha256', 'utf8').trim()
  )
    throw Error('备份校验未通过')
  const backupDb = new DatabaseSync(file, { readOnly: true })
  try {
    check(backupDb)
  } finally {
    backupDb.close()
  }
  const target = path.join(dir, 'marsa.sqlite')
  if (target === file) throw Error('请指定独立的备份文件')
  fs.mkdirSync(dir, { recursive: true })
  let previous
  if (fs.existsSync(target)) {
    previous = await snapshot(dir)
    const db = new DatabaseSync(target)
    try {
      if (db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get().busy) throw Error('数据库正在使用')
      db.exec('PRAGMA journal_mode=DELETE;')
    } finally {
      db.close()
    }
  }
  if (fs.existsSync(target + '-wal') || fs.existsSync(target + '-shm')) throw Error('请先关闭服务')
  const temp = path.join(dir, 'restoring-' + crypto.randomUUID() + '.sqlite')
  fs.copyFileSync(file, temp, fs.constants.COPYFILE_EXCL)
  if ((await digest(temp)) !== (await digest(file))) throw Error('复制校验失败')
  const staged = new DatabaseSync(temp)
  try {
    check(staged)
    staged.exec(
      'DELETE FROM sessions; DROP TABLE IF EXISTS meta_events; DROP TABLE IF EXISTS meta_accounts; DROP TABLE IF EXISTS meta_revocations; DROP TABLE IF EXISTS noon_grants;',
    )
  } finally {
    staged.close()
  }
  fs.renameSync(temp, target)
  return previous
}
async function run() {
  if (process.argv[2] === 'restore') {
    if (!process.argv[3] || process.argv[4] !== '--confirm')
      throw Error('用法：node scripts/backup.mjs restore <备份路径> --confirm')
    const lock = net.createServer()
    await new Promise((ok, no) =>
      lock.once('error', () => no(Error('请先关闭本地服务'))).listen(47821, '127.0.0.1', ok),
    )
    try {
      const old = await restore(directory, process.argv[3])
      console.log('恢复成功。请重启服务并重新登录。', old ? '原数据库备份在 ' + old : '')
    } finally {
      lock.close()
    }
  } else console.log('备份校验成功', await snapshot())
}
if (import.meta.main)
  run().catch((e) => {
    console.error(e.message)
    process.exitCode = 1
  })

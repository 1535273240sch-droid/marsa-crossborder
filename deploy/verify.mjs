import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readConfig, root } from '../server/config.mjs'
import { validateHost } from './configure.mjs'
export function checkSite(config, manifest, env) {
  if (!config.publicOrigin) throw Error('origin')
  const host = validateHost(new URL(config.publicOrigin).hostname)
  if (
    config.publicOrigin !== 'https://' + host ||
    manifest.host_permissions?.join() !== config.publicOrigin + '/*' ||
    !manifest.content_security_policy?.extension_pages?.includes(config.publicOrigin + ';')
  )
    throw Error('origin')
  if (
    !env.MARSA_SIGNUP_CODE ||
    env.MARSA_SIGNUP_CODE.trim().length < 20 ||
    /replace|sample|example|change.?me/i.test(env.MARSA_SIGNUP_CODE)
  )
    throw Error('signup')
  const cfg = config.noonOAuth
  if (!cfg) return false
  if (env.MARSA_NOON_ACTIVE_CONFIRMED !== '1') throw Error('approval')
  const callback = validateHost(new URL(cfg.origin).hostname)
  if (
    callback === host ||
    cfg.origin !== 'https://' + callback ||
    cfg.origin === config.meta?.origin ||
    /REPLACE_|^SAMPLE/i.test(cfg.clientId) ||
    cfg.stores.some(
      (t) =>
        t.owner === '00000000-0000-4000-a000-000000000000' ||
        [t.store, t.project, t.warehouse].some((s) => /SAMPLE/i.test(s)) ||
        t.financeReports.some(
          (r) => /REPLACE_/i.test(r.code) || r.hosts.some((h) => h.endsWith('.invalid')),
        ),
    )
  )
    throw Error('oauth')
  return true
}
export function verify() {
  if (Number(process.versions.node.split('.')[0]) !== 24) throw Error('runtime')
  const { MARSA_DATA: dir, MARSA_CONFIG: file } = process.env
  if (
    !file ||
    !dir ||
    !fs.existsSync(file) ||
    !path.isAbsolute(file) ||
    !path.isAbsolute(dir) ||
    !fs.statSync(dir).isDirectory()
  )
    throw Error('paths')
  const external = (p) => {
    const rel = path.relative(fs.realpathSync(root), fs.realpathSync(p))
    if (!(rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel))) throw Error('internal')
  }
  const secure = (p) => {
    external(p)
    if (process.platform !== 'win32' && fs.statSync(p).mode & 0o007) throw Error('mode')
  }
  secure(file)
  secure(dir)
  fs.accessSync(dir, fs.constants.W_OK | fs.constants.R_OK)
  const config = readConfig(file)
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'dist', 'manifest.json'), 'utf8'))
  const ok = checkSite(config, manifest, process.env)
  if (ok) secure(process.env[config.noonOAuth.integratorFileEnv])
  return ok
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const ok = verify()
    console.log('站点与插件域名一致，基础配置检查通过。')
    console.log(
      ok
        ? 'NOON 配置格式检查通过。请继续检查账号映射、Active 审批和实际回调。'
        : '尚未配置 NOON。可以启动工作台，授权保持关闭。',
    )
    console.log('仅做离线检查，未连接外部平台或验证证书。')
    if (!ok && !process.argv.includes('--startup')) process.exitCode = 2
  } catch {
    console.error('部署预检失败。请核对 Node 24、外部目录与权限、正式域名、注册邀请码及接入配置。')
    process.exitCode = 1
  }
}

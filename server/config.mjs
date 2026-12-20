import { noonOAuthConfig } from './noon-oauth-config.mjs'
import { metaConfig } from './meta-graph.mjs'
import { marketConfig } from './market-live.mjs'
import { providers } from './ai-model.mjs'
import { loadBindings } from './noon-api.mjs'
import fs from 'node:fs'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
export const root = fileURLToPath(new URL('../', import.meta.url))
export const appVersion = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version
export const directory = process.env.MARSA_DATA || path.join(root, 'data')
// Chromium derives the public ID of an unpacked extension from its absolute path.
// Only this install's dist/ can share the standalone loopback workspace.
export function unpackedId(dir = path.resolve(root, 'dist')) {
  const win = process.platform === 'win32'
  const key = win ? dir.replace(/^[a-z]:/, (s) => s.toUpperCase()) : dir
  return createHash('sha256')
    .update(key, win ? 'utf16le' : 'utf8')
    .digest('hex')
    .slice(0, 32)
    .replace(/./g, (c) => String.fromCharCode(97 + parseInt(c, 16)))
}
export function readConfig(
  file = process.env.MARSA_CONFIG || path.join(root, 'config.local.json'),
  { isolated = false } = {},
) {
  const input = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\ufeff/, '')) : {}
  const cfg = {
    admin: input.admin?.toLowerCase() || null,
    batchLimit: input.batchLimit ?? 50,
    interval: input.interval ?? 60,
    timeout: input.timeout ?? 12000,
    ttl: input.ttl ?? 24,
  }
  for (const [key, min, max] of [
    ['interval', 1, 1440],
    ['timeout', 100, 60000],
    ['batchLimit', 1, 200],
    ['ttl', 1, 720],
  ]) {
    if (!Number.isInteger(cfg[key]) || cfg[key] < min || cfg[key] > max)
      throw Error('Invalid option ' + key)
  }
  if (process.env.MARSA_PUBLIC_ORIGIN && !isolated) {
    const origin = new URL(process.env.MARSA_PUBLIC_ORIGIN)
    if (
      origin.protocol !== 'https:' ||
      origin.origin !== process.env.MARSA_PUBLIC_ORIGIN ||
      !(process.env.MARSA_SIGNUP_CODE?.length >= 20)
    )
      throw Error('Invalid HTTPS origin or missing signup code')
    cfg.publicOrigin = origin.origin
    cfg.signup = process.env.MARSA_SIGNUP_CODE
  }
  if (
    !isolated &&
    !cfg.publicOrigin &&
    (input.localWorkspace === true || (input.localWorkspace == null && !fs.existsSync(file)))
  ) {
    cfg.localExtension = unpackedId()
  }
  for (const name of ['warehouse', 'hot', 'supply', 'exchange', 'erp', 'noon']) {
    const obj = input[name]
    if (!obj?.url) continue
    const u = new URL(obj.url)
    if (
      (u.protocol !== 'https:' && !(u.protocol === 'http:' && u.hostname === '127.0.0.1')) ||
      u.username ||
      u.password ||
      u.hash ||
      u.search
    )
      throw Error('Invalid endpoint ' + name)
    const token = obj.tokenEnv ? process.env[obj.tokenEnv] : obj.token
    if (obj.tokenEnv && !token) throw Error('Missing secret for ' + name)
    cfg[name] = { url: u.href, token }
  }
  cfg.noonOAuth = noonOAuthConfig(input.noonOAuth, isolated)
  cfg.meta = metaConfig(input.meta, cfg.publicOrigin, isolated)
  cfg.market = marketConfig(input.market, cfg.publicOrigin, isolated)
  cfg.market.publicSources ??= !isolated && !cfg.sandbox
  cfg.noonAccounts = loadBindings(input.noonAccounts)
  cfg.ai = providers(input.ai, !isolated && !cfg.publicOrigin && input.localAI !== false)
  return cfg
}
export function capabilities(cfg) {
  return {
    version: appVersion,
    warehouse: !!cfg.warehouse,
    hot: !!cfg.hot,
    supply: !!cfg.supply,
    exchange: !!cfg.exchange,
    sandbox: !!cfg.sandbox,
    erp: !!cfg.erp,
    hosted: !!cfg.publicOrigin,
    interval: cfg.interval,
    batchLimit: cfg.batchLimit,
    ttl: cfg.ttl,
  }
}

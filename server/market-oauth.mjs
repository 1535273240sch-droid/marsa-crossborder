import http from 'node:http'
import { createHash, randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync, readFileSync, renameSync, existsSync, unlinkSync } from 'node:fs'
import path from 'node:path'
import { once } from 'node:events'
import { hash, strict } from './store.mjs'
import { googleToken } from './market-live.mjs'

const adsScope = 'https://www.googleapis.com/auth/adwords'
const random = () => randomBytes(48).toString('base64url')
// Pass only via anonymous pipes. No token, URL or user-controlled input in command arguments.
function crypt(value, protect) {
  // Resolve the framework assembly directly. First-run PowerShell module discovery
  // can be slow on a fresh Windows profile. Read one framed line, without waiting for EOF.
  const script =
    '$ErrorActionPreference="Stop"; ' +
    '[void][Reflection.Assembly]::Load("System.Security, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b03f5f7f11d50a3a"); ' +
    '$b=[Convert]::FromBase64String([Console]::In.ReadLine()); ' +
    '[Console]::Out.Write([Convert]::ToBase64String([System.Security.Cryptography.ProtectedData]::' +
    (protect ? 'Protect' : 'Unprotect') +
    '($b,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser)))'
  const win = process.env.SystemRoot
  const result = spawnSync(
    path.join(win, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script],
    {
      windowsHide: true,
      input: value.toString('base64') + '\n',
      encoding: 'utf8',
      timeout: 30000,
      maxBuffer: 128 * 1024,
      env: {
        SystemRoot: win,
        WINDIR: win,
        TEMP: process.env.TEMP,
        TMP: process.env.TMP,
        USERPROFILE: process.env.USERPROFILE,
      },
    },
  )
  strict(result.error?.code !== 'ETIMEDOUT', 'timeout')
  strict(!result.error && result.status === 0 && result.stdout?.length > 0, 'upstreamAuth')
  const bytes = Buffer.from(result.stdout, 'base64')
  strict(bytes.length > 0 && bytes.toString('base64') === result.stdout, 'upstreamAuth')
  return bytes
}
export function windowsVault(g) {
  const dir = path.join(process.env.LOCALAPPDATA, 'Marsa', 'OAuth')
  const file = path.join(dir, hash([g.owners[0], g.customerId, g.clientId].join(':')) + '.bin')
  return {
    read: () => (existsSync(file) ? crypt(readFileSync(file), false).toString('utf8') : undefined),
    clear: () => {
      if (existsSync(file)) unlinkSync(file)
    },
    save: (token) => {
      const bytes = crypt(Buffer.from(token), true)
      mkdirSync(dir, { recursive: true })
      const tmp = file + '.' + random()
      writeFileSync(tmp, bytes, { mode: 0o600, flag: 'wx' })
      renameSync(tmp, file)
    },
  }
}
export function desktopAuth(cfg, { vault = windowsVault, exchange = googleToken } = {}) {
  const g = cfg.market?.googleAds
  if (
    !g ||
    g.refreshTokenEnv ||
    cfg.publicOrigin ||
    cfg.sandbox ||
    g.owners.length !== 1 ||
    (vault === windowsVault && process.platform !== 'win32')
  ) {
    if (g) g.noDesktop = true
    return { shutdown: () => {} }
  }
  const store = vault(g)
  try {
    g.refreshToken = store.read()
  } catch {
    g.refreshToken = undefined
  }
  let pending = null
  function stop() {
    if (!pending) return
    const { server, timer } = pending
    pending = null
    clearTimeout(timer)
    server.close()
    server.closeAllConnections()
  }
  async function start(owner) {
    strict(g.owners.includes(owner), 'forbidden')
    stop()
    const verifier = random(),
      state = random()
    const server = http.createServer({ requestTimeout: 12000, headersTimeout: 10000, maxHeaderSize: 8192 })
    const current = { server, used: false }
    pending = current
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    strict(pending === current, 'locked')
    const host = '127.0.0.1:' + server.address().port
    const redirect_uri = 'http://' + host + '/'
    current.timer = setTimeout(stop, 180000).unref()
    server.on('request', async (req, res) => {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8')
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('Referrer-Policy', 'no-referrer')
      res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'")
      const send = (status, msg) => {
        res.writeHead(status, { Connection: 'close' })
        res.end(msg)
      }
      if (
        req.method !== 'GET' ||
        req.headers.host !== host ||
        !req.url.startsWith('/?') ||
        pending !== current ||
        current.used
      )
        return send(400, 'Invalid request')
      const params = new URL(req.url, redirect_uri).searchParams
      if (params.get('state') !== state || params.getAll('state').length !== 1)
        return send(400, 'Invalid state')
      current.used = true
      try {
        strict(params.get('code') && !params.has('error') && params.getAll('code').length === 1)
        const auth = await exchange(g, {
          code: params.get('code'),
          code_verifier: verifier,
          redirect_uri,
          grant_type: 'authorization_code',
        })
        strict(
          typeof auth.refresh_token === 'string' &&
            auth.refresh_token.length > 0 &&
            (!auth.scope || auth.scope.split(' ').includes(adsScope)),
        )
        strict(pending === current)
        store.save(auth.refresh_token)
        g.refreshToken = auth.refresh_token
        send(
          200,
          'MARSA · 已连接 Google Ads，请返回市场需求页面刷新并验证关键词。 Connected. Return to MARSA and refresh.',
        )
      } catch {
        send(400, 'MARSA · 授权未完成，请返回插件重试。 Authorization unsuccessful.')
      } finally {
        if (pending === current) {
          pending = null
          clearTimeout(current.timer)
          server.close()
        }
      }
    })
    return (
      'https://accounts.google.com/o/oauth2/v2/auth?' +
      new URLSearchParams({
        response_type: 'code',
        client_id: g.clientId,
        redirect_uri,
        scope: adsScope,
        state,
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        code_challenge_method: 'S256',
        access_type: 'offline',
        prompt: 'consent',
      })
    )
  }
  function disconnect(owner) {
    strict(g.owners.includes(owner), 'forbidden')
    stop()
    store.clear()
    delete g.refreshToken
  }
  return { start, disconnect, shutdown: stop }
}

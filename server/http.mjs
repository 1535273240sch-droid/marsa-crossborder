import fs from 'node:fs'
import { limits, telemetry } from './capacity.mjs'
import path from 'node:path'
import { generateKeyPairSync, createPublicKey } from 'node:crypto'
import { createServer } from 'node:http'
import { compactDecrypt, CompactEncrypt } from 'jose'
import { root, readConfig, directory, appVersion } from './config.mjs'
import { makeService } from './service.mjs'
import { openStore, strict } from './store.mjs'

function loadKeys(dir) {
  const file = path.join(dir, 'transport.pem')
  if (!fs.existsSync(file)) {
    const keys = generateKeyPairSync('rsa', { modulusLength: 2048 })
    fs.writeFileSync(file, keys.privateKey.export({ format: 'pem', type: 'pkcs8' }), {
      flag: 'wx',
      mode: 0o600,
    })
  }
  const key = fs.readFileSync(file, 'utf8')
  return { key, spki: createPublicKey(key).export({ format: 'pem', type: 'spki' }) }
}
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.csv': 'text/csv; charset=utf-8',
}
export async function start({
  dir = directory,
  webRoot = path.join(root, 'dist'),
  port = 47821,
  config = readConfig(),
  schedule = true,
} = {}) {
  fs.mkdirSync(dir, { recursive: true })
  const { key, spki } = loadKeys(dir)
  const { importPKCS8 } = await import('jose')
  const pk = await importPKCS8(key, 'RSA-OAEP-256')
  const replay = new Map()
  const bursts = limits(),
    metrics = telemetry()
  let pending = 0,
    pendingBytes = 0
  const staticCache = new Map()
  let service, store
  const server = createServer(async (req, res) => {
    metrics.record(res)
    const end = (status, body = '', type = 'text/plain') => {
      if (status === 429) res.setHeader('Retry-After', '2')
      res.writeHead(status, { 'Content-Type': type })
      res.end(body)
    }
    const host = '127.0.0.1:' + req.socket.localPort
    const origin = req.headers.origin
    const isMeta = req.url?.startsWith('/meta/')
    const isNoon = req.url?.startsWith('/noon-auth/')
    const bridge = isNoon ? config.noonOAuth?.origin : isMeta && config.meta?.origin
    const callback = bridge && req.headers.host === new URL(bridge).host
    const handler = isNoon ? service?.noonRoute : service?.metaRoute
    if ((isMeta || isNoon) && (!callback || !handler)) return end(404)
    if (
      !callback &&
      ((req.headers.host !== host &&
        (!config.publicOrigin || req.headers.host !== new URL(config.publicOrigin).host)) ||
        (origin &&
          origin !== 'http://' + host &&
          origin !== config.publicOrigin &&
          !/^chrome-extension:\/\/[a-p]{32}$/.test(origin)))
    )
      return end(403)
    if (origin && !callback) {
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS')
      res.setHeader('Access-Control-Allow-Headers', 'content-type')
    }
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' https: data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'",
    )
    if (req.method === 'OPTIONS') return end(204)
    if (req.method === 'GET' && req.url === '/key') return end(200, spki)
    if (req.method === 'GET' && req.url === '/health') {
      if (!config.publicOrigin) {
        res.setHeader('X-Marsa-Version', appVersion)
        if (config.localExtension && !origin) res.setHeader('X-Marsa-Install', config.localExtension)
      }
      return end(200, config.sandbox ? 'Marsa/2 sandbox' : 'Marsa/2')
    }
    const ip = String(req.headers['x-real-ip'] || req.socket.remoteAddress).slice(0, 64)
    if (config.publicOrigin || callback) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000')
      if (req.method === 'POST') {
        // Coarse shared-network protection before decrypt. Authenticated budgets below.
        const group = callback ? 'meta' : req.url === '/action' ? 'rpc' : 'hooks'
        if (!bursts.take(group + ':' + ip, group === 'rpc' ? 3000 : 480, group === 'rpc' ? 6000 : 960))
          return end(429)
      }
    }
    if (callback) {
      try {
        await handler(req, res, end)
        if (schedule && req.method === 'POST' && req.url === '/meta/webhook' && res.statusCode === 200)
          setImmediate(() => service.pollMeta().catch(() => {}))
      } catch (e) {
        if (!res.headersSent)
          end(
            e.publicCode === 'forbidden'
              ? 403
              : e.publicCode === 'invalid' || e instanceof SyntaxError
                ? 400
                : 503,
          )
      }
      return
    }
    if (req.url?.startsWith('/interest/')) {
      try {
        return await service.leadPage(req, res, end, host)
      } catch {
        return end(400)
      }
    }
    if (req.method === 'POST' && req.url === '/hooks/noon/fbpi' && config.noonAccounts?.length) {
      if (origin || !req.headers['content-type']?.startsWith('application/json')) return end(403)
      let size = 0
      const parts = []
      try {
        for await (const part of req) {
          size += part.length
          if (size > 65536) return end(413)
          parts.push(part)
        }
        service.receiveNoon(JSON.parse(Buffer.concat(parts).toString()), req.headers['x-marsa-hook'])
        end(200, '{}', 'application/json')
        if (schedule) setImmediate(() => service.pollNoon().catch(() => {}))
        return
      } catch (e) {
        return end(
          e.publicCode === 'forbidden' ? 403 : e.publicCode || e.name === 'SyntaxError' ? 400 : 503,
        )
      }
    }
    if (req.method === 'GET') {
      const name = req.url.slice(1).split('?')[0] || 'index.html'
      const type = mime[path.extname(name)]
      if (!type || !/^(?:examples\/)?[\w.-]+$/.test(name)) return end(404)
      const file = path.join(webRoot, name)
      try {
        let value = staticCache.get(file)
        if (!value) {
          value = fs.promises.readFile(file)
          staticCache.set(file, value)
          if (staticCache.size > 96) staticCache.delete(staticCache.keys().next().value)
        }
        return end(200, await value, type)
      } catch {
        staticCache.delete(file)
        return end(404)
      }
    }
    if (
      req.method !== 'POST' ||
      req.url !== '/action' ||
      req.headers['content-type'] !== 'application/jose'
    )
      return end(400)
    if (pending >= 384 || replay.size >= 150000) return end(429)
    pending++
    let reserved = 0
    try {
      const chunks = []
      let total = 0
      for await (const chunk of req) {
        total += chunk.length
        if (total > 48 * 1024 * 1024) return end(413)
        if (pendingBytes + chunk.length > 96 * 1024 * 1024) return end(429)
        pendingBytes += chunk.length
        reserved += chunk.length
        chunks.push(chunk)
      }
      const { plaintext } = await compactDecrypt(Buffer.concat(chunks).toString('utf8'), pk, {
        keyManagementAlgorithms: ['RSA-OAEP-256'],
        contentEncryptionAlgorithms: ['A256GCM'],
      })
      const body = JSON.parse(Buffer.from(plaintext).toString())
      const reply = Buffer.from(body.reply, 'base64url')
      strict(reply.length === 32 && Math.abs(body.time - Date.now()) < 120000 && !replay.has(body.reply))
      replay.set(body.reply, Date.now() + 240000)
      let response
      try {
        if (config.publicOrigin) {
          if (['register', 'login', 'recover'].includes(body.action)) {
            if (!bursts.take('auth:' + ip, 40, 60)) return end(429)
          } else {
            let owner
            try {
              owner = store.authenticate(body.token)
            } catch (e) {
              if (!bursts.take('anonymous:' + ip, 60)) return end(429)
              throw e
            }
            const read = ['activity', 'state', 'badge', 'catalogPage', 'me'].includes(body.action)
            if (!bursts.take((read ? 'read:' : 'business:') + owner, read ? 120 : 90, read ? 240 : 180))
              return end(429)
          }
        }
        const localRequest =
          !!config.localExtension &&
          !config.publicOrigin &&
          !config.sandbox &&
          req.socket.remoteAddress === '127.0.0.1' &&
          req.headers.host === host &&
          !req.headers.forwarded &&
          !req.headers['x-forwarded-for'] &&
          !req.headers['x-real-ip'] &&
          (origin === 'http://' + host || origin === 'chrome-extension://' + config.localExtension)
        response = {
          value: await service.call(
            body,
            localRequest,
            localRequest && origin === 'chrome-extension://' + config.localExtension,
          ),
        }
      } catch (e) {
        if (!e.publicCode) console.error('Request error', e.code || e.name)
        response = { error: e.publicCode || 'internal', detail: e.detail }
      }
      const encrypted = await new CompactEncrypt(Buffer.from(JSON.stringify(response)))
        .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
        .encrypt(reply)
      end(200, encrypted, 'application/jose')
    } catch {
      end(400)
    } finally {
      pending--
      pendingBytes -= reserved
    }
  })
  server.requestTimeout = 60000
  await new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve))
  try {
    store = openStore(path.join(dir, 'marsa.sqlite'))
    service = makeService(store, config)
  } catch (e) {
    metrics.stop()
    server.close()
    throw e
  }
  const report = () => ({
    ...metrics.report(),
    pending,
    bufferedBytes: pendingBytes,
    catalog: service.cacheStats(),
  })
  let polling,
    lastErrors = 0,
    lastLimited = 0
  const tick = () => {
    for (const [k, v] of replay) if (v < Date.now()) replay.delete(k)
    bursts.sweep()
    if (schedule) {
      const stats = report()
      if (
        stats.errors > lastErrors ||
        stats.limited > lastLimited ||
        stats.eventLoopP99Ms > 250 ||
        stats.rssMiB > 1024
      )
        console.warn('Marsa capacity warning', JSON.stringify(stats))
      lastErrors = stats.errors
      lastLimited = stats.limited
      if (config.publicOrigin)
        fs.promises
          .writeFile(path.join(dir, 'metrics.json'), JSON.stringify({ at: Date.now(), ...stats }), {
            mode: 0o600,
          })
          .catch(() => console.warn('Metrics unavailable'))
      if (!polling)
        polling = service
          .poll()
          .catch(() => console.error('Feed refresh interrupted'))
          .finally(() => {
            polling = null
          })
    }
  }
  const timer = setInterval(tick, 60000)
  tick()
  return {
    store,
    report,
    service,
    server,
    base: 'http://127.0.0.1:' + server.address().port,
    async stop() {
      clearInterval(timer)
      await new Promise((done) => server.close(done))
      metrics.stop()
      await polling
      await service.shutdown()
      store.db.close()
    },
  }
}

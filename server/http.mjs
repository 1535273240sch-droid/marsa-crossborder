import fs from 'node:fs'
import path from 'node:path'
import { generateKeyPairSync, createPublicKey } from 'node:crypto'
import { createServer } from 'node:http'
import { compactDecrypt, CompactEncrypt } from 'jose'
import { root, readConfig, directory } from './config.mjs'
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
  port = 47821,
  config = readConfig(),
  schedule = true,
} = {}) {
  fs.mkdirSync(dir, { recursive: true })
  const { key, spki } = loadKeys(dir)
  const { importPKCS8 } = await import('jose')
  const pk = await importPKCS8(key, 'RSA-OAEP-256')
  const replay = new Map()
  const bursts = new Map()
  let service, store
  const server = createServer(async (req, res) => {
    const end = (status, body = '', type = 'text/plain') => {
      res.writeHead(status, { 'Content-Type': type })
      res.end(body)
    }
    const host = '127.0.0.1:' + req.socket.localPort
    const origin = req.headers.origin
    if (
      (req.headers.host !== host &&
        (!config.publicOrigin || req.headers.host !== new URL(config.publicOrigin).host)) ||
      (origin &&
        origin !== 'http://' + host &&
        origin !== config.publicOrigin &&
        !/^chrome-extension:\/\/[a-p]{32}$/.test(origin))
    )
      return end(403)
    if (origin) {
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
    if (req.method === 'GET' && req.url === '/health')
      return end(200, config.sandbox ? 'Marsa/2 sandbox' : 'Marsa/2')
    if (config.publicOrigin) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000')
      if (req.method === 'POST') {
        const ip = String(req.headers['x-real-ip'] || req.socket.remoteAddress).slice(0, 64)
        const item = bursts.get(ip) || { at: Date.now(), n: 0 }
        if (Date.now() - item.at > 60000) {
          item.at = Date.now()
          item.n = 0
        }
        bursts.set(ip, item)
        if (++item.n > 240) return end(429)
      }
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
      const name = req.url === '/' ? 'index.html' : req.url.slice(1).split('?')[0]
      const type = mime[path.extname(name)]
      if (!type || !/^(?:examples\/)?[\w.-]+$/.test(name)) return end(404)
      const file = path.join(root, 'dist', name)
      if (!fs.existsSync(file)) return end(404)
      return end(200, fs.readFileSync(file), type)
    }
    if (
      req.method !== 'POST' ||
      req.url !== '/action' ||
      req.headers['content-type'] !== 'application/jose'
    )
      return end(400)
    try {
      const chunks = []
      let total = 0
      for await (const chunk of req) {
        total += chunk.length
        if (total > 48 * 1024 * 1024) return end(413)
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
        response = { value: await service.call(body) }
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
    }
  })
  server.requestTimeout = 60000
  await new Promise((resolve, reject) => server.once('error', reject).listen(port, '127.0.0.1', resolve))
  try {
    store = openStore(path.join(dir, 'marsa.sqlite'))
    service = makeService(store, config)
  } catch (e) {
    server.close()
    throw e
  }
  const tick = () => {
    for (const [k, v] of replay) if (v < Date.now()) replay.delete(k)
    for (const [k, v] of bursts) if (Date.now() - v.at > 60000) bursts.delete(k)
    if (schedule) service.poll().catch(() => console.error('Feed refresh interrupted'))
  }
  const timer = setInterval(tick, 60000)
  tick()
  return {
    store,
    service,
    server,
    base: 'http://127.0.0.1:' + server.address().port,
    async stop() {
      clearInterval(timer)
      await new Promise((done) => server.close(done))
      service.shutdown()
      store.db.close()
    },
  }
}

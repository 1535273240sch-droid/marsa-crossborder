// Local integration environment. No external platform calls.
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import fs from 'node:fs'
import { directory } from '../server/config.mjs'

export async function startSandbox({ port = 47822, file = ':memory:' } = {}) {
  const db = new DatabaseSync(file)
  db.exec(
    'CREATE TABLE IF NOT EXISTS actions(id TEXT PRIMARY KEY, receipt TEXT NOT NULL,payload TEXT NOT NULL)',
  )
  const write = db.prepare('INSERT OR IGNORE INTO actions VALUES(?,?,?)')
  const get = db.prepare('SELECT * FROM actions WHERE id=?')
  const server = createServer(async (req, res) => {
    const end = (status, body = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      res.end(JSON.stringify(body))
    }
    if (
      req.method !== 'POST' ||
      req.headers.origin ||
      req.headers.host !== '127.0.0.1:' + req.socket.localPort
    )
      return end(403)
    const user = req.headers['x-marsa-user']
    if (!user || !/^[a-f0-9-]{36}$/.test(user)) return end(401)
    try {
      let raw = ''
      for await (const chunk of req.setEncoding('utf8')) {
        raw += chunk
        if (raw.length > 65536) return end(413)
      }
      const data = JSON.parse(raw),
        now = new Date().toISOString()
      if (['/erp', '/warehouse'].includes(req.url)) {
        if (
          !/^[0-9a-f]{64}$/.test(data.idempotencyKey) ||
          req.headers['idempotency-key'] !== data.idempotencyKey
        )
          return end(400)
        const id = user + req.url + data.idempotencyKey
        if (req.url === '/warehouse' && (!data.tracking || !data.order)) return end(422)
        if (req.url === '/erp' && (!data.shopCode || !data.sourceId || data.stock < 0 || !(data.price > 0)))
          return end(422)
        const payload = JSON.stringify(data)
        write.run(
          id,
          'SANDBOX-' + req.url.slice(1).toUpperCase() + '-' + randomUUID().slice(0, 12),
          payload,
        )
        const row = get.get(id)
        if (row.payload !== payload) return end(409)
        return end(200, { ok: true, receipt: row.receipt })
      }
      if (req.url === '/noon') {
        const { operation, profile, partner_skus } = data
        if (
          operation !== 'offers' ||
          !profile ||
          !Array.isArray(partner_skus) ||
          !partner_skus.length ||
          partner_skus.length > 500
        )
          return end(422)
        return end(200, {
          ok: true,
          rows: partner_skus.map((k, i) => ({
            country_code: profile.country,
            id_partner: profile.partner,
            partner_sku: k,
            business_model: profile.model,
            offer_code: 'LAB-' + k,
            currency: profile.country === 'AE' ? 'AED' : 'SAR',
            price: String(39 + i),
            observed_at: now,
            is_active: 'true',
            live_status: i % 2 ? 'false' : 'true',
            active_net_stock: i % 2 ? '0' : '12',
            offer_issues: i % 2 ? 'SANDBOX · Stock' : '',
            qc_status: 'SANDBOX',
          })),
        })
      }
      if (req.url === '/exchange') {
        if (data.from !== 'CNY' || data.to !== 'SAR') return end(422)
        return end(200, { from: 'CNY', to: 'SAR', rate: '0.50', time: now, source: 'SANDBOX' })
      }
      if (req.url === '/supply' || req.url === '/hot') {
        const supply = req.url === '/supply'
        const items = (supply ? ['折叠收纳篮', '旅行水杯', '硅胶杯垫'] : ['便携露营灯', '木纹收纳盒']).map(
          (title, i) => ({
            source: supply ? '1688' : 'SANDBOX',
            sourceId: 'LAB-' + (supply ? 'S' : 'H') + i,
            name: '[SANDBOX] ' + title,
            category: supply || i ? 'home' : 'outdoor',
            price: 12 + i,
            max: 20 + i,
            currency: 'CNY',
            brand: i === 0 ? '' : i === 1 ? null : 'Demo',
            oem: i === 0,
            moq: 10,
            reason: supply ? '' : 'SANDBOX · 模拟热度',
            score: 92 - i,
            sourceTime: now,
            tiers: [
              { min: 10, price: 20 + i },
              { min: 50, price: 12 + i },
            ],
          }),
        )
        return end(200, { items })
      }
      return end(404)
    } catch {
      return end(400)
    }
  })
  await new Promise((ok, fail) => server.once('error', fail).listen(port, '127.0.0.1', ok))
  const base = 'http://127.0.0.1:' + server.address().port
  const endpoints = Object.fromEntries(
    ['hot', 'supply', 'warehouse', 'exchange', 'erp', 'noon'].map((k) => [k, { url: base + '/' + k }]),
  )
  return {
    endpoints,
    db,
    async stop() {
      await new Promise((resolve) => server.close(resolve))
      db.close()
    },
  }
}
if (import.meta.main) {
  const dir = path.resolve(directory, 'sandbox')
  fs.mkdirSync(dir, { recursive: true })
  const lab = await startSandbox({ file: path.join(dir, 'receipts.sqlite') })
  console.log('沙箱服务已启动。模拟网关仅接受本机的测试数据。')
  const { start } = await import('../server/http.mjs')
  const { readConfig } = await import('../server/config.mjs')
  const app = await start({
    dir,
    port: 47823,
    config: { ...readConfig('config.example.json', { isolated: true }), ...lab.endpoints, sandbox: true },
  })
  console.log('泊岸集成沙箱  ' + app.base + '  ·  Ctrl+C 停止')
  async function quit() {
    await app.stop()
    await lab.stop()
    process.exit(0)
  }
  process.once('SIGINT', quit)
  process.once('SIGTERM', quit)
}

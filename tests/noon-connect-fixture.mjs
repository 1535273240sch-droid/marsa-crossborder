import { createHash, generateKeyPairSync, verify } from 'node:crypto'
import { readConfig } from '../server/config.mjs'
import assert from 'node:assert/strict'
// Ephemeral offline keys. The injected provider has no network fallback.
const partner = generateKeyPairSync('rsa', { modulusLength: 2048 })
const seller = generateKeyPairSync('rsa', { modulusLength: 2048 })
export function fixture() {
  const report = {
    code: 'qa.finance',
    kind: 'detail',
    params: { start: '$from', end: '$to' },
    hosts: ['download.example.invalid'],
  }
  const target = {
    owner: '',
    project: 'PRJ-QA',
    store: 'DEMO-STORE',
    partner: '00421',
    model: 'noon',
    country: 'SA',
    warehouse: 'WH-QA',
    system: 'FBPI',
    intervalMinutes: 15,
    financeReports: [report],
    name: 'QA · Riyadh',
  }
  const oauth = {
    origin: 'https://callback.example.invalid',
    stores: [target],
    clientId: 'qa-app',
    secret: 'test-application-only',
    vault: Buffer.alloc(32, 75),
    integrator: { keyId: 'integrator-key', project: 'PRJ-INTEGRATOR', privateKey: partner.privateKey },
  }
  const wh = {
    warehouse_code: target.warehouse,
    display_name: 'Warehouse',
    is_active: true,
    fulfillment_system_code: 'fbpi',
  }
  const info = {
    calls: [],
    errors: [],
    wh: [wh],
    time: Date.now(),
    project: target.project,
    orderStore: target.store,
    csv: 'statement_nr,statement_date,id_partner,currency_code,country_code,store,item_nr,partner_sku,net_proceeds,referral_fee,total_payment\nS100,2026-01-05,00421,SAR,SA,DEMO-STORE,QA1,SKU-01,100,-10,90\n',
    link: 'https://download.example.invalid/file?signature=only-synthetic',
    jobs: 0,
  }
  const send = async (url, opt) => {
    const u = new URL(url),
      path = u.pathname,
      body = opt.body && JSON.parse(opt.body)
    info.calls.push(path)
    assert.equal(opt.redirect, 'error')
    if (info.override) {
      const r = await info.override(path, body, opt)
      if (r) return r
    }
    if (u.hostname === 'download.example.invalid') {
      assert.equal(opt.credentials, 'omit')
      assert.equal(opt.headers.Cookie, undefined)
      return new Response(info.csv, { headers: { 'Content-Type': 'text/csv' } })
    }
    assert.equal(u.origin, 'https://noon-api-gateway.noon.partners')
    const reply = (x) => Response.json(x)
    if (path === '/identity/public/v1/api/login') {
      const integrator = body.default_project_code === oauth.integrator.project
      if (!integrator) assert.equal(body.default_project_code, target.project)
      const [header, payload, sig] = body.token.split('.')
      assert.equal(
        JSON.parse(Buffer.from(payload, 'base64url')).sub,
        integrator ? 'integrator-key' : 'seller-key',
      )
      assert.ok(
        verify(
          'RSA-SHA256',
          Buffer.from(header + '.' + payload),
          integrator ? partner.publicKey : seller.publicKey,
          Buffer.from(sig, 'base64url'),
        ),
      )
      return new Response(null, {
        headers: {
          'Set-Cookie': 'session=' + (integrator ? 'integrator' : 'seller') + '; Secure; HttpOnly',
        },
      })
    }
    assert.equal(
      opt.headers.Cookie,
      'session=' + (path.startsWith('/identity/oauth/') ? 'integrator' : 'seller'),
    )
    if (path === '/identity/oauth/v1/token/create') {
      assert.equal(body.grant_type, 'authorization_code')
      assert.equal(body.client_id, oauth.clientId)
      assert.equal(body.client_secret, oauth.secret)
      assert.equal(body.code, 'synthetic-code')
      assert.equal(createHash('sha256').update(body.code_verifier).digest('base64url'), info.challenge)
      return reply({
        access_token: 'synthetic-grant',
        token_type: 'TOKEN_TYPE_BEARER',
        expires_in: '3600s',
        project_code: info.project,
        scopes: ['access:grant'],
      })
    }
    if (path === '/identity/oauth/v1/token/exchange') {
      assert.deepEqual(body, { access_token: 'synthetic-grant' })
      return reply({
        status: { code: 0 },
        project_code: target.project,
        oauth_request_id: 'qa-id',
        result: {
          type: 'apijwt',
          key_id: 'seller-key',
          project_code: target.project,
          private_key: seller.privateKey.export({ type: 'pkcs8', format: 'pem' }),
        },
      })
    }
    if (path === '/warehouse-platform/v1/warehouses/list') return reply({ warehouses: info.wh })
    if (path === '/fbpi/v1/fbpi-orders/list') {
      assert.equal(body.warehouse_code, target.warehouse)
      const i = u.searchParams.get('next_token') ? '2' : '1'
      return reply({
        next_token: i === '1' ? 'page2' : '',
        orders: [
          {
            fbpi_order_nr: 'FBPI-' + i,
            mp_order_nr: 'M' + i,
            mp_code: 'noon',
            mp_country_code: 'sa',
            merchant_code: info.orderStore,
            currency_code: 'SAR',
            warehouse_code: target.warehouse,
            order_created_at: '2026-01-05T00:00:00Z',
            items: [
              {
                mp_item_nr: 'QA' + i,
                partner_sku: 'SKU-0' + i,
                mp_status: 'MP_ITEM_STATUS_CONFIRMED',
                integration_status: 'INTEGRATION_ITEM_STATUS_ACKNOWLEDGED',
              },
            ],
          },
        ],
      })
    }
    if (path === '/stock/v1/stock-list')
      return reply({
        items: body.items.map((x) => ({
          ...x,
          status: { status_code: info.badSku === x.partner_sku ? 'ERROR' : 'OK', status_id: 0 },
          qty: 8,
        })),
      })
    if (path === '/impex/v1/export/category/list')
      return reply({ export_categories: [{ export_category_code: report.code }] })
    if (path === '/impex/v1/export/create') {
      assert.equal(body.export_category_code, report.code)
      assert.deepEqual(body.params, { start: '2026-01-01', end: '2026-01-07' })
      return reply({ export_code: 'EXP-' + ++info.jobs })
    }
    if (path === '/impex/v1/export/status')
      return reply({
        project_code: target.project,
        export_category_code: report.code,
        export_code: body.export_code,
        export_status: info.link ? 'complete' : 'queued',
        download_url: info.link,
      })
    throw Error('Unexpected route')
  }
  return {
    target,
    oauth,
    info,
    config: {
      ...readConfig('config.example.json', { isolated: true }),
      noonOAuth: oauth,
      noonClock: () => info.time,
      noonFetch: async (...args) => {
        try {
          return await send(...args)
        } catch (e) {
          info.errors.push(e)
          throw e
        }
      },
    },
  }
}

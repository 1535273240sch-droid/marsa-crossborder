// The only destination for merchant sessions. Credentials never enter the extension.
import { createPrivateKey, randomUUID, sign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { z } from 'zod'
import { fail, strict } from './store.mjs'
const endpoint = 'https://noon-api-gateway.noon.partners'
const code = z.string().regex(/^[a-zA-Z0-9_][a-zA-Z0-9._-]{0,95}$/)
export const scopeKeys = ['project', 'partner', 'store', 'country', 'warehouse', 'model']
export const writes = ['ship', 'stock', 'awb', 'oos', 'cancel', 'addAwb', 'sandboxOrder']
export const binding = z
  .object({
    owner: z.uuid(),
    shop: z.uuid(),
    project: code,
    partner: z.string().regex(/^\d{1,18}$/),
    store: code,
    country: z.enum(['SA', 'AE']),
    warehouse: code,
    model: z.literal('noon'),
    system: z.enum(['FBPI', 'DirectShip']),
    keyFileEnv: code,
    writes: z.array(z.enum(writes)).default([]),
    intervalMinutes: z.number().int().min(5).max(1440).default(15),
    destination: code.optional(),
    secretEnv: code.optional(),
    marketReports: z
      .array(
        z
          .object({
            code: z.string().regex(/^[\w.:-]{1,180}$/),
            source: z.enum(['noon_search', 'noon_ads']),
            daily: z.boolean().default(false),
            params: z.record(code, z.union([z.string().max(256), z.number(), z.boolean()])),
            hosts: z
              .array(z.string().regex(/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/))
              .min(1)
              .max(10),
          })
          .strict(),
      )
      .max(10)
      .default([]),
    financeCatalog: z.boolean().default(false),
    financeReports: z
      .array(
        z
          .object({
            code: z.string().regex(/^[\w.:-]{1,180}$/),
            kind: z.enum(['detail', 'statement', 'ads', 'traffic']),
            params: z.record(code, z.union([z.string().max(256), z.number(), z.boolean()])).default({}),
            hosts: z.array(z.string().regex(/^[a-z0-9.-]+$/)).min(1),
          })
          .strict(),
      )
      .max(30)
      .default([]),
  })
  .strict()
export function loadBindings(rows = []) {
  const keys = new Set(),
    destinations = new Set()
  return rows.map((row, i) => {
    try {
      const b = binding.parse(row)
      if (
        new Set(b.marketReports.map((r) => r.code)).size !== b.marketReports.length ||
        b.marketReports.some((r) => !['$from', '$to'].every((k) => Object.values(r.params).includes(k)))
      )
        throw Error()
      if (new Set(b.financeReports.map((r) => r.code)).size !== b.financeReports.length) throw Error()
      const file = process.env[b.keyFileEnv]
      if (!file || !isAbsolute(file) || keys.has(b.shop)) throw Error()
      keys.add(b.shop)
      const c = JSON.parse(readFileSync(file, 'utf8').replace(/^\ufeff/, ''))
      if (!c.key_id || c.project_code !== b.project) throw Error()
      const privateKey = createPrivateKey(c.private_key)
      if (privateKey.asymmetricKeyType !== 'rsa') throw Error()
      const secret = b.secretEnv && process.env[b.secretEnv]
      if (b.secretEnv || b.destination) {
        if (
          !b.destination ||
          !secret ||
          secret.length < 24 ||
          b.system !== 'FBPI' ||
          destinations.has(b.destination)
        )
          throw Error()
        destinations.add(b.destination)
      }
      if (b.system !== 'FBPI' && b.writes.some((x) => x !== 'stock')) throw Error()
      if (b.writes.includes('sandboxOrder') && b.writes.includes('stock')) throw Error()
      return { ...b, secret, privateKey, keyId: c.key_id }
    } catch {
      throw Error('Invalid noonAccounts entry or credentials at position ' + i)
    }
  })
}
function jwt(b) {
  const encode = (x) => Buffer.from(JSON.stringify(x)).toString('base64url')
  const input =
    encode({ alg: 'RS256', typ: 'JWT' }) +
    '.' +
    encode({ sub: b.keyId, iat: Math.floor(Date.now() / 1000), jti: randomUUID() })
  return input + '.' + sign('RSA-SHA256', Buffer.from(input), b.privateKey).toString('base64url')
}
export function apiClient(b, timeout, send = fetch) {
  let cookie = '',
    expires = 0
  async function request(path, body, login = false) {
    try {
      b.checkAccess?.()
      const result = await send(endpoint + path, {
        method: body ? 'POST' : 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(timeout),
        headers: {
          'User-Agent': 'Marsa/3.5.0',
          Accept: 'application/json',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...(login ? {} : { Cookie: cookie }),
        },
        body: body ? JSON.stringify(body) : undefined,
      })
      b.checkAccess?.()
      if (result.status === 401) cookie = ''
      if (login && [401, 403].includes(result.status)) b.invalidate?.()
      if (result.status !== 200) {
        await result.body?.cancel()
        fail(
          result.status === 401 || result.status === 403
            ? 'fAuth'
            : result.status === 429
              ? 'rateLimited'
              : result.status === 404
                ? 'fMissing'
                : result.status >= 400 && result.status < 500 && ![408, 409].includes(result.status)
                  ? 'fRejected'
                  : 'fRemote',
        )
      }
      if (login) {
        const values = result.headers
          .getSetCookie()
          .map((x) => x.split(';')[0])
          .filter((x) => /^[\w.-]+=.+/.test(x))
        await result.body?.cancel()
        strict(values.length, 'fAuth')
        cookie = values.join('; ')
        expires = Date.now() + 15 * 60000
        return
      }
      let bytes = 0
      const chunks = []
      for await (const chunk of result.body || []) {
        bytes += chunk.length
        strict(bytes <= 8 * 1024 * 1024, 'badResponse')
        chunks.push(chunk)
      }
      const raw = Buffer.concat(chunks).toString().trim()
      const obj = raw ? JSON.parse(raw) : {}
      strict(obj && typeof obj === 'object' && !Array.isArray(obj) && !obj.error, 'badResponse')
      return obj
    } catch (e) {
      if (e.publicCode) throw e
      fail(e.name === 'TimeoutError' ? 'timeout' : 'fRemote')
    }
  }
  async function call(path, body, write = false) {
    const login = () =>
      request('/identity/public/v1/api/login', { token: jwt(b), default_project_code: b.project }, true)
    if (!cookie || expires < Date.now()) await login()
    try {
      return await request(path, body)
    } catch (e) {
      if (write || e.publicCode !== 'fAuth' || cookie) throw e
      await login()
      try {
        return await request(path, body)
      } catch (err) {
        if (err.publicCode === 'fAuth' && !cookie) b.invalidate?.()
        throw err
      }
    }
  }
  async function pages(next, field) {
    const seen = new Set(),
      rows = []
    let token = ''
    do {
      strict(!seen.has(token) && seen.size < 100, 'fPages')
      seen.add(token)
      const r = await next(token)
      strict(Array.isArray(r[field]) && (!r.next_token || typeof r.next_token === 'string'), 'badResponse')
      rows.push(...r[field])
      token = r.next_token || ''
    } while (token)
    return rows
  }
  const wh = { warehouse_code: b.warehouse }
  const shipment = '/fbpi/v1/shipment/'
  const stock = (items) => ({ items: items.map((x) => ({ ...wh, ...x })) })
  const item = (nr) => ({ mp_item_nr: nr })
  return {
    createAccess: (payload) => call('/identity/oauth/v1/token/create', payload, true),
    exchangeAccess: (access_token) => call('/identity/oauth/v1/token/exchange', { access_token }, true),
    reportTypes: () => call('/impex/v1/export/category/list'),
    requestReport: (export_category_code, params) =>
      call('/impex/v1/export/create', { export_category_code, params }, true),
    reportStatus: (export_code) => call('/impex/v1/export/status', { export_code }),
    warehouses: () =>
      pages(
        (token) => call('/warehouse-platform/v1/warehouses/list', token ? { next_token: token } : {}),
        'warehouses',
      ),
    orders: (after, before) =>
      pages(
        (token) =>
          call('/fbpi/v1/fbpi-orders/list' + (token ? '?next_token=' + encodeURIComponent(token) : ''), {
            ...wh,
            created_after: after,
            created_before: before,
          }),
        'orders',
      ),
    order: (nr) => call('/fbpi/v1/fbpi-order/' + encodeURIComponent(nr) + '/get'),
    offer: (sku) => call('/offer/v1/product/' + encodeURIComponent(sku)),
    stocks: (skus) => call('/stock/v1/stock-list', stock(skus.map((partner_sku) => ({ partner_sku })))),
    stock: (items) => call('/stock/v1/stock-update', stock(items), true),
    returns: (barcode) =>
      call('/returns/v1/return-references/list', { barcode, merchant_codes: [b.store] }),
    checkShip: (nr) => call(shipment + 'get', { ...wh, integration_shipment_nr: nr }),
    ship: ({ nr, order, carrier, awb, lines }) =>
      call(
        shipment + 'create',
        {
          ...wh,
          integration_shipment_nr: nr,
          fbpi_order_nr: order,
          awbs: [{ courier: carrier, awb_nr: awb }],
          items: lines.map(item),
        },
        true,
      ),
    awb: () =>
      call(shipment + 'noon-logistics-awbs/get', { country_code: b.country.toLowerCase(), qty: 1 }, true),
    addAwb: ({ nr, carrier, awb }) =>
      call(
        shipment + 'courier-awbs/add',
        { ...wh, integration_shipment_nr: nr, awbs: [{ courier: carrier, awb_nr: awb }] },
        true,
      ),
    cancel: (nr) => call(shipment + 'cancel', { ...wh, integration_shipment_nr: nr }, true),
    oos: ({ order, lines }) =>
      call(
        '/fbpi/v1/fbpi-order/update',
        {
          fbpi_order_nr: order,
          items: lines.map((nr) => ({
            ...item(nr),
            status: 'UPDATE_ORDER_REQUEST_ITEM_STATUS_OUT_OF_STOCK',
          })),
        },
        true,
      ),
    sandboxOrder: ({ sku, key }) =>
      call(
        '/fbpi/v1/sandbox-order/create',
        {
          ...wh,
          idempotency_key: key,
          country_code: b.country.toLowerCase(),
          items: [{ partner_sku: sku, status: 'MP_ITEM_STATUS_CONFIRMED' }],
        },
        true,
      ),
  }
}

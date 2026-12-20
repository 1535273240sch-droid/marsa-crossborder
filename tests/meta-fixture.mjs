import { createHmac } from 'node:crypto'
import { request } from 'node:http'
import { requirements } from '../server/meta-graph.mjs'
import { readConfig } from '../server/config.mjs'

// No credentials from the host. No fetch fallback, even on unknown routes.
export function metaFixture() {
  const info = {
    time: Date.now(),
    uid: '501',
    page: '401',
    tasks: [
      'PROFILE_PLUS_MODERATE',
      'PROFILE_PLUS_CREATE_CONTENT',
      'PROFILE_PLUS_MESSAGING',
      'PROFILE_PLUS_ADVERTISE',
    ],
    fields: [],
    scopes: [...new Set(Object.values(requirements).flat())],
    calls: [],
    problems: [],
  }
  const meta = {
    origin: 'https://callback.example.invalid',
    appId: '301',
    version: 'v27.0',
    secret: 'synthetic-app-for-testing-only',
    verify: 'synthetic-webhook-qa-only',
    key: Buffer.alloc(32, 42),
    owners: [],
    features: ['posts', 'messages', 'leads'],
    allowPublish: true,
    allowReply: true,
    retentionDays: 30,
  }
  const config = {
    ...readConfig('config.example.json', { isolated: true }),
    meta,
    metaClock: () => info.time,
    metaFetch: async (url, opt) => {
      const u = new URL(url)
      const path = u.pathname.slice(7)
      const { method, headers } = opt
      const form = opt.body instanceof URLSearchParams ? Object.fromEntries(opt.body) : null
      const payload = form || (opt.body ? JSON.parse(opt.body) : {})
      const output = (x) => Response.json(x)
      const reject = () => {
        info.problems.push(path)
        throw Error('Unrecognised test request')
      }
      if (
        u.origin !== 'https://graph.facebook.com' ||
        opt.redirect !== 'error' ||
        !u.pathname.startsWith('/v27.0/') ||
        u.searchParams.has('access_token')
      )
        return reject()
      info.calls.push({ path, method, ...(path === 'oauth/access_token' ? {} : { payload }) })
      if (info.override) {
        const result = await info.override(path, opt, u)
        if (result) return result
      }
      if (path === 'oauth/access_token') {
        if (
          method !== 'POST' ||
          form.client_secret !== meta.secret ||
          form.client_id !== meta.appId ||
          !(
            (form.code === 'synthetic-code' && form.redirect_uri === meta.origin + '/meta/callback') ||
            (form.fb_exchange_token === 'synthetic-short' && form.grant_type === 'fb_exchange_token')
          )
        )
          return reject()
        return output({ access_token: form.code ? 'synthetic-short' : 'synthetic-user', expires_in: 3600 })
      }
      if (path === 'debug_token') {
        if (
          headers.Authorization !== 'Bearer ' + meta.appId + '|' + meta.secret ||
          u.searchParams.get('input_token') !== 'synthetic-user'
        )
          return reject()
        return output({
          data: {
            app_id: meta.appId,
            user_id: info.uid,
            type: 'USER',
            is_valid: true,
            expires_at: Math.floor(info.time / 1000) + 7200,
            scopes: info.scopes,
            granular_scopes: info.granular,
            ...info.debug,
          },
        })
      }
      const expected = path.startsWith('me/') ? 'synthetic-user' : 'synthetic-page'
      if (
        headers.Authorization !== 'Bearer ' + expected ||
        u.searchParams.get('appsecret_proof') !== sign(meta, expected)
      )
        return reject()
      if (path === 'me/accounts')
        return output({
          data: [
            { id: info.page, name: 'MARSA Demo Page', tasks: info.tasks, access_token: 'synthetic-page' },
          ],
        })
      if (path === 'me/permissions' && method === 'DELETE') return output({ success: true })
      if (path === info.page + '/subscribed_apps') {
        if (method === 'GET')
          return output({
            data: info.fields.length ? [{ id: meta.appId, subscribed_fields: info.fields }] : [],
          })
        info.fields = method === 'DELETE' ? [] : form.subscribed_fields.split(',')
        return output({ success: true })
      }
      if (path === info.page + '/feed' && method === 'POST') return output({ id: info.page + '_123' })
      if (path === info.page + '/messages' && method === 'POST')
        return output({ recipient_id: payload.recipient.id, message_id: 'fake-receipt' })
      if (path === '802' && method === 'GET')
        return output({
          id: '802',
          form_id: '803',
          field_data: [
            { name: 'full_name', values: ['Synthetic Lead'] },
            { name: 'email', values: ['visitor@example.invalid'] },
            { name: 'phone_number', values: ['+000000000'] },
            { name: 'sensitive_extra', values: ['EXCLUDE_THIS'] },
          ],
        })
      return reject()
    },
  }
  function events() {
    return {
      object: 'page',
      entry: [
        {
          id: info.page,
          messaging: [
            {
              sender: { id: '901' },
              recipient: { id: info.page },
              timestamp: info.time,
              message: { mid: 'm1', text: 'Hello from mock Messenger' },
            },
          ],
          changes: [
            {
              field: 'leadgen',
              value: {
                page_id: info.page,
                leadgen_id: '802',
                form_id: '803',
                created_time: Math.floor(info.time / 1000),
              },
            },
          ],
        },
      ],
    }
  }
  return { config, meta, info, events }
}
export const sign = (meta, body, enc = 'hex') => createHmac('sha256', meta.secret).update(body).digest(enc)
export function local(
  app,
  path,
  {
    body,
    headers = {},
    method = body === undefined ? 'GET' : 'POST',
    host = 'callback.example.invalid',
  } = {},
) {
  const url = new URL(path, app.base)
  if (url.origin !== app.base) throw Error('Mock traffic must stay on loopback')
  return new Promise((resolve, reject) => {
    const req = request(url, { method, headers: { host, ...headers } }, (res) => {
      const parts = []
      res.on('data', (part) => parts.push(part))
      res.on('end', () =>
        resolve({ code: res.statusCode, headers: res.headers, body: Buffer.concat(parts).toString() }),
      )
    })
    req.on('error', reject)
    req.end(body)
  })
}

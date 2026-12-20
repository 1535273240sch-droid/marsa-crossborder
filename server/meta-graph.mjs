import { createHmac } from 'node:crypto'
import { fail, strict } from './store.mjs'

export const metaId = (x) => typeof x === 'string' && /^[1-9]\d{0,29}$/.test(x)
// JSON numeric IDs occur in some official Page webhook examples. On Node 24,
// recover the decimal lexeme before a large integer can be rounded by JavaScript.
export function metaJson(text) {
  return JSON.parse(text, (k, v, context) => {
    if (typeof v === 'number' && (k === 'id' || k.endsWith('_id') || !Number.isSafeInteger(v))) {
      return context.source
    }
    return v
  })
}
export const requirements = {
  posts: ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'],
  messages: ['pages_show_list', 'pages_manage_metadata', 'pages_messaging'],
  leads: [
    'pages_show_list',
    'pages_manage_metadata',
    'pages_read_engagement',
    'ads_management',
    'pages_manage_ads',
    'leads_retrieval',
  ],
}
export function metaConfig(input, publicOrigin, isolated) {
  if (isolated || input == null || input.enabled === false) return
  const invalid = () => {
    throw Error('Invalid Meta configuration or unavailable secrets')
  }
  const keys = [
    'enabled',
    'appId',
    'configId',
    'version',
    'owners',
    'features',
    'origin',
    'appSecretEnv',
    'verifyTokenEnv',
    'vaultKeyEnv',
    'allowPublish',
    'allowReply',
    'retentionDays',
  ]
  if (input.enabled !== true || Object.keys(input).some((k) => !keys.includes(k))) invalid()
  const {
    appId,
    configId,
    version = 'v27.0',
    owners,
    features,
    origin = publicOrigin,
    allowPublish = false,
    allowReply = false,
    retentionDays = 30,
  } = input
  if (
    !metaId(appId) ||
    (configId !== undefined && configId !== '' && !metaId(configId)) ||
    typeof version !== 'string' ||
    !/^v\d{2}\.0$/.test(version) ||
    !Array.isArray(owners) ||
    !owners.length ||
    owners.some((o) => typeof o !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(o)) ||
    !Array.isArray(features) ||
    new Set(features).size !== features.length ||
    !features.length ||
    features.some((f) => typeof f !== 'string' || !Object.hasOwn(requirements, f)) ||
    typeof allowPublish !== 'boolean' ||
    typeof allowReply !== 'boolean' ||
    !Number.isInteger(retentionDays) ||
    retentionDays < 1 ||
    retentionDays > 90
  )
    invalid()
  try {
    const u = new URL(origin)
    if (
      u.protocol !== 'https:' ||
      u.origin !== origin ||
      !u.hostname.includes('.') ||
      /^(?:127\.|0\.|localhost$)/.test(u.hostname)
    )
      invalid()
  } catch {
    invalid()
  }
  const env = (name) => {
    if (typeof name !== 'string' || !/^[A-Z][A-Z0-9_]{2,80}$/.test(name)) invalid()
    const v = process.env[name]
    if (!v || v.length < 20 || v.length > 512 || /[\s\x00-\x1f]/.test(v)) invalid()
    return v
  }
  const secret = env(input.appSecretEnv),
    verify = env(input.verifyTokenEnv),
    encoded = env(input.vaultKeyEnv)
  const key = Buffer.from(encoded, 'base64')
  if (
    new Set([secret, verify, encoded]).size !== 3 ||
    key.length !== 32 ||
    key.toString('base64') !== encoded
  )
    invalid()
  const cfg = {
    appId,
    configId,
    version,
    owners,
    features,
    origin,
    allowPublish,
    allowReply,
    retentionDays,
  }
  // Keep credentials out of JSON serialisation, capabilities and diagnostic object dumps.
  return Object.defineProperties(cfg, {
    secret: { value: secret },
    verify: { value: verify },
    key: { value: key },
  })
}

const validToken = (t) => typeof t === 'string' && /^[\x21-\x7e]{1,8192}$/.test(t)
const checked = (v) => strict(v, 'metaProtocol')
export function metaGraph(cfg, fetchImpl = fetch, clock = Date.now) {
  const callback = cfg.origin + '/meta/callback'
  const scopes = [...new Set(cfg.features.flatMap((f) => requirements[f]))]
  const login = (state) =>
    'https://www.facebook.com/' +
    cfg.version +
    '/dialog/oauth?' +
    new URLSearchParams({
      client_id: cfg.appId,
      redirect_uri: callback,
      response_type: 'code',
      state,
      ...(cfg.configId ? { config_id: cfg.configId } : { scope: scopes.join(',') }),
    })
  async function request(path, { method = 'GET', token, params = {}, form, json, app = false } = {}) {
    const url = new URL('https://graph.facebook.com/' + cfg.version + '/' + path)
    const headers = { Accept: 'application/json' }
    if (token) {
      headers.Authorization = 'Bearer ' + token
      if (!app)
        url.searchParams.set(
          'appsecret_proof',
          createHmac('sha256', cfg.secret).update(token).digest('hex'),
        )
    }
    for (const [key, val] of Object.entries(params)) url.searchParams.set(key, val)
    if (json) headers['Content-Type'] = 'application/json'
    let response, body
    try {
      response = await fetchImpl(url.href, {
        method,
        headers,
        body: json ? JSON.stringify(json) : form ? new URLSearchParams(form) : undefined,
        signal: AbortSignal.timeout(12000),
        redirect: 'error',
        cache: 'no-store',
      })
      let size = 0
      const parts = []
      for await (const chunk of response.body) {
        if ((size += chunk.length) > 2 * 1024 * 1024) throw Error()
        parts.push(chunk)
      }
      body = metaJson(Buffer.concat(parts).toString())
    } catch {
      fail('metaNetwork')
    }
    if (!response.ok || body?.error) {
      const code = Number(body?.error?.code)
      if ([190, 102].includes(code) || response.status === 401) fail('metaExpired')
      if ([4, 17, 32, 613, 80001].includes(code) || response.status === 429) fail('metaLimited')
      if (code === 10 || (code >= 200 && code < 300) || response.status === 403) fail('metaPermission')
      if (response.status >= 500 || body?.error?.is_transient) fail('metaNetwork')
      fail('metaRejected')
    }
    checked(body && typeof body === 'object')
    return body
  }
  async function list(path, token, fields) {
    const rows = []
    let after
    for (let i = 0; i < 10; i++) {
      const r = await request(path, { token, params: { fields, limit: 100, ...(after ? { after } : {}) } })
      checked(Array.isArray(r.data))
      rows.push(...r.data)
      if (!r.paging?.next) return rows
      // Paging URLs may contain credentials. Rebuild on our fixed Graph origin using the cursor only.
      const cursor = r.paging.cursors?.after
      checked(typeof cursor === 'string' && cursor.length > 0 && cursor.length <= 4096 && cursor !== after)
      after = cursor
    }
    fail('metaProtocol')
  }
  async function inspect(userToken, expires) {
    const { data } = await request('debug_token', {
      app: true,
      token: cfg.appId + '|' + cfg.secret,
      params: { input_token: userToken },
    })
    strict(data?.is_valid === true, 'metaExpired')
    checked(
      String(data.app_id) === cfg.appId &&
        data.type === 'USER' &&
        metaId(data.user_id) &&
        Array.isArray(data.scopes) &&
        (!data.granular_scopes ||
          (Array.isArray(data.granular_scopes) &&
            data.granular_scopes.every(
              (g) => typeof g?.scope === 'string' && (g.target_ids == null || Array.isArray(g.target_ids)),
            ))),
    )
    const times = [data.expires_at, data.data_access_expires_at].filter((t) => t !== undefined && t !== 0)
    checked(times.every((t) => Number.isSafeInteger(t) && t > 0))
    const until = Math.min(expires, ...times.map((t) => t * 1000))
    strict(Number.isSafeInteger(until) && until > clock(), 'metaExpired')
    strict(data.scopes.includes('pages_show_list'), 'metaPermission')
    const pages = []
    for (const p of await list('me/accounts', userToken, 'id,name,access_token,tasks')) {
      if (!metaId(p.id) || !validToken(p.access_token) || !Array.isArray(p.tasks)) continue
      const tasks = new Set(p.tasks.map((t) => String(t).replace(/^PROFILE_PLUS_/, '')))
      const allow = (...roles) => roles.some((r) => tasks.has(r)) || tasks.has('FULL_CONTROL')
      const missing = {}
      for (const f of cfg.features) {
        missing[f] = requirements[f].filter(
          (scope) =>
            !data.scopes.includes(scope) ||
            data.granular_scopes?.some(
              (g) =>
                g.scope === scope &&
                scope !== 'ads_management' &&
                g.target_ids != null &&
                !g.target_ids.map(String).includes(p.id),
            ),
        )
        if (f === 'posts' && !allow('CREATE_CONTENT')) missing[f].push('CREATE_CONTENT')
        if (f !== 'posts' && !allow('MODERATE', 'MANAGE')) missing[f].push('MANAGE / MODERATE')
        if (f === 'messages' && !allow('MESSAGE', 'MESSAGING')) missing[f].push('MESSAGE')
        if (f === 'leads' && !allow('ADVERTISE')) missing[f].push('ADVERTISE')
      }
      pages.push({ id: p.id, name: String(p.name || p.id).slice(0, 150), missing, token: p.access_token })
    }
    strict(pages.length > 0, 'metaNoPage')
    return { userToken, uid: data.user_id, expires: until, pages }
  }
  async function exchange(code) {
    const params = { client_id: cfg.appId, client_secret: cfg.secret }
    const short = await request('oauth/access_token', {
      method: 'POST',
      form: { ...params, redirect_uri: callback, code },
    })
    checked(validToken(short.access_token))
    const long = await request('oauth/access_token', {
      method: 'POST',
      form: { ...params, grant_type: 'fb_exchange_token', fb_exchange_token: short.access_token },
    })
    checked(validToken(long.access_token))
    const expires = long.expires_in === undefined ? Infinity : clock() + long.expires_in * 1000
    return inspect(long.access_token, expires)
  }
  const subscriptions = async (p) => {
    const apps = await list(p.id + '/subscribed_apps', p.token, 'id,subscribed_fields')
    const app = apps.find((x) => String(x.id) === cfg.appId)
    if (!app) return []
    checked(Array.isArray(app.subscribed_fields))
    return app.subscribed_fields
  }
  async function subscribe(p, fields, guard) {
    const before = await subscriptions(p)
    strict(
      before.every((f) => ['messages', 'leadgen'].includes(f)),
      'metaShared',
    )
    guard()
    if (fields.length || before.length) {
      const r = await request(p.id + '/subscribed_apps', {
        token: p.token,
        method: fields.length ? 'POST' : 'DELETE',
        ...(fields.length ? { form: { subscribed_fields: fields.join(',') } } : {}),
      })
      checked(r.success === true || r.success === 'true')
    }
    guard()
    const after = await subscriptions(p)
    checked(after.length === fields.length && fields.every((f) => after.includes(f)))
    return after
  }
  async function post(p, message) {
    const r = await request(p.id + '/feed', { token: p.token, method: 'POST', form: { message } })
    checked(typeof r.id === 'string' && /^\d+(?:_\d+)?$/.test(r.id))
    return r.id
  }
  async function reply(p, recipient, text) {
    const r = await request(p.id + '/messages', {
      token: p.token,
      method: 'POST',
      json: {
        recipient: { id: recipient },
        messaging_type: 'RESPONSE',
        message: { text },
      },
    })
    checked(r.recipient_id === recipient && validToken(r.message_id))
    return r.message_id
  }
  async function lead(p, id, formId) {
    checked(metaId(id) && metaId(formId))
    const r = await request(id, {
      token: p.token,
      params: { fields: 'id,created_time,form_id,field_data' },
    })
    checked(r.id === id && r.form_id === formId && Array.isArray(r.field_data))
    const data = {}
    for (const row of r.field_data) {
      if (!['email', 'full_name', 'first_name', 'last_name', 'phone_number'].includes(row.name)) continue
      if (Array.isArray(row.values) && typeof row.values[0] === 'string')
        data[row.name] = row.values[0].trim().slice(0, 200)
    }
    return {
      name: data.full_name || [data.first_name, data.last_name].filter(Boolean).join(' '),
      email: data.email || '',
      phone: data.phone_number || '',
    }
  }
  async function revoke(userToken) {
    const r = await request('me/permissions', { token: userToken, method: 'DELETE' })
    checked(r.success === true)
  }
  return { login, scopes, exchange, inspect, subscriptions, subscribe, post, reply, lead, revoke }
}

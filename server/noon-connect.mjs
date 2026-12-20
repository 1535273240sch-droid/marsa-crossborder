import { createCipheriv, createDecipheriv, createPrivateKey, randomBytes, randomUUID } from 'node:crypto'
import { apiClient, scopeKeys } from './noon-api.mjs'
import { noonHttp } from './noon-auth-http.mjs'
import { now, hash, strict, fail } from './store.mjs'
import { ids } from './fulfillment-data.mjs'

const profile = (t) => ({ ...Object.fromEntries(scopeKeys.map((k) => [k, t[k]])), fulfillment: 'FBP' })
const same = (shop, t) =>
  shop?.platform === 'Noon' &&
  shop.noon?.fulfillment === 'FBP' &&
  scopeKeys.every((k) => shop.noon[k] === t[k]) &&
  shop.currency === (t.country === 'SA' ? 'SAR' : 'AED')
const identity = (t) => hash(JSON.stringify([profile(t), t.system]))
const summary = (t) => ({
  id: identity(t),
  country: t.country,
  warehouse: t.warehouse,
  store: t.store,
  system: t.system,
})
function seal(cfg, owner, value) {
  const iv = randomBytes(12),
    c = createCipheriv('aes-256-gcm', cfg.vault, iv)
  c.setAAD(Buffer.from(JSON.stringify(['noon/v1', cfg.clientId, owner])))
  const body = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()])
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64')
}
function open(cfg, owner, text) {
  const buf = Buffer.from(text, 'base64'),
    c = createDecipheriv('aes-256-gcm', cfg.vault, buf.subarray(0, 12))
  c.setAAD(Buffer.from(JSON.stringify(['noon/v1', cfg.clientId, owner])))
  c.setAuthTag(buf.subarray(12, 28))
  return JSON.parse(Buffer.concat([c.update(buf.subarray(28)), c.final()]).toString('utf8'))
}
function keyOf(value) {
  try {
    const privateKey = createPrivateKey(value.private_key)
    strict(
      privateKey.asymmetricKeyType === 'rsa' && typeof value.key_id === 'string' && value.key_id.length > 0,
    )
    return { keyId: value.key_id, privateKey }
  } catch {
    fail('badResponse')
  }
}
export function noonConnect(s, config, teams, fulfillment, finance) {
  const cfg = !config.sandbox && config.noonOAuth
  if (!cfg)
    return {
      run: (_owner, q) => {
        strict(q.op === 'status', 'notConfigured')
        return { status: config.sandbox ? 'sandbox' : 'disabled' }
      },
    }
  const clock = config.noonClock || Date.now,
    accounts = config.noonAccounts
  const busy = new Set(),
    grants = new Map()
  const allowed = (owner, session) =>
    cfg.stores.some((t) => t.owner === owner) &&
    s.first('SELECT role FROM membership WHERE user_id=?', owner)?.role !== 'viewer' &&
    (!session ||
      !!s.first('SELECT 1 FROM sessions WHERE owner=? AND token=? AND expires>?', owner, session, clock()))
  s.db.exec(
    'CREATE TABLE IF NOT EXISTS noon_grants(owner TEXT PRIMARY KEY REFERENCES users(id), sealed TEXT NOT NULL)',
  )
  const targets = (owner, project) => cfg.stores.filter((t) => t.owner === owner && t.project === project)
  const api = (b) => apiClient(b, config.timeout, config.noonFetch)
  function drop(owner) {
    const old = grants.get(owner)
    if (old?.binding) {
      const i = accounts.indexOf(old.binding)
      if (i >= 0) accounts.splice(i, 1)
    }
    grants.delete(owner)
  }
  function save(owner, g) {
    const { value } = g
    s.run(
      'INSERT INTO noon_grants VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET sealed=excluded.sealed',
      owner,
      seal(cfg, owner, value),
    )
    grants.set(owner, g)
  }
  function pause(owner, g) {
    const b = g?.binding
    if (!b) return
    const shop = s.get(owner, 'shop', b.shop)
    const base = [shop.id, shop.noon.rev, 'official']
    const ops = s.byRef(owner, 'fulfillment', [...base, b.system, 'oauth'].join('|'))
    if (ops?.automatic) s.save(owner, 'fulfillment', { ...ops, automatic: false, rev: ops.rev + 1 })
    const book = s.byRef(owner, 'finance', base.join('|'))
    if (book && !book.paused) s.save(owner, 'finance', { ...book, paused: true, rev: book.rev + 1 })
  }
  function invalidate(owner, g) {
    if (grants.get(owner) !== g) return
    pause(owner, g)
    drop(owner)
    const expired = {
      value: { expired: true, fixture: !!config.noonFetch, project: g.value.project, rev: randomUUID() },
    }
    save(owner, expired)
    s.audit(owner, '', 'noonOAuth', 'expired')
  }
  function credentials(owner, g) {
    return {
      ...keyOf(g.value.key),
      project: g.value.project,
      checkAccess: () => strict(grants.get(owner) === g && allowed(owner), 'fAuth'),
      invalidate: () => invalidate(owner, g),
    }
  }
  function activate(owner, g, t, shop) {
    strict(same(shop, t) && !accounts.some((b) => b.shop === shop.id), 'nScope')
    const b = {
      ...t,
      ...credentials(owner, g),
      shop: shop.id,
      marketReports: [],
      financeCatalog: true,
      writes: [],
      oauth: true,
    }
    g.binding = b
    accounts.push(b)
  }
  for (const { owner, sealed } of s.rows('SELECT owner,sealed FROM noon_grants')) {
    try {
      const value = open(cfg, owner, sealed),
        g = { value }
      strict(!!value.fixture === !!config.noonFetch, 'nScope')
      grants.set(owner, g)
      if (value.expired || !allowed(owner)) continue
      if (value.shop) {
        const t = targets(owner, value.project).find((x) => identity(x) === value.selected)
        strict(t, 'nScope')
        activate(owner, g, t, s.get(owner, 'shop', value.shop))
      }
    } catch (e) {
      drop(owner)
      grants.set(owner, { error: e.publicCode || 'oauthVault', value: { rev: randomUUID() } })
    }
  }
  function attach(owner, g, t) {
    strict(grants.get(owner) === g && !g.binding, 'conflict')
    const shops = s.list(owner, 'shop')
    const match = shops.find((x) => same(x, t))
    strict(
      !shops.some(
        (x) =>
          x.id !== match?.id &&
          x.noon &&
          ['project', 'partner', 'store', 'country', 'model'].every((k) => x.noon[k] === t[k]),
      ),
      'nScope',
    )
    strict(!match || !accounts.some((b) => b.shop === match.id), 'locked')
    strict(match || shops.length < teams.plan(owner).shops, 'overPlan')
    const code = 'N-' + t.country + '-' + identity(t).slice(0, 12)
    const next = { value: { ...g.value, rev: randomUUID(), selected: identity(t), verified: now() } }
    const shop = s.transaction(() => {
      const row =
        match ||
        s.save(
          owner,
          'shop',
          {
            platform: 'Noon',
            name: t.name || ('noon · ' + t.store).slice(0, 60),
            code,
            currency: t.country === 'SA' ? 'SAR' : 'AED',
            noon: { ...profile(t), rev: 1 },
          },
          'Noon|' + code.toLowerCase(),
        )
      next.value.shop = row.id
      s.audit(owner, row.id, 'noonOAuth', 'bound')
      save(owner, next)
      return row
    })
    activate(owner, next, t, shop)
  }
  async function discover(owner, g, choice, active) {
    strict(!g.binding && !g.value.expired && !g.error, 'locked')
    const rows = await api(credentials(owner, g)).warehouses()
    strict(active() && grants.get(owner) === g, 'forbidden')
    const found = targets(owner, g.value.project).filter((t) => {
      const wh = rows.filter((x) => x.warehouse_code === t.warehouse)
      return (
        wh.length === 1 &&
        wh[0].is_active === true &&
        String(wh[0].fulfillment_system_code).replace(/[_ -]/g, '').toLowerCase() === t.system.toLowerCase()
      )
    })
    g.choices = found.map(summary)
    strict(found.length, 'fWarehouse')
    if (choice || found.length === 1) {
      const t = choice ? found.find((x) => identity(x) === choice) : found[0]
      strict(t, 'nScope')
      attach(owner, g, t)
    }
  }
  const http = noonHttp(cfg, clock, allowed, {
    hosted: config.publicOrigin,
    async authorized(owner, code, verifier, active) {
      strict(!busy.has(owner) && (!grants.has(owner) || grants.get(owner).value.expired), 'locked')
      busy.add(owner)
      try {
        const client = api({ ...cfg.integrator, checkAccess: () => strict(active(), 'oauthTimeout') })
        const token = await client.createAccess({
          grant_type: 'authorization_code',
          code,
          client_id: cfg.clientId,
          client_secret: cfg.secret,
          code_verifier: verifier,
        })
        strict(
          ['TOKEN_TYPE_BEARER', 'Bearer'].includes(token.token_type) &&
            typeof token.access_token === 'string' &&
            token.access_token &&
            Array.isArray(token.scopes) &&
            token.scopes.includes('access:grant') &&
            /^([1-9]\d*)s$/.test(token.expires_in),
          'badResponse',
        )
        const project = token.project_code
        strict(targets(owner, project).length, 'nScope')
        strict(active(), 'oauthTimeout')
        // Never replay the one-time exchange after an ambiguous response.
        const result = await client.exchangeAccess(token.access_token)
        strict(active(), 'oauthTimeout')
        const key = result.result
        strict(
          result.status?.code === 0 &&
            result.project_code === project &&
            [project, cfg.integrator.project].includes(key?.project_code) &&
            key.type === 'apijwt',
          'nScope',
        )
        keyOf(key)
        const g = {
          value: {
            key,
            project,
            fixture: !!config.noonFetch,
            rev: randomUUID(),
            granted: now(),
            request: result.oauth_request_id,
          },
        }
        save(owner, g)
        s.audit(owner, '', 'noonOAuth', 'granted')
        try {
          await discover(owner, g, null, active)
        } catch (e) {
          g.discoveryError = e.publicCode || 'badResponse'
        }
      } finally {
        busy.delete(owner)
      }
    },
  })

  function inspect(owner, session) {
    const g = grants.get(owner),
      b = g?.binding
    const status = !g
      ? 'disconnected'
      : g.error
        ? 'blocked'
        : g.value.expired
          ? 'expired'
          : b
            ? 'bound'
            : 'authorized'
    const result = {
      status,
      login: cfg.origin + '/noon-auth/login',
      ...http.status(owner, session),
      busy: busy.has(owner),
      rev: g?.value.rev,
      project: g?.value.project,
      granted: g?.value.granted,
      verified: g?.value.verified,
      choices: g?.choices,
      error: g?.error || g?.discoveryError,
      fixture: !!config.noonFetch,
    }
    if (!b) return result
    const shop = s.get(owner, 'shop', b.shop)
    strict(same(shop, b), 'nScope')
    const scope = shop.noon.rev,
      ops = s.byRef(owner, 'fulfillment', [shop.id, scope, 'official', b.system, 'oauth'].join('|'))
    const ledger = s.byRef(owner, 'finance', [shop.id, scope, 'official'].join('|'))
    const receipt = s.byRef(owner, 'noonSync', g.value.rev)
    const job = ledger?.jobs[0]
    return {
      ...result,
      shop: shop.id,
      target: summary(b),
      receipts: receipt?.steps || {},
      lastOrders: ops?.lastOrders,
      lastStock: ops?.lastStock,
      automatic: !!ops?.automatic,
      reports: b.financeReports.map((x) => ({ code: x.code, kind: x.kind })),
      job: job && {
        id: job.id,
        code: job.code,
        from: job.from,
        to: job.to,
        status: job.status,
        at: job.checked || job.at,
        complete: job.complete,
        imported: job.imported,
        duplicate: job.duplicate,
        error: job.error,
      },
      paused: ledger?.paused,
      rows: ledger?.batches.filter((x) => !x.voided).reduce((n, x) => n + x.rows.length, 0) || 0,
    }
  }
  async function sync(owner, g, q, active) {
    const b = g.binding
    strict(b && ['orders', 'stocks', 'catalog', 'report', 'checkReport'].includes(q.step), 'invalid')
    const shop = s.get(owner, 'shop', b.shop)
    const base = { shop: b.shop, scope: shop.noon.rev }
    const check = () => strict(active() && grants.get(owner) === g, 'fAuth')
    const step = q.step === 'checkReport' ? 'report' : q.step
    const stamp = (data) => {
      check()
      const ref = g.value.rev,
        prior = s.byRef(owner, 'noonSync', ref)
      const entry = { at: now(), ...data }
      s.save(owner, 'noonSync', { ...prior, shop: b.shop, steps: { ...prior?.steps, [step]: entry } }, ref)
      s.audit(owner, b.shop, 'noonSync', step + ' ' + (data.error || 'ok'))
    }
    try {
      if (step === 'orders' || step === 'stocks') {
        const run = (op, args) =>
          fulfillment.run(owner, { ...base, channel: 'official', op, confirm: true, ...args })
        let d = await run('read')
        check()
        d = await run('verify', { rev: d.rev })
        check()
        let ok = 0,
          failed = 0
        if (step === 'orders') {
          strict(b.system === 'FBPI', 'oauthOrders')
          d = await run('orders', { days: 7, rev: d.rev })
          ok = d.history[0].detail.ok
        } else {
          const skus = q.skus?.length
            ? ids(q.skus, 1000)
            : [
                ...new Set([
                  ...s
                    .list(owner, 'noonItem')
                    .filter((x) => x.shop === shop.id && !x.sample)
                    .map((x) => x.partner_sku),
                  ...d.stock.map((x) => x.sku),
                  ...d.orders.flatMap((o) => o.lines.map((l) => l.sku)),
                ]),
              ]
          strict(skus.length, 'oauthSku')
          for (let i = 0; i < skus.length; i += 100) {
            check()
            d = await run('stocks', { skus: skus.slice(i, i + 100), rev: d.rev })
            ok += d.history[0].detail.ok
            failed += d.history[0].detail.failed
          }
        }
        stamp({ ok, failed })
      } else {
        const run = (op, args) =>
          finance.run(owner, { ...base, op, demo: false, official: true, confirm: true, ...args })
        const book = await run('read')
        check()
        if (step === 'catalog') {
          const data = await run('catalog', { rev: book.rev })
          stamp({
            ok: data.available.length,
            matched: book.reports.filter((x) => data.available.includes(x.code)).length,
          })
        } else {
          const data =
            q.step === 'checkReport'
              ? await run('status', { job: q.job, rev: book.rev })
              : await run('request', { from: q.from, to: q.to, code: q.code, rev: book.rev })
          stamp({ status: data.jobs[0].status })
        }
      }
    } catch (e) {
      if (active() && grants.get(owner) === g) stamp({ error: e.publicCode || 'badResponse' })
      throw e
    }
  }
  async function run(owner, q, session) {
    const active = () => allowed(owner, session)
    if (!active()) {
      strict(q.op === 'status', 'forbidden')
      return { status: 'forbidden' }
    }
    if (q.op === 'status') return inspect(owner, session)
    strict(q.confirm === true && !q.demo, 'forbidden')
    strict(!busy.has(owner), 'fBusy')
    const g = grants.get(owner)
    strict(g?.value.rev === q.rev, 'conflict')
    if (q.op === 'begin') {
      strict(!g || g.value.expired, 'locked')
      return http.begin(owner, session)
    }
    if (q.op === 'cancel') http.endSession(owner, session)
    else if (q.op === 'disconnect') {
      strict(g, 'notConfigured')
      http.clear(owner)
      s.transaction(() => {
        pause(owner, g)
        s.run('DELETE FROM noon_grants WHERE owner=?', owner)
      })
      drop(owner)
      s.audit(owner, '', 'noonOAuth', 'disconnected')
    } else {
      strict(g && !g.error && !g.value.expired, 'notConfigured')
      busy.add(owner)
      try {
        if (q.op === 'discover') {
          http.clear(owner)
          g.discoveryError = ''
          await discover(owner, g, q.choice, active)
        } else if (q.op === 'sync') await sync(owner, g, q, active)
        else fail('invalid')
      } finally {
        busy.delete(owner)
      }
    }
    return inspect(owner, session)
  }
  return {
    run,
    route: http.route,
    endSession: http.endSession,
    sweep: http.sweep,
    shutdown() {
      http.shutdown()
      for (const owner of grants.keys()) drop(owner)
    },
  }
}

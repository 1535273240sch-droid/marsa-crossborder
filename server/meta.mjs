import { hash, strict, fail } from './store.mjs'
import { metaGraph, metaId } from './meta-graph.mjs'
import { metaHttp } from './meta-http.mjs'
import { metaStore } from './meta-store.mjs'

const day = 86400000
const hooks = { messages: 'messages', leads: 'leadgen' }
const has = (a, feature) => a.page.missing[feature]?.length === 0
const canRead = (a, feature) => has(a, feature) && a.fields.includes(hooks[feature])
const retryable = (e) => ['metaNetwork', 'metaLimited'].includes(e.publicCode)
const list = (x) => (Array.isArray(x) ? x : [])
const clean = (v) => (typeof v === 'string' ? v.trim() : '')
const fieldNames = ['messages', 'leadgen']

export function metaService(s, config) {
  const cfg = !config.sandbox && config.meta
  if (!cfg)
    return {
      run: (owner, d) => {
        strict(d.op === 'status', 'metaDisabled')
        return { status: 'disabled' }
      },
      poll: async () => {},
      shutdown: () => {},
    }
  const clock = config.metaClock || Date.now
  const graph = metaGraph(cfg, config.metaFetch, clock)
  const db = metaStore(s, cfg, clock)
  const busy = new Set()
  const can = (owner, session) =>
    cfg.owners.includes(owner) &&
    s.first('SELECT role FROM membership WHERE user_id=?', owner)?.role !== 'viewer' &&
    (!session ||
      !!s.first('SELECT 1 FROM sessions WHERE owner=? AND token=? AND expires>?', owner, session, clock()))
  const http = metaHttp(cfg, graph, clock, can, {
    bind: (owner, identity, p) => {
      strict(!busy.has(owner), 'locked')
      db.bind(owner, identity, p)
    },
    onceSigned: db.onceSigned,
    hosted: config.publicOrigin,
    byUser: db.byUser,
    remove: db.remove,
    receive,
  })
  function current(owner, rev) {
    strict(can(owner) && db.valid(owner, rev), 'metaChanged')
  }
  function access(a, f) {
    strict(cfg.features.includes(f) && has(a, f), 'metaPermission')
  }
  function receive(payload) {
    strict(payload?.object === 'page' && Array.isArray(payload.entry))
    const now = clock()
    s.transaction(() => {
      for (const entry of payload.entry) {
        if (!metaId(entry?.id)) continue
        const owner = db.byPage(entry.id)
        if (!owner || !can(owner)) continue
        const a = db.read(owner)
        if (a?.status !== 'active' || a.page.id !== entry.id) continue
        const timely = (t) =>
          Number.isSafeInteger(t) &&
          t >= Math.max(a.since - 1000, now - cfg.retentionDays * day) &&
          t <= now + 60000
        if (cfg.features.includes('messages') && canRead(a, 'messages')) {
          for (const m of list(entry.messaging)) {
            const text = clean(m?.message?.text)
            if (
              !text ||
              m.message.is_echo ||
              m.message.is_deleted ||
              m.message.is_unsupported ||
              m.recipient?.id !== entry.id ||
              !metaId(m.sender?.id) ||
              m.sender.id === entry.id ||
              !timely(m.timestamp) ||
              !clean(m.message.mid) ||
              m.message.mid.length > 512
            )
              continue
            db.add(owner, 'inbox', m.message.mid, m.timestamp, 'received', {
              sender: m.sender.id,
              text: text.slice(0, 4000),
            })
          }
        }
        if (cfg.features.includes('leads') && canRead(a, 'leads')) {
          for (const change of list(entry.changes)) {
            const v = change?.value
            if (
              change?.field !== 'leadgen' ||
              v?.page_id !== entry.id ||
              !metaId(v.leadgen_id) ||
              !metaId(v.form_id) ||
              !Number.isSafeInteger(v.created_time) ||
              !timely(v.created_time * 1000)
            )
              continue
            db.add(owner, 'lead', v.leadgen_id, v.created_time * 1000, 'pending', {
              lead: v.leadgen_id,
              form: v.form_id,
            })
          }
        }
      }
    })
  }
  async function fetchLead(owner, a, row, tries) {
    access(a, 'leads')
    strict(canRead(a, 'leads'), 'metaPermission')
    const base = { lead: row.lead, form: row.form }
    try {
      const contact = await graph.lead(a.page, row.lead, row.form)
      current(owner, a.rev)
      db.update(owner, 'lead', row.id, 'ready', { ...base, ...contact })
    } catch (e) {
      if (!db.valid(owner, a.rev)) return
      const retry = retryable(e) && tries < 4
      db.update(
        owner,
        'lead',
        row.id,
        retry ? 'pending' : 'failed',
        { ...base, problem: e.publicCode || 'metaProtocol' },
        clock() + 60000 * 2 ** tries,
      )
      if (e.publicCode === 'metaExpired') db.expire(owner, a.rev)
    }
  }
  async function inspect(owner, a) {
    const fresh = await graph.inspect(a.userToken, a.expires)
    current(owner, a.rev)
    const page = fresh.pages.find((p) => p.id === a.page.id)
    if (fresh.uid !== a.uid || !page) fail('metaExpired')
    a.page = page
    a.expires = fresh.expires
    a.checked = clock()
    a.fields = a.fields.filter((f) => has(a, f === 'messages' ? 'messages' : 'leads'))
    db.save(owner, a)
    if (a.fields.length) {
      const fields = await graph.subscriptions(page)
      current(owner, a.rev)
      a.fields = a.fields.filter((f) => fields.includes(f))
      db.save(owner, a)
    }
  }
  let polling = false
  async function poll() {
    if (polling) return
    polling = true
    try {
      http.sweep()
      db.sweep()
      for (const owner of cfg.owners) {
        if (!can(owner) || busy.has(owner)) continue
        busy.add(owner)
        let a
        try {
          a = db.read(owner)
          if (a?.status !== 'active') continue
          if (clock() - a.checked >= 12 * 3600000) await inspect(owner, a)
          if (!cfg.features.includes('leads') || !canRead(a, 'leads')) continue
          const rows = s.rows(
            "SELECT id,tries FROM meta_events WHERE owner=? AND kind='lead' AND state='pending' AND next<=? ORDER BY next LIMIT 20",
            owner,
            clock(),
          )
          for (const row of rows) {
            current(owner, a.rev)
            await fetchLead(owner, a, db.get(owner, 'lead', row.id), row.tries)
          }
        } catch (e) {
          if (a && ['metaExpired', 'metaNoPage', 'metaPermission'].includes(e.publicCode))
            db.expire(owner, a.rev)
        } finally {
          busy.delete(owner)
        }
      }
    } finally {
      polling = false
    }
  }
  function status(owner, session, d) {
    const base = {
      login: cfg.origin + '/meta/login',
      scopes: graph.scopes,
      features: cfg.features,
      allowPublish: cfg.allowPublish,
      allowReply: cfg.allowReply,
      retentionDays: cfg.retentionDays,
      version: cfg.version,
      ...http.status(owner, session),
    }
    let a
    try {
      a = db.read(owner)
    } catch (e) {
      if (e.publicCode !== 'metaVault') throw e
      return {
        ...base,
        status: 'vault',
        rev: s.first('SELECT rev FROM meta_accounts WHERE owner=?', owner).rev,
      }
    }
    if (!a) return { ...base, status: 'disconnected' }
    if (a.status !== 'active') return { ...base, ...a }
    const { id, name, missing } = a.page
    const offset = d.offset ?? 0
    const messages =
      cfg.features.includes('messages') && has(a, 'messages') ? db.recent(owner, 'inbox', offset) : []
    const leads = cfg.features.includes('leads') && has(a, 'leads') ? db.recent(owner, 'lead', offset) : []
    const writes = db.recent(owner, 'write').slice(0, 8)
    return {
      ...base,
      status: 'active',
      page: { id, name, missing },
      expires: a.expires,
      rev: a.rev,
      checked: a.checked,
      fields: a.fields.filter((field) => cfg.features.some((f) => hooks[f] === field && has(a, f))),
      offset,
      more: messages.length > 50 || leads.length > 50,
      messages: messages.slice(0, 50).map(({ sender, ...v }) => ({
        ...v,
        from: hash(owner + ':' + sender).slice(0, 10),
        until: v.at + day,
      })),
      leads: leads.slice(0, 50).map(({ lead, ...v }) => v),
      writes: writes.map(({ id, at, state, op, receipt }) => ({ id, at, state, op, receipt })),
    }
  }
  async function write(owner, a, d) {
    const posting = d.op === 'post'
    access(a, posting ? 'posts' : 'messages')
    strict(posting ? cfg.allowPublish : cfg.allowReply && canRead(a, 'messages'), 'metaReadOnly')
    const text = clean(d.text)
    strict(
      text &&
        text.length <= (posting ? 5000 : 2000) &&
        typeof d.requestId === 'string' &&
        /^[a-f0-9-]{36}$/.test(d.requestId),
    )
    let inbox
    if (!posting) {
      inbox = db.get(owner, 'inbox', d.messageId)
      strict(inbox.at <= clock() && clock() - inbox.at < day, 'metaWindow')
    }
    const data = { op: d.op }
    // Reserve before sending. A connection failure may happen after Meta accepted it.
    const fingerprint = hash(JSON.stringify([d.op, a.page.id, inbox?.id, text]))
    const reservedAt = clock()
    const id = s.transaction(() => {
      const previous = hash(
        [cfg.appId, 'write', fingerprint + ':' + (Math.floor(reservedAt / 60000) - 1)].join(':'),
      )
      strict(
        !s.first(
          "SELECT 1 FROM meta_events WHERE owner=? AND kind='write' AND at>? AND id=?",
          owner,
          reservedAt - 60000,
          previous,
        ),
        'metaDuplicate',
      )
      const ref = db.add(owner, 'request', d.requestId, clock(), 'reserved', {})
      strict(ref, 'metaDuplicate')
      const key = db.add(
        owner,
        'write',
        fingerprint + ':' + Math.floor(reservedAt / 60000),
        clock(),
        'uncertain',
        data,
      )
      strict(key, 'metaDuplicate')
      return key
    })
    try {
      const receipt = posting
        ? await graph.post(a.page, text)
        : await graph.reply(a.page, inbox.sender, text)
      current(owner, a.rev)
      db.update(owner, 'write', id, 'sent', { ...data, receipt })
    } catch (e) {
      const uncertain = ['metaNetwork', 'metaProtocol'].includes(e.publicCode)
      if (db.valid(owner, a.rev)) db.update(owner, 'write', id, uncertain ? 'uncertain' : 'rejected', data)
      if (uncertain) fail('metaUncertain')
      throw e
    }
  }
  async function run(owner, d, session) {
    if (!can(owner, session)) {
      strict(d.op === 'status', 'forbidden')
      return { status: 'forbidden' }
    }
    strict(d.demo === false, 'forbidden')
    const offset = d.offset ?? 0
    strict(Number.isSafeInteger(offset) && offset >= 0 && offset <= 1000000)
    if (d.op === 'status') return status(owner, session, d)
    if (d.op === 'cancel') {
      http.clear(owner)
      return status(owner, session, d)
    }
    strict(d.confirm === true, 'metaConfirm')
    if (d.op === 'begin') return http.begin(owner, session)
    if (d.op === 'select') {
      http.select(owner, session, d.selection, d.page)
      return status(owner, session, {})
    }
    strict(typeof d.rev === 'string' && !!d.rev, 'metaChanged')
    if (d.op === 'disconnect') {
      strict(s.first('SELECT 1 FROM meta_accounts WHERE owner=? AND rev=?', owner, d.rev), 'metaChanged')
      http.clear(owner)
      db.remove(owner)
      return status(owner, session, {})
    }
    strict(!busy.has(owner), 'locked')
    const a = db.read(owner, d.rev)
    strict(a?.status === 'active', 'metaExpired')
    busy.add(owner)
    try {
      if (d.op === 'forget') {
        strict(['inbox', 'lead'].includes(d.eventKind), 'invalid')
        db.forget(owner, d.eventKind, d.eventId)
      } else if (d.op === 'check') await inspect(owner, a)
      else if (d.op === 'revoke') {
        await graph.revoke(a.userToken)
        if (!db.byUser(a.uid)) return status(owner, session, {})
        current(owner, a.rev)
        http.clear(owner)
        db.remove(owner)
      } else if (d.op === 'subscribe') {
        strict(Array.isArray(d.fields) && d.fields.every((f) => fieldNames.includes(f)))
        const fields = [...new Set(d.fields)]
        for (const f of fields) access(a, f === 'messages' ? 'messages' : 'leads')
        strict(
          cfg.features.some((f) => f !== 'posts' && has(a, f)),
          'metaPermission',
        )
        a.fields = await graph.subscribe(a.page, fields, () => current(owner, a.rev))
        current(owner, a.rev)
        db.save(owner, a)
      } else if (d.op === 'retry') {
        const item = db.get(owner, 'lead', d.leadId)
        strict(item.state === 'failed')
        await fetchLead(owner, a, item, 4)
      } else if (['post', 'reply'].includes(d.op)) await write(owner, a, d)
      else fail('invalid')
      return status(owner, session, d)
    } catch (e) {
      if (
        e.publicCode === 'metaExpired' ||
        (d.op === 'check' && ['metaNoPage', 'metaPermission'].includes(e.publicCode))
      )
        db.expire(owner, a.rev)
      throw e
    } finally {
      busy.delete(owner)
    }
  }
  return { run, poll, endSession: http.endSession, route: http.route, shutdown: http.shutdown }
}

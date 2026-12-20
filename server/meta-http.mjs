import { createHmac, timingSafeEqual, randomBytes } from 'node:crypto'
import { strict, hash } from './store.mjs'
import { metaId, metaJson } from './meta-graph.mjs'

const random = () => randomBytes(32).toString('base64url')
const sign = (cfg, body, encoding = 'hex') => createHmac('sha256', cfg.secret).update(body).digest(encoding)
const equal = (a, b) =>
  typeof a === 'string' &&
  typeof b === 'string' &&
  timingSafeEqual(Buffer.from(hash(a)), Buffer.from(hash(b)))
const once = (params, name) => {
  const values = params.getAll(name)
  strict(values.length === 1 && values[0])
  return values[0]
}
async function body(req, max = 1048576) {
  let size = 0
  const chunks = []
  for await (const chunk of req) {
    size += chunk.length
    strict(size <= max)
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
// The opener gets no Meta data. A one-use handoff travels by postMessage then POST,
// never via a launch URL. Sever the opener before leaving for Facebook.
const bridge = String.raw`
const openerRef=window.opener
if(openerRef){
 const receive=async e=>{
  if(e.origin!==__MARSA_HOST__ && e.origin!=='http://127.0.0.1:47821' && !/^chrome-extension:\/\/[a-p]{32}$/.test(e.origin))return
  if(e.source!==openerRef || !e.data || e.data.type!=='marsa-meta-login')return
  removeEventListener('message',receive)
  window.opener=null
  try{
    const res=await fetch('/meta/connect',{method:'POST',headers:{'Content-Type':'application/json'},
       body:JSON.stringify({ticket:e.data.ticket}),redirect:'error',cache:'no-store'})
    if(!res.ok)throw Error()
    const {url}=await res.json()
    if(new URL(url).origin!=='https://www.facebook.com')throw Error()
    location.replace(url)
  }catch{document.body.textContent='授权入口已失效，请返回泊岸重试。 / Return to MARSA and try again.'}
 }
 addEventListener('message',receive)
 openerRef.postMessage('marsa-meta-ready','*')
}
`
export function metaHttp(cfg, graph, clock, can, callbacks) {
  const pending = new Map()
  const outcomes = new Map()
  function clear(owner) {
    pending.delete(owner)
    outcomes.delete(owner)
  }
  function endSession(owner, session) {
    if (pending.get(owner)?.session === session) clear(owner)
  }
  function sweep() {
    for (const [owner, r] of pending)
      if (r.until <= clock()) {
        pending.delete(owner)
        outcomes.set(owner, { status: 'metaTimeout', until: clock() + 300000 })
      }
    for (const [owner, r] of outcomes) if (r.until <= clock()) outcomes.delete(owner)
  }
  function active(r) {
    return pending.get(r.owner) === r && r.until > clock() && can(r.owner, r.session)
  }
  function begin(owner, session) {
    clear(owner)
    const ticket = random()
    pending.set(owner, {
      owner,
      session,
      stage: 'waiting',
      ticketHash: hash(ticket),
      revoked: new Set(),
      until: clock() + 600000,
    })
    return { ticket }
  }
  function status(owner, session) {
    sweep()
    const r = pending.get(owner)
    if (!r || r.session !== session) return { outcome: outcomes.get(owner)?.status }
    const pages = r.identity?.pages.map(({ id, name, missing }) => ({ id, name, missing }))
    return { phase: r.stage, pages, selection: r.selection }
  }
  function select(owner, session, selection, page) {
    const r = pending.get(owner)
    strict(
      r && r.session === session && r.identity && active(r) && r.selection === selection,
      'metaTimeout',
    )
    const selected = r.identity.pages.find((p) => p.id === page)
    strict(selected, 'forbidden')
    strict(r.identity.expires > clock(), 'metaExpired')
    callbacks.bind(owner, r.identity, selected)
    clear(owner)
  }
  function connect(ticket) {
    strict(typeof ticket === 'string' && ticket.length === 43)
    const r = [...pending.values()].find((v) => v.ticketHash === hash(ticket))
    strict(r && active(r) && r.stage === 'waiting', 'forbidden')
    delete r.ticketHash
    const state = random(),
      cookie = random()
    r.stateHash = hash(state)
    r.cookieHash = hash(cookie)
    return { cookie, url: graph.login(state) }
  }
  async function finish(params, header) {
    const state = once(params, 'state')
    const cookie = /(?:^|;\s*)__Host-marsa-fb=([A-Za-z0-9_-]{43})(?:;|$)/.exec(header || '')?.[1]
    const r = [...pending.values()].find((v) => v.stateHash === hash(state))
    strict(
      cookie && r && active(r) && equal(r.cookieHash, hash(cookie)) && r.stage === 'waiting',
      'forbidden',
    )
    delete r.stateHash
    r.stage = 'exchanging'
    try {
      strict(!params.has('error') && !params.has('error_reason'), 'metaDenied')
      const code = once(params, 'code')
      strict(code.length <= 8192)
      const identity = await graph.exchange(code)
      if (!active(r)) return false
      strict(!r.revoked.has(hash(identity.uid)), 'metaExpired')
      r.identity = identity
      r.selection = random()
      r.stage = 'select'
      r.until = clock() + 300000
      return true
    } catch (e) {
      if (pending.get(r.owner) === r) {
        clear(r.owner)
        outcomes.set(r.owner, { status: e.publicCode || 'metaProtocol', until: clock() + 300000 })
      }
      return false
    }
  }
  function revoked(uid) {
    for (const [owner, r] of pending) {
      if (r.identity?.uid === uid) clear(owner)
      else r.revoked.add(hash(uid))
    }
    const owner = callbacks.byUser(uid)
    if (owner) {
      clear(owner)
      callbacks.remove(owner)
    }
  }
  async function route(req, res, end) {
    const { pathname: path, searchParams: q } = new URL(req.url, cfg.origin)
    const get = req.method === 'GET',
      post = req.method === 'POST'
    const json = (value) => end(200, JSON.stringify(value), 'application/json')
    const cookie = (v, age) =>
      res.setHeader(
        'Set-Cookie',
        '__Host-marsa-fb=' + v + '; Max-Age=' + age + '; Secure; HttpOnly; SameSite=Lax; Path=/',
      )
    const type = (req.headers['content-type'] || '').split(';')[0].trim()
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    )
    if (get && path === '/meta/login') {
      return end(
        200,
        '<!doctype html><meta charset="utf-8"><title>MARSA · Facebook</title><body>正在打开 Facebook 官方授权页。如未跳转，请返回泊岸重试。 / Opening Facebook…<script src="/meta/bridge.js"></script></body>',
        'text/html; charset=utf-8',
      )
    }
    if (get && path === '/meta/bridge.js')
      return end(
        200,
        bridge.replace('__MARSA_HOST__', JSON.stringify(callbacks.hosted || cfg.origin)),
        'text/javascript; charset=utf-8',
      )
    if (post && path === '/meta/connect') {
      strict(req.headers.origin === cfg.origin && type === 'application/json', 'forbidden')
      const { ticket } = JSON.parse((await body(req, 1024)).toString())
      const result = connect(ticket)
      cookie(result.cookie, 600)
      return json({ url: result.url })
    }
    if (get && path === '/meta/callback') {
      const ok = await finish(q, req.headers.cookie).catch(() => false)
      cookie('', 0)
      res.setHeader('Location', ok ? '/meta/complete' : '/meta/failed')
      return end(303)
    }
    if (get && path === '/meta/complete')
      return end(
        200,
        '已收到授权，请关闭此页，返回泊岸选择主页。 / Return to MARSA to choose a Page. / ارجع إلى مارسا لاختيار الصفحة.',
        'text/plain; charset=utf-8',
      )
    if (get && path === '/meta/failed')
      return end(
        200,
        '授权未完成，请返回泊岸重试。 / Authorization incomplete. / لم يكتمل التفويض.',
        'text/plain; charset=utf-8',
      )
    if (path === '/meta/webhook' && get) {
      strict(
        once(q, 'hub.mode') === 'subscribe' && equal(once(q, 'hub.verify_token'), cfg.verify),
        'forbidden',
      )
      const challenge = once(q, 'hub.challenge')
      strict(challenge.length <= 512)
      return end(200, challenge)
    }
    if (path === '/meta/webhook' && post) {
      strict(type === 'application/json')
      const raw = await body(req)
      strict(equal(req.headers['x-hub-signature-256'], 'sha256=' + sign(cfg, raw)), 'forbidden')
      callbacks.receive(metaJson(raw.toString()))
      return end(200, 'EVENT_RECEIVED')
    }
    if (post && ['/meta/deauthorize', '/meta/delete'].includes(path)) {
      strict(type === 'application/x-www-form-urlencoded')
      const signed = once(new URLSearchParams((await body(req, 32768)).toString()), 'signed_request')
      const [signature, payload, ...extra] = signed.split('.')
      strict(!extra.length && payload && equal(signature, sign(cfg, payload, 'base64url')), 'forbidden')
      const d = metaJson(Buffer.from(payload, 'base64url').toString())
      strict(
        d.algorithm === 'HMAC-SHA256' &&
          metaId(d.user_id) &&
          (!d.app_id || String(d.app_id) === cfg.appId) &&
          Number.isSafeInteger(d.issued_at) &&
          d.issued_at * 1000 <= clock() + 60000 &&
          d.issued_at * 1000 > clock() - 86400000,
        'forbidden',
      )
      callbacks.onceSigned(hash(signed), () => revoked(d.user_id))
      if (path === '/meta/deauthorize') return end(200, 'OK')
      const code = random()
      const proof = sign(cfg, 'deleted:' + code)
      return json({
        url: cfg.origin + '/meta/deleted?receipt=' + code + '.' + proof,
        confirmation_code: code,
      })
    }
    if (get && path === '/meta/deleted') {
      const [code, proof] = once(q, 'receipt').split('.')
      strict(equal(proof, sign(cfg, 'deleted:' + code)), 'forbidden')
      return end(
        200,
        'MARSA · 已删除该授权关联的本地数据。 / Local integration data deleted.',
        'text/plain; charset=utf-8',
      )
    }
    return end(404)
  }
  return {
    route,
    endSession,
    begin,
    select,
    clear,
    sweep,
    status,
    shutdown: () => {
      pending.clear()
      outcomes.clear()
    },
  }
}

import { randomBytes, createHash } from 'node:crypto'
import { strict, hash } from './store.mjs'
const issuer = 'https://oauth.noon.partners'
const random = () => randomBytes(32).toString('base64url')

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
// The opener gets no credential data. A one-use handoff travels by postMessage then POST,
// never via a launch URL. Sever the opener before leaving for NOON.
const bridge = String.raw`
const openerRef=window.opener
if(openerRef){
 const receive=async e=>{
  if(e.origin!==__MARSA_HOST__ && e.origin!=='http://127.0.0.1:47821' && !/^chrome-extension:\/\/[a-p]{32}$/.test(e.origin))return
  if(e.source!==openerRef || !e.data || e.data.type!=='marsa-noon-login')return
  removeEventListener('message',receive)
  window.opener=null
  try{
    const res=await fetch('/noon-auth/connect',{method:'POST',headers:{'Content-Type':'application/json'},
       body:JSON.stringify({ticket:e.data.ticket}),redirect:'error',cache:'no-store'})
    if(!res.ok)throw Error()
    const {url}=await res.json()
    if(new URL(url).origin!=='https://oauth.noon.partners')throw Error()
    location.replace(url)
  }catch{document.body.textContent='授权入口已失效，请返回泊岸重试。 / Return to MARSA and try again.'}
 }
 addEventListener('message',receive)
 openerRef.postMessage('marsa-noon-ready','*')
}
`

export function noonHttp(cfg, clock, can, callbacks) {
  const pending = new Map(),
    outcomes = new Map()
  function clear(owner) {
    pending.delete(owner)
    outcomes.delete(owner)
  }
  function endSession(owner, session) {
    if (pending.get(owner)?.session === session) clear(owner)
  }
  function sweep() {
    for (const [owner, p] of pending)
      if (p.until <= clock()) {
        clear(owner)
        outcomes.set(owner, { status: 'oauthTimeout', until: clock() + 300000 })
      }
    for (const [owner, o] of outcomes) if (o.until <= clock()) outcomes.delete(owner)
  }
  function active(p) {
    return pending.get(p.owner) === p && p.until > clock() && can(p.owner, p.session)
  }
  function begin(owner, session) {
    sweep()
    strict(!pending.has(owner), 'fBusy')
    clear(owner)
    const ticket = random()
    pending.set(owner, { owner, session, stage: 'waiting', ticket: hash(ticket), until: clock() + 600000 })
    return { ticket }
  }
  function status(owner, session) {
    sweep()
    const p = pending.get(owner)
    return { phase: p?.session === session ? p.stage : undefined, outcome: outcomes.get(owner)?.status }
  }
  function connect(ticket) {
    strict(typeof ticket === 'string' && ticket.length === 43)
    const p = [...pending.values()].find((v) => v.ticket === hash(ticket))
    strict(p && active(p), 'forbidden')
    delete p.ticket
    const cookie = random(),
      state = random()
    p.cookie = hash(cookie)
    p.state = hash(state)
    p.verifier = random()
    const params = new URLSearchParams({
      client_id: cfg.clientId,
      state,
      redirect_uri: cfg.origin + '/noon-auth/callback',
      code_challenge: createHash('sha256').update(p.verifier).digest('base64url'),
      code_challenge_method: 'S256',
    })
    return { cookie, url: issuer + '/?' + params }
  }
  async function finish(params, header) {
    const state = once(params, 'state')
    const cookie = /(?:^|;\s*)__Host-marsa-noon=([A-Za-z0-9_-]{43})(?:;|$)/.exec(header || '')?.[1]
    const p = [...pending.values()].find((v) => v.state === hash(state))
    strict(cookie && p && active(p) && p.cookie === hash(cookie), 'forbidden')
    delete p.state
    p.stage = 'exchanging'
    try {
      strict(!params.has('error') && !params.has('error_reason'), 'oauthDenied')
      strict(!params.has('iss') || once(params, 'iss') === issuer, 'oauthIssuer')
      const code = once(params, 'code')
      strict(code.length <= 8192)
      await callbacks.authorized(p.owner, code, p.verifier, () => active(p))
      if (!active(p)) return false
      clear(p.owner)
      return true
    } catch (e) {
      if (pending.get(p.owner) === p) {
        clear(p.owner)
        outcomes.set(p.owner, { status: e.publicCode || 'badResponse', until: clock() + 300000 })
      }
      return false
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
        '__Host-marsa-noon=' + v + '; Max-Age=' + age + '; Secure; HttpOnly; SameSite=Lax; Path=/',
      )
    const type = (req.headers['content-type'] || '').split(';')[0].trim()
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    )
    if (get && path === '/noon-auth/login') {
      return end(
        200,
        '<!doctype html><meta charset="utf-8"><title>MARSA · NOON</title><body>正在打开 NOON 官方授权页。如未跳转，请返回泊岸重试。 / Opening NOON…<script src="/noon-auth/bridge.js"></script></body>',
        'text/html; charset=utf-8',
      )
    }
    if (get && path === '/noon-auth/bridge.js')
      return end(
        200,
        bridge.replace('__MARSA_HOST__', JSON.stringify(callbacks.hosted || cfg.origin)),
        'text/javascript; charset=utf-8',
      )
    if (post && path === '/noon-auth/connect') {
      strict(req.headers.origin === cfg.origin && type === 'application/json', 'forbidden')
      const { ticket } = JSON.parse((await body(req, 1024)).toString())
      const result = connect(ticket)
      cookie(result.cookie, 600)
      return json({ url: result.url })
    }
    if (get && path === '/noon-auth/callback') {
      const ok = await finish(q, req.headers.cookie).catch(() => false)
      cookie('', 0)
      res.setHeader('Location', ok ? '/noon-auth/complete' : '/noon-auth/failed')
      return end(303)
    }
    if (get && path === '/noon-auth/complete')
      return end(
        200,
        '已收到授权，请关闭此页，返回泊岸查看店铺匹配结果。 / Return to MARSA to check the store. / ارجع إلى مارسا للتحقق من المتجر.',
        'text/plain; charset=utf-8',
      )
    if (get && path === '/noon-auth/failed')
      return end(
        200,
        '授权未完成，请返回泊岸重试。 / Authorization incomplete. / لم يكتمل التفويض.',
        'text/plain; charset=utf-8',
      )

    return end(404)
  }
  return {
    route,
    begin,
    clear,
    status,
    endSession,
    sweep,
    shutdown() {
      pending.clear()
      outcomes.clear()
    },
  }
}

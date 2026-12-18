import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { hash, strict, now } from './store.mjs'
import { leadStages } from '../src/advisor.mjs'
import { active } from './connectors.mjs'
const text = (n) => z.string().trim().min(1).max(n)
const money = z.number().nonnegative().max(1e8).multipleOf(0.01)
const campaign = z
  .object({
    product: z.uuid(),
    channel: text(40),
    title: text(160),
    body: text(1500),
    notice: text(600),
    lang: z.enum(['ar', 'en', 'zh']),
    spend: money,
    days: z.number().int().min(1).max(90),
  })
  .strict()
const record = z.object({
  stage: z.enum(leadStages),
  note: z.string().trim().max(600),
  revenue: money,
  next: z
    .string()
    .max(10)
    .refine((v) => !v || z.iso.date().safeParse(v).success),
})
function parse(schema, input) {
  const r = schema.safeParse(input)
  strict(r.success, 'aFields')
  return r.data
}
const escape = (x) =>
  String(x)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
const word = {
  ar: [
    'أرغب بالمزيد من المعلومات',
    'الاسم',
    'البريد الإلكتروني أو الهاتف',
    'أوافق على التواصل معي بخصوص هذا المنتج وفق الإشعار أعلاه.',
    'إرسال الطلب',
    'شكراً، تم استلام طلبك.',
    'يرجى التحقق من الاسم وبيانات الاتصال والموافقة.',
  ],
  en: [
    'Request product information',
    'Name',
    'Email or phone',
    'I agree to be contacted about this product under the notice above.',
    'Send request',
    'Thank you. Your request has been received.',
    'Check your name, contact and consent.',
  ],
  zh: [
    '咨询这款商品',
    '姓名',
    '邮箱或电话',
    '我已阅读上述说明，同意就此商品联系我。',
    '提交咨询',
    '已收到咨询，感谢关注。',
    '请检查姓名、联系方式及同意选项。',
  ],
}
function render(c, success = false, error = false) {
  const w = word[c.lang]
  return `<!doctype html><html lang="${c.lang}" dir="${c.lang === 'ar' ? 'rtl' : 'ltr'}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${escape(c.title)}</title>
 <style>*{box-sizing:border-box}body{margin:0;color:#113b37;font:16px/1.65 system-ui,sans-serif;background:#ecf4f0}main{max-width:580px;margin:5vh auto;padding:clamp(24px,6vw,44px);background:white;border-radius:20px;overflow-wrap:anywhere;border-top:6px solid #067465}h1{font-size:30px;line-height:1.3}b{color:#147468;letter-spacing:2px}p{white-space:pre-wrap}label{display:block;margin:16px 0;font-weight:600}small{color:#486665}input:not([type=checkbox]),button{display:block;width:100%;padding:14px;margin-top:5px;border:1px solid #c3d7d0;border-radius:10px;font:inherit}button{background:#087565;color:white;cursor:pointer;font-weight:bold}.trap{display:none}aside{color:#aa392b}</style>
 <main><b>MARSA</b><h1>${escape(c.title)}</h1>${success ? '<p>' + w[5] + '</p>' : '<p dir="auto">' + escape(c.body) + '</p><h2>' + w[0] + '</h2>' + (error ? '<aside>' + w[6] + '</aside>' : '') + '<form method="post"><label>' + w[1] + '<input name="name" autocomplete="name" required maxlength="80"></label><label>' + w[2] + '<input dir="ltr" name="contact" required maxlength="150"></label><input class="trap" tabindex="-1" name="site" autocomplete="off"><small>' + escape(c.notice) + '</small><label><input name="agree" type="checkbox" value="yes" required> ' + w[3] + '</label><button>' + w[4] + '</button></form>'}</main></html>`
}
export function leadService(s, cfg) {
  const hits = new Map()
  const allowed = (owner) =>
    s.first('SELECT role FROM membership WHERE user_id=?', owner)?.role !== 'viewer'
  function panel(owner, scope) {
    const leads = s.list(owner, 'aiLead').filter((x) => x.scope === scope)
    const campaigns = s
      .list(owner, 'aiCampaign')
      .filter((x) => x.scope === scope)
      .map((x) => {
        const rows = leads.filter((v) => v.campaign === x.id),
          won = rows.filter((v) => v.stage === 'won')
        const revenue = won.reduce((a, r) => a + Math.round(r.revenue * 100), 0) / 100
        return {
          ...x,
          link: '/interest/' + x.code,
          count: rows.length,
          won: won.length,
          revenue,
          cpl: rows.length ? x.spend / rows.length : null,
          cac: won.length ? x.spend / won.length : null,
        }
      })
    return { leads, campaigns }
  }
  function change(owner, scope, d, currency) {
    strict(d.confirm === true && allowed(owner), 'forbidden')
    if (d.op === 'publish') {
      const v = parse(campaign, d.form)
      const p = s.get(owner, 'product', v.product)
      strict(active(p) && !p.sample && !cfg.sandbox, 'locked')
      strict(!p.market?.country || p.market.country === scope.split('|')[2], 'nScope')
      const code = randomBytes(24).toString('hex')
      const ref = hash(JSON.stringify([scope, v.product, v.channel, v.title]))
      strict(!s.byRef(owner, 'aiCampaign', ref), 'duplicate')
      const saved = s.save(
        owner,
        'aiCampaign',
        {
          ...v,
          scope,
          shop: scope.split('|')[0],
          currency,
          code,
          paused: false,
          rev: 1,
          expiresAt: new Date(Date.now() + 86400000 * v.days).toISOString(),
        },
        ref,
      )
      s.audit(owner, saved.id, 'aiCampaign', 'publish')
    } else if (d.op === 'campaign') {
      const c = s.get(owner, 'aiCampaign', d.id)
      strict(c.scope === scope && c.rev === d.rev, 'conflict')
      strict(typeof d.paused === 'boolean')
      s.save(owner, 'aiCampaign', { ...c, paused: d.paused, spend: parse(money, d.spend), rev: c.rev + 1 })
      s.audit(owner, c.id, 'aiCampaign', d.paused ? 'pause' : 'update')
    } else {
      const lead = s.get(owner, 'aiLead', d.id)
      strict(lead.scope === scope && lead.rev === d.rev, 'conflict')
      const v = parse(record, d.form)
      strict(lead.stage !== 'optout' && (v.stage === 'won' || v.revenue === 0), 'locked')
      const more = v.stage === 'optout' ? { name: '', contact: '', note: '', next: '' } : {}
      if (v.stage === 'optout')
        for (const prior of s.list(owner, 'aiLead'))
          if (prior.id !== lead.id && prior.blocked === lead.blocked)
            s.save(owner, 'aiLead', { ...prior, ...more, stage: 'optout', revenue: 0, rev: prior.rev + 1 })
      s.save(owner, 'aiLead', { ...lead, ...v, ...more, rev: lead.rev + 1 })
      s.audit(owner, lead.id, 'aiLead', v.stage)
    }
  }
  function find(code) {
    const row = s.first(
      "SELECT owner,id FROM records WHERE kind='aiCampaign' AND json_extract(content,'$.code')=?",
      code,
    )
    if (!row || !allowed(row.owner)) return
    const c = s.get(row.owner, 'aiCampaign', row.id)
    if (c.paused || Date.parse(c.expiresAt) <= Date.now()) return
    try {
      const p = s.get(row.owner, 'product', c.product)
      if (!active(p) || (p.market?.country && p.market.country !== c.scope.split('|')[2])) return
    } catch {
      return
    }
    return { c, owner: row.owner }
  }
  async function page(req, res, end, host) {
    const match = req.url.match(/^\/interest\/([a-f0-9]{48})(?:\?.*)?$/)
    if (!match || cfg.sandbox) return end(404)
    const lookup = find(match[1])
    if (!lookup) return end(404)
    const type = 'text/html; charset=utf-8'
    res.setHeader('Referrer-Policy', 'same-origin')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    )
    if (req.method === 'GET') return end(200, render(lookup.c), type)
    if (
      req.method !== 'POST' ||
      !req.headers['content-type']?.startsWith('application/x-www-form-urlencoded') ||
      req.headers.origin !== (cfg.publicOrigin || 'http://' + host)
    )
      return end(403)
    const current = Date.now()
    for (const [k, v] of hits) if (v.until < current) hits.delete(k)
    const ip = hash(
      String(
        cfg.publicOrigin ? req.headers['x-real-ip'] || req.socket.remoteAddress : req.socket.remoteAddress,
      ),
    )
    const limit = hits.get(ip) || { n: 0, until: current + 60000 }
    hits.set(ip, limit)
    if (++limit.n > 12 || hits.size > 10000) return end(429)
    let size = 0
    const parts = []
    for await (const chunk of req) {
      size += chunk.length
      if (size > 4096) return end(413)
      parts.push(chunk)
    }
    const form = new URLSearchParams(Buffer.concat(parts).toString('utf8'))
    const fresh = find(match[1])
    if (!fresh) return end(404)
    const { c, owner } = fresh
    const name = form.get('name')?.trim(),
      raw = form.get('contact')?.trim() || ''
    const contact = raw.includes('@') ? raw.toLowerCase() : raw.replace(/[ ()-]/g, '')
    const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) || /^\+?\d{7,15}$/.test(contact)
    if (
      !name ||
      name.length > 80 ||
      !valid ||
      contact.length > 150 ||
      form.get('agree') !== 'yes' ||
      form.get('site') ||
      /[\u0000-\u001f]/.test(name + contact)
    )
      return end(400, render(c, false, true), type)
    const ref = hash(owner + '|' + c.id + '|' + contact)
    const blocked = hash(owner + '|' + contact)
    const suppressed = s.first(
      "SELECT 1 FROM records WHERE owner=? AND kind='aiLead' AND json_extract(content,'$.stage')='optout' AND json_extract(content,'$.blocked')=?",
      owner,
      blocked,
    )
    if (!suppressed && !s.byRef(owner, 'aiLead', ref)) {
      const row = s.save(
        owner,
        'aiLead',
        {
          scope: c.scope,
          channel: c.channel,
          campaign: c.id,
          product: c.product,
          name,
          contact,
          blocked,
          consent: now(),
          stage: 'new',
          rev: 1,
          revenue: 0,
          note: '',
          next: '',
        },
        ref,
      )
      s.audit(owner, row.id, 'aiLead', 'inbound')
    }
    return end(200, render(c, true), type)
  }
  return { panel, change, page, allowed }
}

import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readConfig } from '../server/config.mjs'
import { openStore } from '../server/store.mjs'
import { makeService } from '../server/service.mjs'
import { start } from '../server/http.mjs'
import { providers } from '../server/ai-model.mjs'
import { candidate, filterAI, rankAI, intent, marketOf, marketHeaders } from '../src/advisor.mjs'
import { delimited } from '../src/noon-files.mjs'

const base = {
  source: 'QA',
  sourceId: 'I1',
  name: 'Travel Cup',
  category: 'home',
  currency: 'CNY',
  price: 12,
  brand: '',
  score: 90,
  sourceTime: new Date().toISOString(),
  reason: 'Independent test',
  market: {
    country: 'SA',
    sales7: 120,
    prior7: 60,
    weightG: 210,
    competition: 30,
    buyCNY: 12,
    fx: 0.5,
    sell: 50,
    shipping: 6,
    feePct: 10,
    extra: 2,
  },
}
const csv = (...items) =>
  delimited([marketHeaders, ...items.map((x) => marketHeaders.map((k) => ({ ...x, ...x.market })[k]))])
const reject = (p, code) => assert.rejects(p, (e) => e.publicCode === code)
const reply = (content) =>
  Response.json({ choices: [{ message: { content } }], usage: { total_tokens: 57 } })
const promotion = {
  headline: 'كوب سفر',
  body: 'اطلب تفاصيل المنتج',
  keywords: 'كوب',
  audience: 'مسافرون',
  followup: 'كيف نساعدك؟',
}
async function make(t, http = false) {
  const requests = [],
    mock = { response: () => reply('Summary based on provided data.') }
  const cfg = {
    ...readConfig('config.example.json', { isolated: true }),
    ai: [
      {
        id: 'qa',
        model: 'Test',
        local: false,
        url: 'https://provider.invalid/chat/completions',
        token: 'QA-KEY-NOT-A-REAL-SECRET',
        maxCalls: 15,
        maxOutput: 280,
        owners: [],
        timeout: 2000,
      },
    ],
    aiFetch: async (url, init) => {
      requests.push({ url, init, body: JSON.parse(init.body) })
      return mock.response()
    },
  }
  const dir = mkdtempSync(path.join(os.tmpdir(), 'marsa-ai-'))
  const app = http ? await start({ dir, config: cfg, port: 0, schedule: false }) : null
  const s = app?.store || openStore(':memory:'),
    svc = app?.service || makeService(s, cfg)
  t.after(async () => {
    if (app) await app.stop()
    else {
      svc.shutdown()
      s.db.close()
    }
    rmSync(dir, { force: true, recursive: true })
  })
  const signup = () =>
    svc.call({
      action: 'register',
      data: { email: randomUUID() + '@test.invalid', password: randomUUID() },
    })
  const user = await signup(),
    owner = user.user.id
  const call = (action, data, token = user.token) => svc.call({ action, data, token })
  const act = (op, args = {}, token) =>
    call('advisor', { op, country: 'SA', demo: false, confirm: true, provider: 'rules', ...args }, token)
  const ai = (op, args) => act(op, { provider: 'qa', consent: true, ...args })
  const ingest = async () => {
    await act('import', { csv: csv(base) })
    return (await call('state')).products[0]
  }
  const publish = async (product, channel = 'TEST') => {
    const r = await act('publish', {
      form: {
        product,
        title: 'Cup <b>test</b>',
        body: '<script>alert("X")</script>',
        notice: 'QA only',
        lang: 'en',
        days: 1,
        spend: 20,
        channel,
      },
    })
    return r.campaigns[0]
  }
  const send = (c, more = {}) =>
    fetch(app.base + c.link, {
      method: 'POST',
      headers: { origin: app.base },
      body: new URLSearchParams({
        name: 'QA Visitor',
        contact: 'qa-person@example.test',
        agree: 'yes',
        ...more,
      }),
    })
  return { app, s, svc, owner, cfg, requests, mock, signup, call, act, ai, ingest, publish, send }
}
test('Advisor 01 · signals, arithmetic, white label, sales growth, unknown inputs, market and natural constraints', () => {
  const r = candidate(base, 'SA', false)
  assert.deepEqual([r.growth, r.profit, r.margin, r.score, r.white], [100, 31, 62, 92, 'yes'])
  const { task, rules } = intent('沙特找出10款采购价低于30元，最低利润率35%，重量500g白牌商品', {})
  assert.equal(task, 'rank')
  assert.equal(rules.maxWeight, 500)
  assert.equal(rules.minMargin, 35)
  assert.equal(rules.maxCost, 30)
  assert.equal(
    rankAI(
      [
        base,
        { ...base, market: null },
        { ...base, sample: true },
        { ...base, takenDown: true },
        { ...base, expiresAt: '2020-01-01' },
      ],
      'SA',
      false,
      filterAI(rules),
    ).length,
    1,
  )
  assert.equal(rankAI([base], 'AE', false, filterAI({})).length, 0)
  assert.equal(
    candidate({ ...base, market: { ...base.market, prior7: 0, fx: null } }, 'SA', false).margin,
    null,
  )
  assert.equal(candidate({ ...base, market: { ...base.market, prior7: 0 } }, 'SA', false).growth, null)
  assert.throws(() => filterAI({ limit: 300 }))
  assert.throws(() => marketOf({ country: 'SA', competition: 101 }))
})
test('Advisor 02 · authorized market CSV, dedupe, demo exclusion, unread badge and stale ranking', async (t) => {
  const { act, call, ingest } = await make(t)
  await call('examples')
  const p = await ingest()
  assert.equal((await act('import', { csv: csv(base) })).imported.inserted, 0)
  const first = await act('pick', { push: true })
  assert.equal(first.result.pushed, true)
  assert.equal(first.result.items.length, 1)
  assert.equal(first.result.items[0].id, p.id)
  assert.equal((await call('badge')).ai.count, 1)
  assert.equal((await act('pick', { push: true })).result.pushed, false)
  assert.equal((await act('read', { demo: true })).inbox.length, 0)
  await act('ack')
  assert.equal((await call('badge')).ai, undefined)
  await reject(act('ask', { question: '阿联酋找出2款商品' }), 'nScope')
  await reject(
    act('import', { csv: csv({ ...base, market: { ...base.market, country: 'AE' } }) }),
    'aFields',
  )
  await reject(act('import', { csv: csv(base), confirm: false }), 'locked')
  await reject(act('promote', { product: p.id, country: 'AE' }), 'nScope')
  const next = { ...base, market: { ...base.market, sales7: 24, shipping: 8 } }
  assert.equal((await act('import', { csv: csv(next) })).imported.updated, 1)
  const updated = await act('pick', { push: true })
  assert.equal(updated.result.items[0].growth, -60)
  assert.equal(updated.result.items[0].margin, 58)
  assert.equal(updated.result.pushed, true)
  assert.equal(updated.inbox.length, 2)
  const incomplete = { ...next, market: { ...next.market, shipping: null } }
  await act('import', { csv: csv(incomplete) })
  assert.equal((await act('pick', { rules: { minMargin: 30 } })).result.items.length, 0)
  await call('import', { items: [{ ...base, takenDown: true }] })
  assert.equal((await act('pick')).result.items.length, 0)
})
test('Advisor 03 · scoped daily schedule survives scans, catches up once and stops on pause', async (t) => {
  const { act, svc, ingest, requests } = await make(t)
  await ingest()
  await act('schedule', { enabled: true, hour: 0, rules: { minMargin: 30 }, provider: 'qa' })
  await svc.poll()
  await svc.poll()
  const state = await act('read')
  assert.equal(state.inbox.length, 1)
  assert.ok(state.inbox[0].scheduled)
  assert.equal(state.schedule.status, 'sent')
  assert.equal(requests.length, 0)
  await act('schedule', { enabled: false })
  await svc.poll()
  assert.equal((await act('read')).schedule, null)
})
test('Advisor 04 · cloud consent, secret suppression, quotas, injected data and strict text-only responses', async (t) => {
  const { act, ai, cfg, requests, ingest, mock, call } = await make(t)
  cfg.ai[0].maxCalls = 2
  await ingest()
  await reject(act('ask', { provider: 'qa', question: 'what?' }), 'aConsent')
  assert.equal(requests.length, 0)
  const r = await ai('ask', { question: '找出 2 款商品 qa-person@example.test' })
  assert.equal(r.result.items[0].margin, 62)
  assert.equal(requests[0].init.redirect, 'error')
  assert.equal(requests[0].body.max_tokens, 280)
  assert.equal(requests[0].init.headers.Authorization, 'Bearer QA-KEY-NOT-A-REAL-SECRET')
  assert.doesNotMatch(requests[0].init.body, /qa-person|sourceId|QA-KEY|cookie|tokenEnv/)
  assert.doesNotMatch(JSON.stringify([r, await call('state')]), /QA-KEY|provider.invalid/)
  mock.response = () => new Response('denied', { status: 429 })
  const warning = await ai('pick')
  assert.equal(warning.result.warning, 'rateLimited')
  assert.equal(warning.result.engine, 'rules')
  assert.equal(warning.result.items.length, 1)
  await reject(ai('check'), 'aQuota')
  assert.equal((await act('read')).models[0].tokens, 57)
})
test('Advisor 05 · provider configuration, hosted allowlist, installer isolation and sandbox', async (t) => {
  assert.throws(() => providers([{ id: 'a', url: 'http://example.test/chat/completions', model: 'xx' }]))
  assert.throws(() =>
    providers([{ id: 'a', url: 'https://example.test/chat/completions?key=bad', model: 'xx' }]),
  )
  assert.throws(() =>
    providers([{ id: 'a', url: 'https://example.test/chat/completions', model: 'xx', token: 'x' }]),
  )
  const row = { id: 'abc', url: 'http://127.0.0.1:1234/v1/chat/completions', model: 'qa' }
  assert.equal(providers([row])[0].local, true)
  assert.throws(() => providers([row, row]))
  const { cfg, act, owner } = await make(t)
  cfg.publicOrigin = 'https://unit.invalid'
  assert.equal((await act('read')).models.length, 0)
  cfg.ai[0].owners = [owner]
  assert.equal((await act('read')).models.length, 1)
  cfg.sandbox = true
  assert.equal((await act('read')).models.length, 0)
})
test('Advisor 06 · wrong language, unsupported promotional claims and malformed model JSON blocked', async (t) => {
  const { ai, act, ingest, mock } = await make(t)
  const product = (await ingest()).id
  await reject(act('promote', { product }), 'aNeed')
  mock.response = () => reply('not json')
  await reject(ai('promote', { product }), 'badResponse')
  for (const headline of ['免费试用', 'Free gift', 'عرض مجاني']) {
    mock.response = () => reply(JSON.stringify({ ...promotion, headline }))
    await reject(ai('promote', { product }), 'aReview')
  }
  assert.equal((await act('read')).messages.length, 0)
  mock.response = () => reply(JSON.stringify({ ...promotion, system: 'should never persist' }))
  assert.deepEqual((await ai('promote', { product })).result.draft, promotion)
})
test('Advisor 07 · real form GET and POST, consent, origin, HTML escape, duplicates and paused campaign', async (t) => {
  const { app, ingest, publish, send, act } = await make(t, true)
  const c = await publish((await ingest()).id)
  const r = await fetch(app.base + c.link)
  const html = await r.text()
  assert.doesNotMatch(html, /<script>|<b>test|@example/)
  assert.match(html, /&lt;script&gt;/)
  assert.match(r.headers.get('content-security-policy'), /form-action 'self'/)
  assert.equal((await fetch(app.base + c.link, { method: 'POST', body: 'no' })).status, 403)
  assert.equal((await send(c, { agree: '' })).status, 400)
  assert.equal((await send(c, { contact: 'no' })).status, 400)
  assert.equal((await send(c)).status, 200)
  assert.equal((await send(c, { contact: 'QA-PERSON@EXAMPLE.TEST' })).status, 200)
  assert.equal((await act('read')).leads.length, 1)
  await act('campaign', { id: c.id, rev: c.rev, paused: true, spend: 20 })
  assert.equal((await send(c)).status, 404)
  await reject(act('campaign', { id: c.id, rev: c.rev, paused: false, spend: 20 }), 'conflict')
})
test('Advisor 08 · follow-up excludes PII, attributed wins, contact suppression, lead and account isolation', async (t) => {
  const { ingest, publish, send, act, ai, requests, signup, owner, call, s } = await make(t, true)
  const product = (await ingest()).id,
    c = await publish(product)
  await send(c)
  const r = await act('read'),
    lead = r.leads[0]
  const args = { id: lead.id, rev: 1, form: { stage: 'won', revenue: 90, note: 'private memo', next: '' } }
  const after = await act('lead', args)
  assert.deepEqual([after.campaigns[0].cac, after.campaigns[0].revenue], [20, 90])
  await ai('follow', { lead: lead.id, product, language: 'en' })
  assert.doesNotMatch(requests[0].init.body, /qa-person|QA Visitor|private memo/)
  const other = await signup()
  assert.equal((await act('read', {}, other.token)).leads.length, 0)
  await reject(act('lead', args, other.token), 'forbidden')
  await reject(act('lead', { ...args, demo: true }), 'locked')
  await act('lead', { id: lead.id, rev: 2, form: { ...args.form, stage: 'optout', revenue: 0 } })
  await reject(ai('follow', { lead: lead.id, product, language: 'en' }), 'forbidden')
  const c2 = await publish(product, 'OTHER')
  await send(c2)
  const end = await act('read')
  assert.equal(end.leads.length, 1)
  assert.doesNotMatch(JSON.stringify(end), /qa-person|QA Visitor|private memo/)
  await call('team', { op: 'create', title: 'Test' })
  s.run("UPDATE membership SET role='viewer' WHERE user_id=?", owner)
  await reject(act('read'), 'forbidden')
  assert.equal((await send(c2)).status, 404)
})
test('Advisor 09 · imported ledger facts, shop isolation and practice split; no order records reach provider', async (t) => {
  const { call, ai, requests } = await make(t)
  const shop = await call('commerce', {
    op: 'shop',
    name: 'Test',
    platform: 'Noon',
    code: 'AI1',
    currency: 'SAR',
  })
  await call('noon', {
    op: 'bind',
    shop: shop.id,
    rev: 0,
    profile: {
      project: 'TEST',
      store: 'QA',
      partner: '123',
      warehouse: 'QA',
      model: 'noon',
      fulfillment: 'FBP',
      country: 'SA',
    },
  })
  const opt = { shop: shop.id, rev: 1, question: '经营利润和销售额是多少？' }
  await call('finance', { op: 'seed', shop: shop.id, demo: true, rev: 0, scope: 1, confirm: true })
  const demo = await ai('ask', { ...opt, demo: true })
  assert.equal(demo.result.facts.profit, 2975)
  assert.equal(demo.result.facts.netSales, 8640)
  assert.doesNotMatch(requests[0].init.body, /DEMO-O|BANK-|customer|partner|project/)
  assert.equal((await ai('ask', opt)).result.facts.profit, undefined)
  await reject(ai('ask', { ...opt, rev: 99 }), 'nScope')
})
test('Advisor 10 · HTTP hot feed through model endpoint into the subscriber inbox; failed refresh holds push', async (t) => {
  const { createServer } = await import('node:http')
  const { cfg, act, owner, call } = await make(t)
  let outage = false,
    modelCalled = 0,
    hotCalled = 0
  const server = createServer(async (req, res) => {
    let payload = ''
    for await (const chunk of req) payload += chunk
    const body = JSON.parse(payload)
    if (req.url === '/hot') {
      hotCalled++
      if (outage) {
        res.writeHead(503)
        res.end()
        return
      }
      assert.equal(req.headers['x-marsa-user'], owner)
      res.end(JSON.stringify({ items: [base] }))
    } else {
      modelCalled++
      const inputs = JSON.parse(body.messages[1].content)
      assert.equal(inputs.products[0].name, 'Travel Cup')
      assert.equal(inputs.products[0].margin, 62)
      res.end(JSON.stringify({ choices: [{ message: { content: 'Ranking notes' } }] }))
    }
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  t.after(() => new Promise((done) => server.close(done)))
  const baseUrl = 'http://127.0.0.1:' + server.address().port
  cfg.hot = { url: baseUrl + '/hot' }
  cfg.ai = providers([{ id: 'testlocal', model: 'QA', url: baseUrl + '/v1/chat/completions' }])
  delete cfg.aiFetch
  const pick = () => act('pick', { refresh: true, push: true, provider: 'testlocal' })
  const a = await pick()
  assert.equal(a.result.answer, 'Ranking notes')
  assert.equal(a.inbox.length, 1)
  assert.equal(a.result.pushed, true)
  assert.equal((await call('badge')).ai.count, 1)
  outage = true
  const b = await pick()
  assert.equal(b.result.refreshError, 'upstreamError')
  assert.equal(b.result.pushed, undefined)
  assert.equal(b.inbox.length, 1)
  assert.equal(hotCalled, 2)
  assert.equal(modelCalled, 2)
})

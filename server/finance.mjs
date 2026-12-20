import { download } from './insight-noon.mjs'
import { mapField, required } from '../src/finance.mjs'
import { randomUUID } from 'node:crypto'
import { hash, now, strict, fail } from './store.mjs'
import {
  normalizeFinancial,
  reportKinds,
  feeTypes,
  day,
  entries,
  calculateFinance,
} from '../src/finance.mjs'
import { margin } from '../src/noon.mjs'
import { urgency, activeReturns, stockState } from '../src/fulfillment.mjs'
import { apiClient, scopeKeys } from './noon-api.mjs'

const empty = () => ({ rev: 0, batches: [], notes: [], labels: [], jobs: [], paused: true })
const compact = (s, n = 240) => (typeof s === 'string' ? s.trim().slice(0, n) : '')
const keyOf = (s, shop, demo, official = false) =>
  [s, shop.noon.rev, demo ? 'demo' : official ? 'official' : 'store'].join('|')
const safeKey = (v) => typeof v === 'string' && /^[\w.:-]{1,180}$/.test(v)
function checkBatch(book, profile, d, plans = []) {
  const { kind, rows, sign = 'signed' } = d
  strict(reportKinds.includes(kind) && ['signed', 'positive'].includes(sign), 'mFields')
  strict(Array.isArray(rows) && rows.length > 0 && rows.length <= 5000, 'fileSize')
  const index = entries(book)
  const known = new Map(index[kind].map((r) => [r.key, r.digest]))
  const purchases = new Set(index.cost.filter((r) => r.type === 'purchase').map((r) => r.item))
  const statements = new Map([...index.statement, ...index.detail].map((r) => [r.statement, r.date]))
  const campaignScope = new Map(
    index.ads.map((x) => [JSON.stringify([x.date, x.campaign]), [!!x.sku, x.billing]]),
  )
  const planMap = new Map(plans.map((r) => [r.partner_sku, r]))
  const staged = [],
    issues = [],
    lines = new Set()
  let duplicate = 0
  for (const [i, input] of rows.entries()) {
    const line = Number.isSafeInteger(input?._line) && input._line > 0 ? input._line : i + 2
    try {
      strict(!lines.has(line), 'duplicate')
      lines.add(line)
      const r = normalizeFinancial(kind, input, profile, sign)
      const digest = hash(JSON.stringify(r))
      if (known.has(r.key)) {
        strict(digest === known.get(r.key), 'mConflict')
        duplicate++
        continue
      }
      if (kind === 'detail' || kind === 'statement') {
        strict(!statements.has(r.statement) || statements.get(r.statement) === r.date, 'mDateConflict')
        statements.set(r.statement, r.date)
      }
      if (kind === 'cost' && r.type === 'purchase') {
        strict(!purchases.has(r.item), 'mDoubleCost')
        purchases.add(r.item)
      }
      if (kind === 'ads') {
        const k = JSON.stringify([r.date, r.campaign]),
          prior = campaignScope.get(k)
        strict(!prior || (prior[0] === !!r.sku && prior[1] === r.billing), 'mGrain')
        campaignScope.set(k, [!!r.sku, r.billing])
      }
      known.set(r.key, digest)
      const plan = kind === 'detail' && r.sales > 0 && planMap.get(r.sku)
      const expected = plan && !plan.sample && margin(plan)
      staged.push({
        ...r,
        line,
        digest,
        ...(expected ? { estimated: Math.round(expected.profit * 100), planRev: plan.rev } : {}),
      })
    } catch (e) {
      issues.push({ line, code: e.publicCode || 'mFields', field: e.detail?.field || '' })
    }
  }
  const receipt = hash(
    JSON.stringify([kind, sign, book.rev, compact(d.source, 100), staged, duplicate, issues]),
  )
  return { staged, receipt, duplicate, issues, kind, sign }
}
function insert(book, b, source) {
  strict(!b.issues.length, 'mFields')
  if (!b.staged.length) return
  const batch = {
    id: randomUUID(),
    at: now(),
    source,
    kind: b.kind,
    sign: b.sign,
    rows: b.staged,
    duplicate: b.duplicate,
    digest: b.receipt,
  }
  book.batches.unshift(batch)
  return batch
}
function seed(book, p) {
  const curr = p.country === 'SA' ? 'SAR' : 'AED'
  const sets = Object.fromEntries(reportKinds.map((k) => [k, []]))
  const products = ['CUP-001', 'BAG-002', 'LAMP-003']
  for (const sku of products)
    sets.rate.push({
      partner_sku: sku,
      effective_from: '2025-01-01',
      fulfillment: p.fulfillment,
      commission_pct: 10,
      fixed_fee: 6,
      fee_vat_pct: 5,
      source: 'DEMO · v1',
    })
  const end = new Date()
  for (let i = 0; i < 6; i++) {
    const date = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 5 + i, 1))
      .toISOString()
      .slice(0, 10)
    const statement_nr = 'DEMO-S' + (i + 1),
      base = { statement_date: date, statement_nr }
    const count = [5, 8, 6, 10, 9, 13][i]
    let sum = 0
    for (let j = 0; j < count; j++) {
      const value = [120, 240, 160][j % 3],
        sku = products[j % 3],
        item = 'I-' + i + '-' + j
      const fee = value / 10 + (j === 4 ? 1 : 0),
        net = value - fee - 6
      sets.detail.push({
        ...base,
        order_nr: 'DEMO-O' + i + '-' + j,
        item_nr: item,
        partner_sku: sku,
        net_proceeds: value,
        referral_fee: -fee,
        fulfillment_fee: -6,
        total_payment: net,
        ordered_date: date,
        fee_name: 'Sale',
      })
      sets.cost.push({
        cost_ref: 'P-' + item,
        cost_date: date,
        kind: 'purchase',
        item_nr: item,
        partner_sku: sku,
        unit_cost: [48, 115, 61][j % 3],
        logistics: 8,
      })
      sum += net
    }
    const spend = 30 + 5 * i
    for (const [name, n] of [
      ['Advertising Fee', -spend],
      ['Storage Fee', -10],
      ['noon promo', 20],
    ]) {
      sets.detail.push({
        ...base,
        fee_name: name,
        reference_nr: 'REF-' + i + '-' + name,
        other_amounts: n,
        total_payment: n,
      })
      sum += n
    }
    if (i === 4) {
      sets.detail.push({
        ...base,
        order_nr: 'DEMO-O3-0',
        item_nr: 'I-3-0',
        partner_sku: products[0],
        net_proceeds: -120,
        referral_fee: 12,
        return_fee: -5,
        total_payment: -113,
        fee_name: 'Refund',
      })
      sets.cost.push({
        cost_ref: 'CR-1',
        cost_date: date,
        kind: 'credit',
        item_nr: 'I-3-0',
        partner_sku: products[0],
        unit_cost: 48,
      })
      sum -= 113
    }
    sets.statement.push({
      ...base,
      opening_balance: 0,
      statement_amount: sum,
      statement_vat: -8,
      payout: sum - 8,
      closing_balance: 0,
    })
    sets.bank.push({
      statement_nr,
      received_date: date,
      bank_reference: 'BANK-' + i,
      net_received: sum - 10,
      bank_fee: 2,
    })
    sets.ads.push(
      {
        report_date: date,
        campaign_id: 'C-1',
        campaign_name: 'NOON · Home',
        billing: 'statement',
        spend,
        attributed_sales: count * 58,
        impressions: count * 200,
        clicks: count * 11,
        ad_orders: count - 2,
      },
      {
        report_date: date,
        campaign_id: 'C-2',
        campaign_name: 'Social',
        billing: 'external',
        spend: 12 + i,
        attributed_sales: count * 15,
        impressions: count * 300,
        clicks: count * 6,
        ad_orders: 2,
      },
    )
    sets.traffic.push({
      report_date: date,
      visits: count * 29 + 4,
      store_orders: count,
      units: count,
      gmv: sets.detail
        .filter((x) => x.statement_nr === statement_nr && x.net_proceeds > 0)
        .reduce((v, x) => v + x.net_proceeds, 0),
    })
  }
  for (const kind of reportKinds)
    insert(
      book,
      checkBatch(book, p, {
        kind,
        rows: sets[kind].map((x) => ({ ...x, id_partner: p.partner, currency_code: curr })),
      }),
      'DEMO',
    )
}
// An OAuth export is never mixed into the editable file ledger.
async function officialBatch(config, book, shop, job, spec, link) {
  const [header, ...matrix] = await download(config, link, spec.hosts)
  strict(header?.length && header.length <= 180 && matrix.length > 0 && matrix.length <= 5000, 'fileSize')
  const mapping = header.map((h) => mapField(spec.kind, h))
  const cols = mapping.filter(Boolean)
  strict(
    new Set(cols).size === cols.length &&
      [...required[spec.kind], 'id_partner', 'store', 'country_code'].every((k) => cols.includes(k)),
    'nHeader',
  )
  const rows = matrix.map((line, i) => {
    strict(line.length === mapping.length, 'nHeader')
    const row = { _line: i + 2 }
    mapping.forEach((k, j) => {
      if (k) row[k] = line[j].trim()
    })
    const date = day(row.report_date || row.statement_date)
    strict(
      date &&
        date >= job.from &&
        date <= job.to &&
        row.id_partner === shop.noon.partner &&
        row.store === shop.noon.store &&
        row.country_code?.toUpperCase() === shop.noon.country,
      'nScope',
    )
    return row
  })
  const batch = checkBatch(book, shop.noon, { kind: spec.kind, rows, source: job.ref })
  strict(!batch.issues.length, batch.issues[0]?.code || 'mFields')
  const inserted = insert(book, batch, 'NOON · ' + job.ref)
  if (inserted) inserted.origin = 'official'
  calculateFinance(book)
  return { imported: batch.staged.length, duplicate: batch.duplicate }
}
function health(s, owner, shop, official = false) {
  const ops = s
    .list(owner, 'fulfillment')
    .filter(
      (x) =>
        x.shop === shop.id &&
        (official ? x.channel === 'official' && x.oauth : !x.oauth && x.channel !== 'demo') &&
        x.scope === shop.noon.rev,
    )
  const offers = official ? [] : s.list(owner, 'noonOffer').filter((x) => x.shop === shop.id)
  return {
    ops: ops.map((x) => ({
      source: x.channel,
      system: x.system,
      late: x.orders.filter((o) => urgency(o) === 'late').length,
      risk: x.stock.filter((r) => stockState(r, x.threshold) !== 'normal').length,
      returns: x.returns.filter(activeReturns).length,
      time: x.updated,
    })),
    offline: offers.length
      ? offers.filter((x) => x.is_active === true && x.live_status === false).length
      : null,
    unknown: offers.filter((x) => x.live_status == null).length,
    offers: offers.length,
  }
}
function validateScope(s, owner, shop, scope) {
  strict(shop.platform === 'Noon' && shop.noon && shop.noon.rev === scope, 'nScope')
  strict(s.first('SELECT role FROM membership WHERE user_id=?', owner)?.role !== 'viewer', 'forbidden')
}
export function financeService(s, config) {
  const active = new Set(),
    accounts = config.noonAccounts || [],
    clients = new WeakMap()
  const channel = (owner, shop) =>
    accounts.find(
      (x) =>
        x.owner === owner &&
        x.shop === shop.id &&
        (x.financeReports?.length || x.financeCatalog) &&
        scopeKeys.every((k) => x[k] === shop.noon[k]),
    )
  const service = (b) => {
    if (!clients.has(b)) clients.set(b, apiClient(b, config.timeout, config.noonFetch))
    return clients.get(b)
  }
  async function run(owner, d, background = false) {
    strict(typeof d.shop === 'string' && typeof d.demo === 'boolean', 'invalid')
    const shop = s.get(owner, 'shop', d.shop)
    validateScope(s, owner, shop, d.scope)
    const official = d.official === true
    strict(!official || !d.demo, 'invalid')
    const ref = keyOf(shop.id, shop, d.demo, official)
    const load = () =>
      s.byRef(owner, 'finance', ref) || { ...empty(), shop: d.shop, scope: d.scope, demo: d.demo, official }
    const candidate = !d.demo && !config.sandbox && channel(owner, shop)
    const book = load(),
      b = candidate && !!candidate.oauth === official && candidate,
      op = d.op
    const output = (extra) => ({
      ...book,
      health: d.demo ? null : health(s, owner, shop, official),
      catalogEnabled: !!b,
      reports: b ? (b.financeReports || []).map((x) => ({ code: x.code, kind: x.kind })) : [],
      ...extra,
    })
    if (op === 'read') return output()
    if (official) {
      strict(b, 'notConfigured')
      b.checkAccess()
      strict(['catalog', 'request', 'status', 'pause'].includes(op), 'locked')
    }
    strict(!active.has(ref), 'fBusy')
    strict(background || book.rev === d.rev, 'conflict')
    const save = (action, record = '') => {
      if (official) b.checkAccess()
      validateScope(s, owner, s.get(owner, 'shop', shop.id), d.scope)
      strict(book.rev === load().rev, 'conflict')
      book.rev++
      const saved = s.save(owner, 'finance', book, ref)
      Object.assign(book, saved)
      s.audit(owner, record || shop.id, 'finance', action)
    }
    if (['preview', 'commit'].includes(op)) {
      strict(!d.demo, 'locked')
      const plans = s.list(owner, 'noonItem').filter((x) => x.shop === shop.id)
      const batch = checkBatch(book, shop.noon, d, plans)
      if (op === 'preview')
        return {
          count: batch.staged.length,
          duplicate: batch.duplicate,
          receipt: batch.receipt,
          issues: batch.issues.slice(0, 50),
          errors: batch.issues.length,
          sample: batch.staged.slice(0, 8),
        }
      strict(d.confirm === true && d.receipt === batch.receipt && batch.staged.length > 0, 'conflict')
      const item = insert(book, batch, compact(d.source, 100) || 'file')
      calculateFinance(book)
      save(op, item.id)
      return output()
    }
    strict(background || d.confirm === true)
    if (op === 'seed') {
      strict(d.demo && !book.batches.length, 'locked')
      seed(book, shop.noon)
    } else if (op === 'void') {
      const batch = book.batches.find((x) => x.id === d.batch)
      strict(batch && !batch.voided && !d.demo && compact(d.note).length >= 3, 'locked')
      batch.voided = now()
      batch.reason = compact(d.note)
    } else if (op === 'note' || op === 'label') {
      const batch = book.batches.find((x) => x.id === d.batch && !x.voided)
      const row = batch?.rows.find((x) => x.line === d.line)
      strict(row && compact(d.note).length >= 2, 'mFields')
      const note = { batch: d.batch, line: d.line, at: now(), text: compact(d.note) }
      if (op === 'label') {
        strict(row.parts?.other && feeTypes.includes(d.category), 'mFields')
        book.labels.unshift({ ...note, category: d.category })
      } else book.notes.unshift(note)
    } else if (b && ['catalog', 'request', 'status', 'pause'].includes(op)) {
      const api = service(b)
      if (op === 'pause') {
        book.paused = d.paused !== false
        save(op)
        return output()
      }
      if (op === 'catalog') {
        const list = (await api.reportTypes()).export_categories
        strict(Array.isArray(list), 'badResponse')
        return output({
          available: list
            .map((x) => x.export_category_code)
            .filter(safeKey)
            .slice(0, 500),
        })
      }
      const job = book.jobs.find((x) => x.id === d.job)
      const spec = b.financeReports?.find((x) => x.code === (op === 'request' ? d.code : job?.code))
      strict(spec, 'forbidden')
      active.add(ref)
      try {
        if (op === 'request') {
          strict(
            day(d.from) && day(d.to) && d.from <= d.to && day(d.from) === d.from && day(d.to) === d.to,
            'mFields',
          )
          strict(
            !book.jobs.some((j) => j.code === d.code && j.from === d.from && j.to === d.to && !j.complete),
            'locked',
          )
          if (official) strict(Date.parse(d.to) - Date.parse(d.from) < 92 * 86400000, 'mFields')
          const params = Object.fromEntries(
            Object.entries(spec.params).map(([k, v]) => [
              k,
              v === '$from' ? d.from : v === '$to' ? d.to : v,
            ]),
          )
          const list = (await api.reportTypes()).export_categories
          strict(
            list?.some((x) => x.export_category_code === spec.code),
            'notConfigured',
          )
          const response = await api.requestReport(spec.code, params)
          strict(safeKey(response.export_code), 'badResponse')
          book.jobs.unshift({
            id: randomUUID(),
            code: spec.code,
            kind: spec.kind,
            from: d.from,
            to: d.to,
            ref: response.export_code,
            at: now(),
            status: 'queued',
            complete: false,
          })
          if (official) book.paused = false
          save(op)
          return output()
        }
        if (official) strict(job && !job.complete, 'locked')
        const r = await api.reportStatus(job.ref)
        strict(
          r.project_code === b.project && r.export_category_code === job.code && r.export_code === job.ref,
          'nScope',
        )
        const status = compact(r.export_status, 45)
        strict(status && (!official || /^[a-zA-Z0-9 _-]{1,45}$/.test(status)), 'badResponse')
        let link = ''
        if (r.download_url) {
          strict(typeof r.download_url === 'string' && URL.canParse(r.download_url), 'badResponse')
          const url = new URL(r.download_url)
          strict(
            url.protocol === 'https:' &&
              !url.username &&
              !url.password &&
              !url.port &&
              spec.hosts.includes(url.hostname),
            'nScope',
          )
          link = url.href
        }
        if (official) {
          const failed = /failed|expired|cancelled|error/i.test(status)
          strict(!failed || !link, 'badResponse')
          if (link) {
            b.checkAccess()
            const counts = await officialBatch(config, book, shop, job, spec, link)
            Object.assign(job, counts)
          }
          Object.assign(job, {
            status: link ? 'imported' : status,
            checked: now(),
            complete: !!link || failed,
            error: failed ? 'fRejected' : '',
          })
          save(op)
          return output()
        }
        job.status = status
        job.checked = now()
        job.complete = !!link || /failed|expired|cancelled|error/i.test(status)
        save(op)
        return output(!background && link ? { download: { link, job: job.id } } : {})
      } catch (e) {
        if (official && op === 'status' && job && !job.complete) {
          const prior = load()
          // Discard any staged changes on a failed validation or download.
          Object.assign(book, prior)
          const pending = book.jobs.find((x) => x.id === d.job)
          if (pending && !pending.complete) {
            pending.error = e.publicCode || 'badResponse'
            pending.checked = now()
            pending.attempts = (pending.attempts || 0) + 1
            if (pending.attempts >= 5 || !['fRemote', 'timeout', 'rateLimited'].includes(pending.error))
              pending.complete = true
            save('reportError')
          }
        }
        throw e
      } finally {
        active.delete(ref)
      }
    } else fail('notConfigured')
    save(op, d.batch)
    return output()
  }
  let working = false
  async function poll() {
    if (working || config.sandbox) return
    working = true
    try {
      for (const b of accounts.filter((x) => x.financeReports?.length)) {
        try {
          const shop = s.get(b.owner, 'shop', b.shop)
          const data = s.byRef(b.owner, 'finance', keyOf(b.shop, shop, false, !!b.oauth))
          if (!data || data.paused) continue
          const job = data.jobs
            .filter((x) => !x.complete && (!x.checked || Date.parse(x.checked) < Date.now() - 60000))
            .sort((a, b) => (a.checked || a.at).localeCompare(b.checked || b.at))[0]
          if (job)
            await run(
              b.owner,
              {
                shop: b.shop,
                scope: data.scope,
                demo: false,
                official: !!b.oauth,
                op: 'status',
                job: job.id,
              },
              true,
            )
        } catch {
          /* Retain the last verified state for this merchant. */
        }
      }
    } finally {
      working = false
    }
  }
  return { run, poll }
}

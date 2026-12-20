import { parse } from 'csv-parse/sync'
import { apiClient, scopeKeys } from './noon-api.mjs'
import { parseInsightTable } from './insight-sources.mjs'
import { fail, strict, hash } from './store.mjs'

const jobKind = 'insightExport'
const validDay = (d) =>
  typeof d === 'string' &&
  /^\d{4}-\d\d-\d\d$/.test(d) &&
  Number.isFinite(Date.parse(d)) &&
  new Date(d).toISOString().startsWith(d)
export async function download(cfg, link, hosts) {
  strict(typeof link === 'string' && URL.canParse(link), 'badResponse')
  const u = new URL(link)
  strict(
    u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.port &&
      !u.hash &&
      hosts.includes(u.hostname),
    'nScope',
  )
  const signal = AbortSignal.timeout(cfg.timeout)
  let text
  try {
    const response = await (cfg.noonFetch || fetch)(u.href, {
      method: 'GET',
      redirect: 'error',
      credentials: 'omit',
      signal,
      headers: { Accept: 'text/csv, text/plain, application/octet-stream' },
    })
    if (response.status !== 200) {
      await response.body?.cancel()
      fail('fRemote')
    }
    const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
    strict(
      !mime ||
        [
          'text/csv',
          'text/plain',
          'application/octet-stream',
          'application/csv',
          'application/vnd.ms-excel',
        ].includes(mime),
      'badResponse',
    )
    let length = 0
    const parts = []
    for await (const part of response.body) {
      length += part.length
      strict(length <= 4 * 1024 * 1024, 'fileSize')
      parts.push(part)
    }
    text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(parts))
    strict(!text.includes('\0') && !/^\s*(?:PK\x03|[<{[])/.test(text), 'badResponse')
  } catch (e) {
    if (e.publicCode) throw e
    fail(signal.aborted ? 'timeout' : 'fRemote')
  }
  try {
    return parse(text, {
      bom: true,
      relax_column_count: true,
      max_record_size: 65536,
      skip_empty_lines: true,
    })
  } catch {
    fail('invalidCSV')
  }
}

// Only credentials and export categories explicitly bound to this account and store are eligible.
// Do not infer a search report from a finance/traffic category. The temporary URL never leaves the service.
export function marketNoon(s, cfg) {
  const clients = new Map(),
    running = new Set()
  function available(owner, country) {
    if (cfg.sandbox) return []
    const list = []
    for (const binding of cfg.noonAccounts || []) {
      if (binding.owner !== owner || binding.country !== country || !binding.marketReports?.length) continue
      if (!s.first("SELECT id FROM records WHERE owner=? AND id=? AND kind='shop'", owner, binding.shop))
        continue
      const shop = s.get(owner, 'shop', binding.shop)
      if (shop.platform !== 'Noon' || !shop.noon || !scopeKeys.every((k) => shop.noon[k] === binding[k]))
        continue
      for (const spec of binding.marketReports) list.push({ shop, spec, binding })
    }
    return list
  }
  function options(owner, country) {
    const list = available(owner, country)
    return {
      noon: list.map(({ shop, spec }) => ({
        shop: shop.id,
        name: shop.name,
        source: spec.source,
        code: spec.code,
      })),
      noonDaily: list.some(({ spec }) => spec.daily),
    }
  }
  async function sync(owner, country, { shop: shopId, code, from, to }, today, validate) {
    strict(
      validDay(from) &&
        validDay(to) &&
        from <= to &&
        to <= today &&
        Date.parse(to) - Date.parse(from) < 365 * 86400000,
      'insightDate',
    )
    const entry = available(owner, country).find((x) => x.shop.id === shopId && x.spec.code === code)
    strict(entry, 'forbidden')
    const { binding: b, shop, spec } = entry
    const key = hash(
      JSON.stringify([shop.id, shop.noon.rev, country, spec.code, spec.source, spec.params, from, to]),
    )
    const check = () => {
      validate()
      const active = available(owner, country).find((x) => x.binding === b && x.spec === spec)
      strict(active && active.shop.noon.rev === shop.noon.rev, 'nScope')
    }
    strict(!running.has(key), 'locked')
    running.add(key)
    try {
      if (!clients.has(b)) clients.set(b, apiClient(b, cfg.timeout, cfg.noonFetch))
      const api = clients.get(b)
      let job = s.byRef(owner, jobKind, key)
      if (job?.batchId) {
        const batch = s.get(owner, 'insightBatch-' + country + '-real', job.batchId)
        if (batch.active) return { duplicate: true }
      }
      if (!job) {
        const list = (await api.reportTypes()).export_categories
        strict(Array.isArray(list) && list.some((x) => x.export_category_code === code), 'notConfigured')
        check()
        const params = Object.fromEntries(
          Object.entries(spec.params).map(([k, v]) => [k, v === '$from' ? from : v === '$to' ? to : v]),
        )
        const res = await api.requestReport(code, params)
        strict(
          typeof res?.export_code === 'string' && /^[\w.:-]{1,180}$/.test(res.export_code),
          'badResponse',
        )
        job = s.save(owner, jobKind, { shop: shop.id, ref: res.export_code, code, from, to }, key)
        s.audit(owner, job.id, 'insightExport', country)
        return { exportPending: true }
      }
      const r = await api.reportStatus(job.ref)
      strict(
        r.project_code === b.project && r.export_category_code === code && r.export_code === job.ref,
        'nScope',
      )
      strict(typeof r.export_status === 'string' && r.export_status.trim(), 'badResponse')
      if (/failed|expired|cancelled|error/i.test(r.export_status)) {
        s.remove(owner, jobKind, job.id)
        fail('fRemote')
      }
      if (!r.download_url) return { exportPending: true }
      check()
      const matrix = await download(cfg, r.download_url, spec.hosts)
      const rows = parseInsightTable(matrix, { country, from, to, source: spec.source })
      check()
      return {
        data: { rows, source: spec.source, from, to, label: shop.name, shop: shop.id },
        commit: (batchId) => {
          check()
          s.save(owner, jobKind, { ...job, batchId }, key)
        },
      }
    } finally {
      running.delete(key)
    }
  }
  return { sync, available, options }
}

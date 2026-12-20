import { randomUUID } from 'node:crypto'
import { strict } from './store.mjs'
import { categories, classify } from '../src/domain.mjs'

// Per-process read cache. The SQL revision changes in the same transaction as a
// mutation (including a rollback). No account credentials or message data enter it.
function boundedCache() {
  const entries = new Map()
  let bytes = 0,
    hits = 0,
    misses = 0
  const evict = (k) => {
    bytes -= entries.get(k).size
    entries.delete(k)
  }
  return {
    get(key, load) {
      const saved = entries.get(key)
      if (saved && saved.value?.nextExpiry != null && saved.value.nextExpiry <= Date.now() / 1000)
        evict(key)
      else if (saved) {
        entries.delete(key)
        entries.set(key, saved)
        hits++
        return saved.value
      }
      misses++
      const value = load()
      const size = 2 * (key.length + JSON.stringify(value).length) + 512
      if (size <= 524288) {
        while (entries.size >= 2048 || bytes + size > 24 * 1024 * 1024) evict(entries.keys().next().value)
        entries.set(key, { value, size })
        bytes += size
      }
      return value
    },
    clear() {
      entries.clear()
      bytes = 0
    },
    stats: () => ({ entries: entries.size, estimatedBytes: bytes, hits, misses }),
  }
}
const field = (k) => "json_extract(content,'$." + k + "')"
const expiry = field('expiresAt')
const active =
  "kind='product' AND NOT coalesce(" +
  field('takenDown') +
  ',0) AND (' +
  expiry +
  ' IS NULL OR ' +
  expiry +
  "='' OR unixepoch(" +
  expiry +
  ",'subsec')>?)"
const unpack = (r) => ({ ...JSON.parse(r.content), id: r.id, created: r.created, updated: r.updated })
export function catalogRead(s) {
  const cache = boundedCache()
  let epoch = randomUUID(),
    external = s.first('PRAGMA data_version').data_version
  const db = s.db
  db.exec(
    'CREATE TEMP TABLE IF NOT EXISTS marsa_changes(owner TEXT PRIMARY KEY, products INTEGER DEFAULT 0, tasks INTEGER DEFAULT 0)',
  )
  for (const [operation, row] of [
    ['INSERT', 'NEW'],
    ['UPDATE', 'NEW'],
    ['DELETE', 'OLD'],
  ]) {
    db.exec(
      'CREATE TEMP TRIGGER IF NOT EXISTS marsa_track_' +
        operation +
        ' AFTER ' +
        operation +
        ' ON main.records WHEN ' +
        row +
        ".kind IN ('product','job','shipment') BEGIN " +
        'INSERT INTO marsa_changes(owner,products,tasks) VALUES(' +
        row +
        '.owner,' +
        row +
        ".kind='product'," +
        row +
        ".kind<>'product') " +
        'ON CONFLICT(owner) DO UPDATE SET products=products+excluded.products,tasks=tasks+excluded.tasks; END;',
    )
  }
  db.exec(
    'CREATE INDEX IF NOT EXISTS catalog_summary ON records(owner,' +
      ['takenDown', 'expiresAt', 'category', 'recommended', 'score', 'sample', 'unread', 'source']
        .map(field)
        .join(',') +
      ") WHERE kind='product'",
  )
  db.function('marsa_lower', { deterministic: true }, (v) => String(v ?? '').toLowerCase())
  db.function('marsa_review', { deterministic: true }, (brand, oem, review, rule) =>
    classify({ brand, oem: oem == null ? null : oem === 1, review }, rule),
  )
  function change(owner) {
    const other = s.first('PRAGMA data_version').data_version
    if (other !== external) {
      epoch = randomUUID()
      external = other
      cache.clear()
    }
    return (
      s.first('SELECT products,tasks FROM marsa_changes WHERE owner=?', owner) || { products: 0, tasks: 0 }
    )
  }
  const cached = (key, load) => (db.isTransaction ? load() : cache.get(JSON.stringify(key), load))
  function summary(owner, prefs) {
    const rev = change(owner).products
    const time = Date.now() / 1000
    // The next automatic expiry must invalidate summaries even without a DB write.
    const key = [epoch, owner, rev, prefs]
    return cached(key, () => {
      const r = s.first(
        'SELECT min(unixepoch(' +
          expiry +
          ",\'subsec\')) AS nextExpiry, COUNT(*) AS total, coalesce(sum(" +
          field('sample') +
          '=1),0) AS samples, coalesce(sum(' +
          field('source') +
          "='1688'),0) AS supply,coalesce(sum(" +
          field('source') +
          "='1688' AND " +
          field('sample') +
          '=1),0) AS supplySamples, ' +
          'coalesce(sum(' +
          field('unread') +
          '=1 AND ' +
          field('recommended') +
          '=1 AND ' +
          field('category') +
          ' IN (SELECT value FROM json_each(?)) AND (?=0 OR ' +
          field('score') +
          '>=?)),0) AS unread FROM records INDEXED BY catalog_summary WHERE owner=? AND ' +
          active,
        JSON.stringify(prefs.categories),
        prefs.minScore,
        prefs.minScore,
        owner,
        time,
      )
      return { ...r, revision: randomUUID() }
    })
  }
  function page(owner, d, all = false) {
    const {
      view = 'library',
      filter = 'all',
      category = 'all',
      query = '',
      sort = 'sortNew',
      offset = 0,
    } = d
    strict(
      ['library', 'hot', 'supply'].includes(view) && ['sortNew', 'sortScore', 'sortPrice'].includes(sort),
    )
    strict(
      filter === 'all' ||
        (view === 'hot'
          ? filter === 'unread'
          : view === 'library'
            ? filter === 'saved'
            : ['yes', 'no', 'pending'].includes(filter)),
    )
    strict(
      (category === 'all' || categories.includes(category)) &&
        typeof query === 'string' &&
        query.length <= 300,
    )
    strict(Number.isSafeInteger(offset) && offset >= 0 && offset <= 10000000)
    const prefs = s.user(owner).prefs
    const stats = summary(owner, prefs)
    const q = query.trim().toLowerCase()
    const load = () => {
      const params = [owner, Date.now() / 1000]
      let where = ' FROM records WHERE owner=? AND ' + active
      if (view === 'supply') where += ' AND ' + field('source') + "='1688'"
      if (view === 'hot') {
        where +=
          ' AND ' +
          field('recommended') +
          '=1 AND ' +
          field('category') +
          ' IN (SELECT value FROM json_each(?)) AND (?=0 OR ' +
          field('score') +
          '>=?)'
        params.push(JSON.stringify(prefs.categories), prefs.minScore, prefs.minScore)
      }
      const base =
        view === 'hot'
          ? cached([owner, stats.revision, 'hot'], () =>
              s.first('SELECT count(*) AS n, sum(' + field('sample') + '=1) AS samples' + where, ...params),
            )
          : view === 'supply'
            ? { n: stats.supply, samples: stats.supplySamples }
            : { n: stats.total, samples: stats.samples }
      if (filter !== 'all') {
        if (view === 'supply') {
          where += ' AND marsa_review(' + ['brand', 'oem', 'review'].map(field).join(',') + ',?)=?'
          params.push(prefs.rule, filter)
        } else where += ' AND ' + field(filter) + '=1'
      }
      if (category !== 'all') {
        where += ' AND ' + field('category') + '=?'
        params.push(category)
      }
      if (q) {
        where +=
          ' AND instr(marsa_lower(' +
          ['name', 'arabic', 'source', 'sourceId', 'spec']
            .map((k) => 'coalesce(' + field(k) + ",'')")
            .join("||' '||") +
          '),?)>0'
        params.push(q)
      }
      const order =
        sort === 'sortScore'
          ? 'coalesce(' + field('score') + ',-1) DESC,'
          : sort === 'sortPrice'
            ? field('currency') + ' ASC,' + field('price') + ' IS NULL,' + field('price') + ' ASC,'
            : ''
      const total =
        q || category !== 'all' || filter !== 'all'
          ? s.first('SELECT count(*) AS n' + where, ...params).n
          : base.n
      const start = offset >= total ? Math.max(0, Math.floor((total - 1) / 24) * 24) : offset
      const sql =
        'SELECT id,created,updated,content' + where + ' ORDER BY ' + order + 'created DESC,rowid DESC'
      const items = (
        all ? s.rows(sql, ...params) : s.rows(sql + ' LIMIT 24 OFFSET ?', ...params, start)
      ).map(unpack)
      return {
        total,
        base: base.n,
        samples: !!base.samples,
        items,
        offset: start,
        revision: stats.revision,
      }
    }
    return all ? load() : cached([owner, stats.revision, view, filter, category, q, sort, offset], load)
  }
  const captured = (owner) =>
    s
      .rows(
        'SELECT id,created,updated,content FROM records WHERE owner=? AND ' +
          active +
          ' AND ' +
          field('channel') +
          "='capture' ORDER BY created DESC,rowid DESC LIMIT 3",
        owner,
        Date.now() / 1000,
      )
      .map(unpack)
  function running(owner, kind) {
    return s
      .rows(
        "SELECT id,created,updated,content FROM records WHERE owner=? AND kind=? AND kind IN ('job','shipment') AND json_extract(content,'$.status') IN ('queued','working','syncing') ORDER BY created DESC,rowid DESC",
        owner,
        kind,
      )
      .map(unpack)
  }
  function activity(owner, revision, view) {
    const { tasks } = change(owner)
    const current = epoch + '-' + tasks
    if (current === revision) return { revision: current, unchanged: true }
    return {
      revision: current,
      jobs: view === 'studio' ? s.list(owner, 'job') : running(owner, 'job'),
      shipments: view === 'shipping' ? s.list(owner, 'shipment') : running(owner, 'shipment'),
    }
  }
  return { summary, page, captured, activity, running, stats: cache.stats, clear: cache.clear }
}

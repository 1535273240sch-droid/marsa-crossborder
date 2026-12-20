import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto'
import { hash, fail, strict } from './store.mjs'

// Kept separate from generic records, full-text search, AI prompts and backup exports.
export function metaStore(s, cfg, clock) {
  s.db.exec(
    'CREATE TABLE IF NOT EXISTS meta_accounts(owner TEXT PRIMARY KEY REFERENCES users, uid TEXT UNIQUE, pid TEXT UNIQUE, rev TEXT UNIQUE, expires INTEGER, status TEXT, sealed BLOB);' +
      'CREATE TABLE IF NOT EXISTS meta_events(owner TEXT REFERENCES meta_accounts(owner) ON DELETE CASCADE, id TEXT, kind TEXT, at INTEGER, state TEXT, next INTEGER, tries INTEGER, sealed BLOB, PRIMARY KEY(owner,id));' +
      'CREATE TABLE IF NOT EXISTS meta_revocations(digest TEXT PRIMARY KEY, at INTEGER);' +
      'CREATE INDEX IF NOT EXISTS meta_recent ON meta_events(owner,kind,at);' +
      'CREATE INDEX IF NOT EXISTS meta_pending ON meta_events(state,next);',
  )
  const key = (kind, id) => hash([cfg.appId, kind, id].join(':'))
  function seal(label, data) {
    const iv = randomBytes(12)
    const c = createCipheriv('aes-256-gcm', cfg.key, iv)
    c.setAAD(Buffer.from(cfg.appId + ':' + label))
    const bytes = Buffer.concat([c.update(JSON.stringify(data), 'utf8'), c.final()])
    return Buffer.concat([iv, c.getAuthTag(), bytes])
  }
  function open(label, sealed) {
    try {
      const c = createDecipheriv('aes-256-gcm', cfg.key, sealed.slice(0, 12))
      c.setAAD(Buffer.from(cfg.appId + ':' + label))
      c.setAuthTag(sealed.slice(12, 28))
      return JSON.parse(Buffer.concat([c.update(sealed.slice(28)), c.final()]).toString())
    } catch {
      fail('metaVault')
    }
  }
  const row = (owner) => s.first('SELECT * FROM meta_accounts WHERE owner=?', owner)
  const valid = (owner, rev) =>
    s.first(
      'SELECT 1 FROM meta_accounts WHERE owner=? AND rev=? AND expires>? AND status=?',
      owner,
      rev,
      clock(),
      'active',
    )
  function expire(owner, rev) {
    s.run("UPDATE meta_accounts SET sealed=NULL, status='expired' WHERE owner=? AND rev=?", owner, rev)
  }
  function read(owner, rev) {
    const r = row(owner)
    if (!r) return null
    if (rev !== undefined) strict(rev === r.rev, 'metaChanged')
    if (r.expires <= clock() || r.status === 'expired') {
      if (r.sealed) expire(owner, r.rev)
      return { status: 'expired', rev: r.rev, expires: r.expires }
    }
    const account = open(owner + ':' + r.rev, r.sealed)
    return { ...account, status: 'active', rev: r.rev, expires: r.expires }
  }
  function bind(owner, identity, page) {
    const uid = key('user', identity.uid),
      pid = key('page', page.id)
    const r = row(owner)
    strict(!r || (r.uid === uid && r.pid === pid), 'metaChanged')
    strict(
      !s.first('SELECT 1 FROM meta_accounts WHERE (uid=? OR pid=?) AND owner<>?', uid, pid, owner),
      'metaInUse',
    )
    if (r?.sealed) read(owner, r.rev)
    const rev = randomUUID()
    const account = {
      userToken: identity.userToken,
      uid: identity.uid,
      page,
      since: clock(),
      checked: clock(),
      fields: [],
    }
    s.run(
      "INSERT INTO meta_accounts VALUES(?,?,?,?,?,'active',?) ON CONFLICT(owner) DO UPDATE SET rev=excluded.rev,expires=excluded.expires,status=excluded.status,sealed=excluded.sealed",
      owner,
      uid,
      pid,
      rev,
      identity.expires,
      seal(owner + ':' + rev, account),
    )
  }
  function save(owner, { rev, expires, ...account }) {
    strict(valid(owner, rev), 'metaChanged')
    s.run(
      'UPDATE meta_accounts SET expires=?, sealed=? WHERE owner=? AND rev=?',
      expires,
      seal(owner + ':' + rev, account),
      owner,
      rev,
    )
  }
  const remove = (owner) => s.run('DELETE FROM meta_accounts WHERE owner=?', owner)
  const byPage = (id) => s.first('SELECT owner FROM meta_accounts WHERE pid=?', key('page', id))?.owner
  const byUser = (id) => s.first('SELECT owner FROM meta_accounts WHERE uid=?', key('user', id))?.owner
  const eventKey = (owner, kind, id) => [owner, kind, id].join(':')
  function add(owner, kind, source, at, state, data) {
    const id = key(kind, source)
    return s.run(
      'INSERT OR IGNORE INTO meta_events VALUES (?,?,?,?,?,?,0,?)',
      owner,
      id,
      kind,
      at,
      state,
      clock(),
      seal(eventKey(owner, kind, id), data),
    ).changes
      ? id
      : null
  }
  function update(owner, kind, id, state, data, next = 0) {
    s.run(
      'UPDATE meta_events SET state=?,next=?,tries=tries+1,sealed=? WHERE owner=? AND kind=? AND id=?',
      state,
      next,
      seal(eventKey(owner, kind, id), data),
      owner,
      kind,
      id,
    )
  }
  const unpack = (r) => ({
    ...open(eventKey(r.owner, r.kind, r.id), r.sealed),
    id: r.id,
    kind: r.kind,
    at: r.at,
    state: r.state,
  })
  function get(owner, kind, id) {
    strict(typeof id === 'string')
    const r = s.first('SELECT * FROM meta_events WHERE owner=? AND kind=? AND id=?', owner, kind, id)
    strict(r, 'forbidden')
    return unpack(r)
  }
  function recent(owner, kind, offset = 0) {
    return s
      .rows(
        'SELECT * FROM meta_events WHERE owner=? AND kind=? ORDER BY at DESC,rowid DESC LIMIT 51 OFFSET ?',
        owner,
        kind,
        offset,
      )
      .map(unpack)
  }
  // Keep a non-reversible receipt only through the accepted replay window.
  function onceSigned(digest, removeData) {
    s.transaction(() => {
      if (s.run('INSERT OR IGNORE INTO meta_revocations VALUES (?,?)', digest, clock()).changes)
        removeData()
    })
  }
  function forget(owner, kind, id) {
    get(owner, kind, id)
    // Preserve only the duplicate marker until normal expiry. Replays must not restore PII.
    s.run(
      "UPDATE meta_events SET kind='removed',state='removed',sealed=? WHERE owner=? AND id=?",
      Buffer.alloc(0),
      owner,
      id,
    )
  }
  function sweep() {
    s.run('DELETE FROM meta_revocations WHERE at<?', clock() - 86500000)
    s.run(
      "UPDATE meta_accounts SET status='expired',sealed=NULL WHERE expires<=? AND sealed IS NOT NULL",
      clock(),
    )
    s.run('DELETE FROM meta_events WHERE at<?', clock() - cfg.retentionDays * 86400000)
  }
  return {
    onceSigned,
    forget,
    read,
    valid,
    expire,
    bind,
    save,
    remove,
    byPage,
    byUser,
    add,
    update,
    get,
    recent,
    sweep,
  }
}

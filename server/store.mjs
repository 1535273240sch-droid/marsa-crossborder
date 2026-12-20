import { DatabaseSync } from 'node:sqlite'
import { randomUUID, createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { defaults } from '../src/domain.mjs'
const derive = promisify(scrypt)
export const hash = (s) => createHash('sha256').update(s).digest('hex')
export const now = () => new Date().toISOString()
// Reserved internal owner label. It can never pass the email validator.
const deviceLabel = '本机工作区'
export function fail(code, detail) {
  throw Object.assign(new Error(code), { publicCode: code, detail })
}
export function strict(v, code = 'invalid') {
  if (!v) fail(code)
}
async function password(value, salt = randomBytes(16).toString('hex')) {
  const key = await derive(value, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 })
  return salt + '.' + key.toString('hex')
}
const code = () => randomBytes(16).toString('hex').toUpperCase().match(/.{4}/g).join('-')
export function openStore(file) {
  const db = new DatabaseSync(file)
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=4000;
  CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE,
    pass TEXT NOT NULL,recovery TEXT NOT NULL,prefs TEXT NOT NULL,created TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users,expires INTEGER);
  CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users, kind TEXT NOT NULL,
    ref TEXT NOT NULL, content TEXT NOT NULL, created TEXT NOT NULL, updated TEXT NOT NULL,
    UNIQUE(owner,kind,ref));
  CREATE INDEX IF NOT EXISTS recent_records ON records(owner,kind,updated);
  CREATE TABLE IF NOT EXISTS media(id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users, mime TEXT NOT NULL, bytes BLOB NOT NULL);
  CREATE TABLE IF NOT EXISTS audit(seq INTEGER PRIMARY KEY AUTOINCREMENT,owner TEXT NOT NULL REFERENCES users,
    record TEXT, action TEXT, detail TEXT, created TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS audit_record ON audit(owner,record,seq);
  CREATE TABLE IF NOT EXISTS receipts(owner TEXT NOT NULL REFERENCES users, key TEXT NOT NULL, receipt TEXT NOT NULL, created TEXT NOT NULL, PRIMARY KEY(owner,key));
  PRAGMA user_version=1;`)
  db.exec(`
    CREATE INDEX IF NOT EXISTS owner_created ON records(owner,kind,created);
    CREATE INDEX IF NOT EXISTS recent_audit ON audit(owner,seq);
    CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires);
    CREATE INDEX IF NOT EXISTS interrupted_tasks ON records(kind,json_extract(content,'$.status')) WHERE kind IN ('job','shipment');
    PRAGMA cache_size=-16384;
    PRAGMA journal_size_limit=67108864;
    PRAGMA optimize=0x10002;`)
  // Bounded per connection. Cache prepared SQL only, never results or bindings.
  const statements = new Map()
  function prepare(sql) {
    let stmt = statements.get(sql)
    if (!stmt) {
      stmt = db.prepare(sql)
      if (statements.size >= 256) statements.delete(statements.keys().next().value)
      statements.set(sql, stmt)
    }
    return stmt
  }
  const run = (sql, ...args) => prepare(sql).run(...args)
  const first = (sql, ...args) => prepare(sql).get(...args)
  const rows = (sql, ...args) => prepare(sql).all(...args)
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      db.exec('COMMIT')
      return result
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  function audit(owner, record, action, detail = '') {
    run(
      'INSERT INTO audit(owner,record,action,detail,created) VALUES(?,?,?,?,?)',
      owner,
      String(record).slice(0, 100),
      action,
      detail,
      now(),
    )
  }
  function denied(owner, id) {
    audit(owner, /^[a-f0-9-]{36}$/.test(id) ? id : '', 'denied')
    fail('forbidden')
  }
  function save(owner, kind, item, ref = item.id || randomUUID()) {
    const time = now(),
      id = item.id || randomUUID()
    const { created, updated, ...content } = item
    const result = run(
      `INSERT INTO records VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET content=excluded.content, updated=excluded.updated
      WHERE records.owner=excluded.owner AND records.kind=excluded.kind`,
      id,
      owner,
      kind,
      ref,
      JSON.stringify(content),
      time,
      time,
    )
    if (!result.changes) denied(owner, id)
    return get(owner, kind, id)
  }
  function unpack(row) {
    return row
      ? { ...JSON.parse(row.content), id: row.id, created: row.created, updated: row.updated }
      : null
  }
  function get(owner, kind, id) {
    const item = first('SELECT * FROM records WHERE owner=? AND kind=? AND id=?', owner, kind, id)
    if (!item) denied(owner, id)
    return unpack(item)
  }
  const byRef = (owner, kind, ref) =>
    unpack(first('SELECT * FROM records WHERE owner=? AND kind=? AND ref=?', owner, kind, ref))
  const list = (owner, kind) =>
    rows(
      'SELECT * FROM records WHERE owner=? AND kind=? ORDER BY created DESC,rowid DESC',
      owner,
      kind,
    ).map(unpack)
  function remove(owner, kind, id) {
    get(owner, kind, id)
    run('DELETE FROM records WHERE id=? AND owner=? AND kind=?', id, owner, kind)
  }
  function putMedia(owner, bytes, mime = 'image/png') {
    const id = randomUUID()
    run('INSERT INTO media VALUES(?,?,?,?)', id, owner, mime, bytes)
    return id
  }
  function media(owner, id) {
    const row = first('SELECT bytes,mime FROM media WHERE owner=? AND id=?', owner, id)
    if (!row) denied(owner, id)
    return { mime: row.mime, bytes: Buffer.from(row.bytes) }
  }
  function user(id) {
    const u = first('SELECT id,email,prefs,created FROM users WHERE id=?', id)
    return {
      ...u,
      ...(u.email === deviceLabel ? { local: true } : {}),
      prefs: { ...defaults, ...JSON.parse(u.prefs) },
    }
  }
  function localWorkspace(lang, previous) {
    return transaction(() => {
      let owner = first(
        'SELECT id FROM users WHERE email=? AND pass=? AND recovery=?',
        deviceLabel,
        '',
        '',
      )?.id
      if (!owner) {
        owner = randomUUID()
        run(
          'INSERT INTO users VALUES(?,?,?,?,?,?)',
          owner,
          deviceLabel,
          '',
          '',
          JSON.stringify({ ...defaults, lang: lang === 'ar' ? 'ar' : 'zh' }),
          now(),
        )
        audit(owner, '', 'localWorkspace')
      }
      if (
        typeof previous === 'string' &&
        previous.length === 64 &&
        first(
          'SELECT 1 FROM sessions WHERE token=? AND owner=? AND expires>?',
          hash(previous),
          owner,
          Date.now() + 60000,
        )
      ) {
        return { local: true, token: previous }
      }
      return { local: true, token: issueSession(owner) }
    })
  }
  function issueSession(owner) {
    const token = randomBytes(32).toString('hex')
    run('DELETE FROM sessions WHERE expires<=?', Date.now())
    run('INSERT INTO sessions VALUES(?,?,?)', hash(token), owner, Date.now() + 12 * 3600000)
    return token
  }
  function isLocal(owner) {
    return !!first('SELECT 1 FROM users WHERE id=? AND email=?', owner, deviceLabel)
  }
  const failures = new Map()
  async function auth(mode, { email, password: input, recovery, lang }) {
    strict(typeof email === 'string' && typeof input === 'string', 'invalidLogin')
    email = email.trim().toLowerCase()
    strict(email.length <= 180 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'invalidEmail')
    strict(input.length >= 10 && input.length <= 128, 'passwordLength')
    const user = first('SELECT * FROM users WHERE email=?', email)
    const tries = failures.get(email) || { time: Date.now(), n: 0 }
    if (Date.now() - tries.time > 300000) {
      tries.time = Date.now()
      tries.n = 0
    }
    if (tries.n >= 10) fail('rateLimited')
    tries.n++
    failures.set(email, tries)
    let owner = user?.id,
      recoveryCode
    if (mode === 'register' || mode === 'recover') {
      if (mode === 'register' && user) fail('emailTaken')
      if (
        mode === 'recover' &&
        (!user || typeof recovery !== 'string' || hash(recovery.trim().toUpperCase()) !== user.recovery)
      )
        fail('invalidRecovery')
      recoveryCode = code()
      const key = await password(input)
      if (mode === 'register') {
        if (first('SELECT id FROM users WHERE email=?', email)) fail('emailTaken')
        owner = randomUUID()
        run(
          'INSERT INTO users VALUES(?,?,?,?,?,?)',
          owner,
          email,
          key,
          hash(recoveryCode),
          JSON.stringify({ ...defaults, lang: lang === 'ar' ? 'ar' : 'zh' }),
          now(),
        )
      } else {
        transaction(() => {
          strict(
            run(
              'UPDATE users SET pass=?,recovery=? WHERE id=? AND recovery=?',
              key,
              hash(recoveryCode),
              owner,
              user.recovery,
            ).changes,
            'invalidRecovery',
          )
          run('DELETE FROM sessions WHERE owner=?', owner)
        })
      }
    } else {
      const key = await password(input, user?.pass.split('.')[0])
      if (
        !user ||
        !timingSafeEqual(Buffer.from(key), Buffer.from(user.pass)) ||
        first('SELECT pass FROM users WHERE id=?', owner).pass !== user.pass
      )
        fail('invalidLogin')
    }
    failures.delete(email)
    const token = issueSession(owner)
    audit(owner, '', mode)
    return { token, recoveryCode }
  }
  function authenticate(token) {
    if (typeof token !== 'string' || token.length !== 64) fail('unauthorized')
    const session = first('SELECT owner FROM sessions WHERE token=? AND expires>?', hash(token), Date.now())
    if (!session) fail('unauthorized')
    return session.owner
  }
  return {
    db,
    run,
    first,
    rows,
    transaction,
    audit,
    denied,
    save,
    get,
    byRef,
    list,
    remove,
    putMedia,
    media,
    user,
    localWorkspace,
    isLocal,
    auth,
    authenticate,
  }
}

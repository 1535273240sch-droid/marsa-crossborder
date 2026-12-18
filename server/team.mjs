import { randomUUID, randomBytes } from 'node:crypto'
import { strict, hash, now } from './store.mjs'
import { active } from './connectors.mjs'

const secret = () => randomBytes(18).toString('hex')
const limits = {
  starter: { seats: 3, cards: 60, shops: 2 },
  business: { seats: 20, cards: 600, shops: 25 },
}
export function initTeams(s) {
  s.db.exec(`
  CREATE TABLE IF NOT EXISTS teams(id TEXT PRIMARY KEY, owner TEXT NOT NULL UNIQUE REFERENCES users, title TEXT NOT NULL, until_ms INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS membership(user_id TEXT PRIMARY KEY REFERENCES users, team TEXT NOT NULL REFERENCES teams, role TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS by_team ON membership(team);
  CREATE TABLE IF NOT EXISTS invites(digest TEXT PRIMARY KEY, team TEXT NOT NULL REFERENCES teams, role TEXT NOT NULL, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS vouchers(digest TEXT PRIMARY KEY, days INTEGER NOT NULL, expires INTEGER NOT NULL, used_by TEXT, used_at TEXT);
  CREATE TABLE IF NOT EXISTS cards(id TEXT PRIMARY KEY,team TEXT NOT NULL REFERENCES teams, product_key TEXT NOT NULL, snapshot TEXT NOT NULL,
    author TEXT NOT NULL REFERENCES users, assignee TEXT REFERENCES users, stage TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', rev INTEGER DEFAULT 1, updated TEXT NOT NULL,
    UNIQUE(team,product_key));
  CREATE TABLE IF NOT EXISTS team_events(seq INTEGER PRIMARY KEY AUTOINCREMENT, team TEXT NOT NULL REFERENCES teams, actor TEXT NOT NULL REFERENCES users,
    action TEXT NOT NULL, detail TEXT NOT NULL, created TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS recent_team_events ON team_events(team, seq);`)
}
export function issueVoucher(s, days) {
  strict(Number.isInteger(days) && days > 0 && days <= 366)
  const value = secret()
  s.run(
    'INSERT INTO vouchers(digest,days,expires) VALUES(?,?,?)',
    hash(value),
    days,
    Date.now() + 7 * 86400000,
  )
  return value
}
export function teamService(s, catalog) {
  initTeams(s)
  const lookup = (actor) =>
    s.first('SELECT t.*,m.role FROM membership m JOIN teams t ON t.id=m.team WHERE m.user_id=?', actor)
  function plan(actor) {
    const team = lookup(actor)
    const tier = team?.until_ms > Date.now() ? 'business' : 'starter'
    return { tier, ...limits[tier], until: team?.until_ms ? new Date(team.until_ms).toISOString() : null }
  }
  function read(actor) {
    const team = lookup(actor)
    if (!team) return null
    const members = s.rows(
      'SELECT u.id,u.email,m.role FROM membership m JOIN users u ON m.user_id=u.id WHERE m.team=? ORDER BY m.rowid',
      team.id,
    )
    const cards = s
      .rows(
        'SELECT id,snapshot,assignee,stage,note,rev,updated,author FROM cards WHERE team=? ORDER BY updated DESC,rowid DESC',
        team.id,
      )
      .map(({ snapshot, author, ...rest }) => ({
        ...rest,
        canWithdraw: actor === author || team.role === 'owner',
        product: JSON.parse(snapshot),
      }))
    const events = s.rows(
      'SELECT e.action,e.created,e.detail,u.email FROM team_events e JOIN users u ON u.id=e.actor WHERE team=? ORDER BY e.seq DESC LIMIT 30',
      team.id,
    )
    const invite =
      team.role === 'owner'
        ? s.first('SELECT role,expires FROM invites WHERE team=? AND expires>?', team.id, Date.now())
        : null
    return { id: team.id, title: team.title, role: team.role, members, cards, events, invite }
  }
  function event(team, actor, action, detail = '') {
    s.run(
      'INSERT INTO team_events(team,actor,action,detail,created) VALUES(?,?,?,?,?)',
      team,
      actor,
      action,
      detail,
      now(),
    )
    s.audit(actor, team, action)
  }
  const count = (team) => s.first('SELECT COUNT(*) AS n FROM membership WHERE team=?', team).n
  const validRole = (r) => strict(['editor', 'viewer'].includes(r))
  function perform(actor, d) {
    const team = lookup(actor),
      kind = d.op
    const codeHash = () => {
      strict(typeof d.code === 'string' && /^[0-9a-f]{36}$/.test(d.code.trim()), 'badInvite')
      return hash(d.code.trim())
    }
    if (kind === 'create') {
      strict(!team, 'alreadyMember')
      strict(typeof d.title === 'string' && d.title.trim() && d.title.trim().length <= 60)
      const id = randomUUID()
      s.run('INSERT INTO teams(id,owner,title) VALUES(?,?,?)', id, actor, d.title.trim())
      s.run('INSERT INTO membership VALUES(?,?,?)', actor, id, 'owner')
      event(id, actor, 'teamCreated')
      return id
    }
    if (kind === 'join') {
      strict(!team, 'alreadyMember')
      const digest = codeHash()
      const invite = s.first('SELECT * FROM invites WHERE digest=? AND expires>?', digest, Date.now())
      strict(invite, 'badInvite')
      const t = s.first('SELECT owner FROM teams WHERE id=?', invite.team)
      strict(count(invite.team) < plan(t.owner).seats, 'overPlan')
      s.run('DELETE FROM invites WHERE digest=?', digest)
      s.run('INSERT INTO membership VALUES(?,?,?)', actor, invite.team, invite.role)
      event(invite.team, actor, 'teamJoined')
      return true
    }
    strict(team && team.id === d.team, 'forbidden')
    const id = team.id,
      admin = team.role === 'owner',
      cap = plan(actor)
    const log = (key, note) => event(id, actor, key, note)
    if (kind === 'leave' || kind === 'kick') {
      const uid = kind === 'leave' ? actor : d.uid
      strict((admin || uid === actor) && uid !== team.owner && typeof uid === 'string', 'forbidden')
      strict(s.run('DELETE FROM membership WHERE user_id=? AND team=?', uid, id).changes, 'forbidden')
      s.run(
        'UPDATE cards SET assignee=NULL,rev=rev+1,updated=? WHERE team=? AND assignee=?',
        now(),
        id,
        uid,
      )
      log('teamLeft', s.user(uid).email)
      return true
    }
    if (kind === 'bring') {
      strict(typeof d.id === 'string')
      const row = s.first('SELECT snapshot FROM cards WHERE team=? AND id=?', id, d.id)
      strict(row, 'forbidden')
      const p = JSON.parse(row.snapshot)
      strict(active(p), 'delisted')
      const existing = s
        .list(actor, 'product')
        .find(
          (x) =>
            !!x.sample === !!p.sample &&
            x.source.toLowerCase() === p.source.toLowerCase() &&
            x.sourceId === p.sourceId,
        )
      if (existing) {
        strict(active(existing), 'delisted')
        s.save(actor, 'product', { ...existing, saved: true })
      } else {
        catalog.ingest(actor, [p], p.sample ? 'sample' : 'manual', true)
        if (p.sample) {
          const added = s
            .list(actor, 'product')
            .find((x) => x.sample && x.sourceId === p.sourceId && x.source === p.source)
          s.save(actor, 'product', { ...added, saved: true })
        }
      }
      s.audit(actor, d.id, 'teamBring')
      return true
    }
    if (kind === 'share' || kind === 'update' || kind === 'withdraw') {
      strict(admin || team.role === 'editor', 'forbidden')
      if (kind === 'share') {
        strict(typeof d.product === 'string')
        const p = s.get(actor, 'product', d.product)
        strict(active(p), 'delisted')
        const key = hash(JSON.stringify([!!p.sample, p.source?.toLowerCase(), p.sourceId]))
        strict(!s.first('SELECT 1 FROM cards WHERE team=? AND product_key=?', id, key), 'duplicate')
        strict(s.first('SELECT COUNT(*) AS n FROM cards WHERE team=?', id).n < cap.cards, 'overPlan')
        const snap = Object.fromEntries(
          [
            'name',
            'arabic',
            'source',
            'sourceId',
            'spec',
            'price',
            'max',
            'currency',
            'sample',
            'url',
            'image',
            'gallery',
            'brand',
            'oem',
            'category',
            'sourceTime',
            'expiresAt',
            'tiers',
            'moq',
            'arabicSpec',
          ].map((k) => [k, p[k]]),
        )
        const card = randomUUID()
        s.run(
          "INSERT INTO cards(id,team,product_key,snapshot,author,stage,updated) VALUES(?,?,?,?,?,'proposed',?)",
          card,
          id,
          key,
          JSON.stringify(snap),
          actor,
          now(),
        )
        log('teamShared', p.name)
        return card
      }
      strict(typeof d.id === 'string')
      const card = s.first('SELECT * FROM cards WHERE team=? AND id=?', id, d.id)
      strict(card, 'forbidden')
      strict(d.rev === card.rev, 'conflict')
      const title = JSON.parse(card.snapshot).name
      if (kind === 'withdraw') {
        strict(admin || card.author === actor, 'forbidden')
        s.run('DELETE FROM cards WHERE team=? AND id=?', id, d.id)
        log('teamWithdrawn', title)
        return true
      }
      strict(['proposed', 'checking', 'approved'].includes(d.stage))
      strict(typeof d.note === 'string' && d.note.length <= 400)
      strict(
        d.assignee === null ||
          (typeof d.assignee === 'string' &&
            s.first('SELECT 1 FROM membership WHERE team=? AND user_id=?', id, d.assignee)),
        'forbidden',
      )
      s.run(
        'UPDATE cards SET stage=?,assignee=?,note=?,updated=?,rev=rev+1 WHERE id=? AND team=?',
        d.stage,
        d.assignee,
        d.note.trim(),
        now(),
        d.id,
        id,
      )
      log(d.stage, title)
      return true
    }
    strict(admin, 'forbidden')
    if (kind === 'invite' || kind === 'revoke') {
      s.run('DELETE FROM invites WHERE team=?', id)
      if (kind === 'revoke') {
        log('inviteRevoked')
        return true
      }
      validRole(d.role)
      strict(count(id) < cap.seats, 'overPlan')
      const code = secret()
      s.run('INSERT INTO invites VALUES(?,?,?,?)', hash(code), id, d.role, Date.now() + 86400000)
      log('inviteMade')
      return { code }
    }
    if (kind === 'role') {
      validRole(d.role)
      strict(typeof d.uid === 'string' && d.uid !== actor)
      strict(
        s.run('UPDATE membership SET role=? WHERE user_id=? AND team=?', d.role, d.uid, id).changes,
        'forbidden',
      )
      log('roleChanged', s.user(d.uid).email)
      return true
    }
    if (kind === 'redeem') {
      const digest = codeHash()
      const v = s.first(
        'SELECT * FROM vouchers WHERE digest=? AND used_at IS NULL AND expires>?',
        digest,
        Date.now(),
      )
      strict(v, 'badInvite')
      s.run('UPDATE vouchers SET used_at=?,used_by=? WHERE digest=?', now(), id, digest)
      s.run(
        'UPDATE teams SET until_ms=? WHERE id=?',
        Math.max(team.until_ms, Date.now()) + v.days * 86400000,
        id,
      )
      log('planActivated', String(v.days))
      return true
    }
    strict(false)
  }
  return { read, plan, change: (actor, data) => s.transaction(() => perform(actor, data)) }
}

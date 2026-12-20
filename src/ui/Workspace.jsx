import NoonConnect from './NoonConnect.jsx'
import NoonSession from './NoonSession.jsx'
import { useState } from 'react'
import {
  Users,
  Store,
  Plus,
  Send,
  Download,
  UserPlus,
  NotebookPen,
  RefreshCw,
  ShieldCheck,
  ChevronRight,
  History,
} from 'lucide-react'
import {
  useApp,
  Button,
  Input,
  Select,
  Empty,
  Page,
  Tag,
  ProductImage,
  Modal,
  Field,
  Notice,
  CopyText,
  Pair,
  External,
  Filter,
  download,
} from './base.jsx'
import { api } from '../client.mjs'
import { currencies } from '../domain.mjs'
import { prodName } from './Catalog.jsx'

const stages = ['proposed', 'checking', 'approved']
function useCommand(channel) {
  const { mutate, reload, t, state } = useApp()
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  async function send(op, values = {}, after) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const result = await mutate(channel, { team: state.team?.id, ...values, op })
      after?.(result)
    } catch (e) {
      setError(e.code || 'internal')
      if (['conflict', 'forbidden'].includes(e.code)) await reload().catch(() => {})
    } finally {
      setBusy(false)
    }
  }
  return { busy, send, warning: error ? <Notice error>{t(error)}</Notice> : null }
}
function Choice({ products, id, set }) {
  const { t, lang, money } = useApp()
  const p = products.find((i) => i.id === id)
  return (
    <>
      <Select
        label={t('product')}
        value={id}
        items={products.map((x) => [x.id, prodName(x, lang) + ' · ' + x.sourceId])}
        onChange={set}
      />
      {p && (
        <div className="v2-preview">
          <div className="v2-image">
            <ProductImage key={p.id} product={p} />
          </div>
          <div>
            <bdi>{prodName(p, lang)}</bdi> {p.sample && <Tag>{t('sample')}</Tag>}
            <p>
              {p.source} · {p.spec} · {money(p.price, p.currency)}
            </p>
          </div>
        </div>
      )}
    </>
  )
}
function StartTeam() {
  const { t } = useApp(),
    { send, busy, warning } = useCommand('team')
  const [title, set] = useState(''),
    [code, change] = useState('')
  return (
    <div className="panel stack">
      <div className="v2-intro">
        <Users size={32} />
        <div>
          <h2>{t('together')}</h2>
          <p>{t('teamHint')}</p>
        </div>
      </div>
      <div className="v2-start">
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            send('create', { title })
          }}
        >
          <Input required maxLength={60} label={t('teamName')} value={title} onChange={set} />
          <Button variant="primary" icon={Plus} type="submit" busy={busy} disabled={!title.trim()}>
            {t('createTeam')}
          </Button>
        </form>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            send('join', { code })
          }}
        >
          <Input
            required
            autoComplete="off"
            label={t('inviteCode')}
            value={code}
            onChange={change}
            dir="ltr"
          />
          <Button type="submit" icon={UserPlus} busy={busy} disabled={!code.trim()}>
            {t('joinTeam')}
          </Button>
        </form>
      </div>
      {warning}
      <small>{t('sameServer')}</small>
    </div>
  )
}
function Members({ close }) {
  const { state, t, date } = useApp(),
    { team, plan } = state
  const admin = team.role === 'owner'
  const [role, setRole] = useState('editor'),
    [code, setCode] = useState(''),
    [voucher, redeem] = useState('')
  const { send, busy, warning } = useCommand('team')
  return (
    <Modal title={t('teamMembers')} close={close} wide>
      <div className="stack">
        <div className="row wrap spread">
          <h3>
            {team.title} · {team.members.length}/{plan.seats}
          </h3>
          <Tag tone="ok">
            {t(plan.tier)} {plan.tier === 'business' && date(plan.until, true)}
          </Tag>
        </div>
        {team.members.map((m) => (
          <div className="row wrap" key={m.id}>
            <bdi className="grow">{m.email}</bdi>
            {admin && m.role !== 'owner' ? (
              <>
                <Select
                  aria-label={t('memberRole')}
                  value={m.role}
                  items={['editor', 'viewer']}
                  disabled={busy}
                  onChange={(role) => send('role', { uid: m.id, role })}
                />
                <Button
                  variant="link"
                  disabled={busy}
                  onClick={() =>
                    confirm(t('removeMember') + ' ' + m.email + '?') && send('kick', { uid: m.id })
                  }
                >
                  {t('removeMember')}
                </Button>
              </>
            ) : (
              <Tag>{t(m.role)}</Tag>
            )}
          </div>
        ))}
        {warning}
        {admin ? (
          <>
            <div className="row wrap">
              <Select
                aria-label={t('memberRole')}
                items={['editor', 'viewer']}
                value={role}
                onChange={setRole}
              />
              <Button
                disabled={busy}
                variant="primary"
                icon={UserPlus}
                onClick={() => send('invite', { role }, (x) => setCode(x.code))}
              >
                {t('makeInvite')}
              </Button>
              {team.invite && (
                <Button disabled={busy} onClick={() => send('revoke', {}, () => setCode(''))}>
                  {t('revokeInvite')}
                </Button>
              )}
            </div>
            {team.invite && code && (
              <div className="v2-code" dir="ltr">
                <CopyText value={code} />
              </div>
            )}
            <small>
              {t('inviteHint')} {team.invite && t(team.invite.role) + ' · ' + date(team.invite.expires)}
            </small>
            <details>
              <summary>{t('activatePlan')}</summary>
              <div className="stack">
                <p>{t('planHint')}</p>
                <Input label={t('voucher')} dir="ltr" value={voucher} onChange={redeem} />
                <Button
                  icon={ShieldCheck}
                  disabled={busy || !voucher.trim()}
                  onClick={() => send('redeem', { code: voucher }, () => redeem(''))}
                >
                  {t('activatePlan')}
                </Button>
              </div>
            </details>
          </>
        ) : (
          <Button disabled={busy} onClick={() => confirm(t('leaveTeam') + '?') && send('leave', {}, close)}>
            {t('leaveTeam')}
          </Button>
        )}
      </div>
    </Modal>
  )
}
function Share({ close }) {
  const { state, t } = useApp(),
    { send, busy, warning } = useCommand('team')
  const [id, set] = useState(state.products[0]?.id || '')
  return (
    <Modal title={t('shareProduct')} close={close}>
      <div className="stack">
        {id ? (
          <>
            <Choice products={state.products} id={id} set={set} />
            <p>{t('shareHint')}</p>
            {warning}
            <Button variant="primary" busy={busy} onClick={() => send('share', { product: id }, close)}>
              {t('confirmShare')}
            </Button>
          </>
        ) : (
          <Empty title={t('pickFirst')} />
        )}
      </div>
    </Modal>
  )
}
function CardEdit({ card, close }) {
  const { state, t, date, lang } = useApp(),
    { team } = state
  const [stage, switchTo] = useState(card.stage),
    [person, assign] = useState(card.assignee || ''),
    [note, write] = useState(card.note)
  const { send, busy, warning } = useCommand('team')
  const item = team.cards.find((c) => c.id === card.id)
  const stale = !item || item.rev !== card.rev
  const viewer = team.role === 'viewer'
  const p = card.product
  return (
    <Modal title={prodName(p, lang)} close={close}>
      <div className="stack">
        <small>
          {p.source} · {p.sourceId} · {date(p.sourceTime)}
        </small>
        {p.spec && <p>{p.spec}</p>}
        <External href={p.url} />
        <Select label={t('status')} items={stages} value={stage} onChange={switchTo} disabled={viewer} />
        <Select
          label={t('assigned')}
          items={[['', t('unassigned')], ...team.members.map((x) => [x.id, x.email])]}
          value={person}
          onChange={assign}
          disabled={viewer}
        />
        <Field label={t('teamNote')}>
          <textarea
            rows="4"
            maxLength={400}
            readOnly={viewer}
            value={note}
            onChange={(e) => write(e.target.value)}
          />
        </Field>
        {stale ? <Notice error>{t('conflict')}</Notice> : warning}
        <Button disabled={busy || stale} onClick={() => send('bring', { id: card.id }, close)}>
          {t('teamBring')}
        </Button>
        {!viewer && (
          <div className="row wrap spread">
            {card.canWithdraw && (
              <Button
                disabled={busy || stale}
                onClick={() =>
                  confirm(t('withdrawCard') + '?') &&
                  send('withdraw', { id: card.id, rev: card.rev }, close)
                }
              >
                {t('withdrawCard')}
              </Button>
            )}
            <Button
              busy={busy}
              disabled={stale}
              variant="primary"
              onClick={() =>
                send('update', { id: card.id, rev: card.rev, stage, assignee: person || null, note }, close)
              }
            >
              {t('save')}
            </Button>
          </div>
        )}
      </div>
    </Modal>
  )
}
export function Team() {
  const { state, t, date, lang, money, num, run, reload } = useApp(),
    { team, plan } = state
  const [modal, open] = useState(null),
    [q, query] = useState('')
  const close = () => open(null)
  const people = Object.fromEntries((team?.members || []).map((m) => [m.id, m.email]))
  return (
    <Page
      title={t('team')}
      subtitle={team ? team.title + ' · ' + t(team.role) : t('sameServer')}
      actions={
        team && (
          <>
            <Button icon={Users} onClick={() => open('people')}>
              {t('teamMembers')} · {num(team.members.length)}
            </Button>
            {team.role !== 'viewer' && (
              <Button icon={Plus} variant="primary" onClick={() => open('share')}>
                {t('shareProduct')}
              </Button>
            )}
          </>
        )
      }
    >
      {!team ? (
        <StartTeam />
      ) : (
        <>
          <div className="row wrap spread">
            <Filter value={q} set={query} />
            <div className="row wrap">
              <small>
                {t(plan.tier)} · {num(team.cards.length)} / {num(plan.cards)}
              </small>
              <Button icon={RefreshCw} onClick={() => run(reload)}>
                {t('refresh')}
              </Button>
              <Button icon={History} onClick={() => open('history')}>
                {t('activity')}
              </Button>
            </div>
          </div>
          <div className="v2-board">
            {stages.map((stage) => {
              const cards = team.cards.filter(
                (c) =>
                  c.stage === stage &&
                  [c.product.name, c.product.sourceId, c.product.arabic, c.note, people[c.assignee]]
                    .filter(Boolean)
                    .join(' ')
                    .toLowerCase()
                    .includes(q.trim().toLowerCase()),
              )
              return (
                <section key={stage} className={'v2-lane ' + stage}>
                  <h2>
                    <i />
                    {t(stage)}
                    <span>{num(cards.length)}</span>
                  </h2>
                  {cards.map((c) => (
                    <button key={c.id} className="v2-card" onClick={() => open(c)}>
                      <div className="v2-preview">
                        <div className="v2-image">
                          <ProductImage product={c.product} />
                        </div>
                        <div>
                          <strong dir="auto">{prodName(c.product, lang)}</strong>
                          <p>
                            {money(c.product.price, c.product.currency)}{' '}
                            {c.product.sample && <Tag>{t('sample')}</Tag>}
                          </p>
                        </div>
                      </div>
                      <small>
                        <bdi>
                          {c.product.source} · {c.product.sourceId}
                        </bdi>
                      </small>
                      {c.note && (
                        <p className="v2-note" dir="auto">
                          {c.note}
                        </p>
                      )}
                      <div className="v2-card-foot">
                        <span>{people[c.assignee]?.split('@')[0] || t('unassigned')}</span>
                        <small>{date(c.updated, true)}</small>
                        <ChevronRight className="mirror" size={15} />
                      </div>
                    </button>
                  ))}
                  {!cards.length && <div className="v2-blank">{t('laneEmpty')}</div>}
                </section>
              )
            })}
          </div>
          <small>{t('shareHint')}</small>
          {modal === 'people' && <Members close={close} />}
          {modal === 'share' && <Share close={close} />}
          {modal === 'history' && (
            <Modal title={t('activity')} close={close}>
              <div className="stack">
                {team.events.map((e, i) => (
                  <div key={i}>
                    <b>{t(e.action)}</b> <bdi>{e.detail}</bdi>
                    <p>
                      <bdi>{e.email}</bdi> · {date(e.created)}
                    </p>
                  </div>
                ))}
              </div>
            </Modal>
          )}
          {modal?.product && <CardEdit card={modal} close={close} />}
        </>
      )}
    </Page>
  )
}
function CreateShop({ close }) {
  const { t } = useApp()
  const [data, set] = useState({ name: '', platform: 'Amazon', code: '', currency: 'SAR' })
  const { send, busy, warning } = useCommand('commerce')
  const bind = (k, label) => ({
    label: t(label || k),
    value: data[k],
    onChange: (v) => set({ ...data, [k]: v }),
  })
  return (
    <Modal title={t('newShop')} close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          send('shop', data, close)
        }}
      >
        <Input {...bind('name', 'shopName')} required maxLength={60} />
        <div className="grid two">
          <Select
            {...bind('platform')}
            items={['Amazon', 'Noon', 'Shopify', 'Ozon', 'TikTok Shop', 'WooCommerce', 'ERP']}
          />
          <Select {...bind('currency')} items={currencies} />
        </div>
        <Input
          {...bind('code', 'shopCode')}
          required
          pattern="[A-Za-z0-9_\-]{1,64}"
          maxLength={64}
          dir="ltr"
          placeholder="RUH-01"
        />
        <p>{t('shopHint')}</p>
        {warning}
        <Button variant="primary" busy={busy} type="submit">
          {t('save')}
        </Button>
      </form>
    </Modal>
  )
}
function Draft({ row, close, selected }) {
  const { state, t } = useApp()
  const { send, busy, warning } = useCommand('commerce')
  const [shop, setShop] = useState(row?.shop || selected || state.shops[0]?.id)
  const [id, setId] = useState(row?.product || state.products[0]?.id || '')
  const [price, setPrice] = useState(row?.price ?? ''),
    [stock, setStock] = useState(row?.stock ?? '')
  const currency = state.shops.find((sh) => sh.id === shop)?.currency
  return (
    <Modal title={t('newDraft')} close={close}>
      {id ? (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            send('draft', { product: id, shop, price, stock, rev: row?.rev }, close)
          }}
        >
          <Select
            label={t('shopName')}
            value={shop}
            disabled={!!row}
            onChange={setShop}
            items={state.shops.map((sh) => [sh.id, sh.name + ' · ' + sh.code])}
          />
          {row ? (
            <strong>
              {row.name} · {row.sourceId}
            </strong>
          ) : (
            <Choice products={state.products} id={id} set={setId} />
          )}
          <div className="grid two">
            <Input
              required
              inputMode="decimal"
              unit={currency}
              label={t('listingPrice')}
              value={price}
              onChange={setPrice}
            />
            <Input required inputMode="numeric" label={t('stock')} value={stock} onChange={setStock} />
          </div>
          {warning}
          <Button variant="primary" busy={busy} type="submit">
            {t('saveDraft')}
          </Button>
        </form>
      ) : (
        <Empty title={t('pickFirst')} />
      )}
    </Modal>
  )
}
function SubmitListing({ row, close }) {
  const { state, t, money } = useApp(),
    { send, busy, warning } = useCommand('commerce')
  const local = row.sample || !state.cfg.erp
  return (
    <Modal title={t(local ? 'testSubmit' : 'confirmErp')} close={close}>
      <div className="stack">
        <Pair label={row.platform}>{row.shopCode}</Pair>
        <Pair label={t('product')}>
          {row.name} · {row.sourceId}
        </Pair>
        <Pair label={t('listingPrice')}>{money(row.price, row.currency)}</Pair>
        <Pair label={t('stock')}>{row.stock}</Pair>
        <p>{t(local ? 'simHint' : 'erpHint')}</p>
        {warning}
        <Button
          icon={Send}
          variant="primary"
          busy={busy}
          onClick={() => send('send', { id: row.id, rev: row.rev, confirm: true, local }, close)}
        >
          {t(local ? 'makeTestReceipt' : 'sendErp')}
        </Button>
      </div>
    </Modal>
  )
}
export function Stores() {
  const { state, t, money, run, date, lang, go, noonSession } = useApp(),
    { shops, listings, plan } = state
  const [modal, open] = useState(null),
    [shop, pick] = useState('')
  const { send, warning, busy } = useCommand('commerce')
  const close = () => open(null)
  const list = listings.filter((r) => !shop || r.shop === shop)
  return (
    <Page
      title={t('stores')}
      subtitle={
        state.user.local
          ? lang === 'ar'
            ? 'افتح متجرك على نون لتظهر معلوماته هنا تلقائيًا.'
            : '在 NOON 官网打开店铺，店铺信息就会自动显示在这里。'
          : t('shopHint')
      }
      actions={
        <>
          <Button icon={Store} onClick={() => open('shop')}>
            {t('newShop')}
          </Button>
          <Button icon={Plus} variant="primary" disabled={!shops.length} onClick={() => open('draft')}>
            {t('newDraft')}
          </Button>
        </>
      }
    >
      {state.user.local && <NoonSession onPrepare={() => go('noon')} />}
      {state.user.local && !shops.some((s) => s.noonLinked) ? (
        <details className="noon-advanced">
          <summary>
            {lang === 'ar'
              ? 'اختياري · مزامنة API في الخلفية'
              : '可选 · 通过官方接口持续同步订单、库存和财务'}
          </summary>
          <NoonConnect />
        </details>
      ) : (
        <NoonConnect />
      )}
      <section className="panel stack">
        <div className="row wrap spread">
          <h2>
            <Store size={18} />
            {state.user.local
              ? lang === 'ar'
                ? 'المتاجر المحفوظة محليًا'
                : '已保存的本机店铺'
              : t('myShops')}{' '}
            · {shops.length}/{plan.shops}
          </h2>
          {state.user.local && !!shops.length && noonSession.current?.view === 'store' && (
            <Button onClick={() => go('noon')}>{t('noon')}</Button>
          )}
        </div>
        {shops.length ? (
          <div className="v2-shops">
            {shops.map((s) => (
              <div className="v2-shop" key={s.id}>
                <button
                  className="stack compact"
                  aria-pressed={shop === s.id}
                  onClick={() => pick(shop === s.id ? '' : s.id)}
                >
                  <bdi>{s.name}</bdi>
                  <small>
                    {s.platform} · {s.code} · {s.currency}
                  </small>
                </button>
                {!s.noonLinked && !listings.some((r) => r.shop === s.id) && (
                  <Button
                    variant="link"
                    disabled={busy}
                    onClick={() =>
                      confirm(t('remove') + ' ' + s.name + '?') &&
                      send('removeShop', { id: s.id }, () => pick(''))
                    }
                  >
                    {t('remove')}
                  </Button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p>
            {state.user.local
              ? lang === 'ar'
                ? 'لا يتطلب عرض المتجر حفظه.'
                : '查看当前店铺无需建档。准备刊登时再保存到本机。'
              : t('shopStart')}
          </p>
        )}
        {warning}
      </section>
      <section className="panel stack">
        <div className="row wrap spread">
          <h2>
            <NotebookPen size={18} />
            {t('listings')}
            <Tag tone={state.cfg.erp ? 'ok' : 'amber'}>{t(state.cfg.erp ? 'gatewayOn' : 'gatewayOff')}</Tag>
          </h2>
          <div className="row wrap">
            <Select
              aria-label={t('shopName')}
              items={[['', t('allShops')], ...shops.map((s) => [s.id, s.name])]}
              value={shop}
              onChange={pick}
            />
            <Button
              icon={Download}
              disabled={!list.length}
              onClick={() =>
                run(async () =>
                  download('Marsa-listings.csv', await api('commerce', { op: 'export', shop })),
                )
              }
            >
              {t('export')}
            </Button>
          </div>
        </div>
        {list.map((r) => (
          <article className="v2-list" key={r.id}>
            <div>
              <strong dir="auto">{r.name}</strong> {r.sample && <Tag>{t('sample')}</Tag>}
              <p>
                <bdi>
                  {r.platform} · {r.shopCode} · {r.sourceId}
                </bdi>
              </p>
            </div>
            <div>
              <strong>{money(r.price, r.currency)}</strong>
              <p>
                {t('stock')} · {r.stock}
              </p>
            </div>
            <div>
              <Tag tone={r.error ? 'err' : r.local ? 'amber' : r.receipt ? 'ok' : ''}>{t(r.status)}</Tag>
              {r.receipt && <p dir="ltr">{r.receipt}</p>}
              {r.error && <p>{t(r.error)}</p>}
              <small>{date(r.updated)}</small>
            </div>
            <div className="row wrap end">
              {['draft', 'simulated'].includes(r.status) && (
                <Button
                  disabled={busy}
                  variant="link"
                  onClick={() => confirm(t('remove') + '?') && send('discard', { id: r.id, rev: r.rev })}
                >
                  {t('remove')}
                </Button>
              )}
              {r.status === 'draft' && <Button onClick={() => open({ edit: r })}>{t('edit')}</Button>}
              {['draft', 'failed'].includes(r.status) && (
                <Button variant="primary" onClick={() => open({ send: r })}>
                  {t(
                    r.status === 'failed'
                      ? 'retry'
                      : r.sample || !state.cfg.erp
                        ? 'testSubmit'
                        : 'confirmErp',
                  )}
                </Button>
              )}
            </div>
          </article>
        ))}
        {!list.length && <Empty title={t('noDrafts')} text={t('simHint')} />}
      </section>
      {modal === 'shop' && <CreateShop close={close} />}
      {(modal === 'draft' || modal?.edit) && <Draft close={close} selected={shop} row={modal?.edit} />}
      {modal?.send && <SubmitListing row={modal.send} close={close} />}
    </Page>
  )
}

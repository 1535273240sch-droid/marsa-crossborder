import { useState } from 'react'
import {
  Plus,
  Upload,
  RefreshCw,
  History,
  SquarePen,
  Truck,
  Search,
  Cloud,
  UserRound,
  TestTubeDiagonal,
} from 'lucide-react'
import { api, serviceUrl } from '../client.mjs'
import { shipmentErrors } from '../domain.mjs'
import {
  useApp,
  Button,
  IconBtn,
  Page,
  Input,
  Filter,
  Modal,
  Tag,
  Empty,
  Import,
  Export,
  Pair,
  Notice,
  ConfirmRemove,
  CopyText,
  Tabs,
} from './base.jsx'
function RecordForm({ item, close }) {
  const { t, mutate, run } = useApp()
  const [draft, set] = useState(item || { order: '', carrier: '', tracking: '', warehouse: '', qty: '1' })
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(false)
  const errors = shipmentErrors(draft)
  async function save() {
    if (Object.keys(errors).length) {
      setAttempt(true)
      return
    }
    try {
      const v = await mutate('shipment', item ? draft : { items: [draft] })
      if (v[0]?.duplicate) {
        setError('duplicate')
        return
      }
      close()
      run(() => true, t('saveDone'))
    } catch (e) {
      setError(e.code)
    }
  }
  return (
    <Modal title={t(item ? 'edit' : 'shippingNew')} close={close}>
      <div className="stack">
        {['order', 'tracking', 'carrier', 'warehouse', 'qty'].map((k) => (
          <Input
            key={k}
            label={t(k === 'qty' ? 'packages' : k)}
            name={k}
            maxLength={80}
            value={draft[k]}
            onChange={(v) => set({ ...draft, [k]: v })}
            error={(attempt || item) && errors[k]}
          />
        ))}
        {error && <Notice error>{t(error)}</Notice>}
        <Button variant="primary" onClick={save}>
          {t('save')}
        </Button>
      </div>
    </Modal>
  )
}
function Audit({ entries }) {
  const { t, date } = useApp()
  return entries.length ? (
    <div className="audit">
      {entries.map((e) => (
        <div key={e.seq}>
          <div>
            <b>{t(e.action)}</b>
            {e.detail && <span> · {t(e.detail)}</span>}
            <small>{date(e.created)}</small>
          </div>
          {e.record && <CopyText value={e.record} />}
        </div>
      ))}
    </div>
  ) : (
    <Empty />
  )
}
export function Logs() {
  const { t, state, run } = useApp()
  const [query, setQuery] = useState(''),
    [rows, set] = useState(null)
  async function search() {
    set(await api('log', { query }))
  }
  return (
    <Page
      title={t('logs')}
      subtitle={t('logHint')}
      actions={
        <>
          <Filter
            value={query}
            set={(v) => {
              setQuery(v)
              if (!v) set(null)
            }}
            placeholder={t('logSearch')}
          />
          <Button icon={Search} onClick={() => run(search)}>
            {t('search')}
          </Button>
        </>
      }
    >
      <div className="panel">
        <Audit entries={rows || state.logs} />
      </div>
    </Page>
  )
}
export function Settings() {
  const { state, t, num, date, mutate, run } = useApp()
  const { cfg, user, products, shipments } = state
  const sample = state.catalog.samples > 0 || shipments.some((r) => r.sample)
  const [open, set] = useState(false)
  const load = () =>
    run(
      async () => {
        await mutate(sample ? 'clearExamples' : 'examples')
        set(false)
      },
      t(sample ? 'exampleCleared' : 'examplesInfo'),
    )
  return (
    <Page title={t('settings')}>
      <div className="grid two settings">
        <div className="stack">
          <section className="panel stack">
            <h2>
              <UserRound />
              {t('account')}
            </h2>
            {user.local ? (
              <p>
                {user.prefs.lang === 'ar'
                  ? 'مساحة محلية مشتركة على هذا الجهاز. لا حاجة لحساب.'
                  : '本机工作区 · 插件和工作台共用此电脑的数据，无需账号。'}
              </p>
            ) : (
              <>
                <Pair label={t('email')}>{user.email}</Pair>
                <Pair label={t('role')}>{t(user.role)}</Pair>
              </>
            )}
            <Pair label={t('created')}>{date(user.created)}</Pair>
          </section>
          <section className="panel stack">
            <h2>
              <TestTubeDiagonal />
              {t('examplesTitle')}
            </h2>
            <p>
              {t('examplesInfo')} {t('sampleNote')}
            </p>
            <Button onClick={sample ? () => set(true) : load}>
              {t(sample ? 'clearExamples' : 'loadExamples')}
            </Button>
            <div className="row wrap spread">
              <a className="link" href={serviceUrl + '/sample.html'} target="_blank" rel="noreferrer">
                {t('samplePage')}
              </a>
              <a className="link" href="guide.html" target="_blank" rel="noreferrer">
                {t('guide')}
              </a>
            </div>
          </section>
        </div>
        <section className="panel stack">
          <h2>
            <Cloud />
            {t('connectors')}
          </h2>
          {['warehouse', 'hot', 'supply', 'exchange', 'erp'].map((k) => (
            <Pair key={k} label={t(k)}>
              <Tag tone={cfg[k] ? 'ok' : ''}>
                {t(cfg[k] ? 'configured' : k === 'warehouse' ? 'local' : 'notConfigured')}
              </Tag>
            </Pair>
          ))}
          <p>
            {t('interval', { n: num(cfg.interval) })} · {t('batch', { n: num(cfg.batchLimit) })}
          </p>
          <p>{t('settingHelp')}</p>
          {!cfg.warehouse && <Notice>{t('localHint')}</Notice>}
        </section>
        {open && (
          <Modal title={t('clearExamples')} close={() => set(false)}>
            <div className="row end">
              <Button onClick={() => set(false)}>{t('cancel')}</Button>
              <Button variant="danger" onClick={load}>
                {t('ok')}
              </Button>
            </div>
          </Modal>
        )}
      </div>
    </Page>
  )
}
export default function Shipping() {
  const { t, num, date, state, mutate, run, reload } = useApp()
  const [query, querySet] = useState(''),
    [filter, setFilter] = useState('all')
  const [modal, setModal] = useState(null),
    [selected, set] = useState([]),
    [inFlight, busy] = useState([]),
    [receipt, setReceipt] = useState(null)
  const { shipments, cfg } = state
  const visible = shipments.filter(
    (r) =>
      (filter === 'all' || r.status === filter) &&
      [r.tracking, r.carrier, r.order, r.warehouse]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  const pending = visible.filter((r) => !['synced', 'syncing'].includes(r.status))
  const checked = pending.filter((r) => selected.includes(r.id))
  const failed = pending.filter((r) => r.status === 'failed')
  function close() {
    setModal(null)
  }
  async function sync(rows) {
    const ids = rows.map((r) => r.id)
    busy(ids)
    setReceipt(null)
    const timer = setInterval(() => reload().catch(() => {}), 1500)
    const out = []
    try {
      for (let i = 0; i < ids.length; i += cfg.batchLimit)
        out.push(...(await mutate('sync', { ids: ids.slice(i, i + cfg.batchLimit) })))
      const count = out.filter((o) => o.status === 'synced').length
      const bad = out.filter((o) => o.status === 'failed')
      setReceipt({
        n: num(count),
        m: num(bad.length),
        error: bad.length > 0,
        changed: bad.some((o) => o.error === 'changedTarget'),
      })
      set([])
    } finally {
      clearInterval(timer)
      busy([])
    }
  }
  const list = (keys) =>
    keys.map((k) => [
      k,
      t(k) + ' ' + num(k === 'all' ? shipments.length : shipments.filter((r) => r.status === k).length),
    ])
  return (
    <Page
      title={t('shipping')}
      actions={
        <>
          <Export kind="shipment" ids={(checked.length ? checked : visible).map((r) => r.id)} />
          <Button icon={Upload} onClick={() => setModal('import')}>
            {t('importCSV')}
          </Button>
          <Button icon={Plus} variant="primary" onClick={() => setModal('new')}>
            {t('shippingNew')}
          </Button>
        </>
      }
    >
      {!cfg.warehouse && <Notice>{t('localHint')}</Notice>}
      {receipt && (
        <Notice error={receipt.error}>
          {t('syncResult', receipt)} {receipt.changed && t('changedTarget')}
        </Notice>
      )}
      <div className="panel no-pad">
        <div className="stack table-controls">
          <div className="row wrap spread">
            <Tabs
              items={list(['all', 'unsynced', 'syncing', 'synced', 'failed'])}
              value={filter}
              onChange={setFilter}
            />
            <Filter value={query} set={querySet} placeholder={t('shipSearch')} />
          </div>
          <div className="row wrap spread">
            <small>{t('batch', { n: num(cfg.batchLimit) })}</small>
            <div className="row wrap">
              {failed.length > 0 && (
                <Button disabled={!!inFlight.length} onClick={() => run(() => sync(failed))}>
                  {t('retryFailed')}
                </Button>
              )}
              <Button
                icon={RefreshCw}
                variant="secondary"
                disabled={!checked.length || !!inFlight.length}
                onClick={() => run(() => sync(checked))}
              >
                {t('syncSelected', { n: num(checked.length) })}
              </Button>
            </div>
          </div>
        </div>
        {visible.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      aria-label={t('selectAll')}
                      checked={!!pending.length && checked.length === pending.length}
                      disabled={!pending.length}
                      onChange={(e) => set(e.target.checked ? pending.map((r) => r.id) : [])}
                    />
                  </th>
                  {['order', 'tracking', 'warehouse', 'packages', 'status', 'actions'].map((k) => (
                    <th key={k}>{t(k)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => {
                  const progress = inFlight.includes(r.id) || r.status === 'syncing',
                    editable = !r.locked && !progress && r.status !== 'synced'
                  const status = progress ? 'syncing' : r.status
                  return (
                    <tr key={r.id}>
                      <td>
                        <input
                          aria-label={r.order || r.id}
                          type="checkbox"
                          disabled={r.status === 'synced' || progress}
                          checked={selected.includes(r.id)}
                          onChange={(e) =>
                            set(e.target.checked ? [...selected, r.id] : selected.filter((v) => v !== r.id))
                          }
                        />
                      </td>
                      <td>
                        <bdi>{r.order || '—'}</bdi>
                        <small>
                          {date(r.created, true)} {r.sample ? t('sample') : ''}
                        </small>
                      </td>
                      <td>
                        <bdi>{r.tracking || '—'}</bdi>
                        <small>{r.carrier || '—'}</small>
                      </td>
                      <td>{r.warehouse || '—'}</td>
                      <td>{r.errors?.qty ? r.qty || '—' : num(r.qty)}</td>
                      <td>
                        <Tag
                          tone={
                            status === 'failed'
                              ? 'err'
                              : status === 'synced'
                                ? 'ok'
                                : status === 'syncing'
                                  ? 'amber'
                                  : ''
                          }
                        >
                          {t(status)}
                        </Tag>
                        {r.receipt && (
                          <small>
                            {t(r.local ? 'testReceipt' : 'receipt')} <bdi>{r.receipt}</bdi>
                          </small>
                        )}
                        {r.error && r.error !== 'invalidFields' && (
                          <small className="negative">{t(r.error)}</small>
                        )}
                        {Object.entries(r.errors || {}).map(([key, value]) => (
                          <small key={key} className="negative">
                            {t(key === 'qty' ? 'packages' : key)} · {t(value)}
                          </small>
                        ))}
                      </td>
                      <td>
                        <div className="row tight">
                          {status !== 'synced' && (
                            <Button
                              variant="link"
                              busy={progress}
                              disabled={!!inFlight.length}
                              onClick={() => run(() => sync([r]))}
                            >
                              {t(status === 'failed' ? 'retry' : progress ? 'syncing' : 'sync')}
                            </Button>
                          )}
                          {status === 'synced' && r.local && !r.sample && cfg.warehouse && (
                            <Button variant="link" onClick={() => setModal({ transfer: r.id })}>
                              {t('transfer')}
                            </Button>
                          )}
                          {editable && (
                            <IconBtn
                              icon={SquarePen}
                              label={t('edit')}
                              onClick={() => setModal({ edit: r })}
                            />
                          )}
                          <IconBtn
                            icon={History}
                            label={t('syncLog')}
                            onClick={() =>
                              run(async () => setModal({ logs: await api('log', { query: r.id }) }))
                            }
                          />
                          {editable && <ConfirmRemove kind="shipment" id={r.id} />}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty icon={Truck} title={t(shipments.length ? 'noMatches' : 'empty')}>
            <Button onClick={() => setModal('new')}>{t('shippingNew')}</Button>
          </Empty>
        )}
      </div>
      {modal === 'import' && <Import shipping close={close} />}
      {(modal === 'new' || modal?.edit) && <RecordForm item={modal?.edit} close={close} />}
      {modal?.logs && (
        <Modal wide title={t('syncLog')} close={close}>
          <Audit entries={modal.logs} />
        </Modal>
      )}
      {modal?.transfer && (
        <Modal title={t('transfer')} close={close}>
          <div className="stack">
            <p>{t('transferHint')}</p>
            <Button
              variant="primary"
              onClick={() =>
                run(async () => {
                  await mutate('transfer', { id: modal.transfer })
                  close()
                })
              }
            >
              {t('ok')}
            </Button>
          </div>
        </Modal>
      )}
    </Page>
  )
}

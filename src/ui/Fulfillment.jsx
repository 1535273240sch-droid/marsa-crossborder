import { useEffect, useState } from 'react'
import {
  PackageCheck,
  ArrowDownToLine,
  RefreshCw,
  Clock3,
  Boxes,
  ClipboardList,
  PackageX,
  Truck,
  Warehouse,
} from 'lucide-react'
import { Button, Input, CheckBox, Modal, Tag, Notice, Empty, Page, Select, useApp } from './base.jsx'
import { api } from '../client.mjs'
import { plainTable, delimited, saveFile } from '../noon-files.mjs'
import { workSummary, deadline, urgency, orderStatus, stockState, csvColumns } from '../fulfillment.mjs'
const toggle = (list, k) => (list.includes(k) ? list.filter((x) => x !== k) : [...list, k])
const clean = (v) => (/^\s*[=+@-]/.test(String(v)) ? "'" + v : v)
const csv = (name, rows) => saveFile(name + '.csv', delimited(rows.map((row) => row.map(clean))))
const choices = (f, arr) => arr.map((k) => [k, f(k)])
function Table({ head, rows, f }) {
  if (!rows.length) return <p className="f-none">{f('noRows')}</p>
  return (
    <div className="n-scroll">
      <table>
        <thead>
          <tr>
            {head.map((k, i) => (
              <th key={i}>{k === 'SKU' ? k : f(k)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((x, j) => (
                <td key={j}>{x ?? '—'}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
function SelectLines({ order, lines, onChange, available }) {
  return (
    <div className="row wrap">
      {order.lines
        .filter((x) => (available ? available.includes(x.nr) : x.state === 'ready'))
        .map((x) => (
          <CheckBox
            key={x.nr}
            checked={lines.includes(x.nr)}
            onChange={() => onChange(toggle(lines, x.nr))}
          >
            <bdi>
              {x.nr} · {x.sku}
            </bdi>
          </CheckBox>
        ))}
    </div>
  )
}
function Orders({ f, d, shop, can, run, ask, alert, now, viewer }) {
  const { date } = useApp()
  const [q, set] = useState(''),
    [status, filter] = useState('all'),
    [win, period] = useState('all'),
    [selected, choose] = useState(''),
    [lines, select] = useState([]),
    [days, range] = useState('7'),
    [nr, pack] = useState(''),
    [carrier, via] = useState('noon'),
    [awb, track] = useState(''),
    [lookup, find] = useState('')
  const p = shop.noon
  const list = d.orders
    .filter(
      (o) =>
        (status === 'all' || orderStatus(o) === status) &&
        (win === 'all' || urgency(o, now) === win) &&
        [o.nr, o.market, ...o.lines.flatMap((l) => [l.nr, l.sku])]
          .join(' ')
          .toLowerCase()
          .includes(q.toLowerCase().trim()),
    )
    .sort((a, b) => (deadline(a) || 'z').localeCompare(deadline(b) || 'z'))
  const order = list.find((x) => x.nr === selected)
  function pick(id) {
    choose(id)
    select([])
    pack('')
    track('')
  }
  async function file(e) {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    try {
      if (file.size > 4 * 1024 * 1024) throw Error()
      const [h, ...raw] = plainTable(await file.text()).rows.map((x) => x.values)
      if (
        !h ||
        !raw.length ||
        new Set(h).size !== csvColumns.length ||
        h.length !== csvColumns.length ||
        !csvColumns.every((k) => h.includes(k)) ||
        raw.some((r) => r.length !== h.length)
      )
        throw Error()
      const rows = raw.map((row) => Object.fromEntries(h.map((key, i) => [key, row[i].trim()])))
      ask('import', { rows }, file.name + ' · ' + rows.length + ' · ' + rows[0].order_nr)
    } catch {
      alert('nHeader')
    }
  }
  function output() {
    const rows = list.flatMap((o) =>
      o.lines.map((l) => {
        const s = d.shipments.find((x) => x.order === o.nr && x.lines.includes(l.nr) && !x.cancelled)
        return [
          p.country,
          p.partner,
          p.store,
          p.warehouse,
          o.nr,
          o.market,
          o.created,
          l.nr,
          l.sku,
          l.state,
          l.due,
          s?.nr,
          s?.carrier,
          s?.awb,
        ]
      }),
    )
    csv(d.channel + '-' + shop.code + '-orders', [csvColumns, ...rows])
  }
  const modes = ['all', 'ready', 'partial', 'waiting', 'sent', 'cancelled']
  const windows = ['all', 'late', 'soon', 'today', 'later', 'undated', 'finished']
  const op = d.system === 'DirectShip' ? 'record' : 'ship'
  return (
    <section className="panel stack">
      <div className="row spread wrap">
        <h2>
          <ClipboardList size={19} />
          {f('orderTab')} · {list.length}
        </h2>
        <div className="row wrap">
          {d.channel === 'demo' && !d.orders.length && (
            <Button variant="primary" onClick={() => run('seed')}>
              {f('seed')}
            </Button>
          )}
          {d.channel === 'file' && (
            <>
              <Button onClick={() => csv('directship', [csvColumns])}>{f('iTemplate')}</Button>
              <label className="btn">
                {f('import')}
                <input type="file" accept=".csv" hidden onChange={file} />
              </label>
            </>
          )}
          {!viewer && (
            <Button disabled={!list.length} icon={ArrowDownToLine} onClick={output}>
              {f('export')}
            </Button>
          )}
        </div>
      </div>
      {d.system === 'FBPI' && (
        <div className="noon-grid">
          <Select label={f('range')} items={['1', '7', '14', '30', '90']} value={days} onChange={range} />
          <Button variant="primary" onClick={() => run('orders', { days: +days })}>
            {f('orders')}
          </Button>
          <Input label={f('orderNum')} value={lookup} onChange={find} />
          <Button disabled={!lookup} onClick={() => run('order', { nr: lookup.trim() })}>
            {f('order')}
          </Button>
        </div>
      )}
      <div className="noon-grid">
        <Input
          label={f('filter')}
          value={q}
          onChange={(v) => {
            set(v)
            pick('')
          }}
        />
        <Select
          label={f('status')}
          items={choices(f, modes)}
          value={status}
          onChange={(k) => {
            filter(k)
            pick('')
          }}
        />
        <Select
          label={f('window')}
          items={choices(f, windows)}
          value={win}
          onChange={(k) => {
            period(k)
            pick('')
          }}
        />
      </div>
      <small>
        {f('dateHint')} {d.lastOrders && date(d.lastOrders)}
      </small>
      <Table
        f={f}
        head={['orderNum', 'items', 'status', 'receivedAt', 'deadline', 'window']}
        rows={list.map((o) => {
          const u = urgency(o, now)
          return [
            <Button variant={o === order ? 'primary' : 'link'} onClick={() => pick(o.nr)}>
              {o.nr}
            </Button>,
            o.lines.length,
            f(orderStatus(o)),
            date(o.created),
            date(deadline(o)),
            <Tag tone={['late', 'soon'].includes(u) ? 'amber' : ''}>{f(u)}</Tag>,
          ]
        })}
      />
      {order && (
        <div className="stack f-detail">
          <h3>
            <bdi>
              {order.nr} · {order.market}
            </bdi>
          </h3>
          <Table
            f={f}
            head={['item', 'SKU', 'status', 'deadline', 'shipNr']}
            rows={order.lines.map((l) => [
              l.nr,
              l.sku,
              f(l.state) +
                (l.discrepancy ? ' · ' + f('unverified') : '') +
                (l.reason ? ' · ' + l.reason : ''),
              l.due ? date(l.due) : l.date || '—',
              d.shipments.find((x) => x.order === order.nr && x.lines.includes(l.nr))?.nr,
            ])}
          />
          {(can(op) || can('oos')) && order.lines.some((l) => l.state === 'ready') && (
            <>
              <p>{f('shipHelp')}</p>
              <SelectLines order={order} lines={lines} onChange={select} />
              {can(op) && (
                <div className="noon-grid">
                  <Input name="packNumber" label={f('shipNr')} value={nr} onChange={pack} />
                  <Input label={f('carrier')} value={carrier} onChange={via} />
                  <Input label={f('awbNo')} value={awb} onChange={track} />
                </div>
              )}
              <div className="row wrap">
                {can('awb') && <Button onClick={() => ask('awb', {}, 'noon · 1')}>{f('awb')}</Button>}
                {d.awbs.map((x) => (
                  <Button
                    key={x}
                    onClick={() => {
                      track(x)
                      via('noon')
                    }}
                  >
                    {x}
                  </Button>
                ))}
                {can(op) && (
                  <Button
                    variant="primary"
                    disabled={!lines.length || !nr || !carrier || !awb}
                    onClick={() =>
                      ask(
                        op,
                        { nr, order: order.nr, carrier, awb, lines },
                        [order.nr, lines.join(', '), nr, carrier, awb].join(' · '),
                      )
                    }
                  >
                    {f(op)}
                  </Button>
                )}
                {can('oos') && (
                  <Button
                    disabled={!lines.length}
                    onClick={() =>
                      ask('oos', { order: order.nr, lines }, order.nr + ' · ' + lines.join(', '))
                    }
                  >
                    {f('oos')}
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  )
}
function Inventory({ f, d, can, run, ask, shop }) {
  const { date, go } = useApp()
  const [q, set] = useState(''),
    [level, filter] = useState('all'),
    [changes, update] = useState({}),
    [limit, setLimit] = useState(String(d.threshold))
  const [input, write] = useState(() =>
    [
      ...new Set([
        ...d.stock.map((r) => r.sku),
        ...d.suggested,
        ...d.orders.flatMap((o) => o.lines.map((x) => x.sku)),
      ]),
    ]
      .slice(0, 100)
      .join('\n'),
  )
  const skus = input.split(/\s+|,|，/).filter(Boolean)
  const list = d.stock.filter(
    (x) =>
      x.sku.toLowerCase().includes(q.trim().toLowerCase()) &&
      (level === 'all' || stockState(x, d.threshold) === level),
  )
  const value = (r) => changes['$' + r.sku] ?? ''
  const items = d.stock
    .filter((r) => value(r) !== '' && Number(value(r)) !== r.qty)
    .map((r) => ({ sku: r.sku, before: r.qty, qty: /^\d{1,7}$/.test(value(r)) ? Number(value(r)) : NaN }))
  return (
    <section className="panel stack">
      <h2>
        <Boxes size={19} />
        {f('stockTab')} · {shop.noon.warehouse}
      </h2>
      {d.channel === 'file' ? <Notice>{f('stockOff')}</Notice> : <p>{f('stockHelp')}</p>}
      {d.channel === 'official' && (
        <>
          <label className="field">
            <span>{f('stockKeys')}</span>
            <textarea rows="3" value={input} onChange={(e) => write(e.target.value)} dir="ltr" />
          </label>
          <div className="row wrap">
            <Button
              variant="primary"
              disabled={!skus.length || skus.length > 100}
              onClick={() => run('stocks', { skus })}
            >
              {f('stocks')}
            </Button>
            <Button disabled={!skus.length || skus.length > 25} onClick={() => run('offers', { skus })}>
              {f('offers')}
            </Button>
            <Button variant="link" onClick={() => go('noon')}>
              {f('checkOffer')}
            </Button>
          </div>
        </>
      )}
      <div className="noon-grid">
        <Input label="SKU" value={q} onChange={set} />
        <Select
          label={f('status')}
          value={level}
          items={choices(f, ['all', 'low', 'emptyStock', 'normal', 'unverified'])}
          onChange={filter}
        />
        <Input label={f('limit')} value={limit} onChange={setLimit} type="number" min="0" />
        <Button
          disabled={!/^\d+$/.test(limit) || +limit === d.threshold}
          onClick={() => run('threshold', { threshold: +limit })}
        >
          {f('threshold')}
        </Button>
      </div>
      <Table
        f={f}
        head={[
          'SKU',
          'quantity',
          'status',
          'updated',
          'sampled',
          ...(can('stock') ? ['wanted', 'difference'] : []),
        ]}
        rows={list.map((r) => {
          const state = stockState(r, d.threshold)
          return [
            r.sku,
            r.qty,
            <Tag tone={state === 'normal' ? 'ok' : 'amber'}>
              {r.requested != null ? (
                <>
                  <span>{f('stockReceipt')}</span> → {r.requested}
                </>
              ) : (
                f(state)
              )}
            </Tag>,
            date(r.stamp),
            date(r.observed),
            ...(can('stock')
              ? [
                  <Input
                    aria-label={f('wanted') + ' ' + r.sku}
                    disabled={!!r.error}
                    value={value(r)}
                    onChange={(v) => update({ ...changes, ['$' + r.sku]: v })}
                    inputMode="numeric"
                    maxLength={7}
                  />,
                  value(r) === '' ? '—' : +value(r) - r.qty,
                ]
              : []),
          ]
        })}
      />
      {can('stock') && (
        <div>
          <Button
            variant="primary"
            disabled={!items.length || items.length > 100 || items.some((x) => !Number.isInteger(x.qty))}
            onClick={() =>
              ask('stock', { items }, items.map((x) => x.sku + '   ' + x.before + ' → ' + x.qty).join('\n'))
            }
          >
            {f('stock')} · {items.length}
          </Button>
        </div>
      )}
    </section>
  )
}

function Packages({ f, d, can, ask, run }) {
  const { date } = useApp()
  const [selected, pick] = useState([]),
    [nr, id] = useState(''),
    [q, set] = useState(''),
    [carrier, via] = useState(''),
    [awb, track] = useState('')
  const list = d.shipments.filter((s) =>
    [s.nr, s.order, s.awb, s.manifest, s.carrier, ...s.extra.map((a) => a.awb)]
      .join(' ')
      .toLowerCase()
      .includes(q.toLowerCase()),
  )
  return (
    <section className="panel stack">
      <h2>
        <Truck size={19} />
        {f('shipTab')}
      </h2>
      <p>{f('manifestHint')}</p>
      <div className="noon-grid">
        <Input label={f('shipNr') + ' / ' + f('awbNo')} value={q} onChange={set} />
        {d.system === 'FBPI' && (
          <Button disabled={!q} onClick={() => run('checkShip', { nr: q.trim() })}>
            {f('checkShip')}
          </Button>
        )}
        {can('addAwb') && (
          <>
            <Input label={f('carrier')} value={carrier} onChange={via} />
            <Input label={f('addAwb')} value={awb} onChange={track} />
          </>
        )}
      </div>
      <Table
        f={f}
        head={['shipNr', 'orderNum', 'items', 'awbNo', 'status', 'operation']}
        rows={list.map((p) => [
          <CheckBox
            disabled={!!p.manifest || p.cancelled}
            checked={selected.includes(p.nr)}
            onChange={() => pick(toggle(selected, p.nr))}
          >
            {p.nr}
          </CheckBox>,
          p.order,
          p.lines.join(', '),
          [p, ...p.extra].map((x) => (
            <div key={x.carrier + x.awb}>
              {x.carrier} · {x.awb}
            </div>
          )),
          p.cancelled ? f('cancelled') : p.manifest || f('shipped'),
          !p.cancelled && !p.manifest && (
            <div className="row wrap">
              {can('addAwb') && (
                <Button
                  disabled={!awb || !carrier}
                  onClick={() =>
                    ask('addAwb', { nr: p.nr, carrier, awb }, [p.nr, carrier, awb].join(' · '))
                  }
                >
                  {f('addAwb')}
                </Button>
              )}
              {can('cancel') && (
                <Button onClick={() => ask('cancel', { nr: p.nr }, p.nr + ' · ' + p.lines.join(', '))}>
                  {f('cancel')}
                </Button>
              )}
            </div>
          ),
        ])}
      />
      <div className="noon-grid">
        <Input label={f('manifestNo')} value={nr} onChange={id} />
        <Button
          disabled={!nr || !selected.length}
          variant="primary"
          onClick={() => ask('manifest', { nr, shipments: selected }, nr + ' · ' + selected.join(', '))}
        >
          {f('manifest')} · {selected.length}
        </Button>
      </div>
      <Table
        f={f}
        head={['manifestNo', 'shipNr', 'when', 'handover']}
        rows={d.manifests.map((m) => [
          m.nr,
          m.shipments.join(', '),
          date(m.created),
          m.closed ? (
            date(m.closed)
          ) : (
            <Button onClick={() => ask('handover', { nr: m.nr }, m.nr + ' · ' + m.shipments.join(', '))}>
              {f('handover')}
            </Button>
          ),
        ])}
      />
    </section>
  )
}
function Returns({ f, d, run, ask }) {
  const { date } = useApp()
  const [barcode, set] = useState(d.lookup?.barcode || ''),
    [nr, id] = useState(''),
    [type, choose] = useState('customer'),
    [shipment, pack] = useState(''),
    [lines, select] = useState([]),
    [status, filter] = useState('all'),
    [q, find] = useState(''),
    [note, write] = useState(''),
    [selected, change] = useState('')
  const packs = d.shipments.filter((x) => !x.cancelled)
  const p = packs.find((x) => x.nr === shipment)
  const o = p && d.orders.find((x) => x.nr === p.order)
  const available =
    p?.lines.filter(
      (x) => !d.returns.some((r) => r.shipment === shipment && r.stage !== 'void' && r.lines.includes(x)),
    ) || []
  const lookup = barcode && d.lookup?.barcode === barcode ? d.lookup.items : []
  const verified =
    lines.length > 0 && lines.every((l) => lookup.some((x) => x.line === l && x.shipment === shipment))
  const list = d.returns.filter(
    (r) =>
      (status === 'all' || r.stage === status || r.type === status) &&
      [r.nr, r.order, r.shipment, r.barcode].join(' ').toLowerCase().includes(q.toLowerCase()),
  )
  const r = list.find((r) => r.nr === selected)
  const choicesByStage = {
    received: ['intact', 'damaged', 'disputed', 'void'],
    intact: ['closed', 'disputed'],
    damaged: ['closed', 'disputed'],
    disputed: ['closed', 'intact', 'damaged'],
  }
  return (
    <section className="panel stack">
      <h2>
        <PackageX size={19} />
        {f('returnTab')}
      </h2>
      <p>{f('returnHint')}</p>
      <div className="noon-grid">
        <Input label={f('barcode')} value={barcode} onChange={set} />
        {d.channel === 'official' && (
          <Button disabled={!barcode} onClick={() => run('lookup', { barcode })}>
            {f('lookup')}
          </Button>
        )}
        <Input label={f('retNr')} value={nr} onChange={id} />
        <Select
          label={f('type')}
          items={choices(f, ['customer', 'delivery'])}
          value={type}
          onChange={choose}
        />
        <Select
          label={f('shipNr')}
          items={[['', f('pick')], ...packs.map((p) => [p.nr, p.nr + ' · ' + p.awb])]}
          value={shipment}
          onChange={(k) => {
            pack(k)
            select([])
          }}
        />
      </div>
      {!!lookup.length && (
        <Table
          f={f}
          head={['orderNum', 'item', 'SKU', 'shipNr']}
          rows={lookup.map((x) => [x.order, x.purchase, x.sku, x.shipment || f('unverified')])}
        />
      )}
      {o && <SelectLines order={o} lines={lines} onChange={select} available={available} />}
      <div className="row wrap">
        <Button
          variant="primary"
          disabled={!shipment || !nr || !lines.length || !barcode}
          onClick={() =>
            ask(
              'receive',
              { shipment, nr, lines, barcode, type, verified },
              [nr, shipment, barcode, ...lines, verified ? f('verifyReturn') : f('local')].join(' · '),
            )
          }
        >
          {f('receive')}
        </Button>
        {verified && <Tag tone="ok">{f('verifyReturn')}</Tag>}
      </div>
      <div className="noon-grid">
        <Input label={f('retNr') + ' / ' + f('shipNr')} value={q} onChange={find} />
        <Select
          label={f('status')}
          items={choices(f, [
            'all',
            'customer',
            'delivery',
            'received',
            'intact',
            'damaged',
            'disputed',
            'closed',
            'void',
          ])}
          value={status}
          onChange={filter}
        />
      </div>
      <Table
        f={f}
        head={['retNr', 'type', 'shipNr', 'items', 'when', 'status']}
        rows={list.map((x) => [
          <Button
            variant="link"
            onClick={() => {
              change(x.nr)
              write('')
            }}
          >
            {x.nr}
          </Button>,
          f(x.type),
          x.shipment,
          x.lines.join(', '),
          date(x.created),
          f(x.stage),
        ])}
      />
      {r && (
        <div className="stack f-detail">
          <bdi>
            {r.nr} · {r.order} · {r.barcode} · {r.purchases.join(', ') || f('local')}
          </bdi>
          {r.notes.map((n, i) => (
            <div key={i}>
              {date(n.time)} · {f(n.stage)} · {n.note}
            </div>
          ))}
          {choicesByStage[r.stage] && (
            <>
              <Input label={f('note')} value={note} onChange={write} maxLength={240} />
              <div className="row wrap">
                {choicesByStage[r.stage].map((stage) => (
                  <Button
                    key={stage}
                    disabled={!note.trim() && !['intact', 'closed'].includes(stage)}
                    onClick={() =>
                      ask('inspect', { nr: r.nr, note, stage }, r.nr + ' · ' + f(stage) + ' · ' + note)
                    }
                  >
                    {f(stage)}
                  </Button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  )
}
function Connections({ f, d, shop, can, run, ask }) {
  const { state, date, t } = useApp()
  const [sku, set] = useState(''),
    [note, write] = useState(''),
    [applied, mark] = useState(false)
  const { rev, fulfillment, ...scope } = shop.noon
  const pending = d.pending
  return (
    <section className="panel stack">
      <h2>
        <Warehouse size={19} />
        {f('connectTab')}
      </h2>
      <details>
        <summary>{f('scope')}</summary>
        <pre dir="ltr">
          {JSON.stringify(
            {
              owner: state.user.id,
              shop: shop.id,
              ...scope,
              system: d.system === 'FBPI' ? 'FBPI' : 'DirectShip',
              keyFileEnv: 'MARSA_NOON_KEY_FILE',
              writes: [],
            },
            null,
            2,
          )}
        </pre>
      </details>
      {d.channel === 'official' && (
        <>
          <div className="row wrap">
            <Button variant="primary" onClick={() => run('verify')}>
              {f('verify')}
            </Button>
            <Button
              onClick={() =>
                ask('automatic', { enabled: !d.automatic }, f(d.automatic ? 'pause' : 'enable'))
              }
            >
              {f(d.automatic ? 'pause' : 'enable')}
            </Button>
            <small>
              {d.interval} {f('every')}
            </small>
          </div>
          {d.verified && (
            <Notice>
              {d.verified.name} · {d.verified.system} · {date(d.verified.at)}
            </Notice>
          )}
          <div className="row wrap">
            {d.writes.length ? d.writes.map((k) => <Tag key={k}>{f(k)}</Tag>) : <Tag>{f('readOnly')}</Tag>}
          </div>
          {can('sandboxOrder') && (
            <>
              <Notice>{f('sandboxHint')}</Notice>
              <div className="noon-grid">
                <Input label="SKU" value={sku} onChange={set} />
                <Button disabled={!sku} onClick={() => ask('sandboxOrder', { sku }, sku)}>
                  {f('sandboxOrder')}
                </Button>
              </div>
              <bdi>{d.testOrder}</bdi>
            </>
          )}
          {pending && (
            <div className="stack f-detail">
              <Notice error>
                {f('pending')} · {f(pending.op)} · {pending.target}
              </Notice>
              <pre>{JSON.stringify(pending.data, null, 2)}</pre>
              <Input label={f('note')} value={note} onChange={write} maxLength={180} />
              <CheckBox checked={applied} onChange={mark}>
                {f('applied')}
              </CheckBox>
              <Button
                disabled={note.trim().length < 4}
                onClick={() =>
                  ask('resolve', { key: pending.key, note, applied }, pending.target + ' · ' + note)
                }
              >
                {f('resolve')}
              </Button>
            </div>
          )}
          {d.hook && (
            <>
              <h3>{f('events')}</h3>
              <Table
                f={f}
                head={['orderNum', 'result', 'when']}
                rows={d.events.map((x) => [x.nr, f(x.stage) + ' ' + t(x.error || ''), date(x.created)])}
              />
            </>
          )}
        </>
      )}
      <h3>{f('history')}</h3>
      <Table
        f={f}
        head={['when', 'operation', 'ref', 'result']}
        rows={d.history.map((x) => [
          date(x.time),
          f(x.op),
          x.ref,
          <div>
            {f(x.result)} {x.detail?.ok != null && f('success') + ' ' + x.detail.ok}{' '}
            {x.detail?.failed
              ? f('fail') + ' ' + x.detail.failed + ' ' + (x.detail.failedSkus || []).join(', ')
              : ''}{' '}
            {t(x.detail?.error || '')}
            {x.detail?.note}
            {x.detail?.changes?.map((z) => (
              <div key={z.sku}>
                <bdi>
                  {z.sku} · {z.before} → {z.qty}
                </bdi>
              </div>
            ))}
          </div>,
        ])}
      />
    </section>
  )
}
function Review({ f, action, shop, d, busy, go, close }) {
  const [approve, type] = useState(''),
    [cancelOrder, number] = useState(''),
    [zero, allow] = useState(false),
    [checked, mark] = useState(false)
  const { op, args, summary, rev } = action
  const official = d.channel === 'official' && (d.writes.includes(op) || op === 'resolve')
  const empty = op === 'stock' && args.items.some((x) => x.qty === 0)
  return (
    <Modal
      title={f(op)}
      close={() => {
        if (!busy) close()
      }}
    >
      <div className="stack f-review">
        <strong>
          {shop.code} · {shop.noon.country} · {shop.noon.warehouse}
        </strong>
        <Notice error={official}>
          {official ? f('liveHint') : d.channel === 'demo' ? f('demoHint') : f('local')}
        </Notice>
        <pre dir="auto">{summary}</pre>
        {empty && (
          <CheckBox checked={zero} onChange={allow}>
            {f('zero')}
          </CheckBox>
        )}
        {op === 'cancel' && <Input label={f('cancelHint')} value={cancelOrder} onChange={number} />}
        {official && <Input label={f('approve') + ' · ' + shop.code} value={approve} onChange={type} />}
        <CheckBox checked={checked} onChange={mark}>
          {f('confirmLine')}
        </CheckBox>
        <Button
          variant="primary"
          busy={busy}
          disabled={
            busy ||
            !checked ||
            rev !== d.rev ||
            (official && approve !== shop.code) ||
            (empty && !zero) ||
            (op === 'cancel' && cancelOrder !== args.nr)
          }
          onClick={() => go(op, { ...args, operation: op, approve, cancelOrder, zero })}
        >
          {f('confirm')}
        </Button>
      </div>
    </Modal>
  )
}

const tabs = ['orderTab', 'stockTab', 'shipTab', 'returnTab', 'connectTab']
function Board({ shop, f }) {
  const { t, state } = useApp()
  const [channel, source] = useState(shop.noonLinked ? 'official' : 'file'),
    [tab, change] = useState('orderTab'),
    [d, fill] = useState(null),
    [error, alert] = useState(''),
    [action, review] = useState(null),
    [busy, lock] = useState(false),
    [msg, tell] = useState(''),
    [now, tick] = useState(Date.now())
  const viewer = state.team?.role === 'viewer'
  const call = (op, args = {}) =>
    api('fulfillment', {
      ...args,
      channel,
      op,
      shop: shop.id,
      scope: shop.noon.rev,
      rev: d?.rev,
      confirm: true,
    })
  async function run(op, args) {
    if (busy) return
    lock(true)
    alert('')
    tell('')
    try {
      const data = await call(op, args)
      fill(data)
      if (op !== 'read') {
        const entry = data.history[0]
        const stats = entry?.detail
        tell(
          f(op) +
            ' · ' +
            (stats?.ok != null
              ? f('success') + ' ' + stats.ok + ' · ' + f('fail') + ' ' + (stats.failed || 0)
              : f('syncDone')),
        )
      }
    } catch (e) {
      alert(e.code || 'internal')
      if (op !== 'read')
        try {
          fill(await call('read'))
        } catch {}
    } finally {
      review(null)
      lock(false)
    }
  }
  useEffect(() => {
    run('read')
  }, [channel])
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [])
  const can = (k) =>
    !viewer && !d.pending && (d.writes.includes(k) || (k === 'record' && d.channel === 'file'))
  const ask = (op, args, summary) => review({ op, args, summary, rev: d.rev })
  const props = { f, d, shop, can, run, ask, alert, now, viewer }
  const Component = [Orders, Inventory, Packages, Returns, Connections][tabs.indexOf(tab)]
  function navigate(k) {
    change(k)
    tell('')
    alert('')
  }
  return (
    <>
      <div className="row spread wrap">
        <Select
          label={f('channel')}
          items={choices(f, [
            'file',
            'demo',
            ...(d?.connected || channel === 'official' ? ['official'] : []),
          ])}
          value={channel}
          disabled={busy}
          onChange={(v) => {
            fill(null)
            source(v)
            navigate('orderTab')
          }}
        />
        <Button busy={busy} disabled={busy} icon={RefreshCw} onClick={() => run('read')}>
          {f('refresh')}
        </Button>
      </div>
      {error && <Notice error>{t(error)}</Notice>}
      {d && (
        <>
          <div className={'f-banner ' + channel}>
            <span>
              {channel === 'official' && shop.noonLinked
                ? f('oauthHint')
                : f(channel === 'file' ? 'fileHint' : channel === 'demo' ? 'demoHint' : 'liveHint')}
            </span>
            <strong>
              {d.system === 'demo' || (channel === 'official' && shop.noonFixture) ? 'TEST' : d.system}
            </strong>
          </div>
          {!d.connected && channel === 'file' && <small>{f('notSet')}</small>}
          {d.pending && <Notice error>{t('fUncertain')}</Notice>}
          {msg && <Notice>{msg}</Notice>}
          {viewer && <Notice>{t('nViewer')}</Notice>}
          <div className="f-metrics">
            {workSummary(d, now).map((n, i) => {
              if (d.oauth && i >= 3) return null
              const Icon = [ClipboardList, Clock3, Boxes, Truck, PackageX][i]
              return (
                <button
                  key={i}
                  className={n && (i === 1 || i === 2) ? 'warn' : ''}
                  onClick={() => navigate(tabs[[0, 0, 1, 2, 3][i]])}
                >
                  <Icon size={18} />
                  <strong>{n}</strong>
                  <span>{f(['queue', 'rush', 'risk', 'handoffs', 'open'][i])}</span>
                </button>
              )
            })}
          </div>
          <div className="row wrap n-links">
            {tabs
              .filter((k) => !d.oauth || !['shipTab', 'returnTab'].includes(k))
              .map((k) => (
                <Button key={k} aria-pressed={k === tab} onClick={() => navigate(k)}>
                  {f(k)}
                </Button>
              ))}
          </div>
          <fieldset disabled={viewer || busy} className="stack n-desk">
            <Component key={channel + d.rev} {...props} />
          </fieldset>
          {action && <Review {...props} action={action} busy={busy} go={run} close={() => review(null)} />}
        </>
      )}
    </>
  )
}
export default function Fulfillment() {
  const { t, go, state } = useApp()
  const f = (k) => t('f_' + k)
  const shops = state.shops.filter((s) => s.platform === 'Noon' && s.noon?.fulfillment === 'FBP')
  const [id, choose] = useState(shops.find((x) => x.noonLinked)?.id || '')
  const shop = shops.find((x) => x.id === id) || shops[0]
  return (
    <Page
      title={f('title')}
      subtitle={f('sub')}
      actions={
        <Button icon={PackageCheck} onClick={() => go('noon')}>
          {t('noon')}
        </Button>
      }
    >
      <div className="noon stack fulfillment">
        {!shop ? (
          <Empty title={t('nSetup')} text={f('setup')}>
            <Button onClick={() => go('noon')}>{t('noon')}</Button>
          </Empty>
        ) : (
          <>
            <div className="n-banner">
              <Select
                label={t('nShop')}
                items={shops.map((x) => [
                  x.id,
                  [x.name, x.code, x.noon.country, x.noon.warehouse].join(' · '),
                ])}
                value={shop.id}
                onChange={choose}
              />
              <div>
                <strong dir="ltr">
                  {shop.noon.country} · {shop.currency} / {shop.noon.warehouse}
                </strong>
                <div>
                  <bdi>
                    {shop.noon.project} · {shop.noon.store} · {shop.noon.partner}
                  </bdi>
                </div>
              </div>
              <div className="n-brand" dir="ltr">
                noon
              </div>
            </div>
            <Board key={shop.id + ':' + shop.noon.rev + ':' + !!shop.noonLinked} shop={shop} f={f} />
          </>
        )}
      </div>
    </Page>
  )
}

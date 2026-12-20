import { useState, useMemo, useEffect, useRef } from 'react'
import {
  ArrowDownToLine,
  ArrowUpRight,
  RefreshCw,
  Upload,
  FileText,
  WalletCards,
  ShieldCheck,
} from 'lucide-react'
import { Button, Input, Select, Tag, Notice, Empty, Page, Modal, CheckBox, useApp } from './base.jsx'
import { api } from '../client.mjs'
import { reportKinds, templates, required, calculateFinance, feeTypes, ratio } from '../finance.mjs'
import { mapReport, reportFile, outputCsv } from '../finance-files.mjs'

const tabs = ['dashboard', 'recon', 'profits', 'fees', 'adTab', 'files', 'jobs']
const values = (list, m) => list.map((k) => [k, m(k)])
const codes = ['ROAS', 'ACOS', 'CTR', 'CPC', 'CVR', 'TACOS', 'SKU']
const changes = new Set([
  'sales',
  'netSales',
  'refunds',
  'payment',
  'cost',
  'external',
  'other',
  'controls',
  'bankFee',
  'profit',
  'calculated',
  'received',
  'amount',
  'diff',
  'total',
  'gap',
  'balance',
  'bankDelta',
  'opening',
  'transfer',
  'declared',
  'payout',
  'scheduled',
  'closing',
  'actual',
  'expected',
  'expectedVat',
  'vat',
  'adjust',
  'fixed',
  'estimate',
  'attributed',
  'spend',
  'adExpense',
  'billed',
  'compared',
  'gmv',
  'platformAds',
  'impact',
])
const rates = ['margin', 'conversion', 'ACOS', 'CTR', 'CVR', 'TACOS']
const numFields = [
  'orders',
  'units',
  'count',
  'line',
  'clicks',
  'adOrders',
  'impressions',
  'visits',
  'storeOrders',
  'soldUnits',
  'overdue',
  'stockRisk',
  'pendingReturns',
  'offline',
  'unmatched',
]
const bridge = (o) => [
  ['payment', o.payment],
  ['controls', o.other],
  ['cost', -o.cost],
  ['external', -o.external],
  ['bankFee', -o.bankFee],
]
function Grid({ ctx, cols, rows, name, action, searchable = false, exportable = true }) {
  const { m, display, book, shop } = ctx
  const [page, jump] = useState(0),
    [q, set] = useState('')
  const filtered = rows.filter(
    (r) =>
      !q ||
      r.slice(0, cols.length).some((c) =>
        String(c ?? '')
          .toLowerCase()
          .includes(q.toLowerCase().trim()),
      ),
  )
  const n = Math.ceil(filtered.length / 30),
    current = Math.max(0, Math.min(n - 1, page))
  const button = () =>
    outputCsv((book.demo ? 'TEST-' : book.official ? 'NOON-' : 'FILE-') + shop.code + '-' + name, [
      cols,
      ...filtered.map((row) =>
        cols.map((k, i) => (changes.has(k) && row[i] != null ? (row[i] / 100).toFixed(2) : row[i])),
      ),
    ])
  return (
    <div className="m-grid">
      {(searchable || exportable || n > 1) && (
        <div className="row wrap spread m-tools">
          {searchable ? (
            <input
              type="search"
              aria-label={m('filters')}
              placeholder={m('filters')}
              value={q}
              onChange={(e) => {
                set(e.target.value)
                jump(0)
              }}
            />
          ) : (
            <small>
              {m('count')} · {filtered.length}
            </small>
          )}
          <div className="row wrap">
            {n > 1 && (
              <>
                <Button disabled={!current} onClick={() => jump(current - 1)}>
                  {m('prev')}
                </Button>
                <small>
                  {current + 1} / {n}
                </small>
                <Button disabled={current + 1 >= n} onClick={() => jump(current + 1)}>
                  {m('next')}
                </Button>
              </>
            )}
            {exportable && (
              <Button variant="quiet" disabled={!filtered.length} icon={ArrowDownToLine} onClick={button}>
                {m('download')}
              </Button>
            )}
          </div>
        </div>
      )}
      {filtered.length ? (
        <div className="n-scroll">
          <table>
            <thead>
              <tr>
                {cols.map((k, i) => (
                  <th key={i}>{m(k)}</th>
                ))}
                {action && <th>{m('details')}</th>}
              </tr>
            </thead>
            <tbody>
              {filtered.slice(current * 30, current * 30 + 30).map((row, i) => (
                <tr key={i}>
                  {cols.map((k, j) => (
                    <td key={j} className={changes.has(k) && row[j] < 0 ? 'm-neg' : ''}>
                      <bdi>{display(k, row[j])}</bdi>
                    </td>
                  ))}
                  {action && <td>{action(row[cols.length])}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="f-none">{m('empty')}</p>
      )}
    </div>
  )
}
function Stats({ ctx, list }) {
  return (
    <div className="m-stats">
      {list.map(([k, v, h, to]) => (
        <div key={k} className={'m-card ' + (v < 0 ? 'loss' : '')}>
          <small>
            {ctx.m(k)}
            {to && (
              <button aria-label={ctx.m(k)} onClick={() => ctx.choose(to)}>
                <ArrowUpRight size={17} />
              </button>
            )}
          </small>
          <strong data-finance={k} dir="auto">
            {ctx.display(k, v)}
          </strong>
          {h && <span>{h}</span>}
        </div>
      ))}
    </div>
  )
}
function Trend({ ctx }) {
  const { m, data, display } = ctx
  const periods = data.periods.slice(-12)
  const [picked, pick] = useState('')
  const current = periods.find((x) => x.date === picked) || periods.at(-1)
  if (!current) return <p>{m('empty')}</p>
  const high = Math.max(1, ...periods.flatMap((x) => [x.sales, x.profit]))
  const low = Math.min(0, ...periods.map((x) => x.profit))
  const pos = (v) => ((high - v) / (high - low)) * 170 + 10
  const baseline = pos(0)
  const step = 520 / periods.length
  return (
    <div className="m-trend">
      <div className="row wrap spread">
        <h2>{m('trend')}</h2>
        <Tag>{current.date}</Tag>
      </div>
      <div className="row wrap m-legend">
        <span>
          {m('sales')} <bdi>{display('sales', current.sales)}</bdi>
        </span>
        <span>
          {m('calculated')} <bdi>{display('calculated', current.profit)}</bdi>
        </span>
      </div>
      <svg viewBox="0 0 540 212" role="img" aria-label={m('trend')} dir="ltr">
        {[10, 52, 94, 136, 180, baseline].map((v, i) => (
          <path
            key={i}
            d={'M10 ' + v + 'h520'}
            stroke={i === 5 ? '#a0bbb5' : '#e9efed'}
            strokeDasharray={i === 5 ? '0' : '4,4'}
          />
        ))}
        {periods.map((r, i) => {
          const x = 10 + step * (i + 0.5)
          const width = Math.min(42, step * 0.65)
          return (
            <g
              key={r.date}
              role="button"
              tabIndex="0"
              aria-label={r.date}
              onMouseEnter={() => pick(r.date)}
              onFocus={() => pick(r.date)}
              onClick={() => pick(r.date)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') pick(r.date)
              }}
            >
              <rect x={x - step / 2} y="2" width={step} height="202" fill="transparent" />
              <rect
                x={x - width / 2}
                y={pos(r.sales)}
                width={width}
                height={Math.max(0, baseline - pos(r.sales))}
                rx="5"
                fill={current === r ? '#138776' : '#bce5da'}
              />
              <text x={x} y="201" fontSize="12" fill="#425f60" textAnchor="middle">
                {periods.length > 6 ? r.date.slice(-2) : r.date.slice(2).replace('-', '/')}
              </text>
            </g>
          )
        })}
        <polyline
          points={periods.map((r, i) => [10 + step * (i + 0.5), pos(r.profit)].join(',')).join(' ')}
          stroke="#df8a35"
          strokeWidth="3.5"
          fill="none"
          strokeLinejoin="round"
          pointerEvents="none"
        />
        {periods.map((r, i) => (
          <circle
            key={r.date}
            cx={10 + step * (i + 0.5)}
            cy={pos(r.profit)}
            r="4.5"
            stroke="white"
            strokeWidth="2"
            fill="#df8a35"
            pointerEvents="none"
          />
        ))}
      </svg>
    </div>
  )
}
function Dashboard({ ctx }) {
  const { m, data, display, book, choose } = ctx
  const o = data.overview
  const costs = [
    ['cost', o.cost],
    ['platformAds', -data.fees.platformAds],
    ['external', o.external],
    ['commission', -data.fees.commission],
    ['fulfillment', -data.fees.fulfillment],
    ['storage', -data.fees.storage],
    ['bankFee', o.bankFee],
    ['vat', -data.fees.vat],
  ]
    .sort((a, b) => b[1] - a[1])
    .filter((x) => x[1] > 0)
  const sum = costs.reduce((v, x) => v + x[1], 0)
  return (
    <>
      <Stats
        ctx={ctx}
        list={[
          ['netSales', o.netSales, m('orders') + ' · ' + o.orders, 'recon'],
          ['payment', o.payment, m('rowsInfo') + ' · ' + data.detail.length, 'recon'],
          [
            o.profit == null ? 'calculated' : 'profit',
            o.calculated,
            m('margin') + ' · ' + display('margin', o.margin),
            'profits',
          ],
          ['adExpense', o.adExpense, 'ROAS · ' + display('ROAS', o.ad.roas), 'adTab'],
        ]}
      />
      <div className="m-dashboard">
        <section className="panel stack">
          <Trend ctx={ctx} />
        </section>
        <section className="panel stack">
          <div className="row spread">
            <h2>{m('costMix')}</h2>
            <Button variant="link" onClick={() => choose('fees')}>
              {m('details')}
            </Button>
          </div>
          {!sum ? (
            <small>{m('empty')}</small>
          ) : (
            costs.slice(0, 6).map(([k, n], i) => (
              <div key={k}>
                <div className="row spread wrap">
                  <small>{m(k)}</small>
                  <bdi>{display('cost', n)}</bdi>
                </div>
                <div className="m-bar">
                  <div
                    style={{
                      width: (n / sum) * 100 + '%',
                      background: ['#087363', '#468da5', '#dd954e', '#7783aa', '#7ba491', '#bd947e'][i],
                    }}
                  />
                </div>
              </div>
            ))
          )}
        </section>
      </div>
      <section className="panel stack">
        <div className="row spread wrap">
          <h2>{m('traffic')}</h2>
          <small>
            {m('count')} · {data.traffic.length}
          </small>
        </div>
        <Stats
          ctx={ctx}
          list={['visits', 'storeOrders', 'conversion', 'soldUnits', 'gmv'].map((k) => [k, o[k]])}
        />
      </section>
      <section className="panel stack">
        <div className="row wrap spread">
          <h2>{m('health')}</h2>
          <Button variant="link" onClick={() => choose('recon')}>
            {m('issues')} · {data.problems.length}
          </Button>
        </div>
        <Stats
          ctx={ctx}
          list={[
            ['refunds', o.refunds],
            ['received', o.received],
            ['closing', o.closing],
            ['offline', book.health?.offline],
          ]}
        />
        {book.health && (
          <>
            <small>{m('healthHint')}</small>
            <Grid
              ctx={ctx}
              cols={['source', 'overdue', 'stockRisk', 'pendingReturns', 'date']}
              rows={book.health.ops.map((x) => [
                x.source + ' · ' + x.system,
                x.late,
                x.risk,
                x.returns,
                ctx.date(x.time),
              ])}
              exportable={false}
            />
          </>
        )}
      </section>
      <section className="panel stack">
        <h2>{m('trend')}</h2>
        <Grid
          ctx={ctx}
          name="monthly"
          cols={['date', 'sales', 'refunds', 'payment', 'cost', 'bankFee', 'external', 'calculated']}
          rows={data.periods.map((x) => [
            x.date,
            x.sales,
            x.refunds,
            x.payment,
            x.cost,
            x.bankFee,
            x.external,
            x.profit,
          ])}
        />
      </section>
      {!!data.traffic.length && (
        <section className="panel stack">
          <h2>{m('grain')}</h2>
          <Grid
            ctx={ctx}
            name="traffic"
            cols={['date', 'visits', 'storeOrders', 'conversion', 'soldUnits', 'gmv', 'batch', 'line']}
            rows={data.traffic.map((x) => [
              x.date,
              x.visits,
              x.orders,
              ratio(x.orders, x.visits),
              x.units,
              x.gmv,
              x.batch.slice(0, 8),
              x.line,
            ])}
          />
        </section>
      )}
    </>
  )
}
function Review({ ctx, row, close }) {
  const { book, m, run, busy } = ctx
  const b = book.batches.find((x) => x.id === row.batch),
    raw = b?.rows.find((x) => x.line === row.line)
  const [note, set] = useState(''),
    [category, classify] = useState('other')
  const logs = [...book.notes, ...book.labels]
    .filter((n) => n.batch === row.batch && n.line === row.line)
    .sort((a, b) => b.at.localeCompare(a.at))
  const submit = async (op) => {
    if (await run(op, { batch: row.batch, line: row.line, note, category })) close()
  }
  return (
    <Modal title={m('review')} close={close}>
      <div className="stack">
        <strong>
          {b?.source} · {b?.id.slice(0, 8)} · {m('line')} {row.line}
        </strong>
        {row.reason && (
          <Notice error>
            {m(row.reason)} · {ctx.display('diff', row.diff)}
          </Notice>
        )}
        {raw && (
          <p>
            <bdi>
              {[raw.date, raw.statement, raw.ref, raw.order, raw.item, raw.sku, raw.awb, raw.name]
                .filter(Boolean)
                .join(' · ')}
            </bdi>
          </p>
        )}
        {raw?.parts &&
          Object.entries(raw.parts).map(([k, v]) => (
            <div className="row spread" key={k}>
              {m(k)}
              <strong>{ctx.display('amount', v)}</strong>
            </div>
          ))}
        {logs.map((n, i) => (
          <small key={i}>
            {ctx.date(n.at)} · {n.category && m(n.category)} {n.text}
          </small>
        ))}
        {!book.official && (
          <>
            <p>{m('noteHint')}</p>
            <Input label={m('memo')} value={note} onChange={set} maxLength={240} />
            <Button disabled={busy || note.trim().length < 2} onClick={() => submit('note')}>
              {m('note')}
            </Button>
            {!!raw?.parts?.other && (
              <>
                <Select
                  label={m('category')}
                  value={category}
                  onChange={classify}
                  items={values(feeTypes, m)}
                />
                <Button
                  variant="primary"
                  disabled={busy || note.trim().length < 2}
                  onClick={() => submit('label')}
                >
                  {m('classify')}
                </Button>
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}
function Reconcile({ ctx }) {
  const { data, m } = ctx
  const [selected, pick] = useState(''),
    [inspect, set] = useState(null)
  const actions = (row) => (
    <Button variant="link" onClick={() => set(row)}>
      {m('review')}
    </Button>
  )
  const r = data.reconciled.find((x) => x.statement === selected)
  const rows = data.detail.filter((x) => !r || r.statement === x.statement)
  const hdr = r?.h
  return (
    <>
      <section className="panel stack">
        <h2>{m('recon')}</h2>
        <Grid
          ctx={ctx}
          name="reconciliation"
          cols={[
            'nr',
            'date',
            'payment',
            'declared',
            'gap',
            'balance',
            'payout',
            'received',
            'bankFee',
            'bankDelta',
            'status',
          ]}
          rows={data.reconciled.map((x) => [
            x.statement,
            x.date,
            x.sum,
            x.h?.declared,
            x.gap,
            x.balance,
            x.h?.payout,
            x.net,
            x.charges,
            x.bankDelta,
            m(x.ok ? 'checked' : 'issues'),
            x,
          ])}
          action={(x) => (
            <Button variant="link" onClick={() => pick(x.statement)}>
              {m('details')}
            </Button>
          )}
        />
        {r && (
          <div className="m-callout stack">
            <div className="row spread">
              <strong>{r.statement}</strong>
              <Button onClick={() => pick('')}>{m('all')}</Button>
            </div>
            {hdr && (
              <Stats
                ctx={ctx}
                list={[
                  ['opening', hdr.opening],
                  ['vat', hdr.vat],
                  ['adjust', hdr.adjust],
                  ['transfer', hdr.transfer],
                  ['scheduled', hdr.expected],
                  ['closing', hdr.closing],
                ]}
              />
            )}
          </div>
        )}
      </section>
      <section className="panel stack">
        <h2>
          {m('audits')} · {data.problems.length}
        </h2>
        <Grid
          ctx={ctx}
          name="exceptions"
          cols={['reason', 'nr', 'ref', 'diff', 'date', 'batch', 'line', 'memo']}
          rows={data.problems.map((x) => [
            m(x.reason),
            x.statement,
            x.ref,
            x.diff,
            x.date,
            x.batch.slice(0, 8),
            x.line,
            ctx.book.notes.find((n) => n.batch === x.batch && n.line === x.line)?.text,
            x,
          ])}
          action={actions}
        />
      </section>
      <section className="panel stack">
        <h2>
          {m('detail')} · {r?.statement || m('all')}
        </h2>
        <Grid
          searchable
          ctx={ctx}
          name="detail"
          cols={[
            'date',
            'nr',
            'order',
            'item',
            'sku',
            'name',
            'sales',
            'payment',
            'diff',
            'batch',
            'line',
            'ref',
          ]}
          rows={rows.map((x) => [
            x.date,
            x.statement,
            x.order,
            x.item,
            x.sku,
            x.name,
            x.sales,
            x.total,
            x.diff,
            x.batch.slice(0, 8),
            x.line,
            x.ref,
            x,
          ])}
          action={actions}
        />
      </section>
      <section className="panel stack">
        <h2>{m('bank')}</h2>
        <Grid
          searchable
          ctx={ctx}
          name="bank"
          cols={['date', 'nr', 'ref', 'received', 'bankFee', 'batch']}
          rows={data.bank.map((x) => [
            x.date,
            x.statement,
            x.ref,
            x.received,
            x.bankFee,
            x.batch.slice(0, 8),
          ])}
        />
      </section>
      {inspect && <Review ctx={ctx} row={inspect} close={() => set(null)} />}
    </>
  )
}
function Profits({ ctx }) {
  const { data, m, display } = ctx,
    o = data.overview
  return (
    <>
      <Stats
        ctx={ctx}
        list={[
          ['sales', o.sales],
          ['refunds', o.refunds],
          ['profit', o.profit],
          ['margin', o.margin],
        ]}
      />
      <section className="panel stack">
        <h2>{m('profitBridge')}</h2>
        {bridge(o).map(([k, v]) => (
          <div className="row spread m-bridge" key={k}>
            {m(k)}
            <bdi className={v < 0 ? 'm-neg' : ''}>{display('amount', v)}</bdi>
          </div>
        ))}
        <div className="row spread m-callout">
          <strong>{m('calculated')}</strong>
          <strong>{display('amount', o.calculated)}</strong>
        </div>
      </section>
      <section className="panel stack">
        <h2>{m('skuResults')}</h2>
        <p>{m('profitHint')}</p>
        <Grid
          ctx={ctx}
          name="sku"
          searchable
          cols={[
            'sku',
            'units',
            'netSales',
            'payment',
            'cost',
            'external',
            'bankFee',
            'controls',
            'profit',
            'estimate',
            'diff',
            'unmatched',
          ]}
          rows={data.skuRows.map((x) => {
            const forecast = x.count && x.estimatedCount === x.count ? x.estimated : null
            return [
              x.sku || m('unassigned'),
              x.count,
              x.sales + x.refunds,
              x.payment,
              x.cost,
              x.external,
              x.bankFee,
              x.controls,
              x.missing ? null : x.profit,
              forecast,
              x.missing || forecast == null ? null : x.profit - forecast,
              x.missing,
            ]
          })}
        />
      </section>
      <section className="panel stack">
        <h2>{m('cost')}</h2>
        <Grid
          ctx={ctx}
          name="cost"
          searchable
          cols={['date', 'kind', 'sku', 'item', 'ref', 'original', 'fx', 'amount', 'source']}
          rows={data.costs.map((x) => [
            x.date,
            m(x.type),
            x.sku,
            x.item,
            x.ref,
            x.original + ' ' + x.curr,
            x.fx,
            x.amount,
            x.source,
          ])}
        />
      </section>
    </>
  )
}
function Fees({ ctx }) {
  const { data, m } = ctx
  const [cat, set] = useState(''),
    [inspect, pick] = useState(null)
  return (
    <>
      <section className="panel stack">
        <h2>{m('fees')}</h2>
        <p>{m('feesHint')}</p>
        <Grid
          ctx={ctx}
          name="fee-breakdown"
          cols={['category', 'count', 'impact']}
          rows={feeTypes.map((k) => [
            m(k),
            data.feeRows.filter((x) => x.category === k).length,
            data.fees[k],
          ])}
        />
      </section>
      <section className="panel stack">
        <div className="row wrap spread">
          <h2>{m('details')}</h2>
          <Select
            aria-label={m('category')}
            value={cat}
            onChange={set}
            items={[['', m('all')], ...values(feeTypes, m)]}
          />
        </div>
        <Grid
          ctx={ctx}
          name="fees"
          searchable
          cols={['date', 'category', 'amount', 'nr', 'item', 'sku', 'name', 'batch', 'line']}
          rows={data.feeRows
            .filter((x) => !cat || x.category === cat)
            .map((x) => [
              x.date,
              m(x.category),
              x.amount,
              x.statement,
              x.item,
              x.sku,
              x.name,
              x.batch.slice(0, 8),
              x.line,
              x,
            ])}
          action={(row) => (
            <Button variant="link" onClick={() => pick(row)}>
              {m('review')}
            </Button>
          )}
        />
      </section>
      <section className="panel stack">
        <h2>{m('compare')}</h2>
        <p>{m('rateHint')}</p>
        <Grid
          ctx={ctx}
          name="rate-check"
          searchable
          cols={['item', 'sku', 'rule', 'sales', 'actual', 'expected', 'diff', 'expectedVat', 'source']}
          rows={data.analysis.map((x) => [
            x.item,
            x.sku,
            x.rule?.date,
            x.sales,
            x.actual,
            x.expected,
            x.delta,
            x.expectedVat,
            x.rule?.source,
          ])}
        />
      </section>
      <section className="panel stack">
        <h2>
          {m('rate')} · {m('allDays')}
        </h2>
        <Grid
          ctx={ctx}
          name="rates"
          searchable
          cols={['date', 'sku', 'model', 'commission', 'fixed', 'vatRate', 'source']}
          rows={data.rates.map((x) => [
            x.date,
            x.sku,
            x.model,
            x.pct + '%',
            x.fixed,
            x.vat + '%',
            x.source,
          ])}
        />
      </section>
      {inspect && <Review ctx={ctx} row={inspect} close={() => pick(null)} />}
    </>
  )
}
function Advertising({ ctx }) {
  const { m, data, display } = ctx,
    o = data.overview,
    a = o.ad
  const [id, set] = useState('')
  return (
    <>
      <Stats
        ctx={ctx}
        list={[
          ['spend', a.spend],
          ['attributed', a.attributed],
          ['ROAS', a.roas, m('roasHint')],
          ['ACOS', a.acos, m('acosHint')],
          ['CTR', a.ctr],
          ['CVR', a.cvr],
          ['CPC', a.cpc, ctx.shop.currency],
          ['TACOS', a.tacos, m('tacosHint')],
        ]}
      />
      <section className="panel stack">
        <h2>
          {m('adExpense')} · {display('adExpense', o.adExpense)}
        </h2>
        <p>{m('adsHint')}</p>
        <Stats
          ctx={ctx}
          list={[
            ['platformAds', -data.fees.platformAds],
            ['billed', o.billed],
            ['compared', o.adGap],
            ['external', o.external],
          ]}
        />
      </section>
      <section className="panel stack">
        <h2>{m('campaigns')}</h2>
        <Grid
          ctx={ctx}
          name="campaigns"
          searchable
          cols={[
            'campaign',
            'name',
            'spend',
            'attributed',
            'ROAS',
            'ACOS',
            'impressions',
            'clicks',
            'adOrders',
            'CTR',
            'CPC',
            'CVR',
          ]}
          rows={data.campaigns.map((x) => [
            x.campaign,
            x.name,
            x.spend,
            x.attributed,
            x.roas,
            x.acos,
            x.impressions,
            x.clicks,
            x.orders,
            x.ctr,
            x.cpc,
            x.cvr,
          ])}
        />
      </section>
      <section className="panel stack">
        <div className="row wrap spread">
          <h2>{m('ads')}</h2>
          <Select
            aria-label={m('campaign')}
            value={id}
            onChange={set}
            items={[
              ['', m('all')],
              ...data.campaigns.map((x) => [x.campaign, x.campaign + ' · ' + x.name]),
            ]}
          />
        </div>
        <Grid
          ctx={ctx}
          name="ads"
          searchable
          cols={[
            'date',
            'campaign',
            'sku',
            'billing',
            'spend',
            'attributed',
            'impressions',
            'clicks',
            'adOrders',
            'batch',
            'line',
          ]}
          rows={data.ads
            .filter((x) => !id || x.campaign === id)
            .map((x) => [
              x.date,
              x.campaign,
              x.sku,
              m(x.billing === 'external' ? 'external' : 'platformAds'),
              x.spend,
              x.attributed,
              x.impressions,
              x.clicks,
              x.orders,
              x.batch.slice(0, 8),
              x.line,
            ])}
        />
      </section>
    </>
  )
}
function ImportForm({ ctx, kind }) {
  const { m, t, run, busy, book } = ctx
  const [tables, load] = useState([]),
    [idx, select] = useState('0'),
    [mapping, map] = useState([]),
    [sign, direction] = useState('signed')
  const [preview, show] = useState(null),
    [checked, check] = useState(false),
    [source, filename] = useState(''),
    [error, fail] = useState('')
  const [reading, setReading] = useState(false),
    [done, success] = useState(null)
  const table = tables[Number(idx)]
  const clear = () => {
    show(null)
    check(false)
    fail('')
    success(null)
  }
  const pick = async (file) => {
    clear()
    select('0')
    load([])
    map([])
    filename('')
    if (!file) return
    setReading(true)
    try {
      const list = await reportFile(file, kind)
      load(list)
      map(list[0].mapping)
      filename(file.name)
    } catch (e) {
      fail(['nBook', 'nHeader', 'nEmpty', 'fileSize'].includes(e.message) ? t(e.message) : m('readError'))
    } finally {
      setReading(false)
    }
  }
  const validate = async () => {
    clear()
    try {
      const args = { rows: mapReport(table, mapping, kind), kind, sign, source }
      const result = await run('preview', args)
      if (result) show({ ...result, args, rev: book.rev })
    } catch (e) {
      fail(['nBook', 'nHeader', 'nEmpty', 'fileSize'].includes(e.message) ? t(e.message) : m('readError'))
    }
  }
  const save = async () => {
    const b = await run('commit', { ...preview.args, receipt: preview.receipt })
    if (b) {
      load([])
      clear()
      filename('')
      success(preview.count)
    }
  }
  const missing = required[kind].filter((k) => !mapping.includes(k))
  const duplicate = mapping.some((v, i) => v && mapping.indexOf(v) !== i)
  const hint = {
    detail: 'signHint',
    statement: 'taxHint',
    cost: 'costHint',
    ads: 'billingHint',
    rate: 'rateHint',
  }[kind]
  const fieldList = [
    ['', m('skip')],
    ...templates[kind].map((k) => [k, k + (required[kind].includes(k) ? ' *' : '')]),
  ]
  return (
    <>
      <p>{m('fileHint')}</p>
      {hint && <small>{m(hint)}</small>}
      <div className="row wrap">
        <Button icon={ArrowDownToLine} onClick={() => outputCsv('noon-' + kind, [templates[kind]])}>
          {m('template')}
        </Button>
        <label className="btn primary">
          <Upload size={16} />
          {m('choose')}
          <input
            hidden
            type="file"
            disabled={reading || busy}
            accept=".xlsx,.csv,.tsv"
            aria-label={m('choose')}
            onChange={(e) => {
              pick(e.target.files[0])
              e.target.value = ''
            }}
          />
        </label>
        <bdi>{source}</bdi>
      </div>
      {done && (
        <Notice>
          {m('saved')} · {done}
        </Notice>
      )}
      {error && <Notice error>{error}</Notice>}
      {table && (
        <>
          <div className="noon-grid">
            <Select
              label={m('sheet')}
              value={idx}
              items={tables.map((x, i) => [String(i), x.sheet + ' · ' + m('line') + ' ' + x.line])}
              onChange={(v) => {
                clear()
                select(v)
                map(tables[Number(v)].mapping)
              }}
            />
            {kind === 'detail' && (
              <Select
                label={m('signs')}
                value={sign}
                items={values(['signed', 'positive'], m)}
                onChange={(v) => {
                  clear()
                  direction(v)
                }}
              />
            )}
          </div>
          <details className="m-mapping" open={missing.length > 0 || duplicate}>
            <summary>
              {m('mapping')} · {mapping.filter(Boolean).length} / {mapping.length}　{m('count')} ·{' '}
              {table.rows.length}
            </summary>
            <div className="noon-grid">
              {table.header.map((h, i) => (
                <Select
                  key={i}
                  label={i + 1 + ' · ' + (h || '—')}
                  value={mapping[i]}
                  items={fieldList}
                  onChange={(v) => {
                    clear()
                    map(mapping.map((a, j) => (j === i ? v : a)))
                  }}
                />
              ))}
            </div>
          </details>
          {mapping.includes('') && (
            <small>
              {m('skip')} · {table.header.filter((x, i) => !mapping[i]).join(' / ')}
            </small>
          )}
          {!!missing.length && (
            <Notice error>
              {m('fields')} · {missing.join(', ')}
            </Notice>
          )}
          {duplicate && <Notice error>{t('nHeader')}</Notice>}
          <div>
            <Button icon={ShieldCheck} disabled={busy || !!missing.length || duplicate} onClick={validate}>
              {m('preview')}
            </Button>
          </div>
          {preview && (
            <>
              <Stats
                ctx={ctx}
                list={[
                  ['rows', preview.count],
                  ['dup', preview.duplicate],
                  ['errors', preview.errors],
                ]}
              />
              {!!preview.errors && (
                <Grid
                  ctx={ctx}
                  name="errors"
                  cols={['line', 'fields', 'reason']}
                  rows={preview.issues.map((x) => [x.line, x.field, t(x.code)])}
                />
              )}
              {!!preview.sample.length && (
                <Grid
                  ctx={ctx}
                  cols={['line', 'date', 'nr', 'ref', 'sku', 'amount', 'diff']}
                  exportable={false}
                  rows={preview.sample.map((x) => [
                    x.line,
                    x.date,
                    x.statement,
                    x.item || x.ref || x.campaign,
                    x.sku,
                    x.total ?? x.declared ?? x.received ?? x.amount ?? x.spend ?? x.fixed ?? x.gmv,
                    x.diff,
                  ])}
                />
              )}
              {preview.rev !== book.rev ? (
                <Notice error>{t('conflict')}</Notice>
              ) : (
                !preview.errors &&
                !!preview.count && (
                  <>
                    <CheckBox checked={checked} onChange={check}>
                      {m('confirm')}
                    </CheckBox>
                    <div>
                      <Button variant="primary" busy={busy} disabled={!checked} onClick={save}>
                        {m('import')}
                      </Button>
                    </div>
                  </>
                )
              )}
            </>
          )}
        </>
      )}
    </>
  )
}
function Files({ ctx }) {
  const { m, book, busy, run } = ctx
  const [kind, set] = useState('detail'),
    [batch, pick] = useState(null),
    [reason, note] = useState('')
  const close = () => {
    pick(null)
    note('')
  }
  return (
    <>
      {!book.demo && (
        <section className="panel stack">
          <div className="row wrap spread">
            <h2>{m('newImport')}</h2>
            <Select
              disabled={busy}
              aria-label={m('kind')}
              value={kind}
              onChange={set}
              items={values(reportKinds, m)}
            />
          </div>
          <ImportForm key={kind} ctx={ctx} kind={kind} />
        </section>
      )}
      <section className="panel stack">
        <h2>{m('history')}</h2>
        <Grid
          ctx={ctx}
          name="batches"
          searchable
          cols={['date', 'kind', 'source', 'count', 'dup', 'status', 'batch', 'memo', 'digest']}
          rows={book.batches.map((x) => [
            ctx.date(x.at),
            m(x.kind),
            x.source,
            x.rows.length,
            x.duplicate,
            m(x.voided ? 'voided' : 'included'),
            x.id,
            x.reason,
            x.digest,
            x,
          ])}
          action={(x) =>
            !x.voided && !book.demo ? <Button onClick={() => pick(x)}>{m('void')}</Button> : '—'
          }
        />
      </section>
      {batch && (
        <Modal title={m('void')} close={close}>
          <div className="stack">
            <strong>
              {m(batch.kind)} · {batch.source} · {batch.rows.length}
            </strong>
            <p>{m('batchHint')}</p>
            <Input label={m('memo')} value={reason} onChange={note} maxLength={240} />
            <Button
              disabled={busy || reason.trim().length < 3}
              onClick={async () => {
                if (await run('void', { batch: batch.id, note: reason })) close()
              }}
            >
              {m('void')}
            </Button>
          </div>
        </Modal>
      )}
    </>
  )
}
function Jobs({ ctx }) {
  const { state } = useApp()
  const { project, partner, store, country, warehouse, model } = ctx.shop.noon
  const { m, book, run, busy } = ctx
  const [code, set] = useState(book.reports[0]?.code || ''),
    [checked, approve] = useState(false)
  const [from, start] = useState(ctx.from),
    [to, end] = useState(ctx.to)
  const allowed = book.reports.filter((r) => !book.available || book.available.includes(r.code))
  return (
    <>
      <section className="panel stack">
        <div className="row wrap spread">
          <h2>{m('jobs')}</h2>
          {!!book.reports.length && <Tag>{m(book.paused ? 'muted' : 'active')}</Tag>}
        </div>
        <p>{m(book.official ? 'oauthHint' : 'apiHint')}</p>
        <details className="m-mapping">
          <summary>{m('binding')}</summary>
          <pre dir="ltr" style={{ whiteSpace: 'pre-wrap' }}>
            {JSON.stringify(
              {
                owner: state.user.id,
                shop: ctx.shop.id,
                project,
                partner,
                store,
                country,
                warehouse,
                model,
              },
              null,
              2,
            )}
          </pre>
        </details>
        {book.catalogEnabled && (
          <div className="row wrap">
            <Button disabled={busy} onClick={() => run('catalog')}>
              {m('catalog')}
            </Button>
            {book.available && (
              <small>
                {m('available')} · {book.available.join(' / ') || m('empty')}
              </small>
            )}
          </div>
        )}
        {!book.reports.length ? (
          <p className="m-callout">{m('noReports')}</p>
        ) : (
          <>
            {!book.official && <small>{m('syncHint')}</small>}
            <div className="row wrap">
              <Button disabled={busy} onClick={() => run('pause', { paused: !book.paused })}>
                {m(book.paused ? 'resume' : 'pause')}
              </Button>
            </div>
            {!allowed.length ? (
              <Notice error>{m('noReports')}</Notice>
            ) : (
              <>
                <div className="noon-grid">
                  <Select
                    label={m('kind')}
                    value={code}
                    onChange={(v) => {
                      set(v)
                      approve(false)
                    }}
                    items={[
                      ['', m('chooseReport')],
                      ...allowed.map((x) => [x.code, m(x.kind) + ' · ' + x.code]),
                    ]}
                  />
                  <Input
                    type="date"
                    label={m('from')}
                    value={from}
                    onChange={(v) => {
                      start(v)
                      approve(false)
                    }}
                  />
                  <Input
                    type="date"
                    label={m('to')}
                    value={to}
                    onChange={(v) => {
                      end(v)
                      approve(false)
                    }}
                  />
                </div>
                <CheckBox checked={checked} onChange={approve}>
                  {m('checkScope')}
                </CheckBox>
                <div>
                  <Button
                    variant="primary"
                    disabled={
                      busy || !checked || !from || !to || from > to || !allowed.some((x) => x.code === code)
                    }
                    onClick={() => {
                      approve(false)
                      run('request', { code, from, to })
                    }}
                  >
                    {m('request')}
                  </Button>
                </div>
              </>
            )}
          </>
        )}
      </section>
      <section className="panel stack">
        <h2>
          {m('jobs')} · {book.jobs.length}
        </h2>
        <Grid
          ctx={ctx}
          name="exports"
          cols={['kind', 'ref', 'from', 'to', 'status', 'date']}
          rows={book.jobs.map((x) => [
            x.code,
            x.ref,
            x.from,
            x.to,
            x.error ? ctx.t(x.error) : x.imported != null ? m('importedRows') + ' ' + x.imported : x.status,
            ctx.date(x.checked || x.at),
            x,
          ])}
          action={(x) => (
            <div className="row">
              <Button
                disabled={busy || (book.official && x.complete)}
                onClick={() => run('status', { job: x.id })}
              >
                {m('refresh')}
              </Button>
              {book.download?.job === x.id && (
                <a target="_blank" rel="noreferrer noopener" href={book.download.link}>
                  {m('link')}
                </a>
              )}
            </div>
          )}
        />
      </section>
    </>
  )
}
function Workspace({ shop, m, demo, official }) {
  const { t, num, money, date } = useApp()
  const [book, load] = useState(null),
    [tab, choose] = useState('dashboard'),
    [busy, wait] = useState(false),
    [error, set] = useState('')
  const [from, start] = useState(''),
    [to, end] = useState('')
  const pending = useRef(false)
  const invalid = !!(from && to && from > to)
  const data = useMemo(() => (book && !invalid ? calculateFinance(book, from, to) : null), [book, from, to])
  const run = async (op, args = {}) => {
    if (pending.current) return false
    set('')
    wait(true)
    pending.current = true
    try {
      const result = await api('finance', {
        shop: shop.id,
        scope: shop.noon.rev,
        demo,
        official,
        op,
        rev: book?.rev,
        confirm: true,
        ...args,
      })
      if (op !== 'preview') load(result)
      return result
    } catch (e) {
      set(t(e.code || e.message))
      return false
    } finally {
      pending.current = false
      wait(false)
    }
  }
  useEffect(() => {
    run('read')
  }, [])
  const display = (k, v) => {
    if (v == null || v === '') return '—'
    if (changes.has(k)) return money(v / 100, shop.currency)
    if (rates.includes(k)) return num(v) + '%'
    if (numFields.includes(k) || typeof v === 'number') return num(v)
    return String(v)
  }
  const period = (k) => {
    const now = new Date(Date.now() + (shop.noon.country === 'SA' ? 3 : 4) * 3600000)
    const format = (d) => d.toISOString().slice(0, 10)
    const first = (delta, day = 1) =>
      format(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + delta, day)))
    start(
      k === 'allDays'
        ? ''
        : k === 'recent'
          ? format(new Date(+now - 29 * 86400000))
          : first(k === 'month' ? 0 : -1),
    )
    end(k === 'allDays' ? '' : k === 'lastMonth' ? first(0, 0) : format(now))
  }
  const ctx = { shop, book, run, busy, m, t, num, date, data, display, choose, from, to }
  const Body = {
    dashboard: Dashboard,
    recon: Reconcile,
    profits: Profits,
    fees: Fees,
    adTab: Advertising,
    files: Files,
    jobs: Jobs,
  }[tab]
  const dated = !['jobs', 'files'].includes(tab)
  const empty = book && !book.batches.some((x) => !x.voided)
  return (
    <>
      <div className="row wrap n-links">
        {tabs
          .filter((k) => (!demo || k !== 'jobs') && (!official || k !== 'files'))
          .map((k) => (
            <Button
              key={k}
              disabled={busy}
              data-fin-tab={k}
              aria-pressed={tab === k}
              onClick={() => {
                set('')
                choose(k)
              }}
            >
              {m(k)}
            </Button>
          ))}
        <Button icon={RefreshCw} busy={busy} onClick={() => run('read')}>
          {m('refresh')}
        </Button>
      </div>
      {error && <Notice error>{error}</Notice>}
      {official && (
        <p className="m-callout">
          {shop.noonFixture ? 'TEST · ' : ''}
          {m('oauthHint')} {!book?.catalogEnabled && m('oauthOffline')}
        </p>
      )}
      {demo && (
        <div className="m-test">
          <ShieldCheck size={16} />
          {m('demoHint')}
        </div>
      )}
      {book &&
        (!dated ? (
          <Body ctx={ctx} />
        ) : empty ? (
          <section className="panel">
            <Empty icon={WalletCards} title={m('start')} text={m(official ? 'oauthHint' : 'startHint')}>
              {official ? (
                <Button variant="primary" onClick={() => choose('jobs')}>
                  {m('jobs')}
                </Button>
              ) : demo ? (
                <Button variant="primary" busy={busy} onClick={() => run('seed')}>
                  {m('seed')}
                </Button>
              ) : (
                <Button variant="primary" icon={FileText} onClick={() => choose('files')}>
                  {m('newImport')}
                </Button>
              )}
            </Empty>
          </section>
        ) : (
          <>
            <div className="row wrap spread m-period">
              <div className="row wrap">
                <Input type="date" label={m('from')} value={from} onChange={start} />
                <Input type="date" label={m('to')} value={to} onChange={end} />
              </div>
              <div className="row wrap">
                {['allDays', 'month', 'lastMonth', 'recent'].map((k) => (
                  <Button key={k} onClick={() => period(k)}>
                    {m(k)}
                  </Button>
                ))}
              </div>
            </div>
            {invalid ? (
              <Notice error>{t('mFields')}</Notice>
            ) : (
              <>
                <div className="row wrap spread m-caption">
                  <span>{m('explainer')}</span>
                  <bdi>{shop.currency}</bdi>
                </div>
                {data.overview.profit == null && (
                  <div className="row wrap spread m-test">
                    {m('provisional')}
                    <Button onClick={() => choose('recon')}>
                      {m('audits')} · {data.problems.length}
                    </Button>
                  </div>
                )}
                <Body ctx={ctx} />
              </>
            )}
          </>
        ))}
      {tab !== 'jobs' && <small>{m('storeOnly')}</small>}
    </>
  )
}
export default function Finance() {
  const { state, t, go } = useApp()
  const [id, pick] = useState(''),
    [choice, change] = useState('')
  const m = (k) => (codes.includes(k) ? k : t('m_' + k))
  const shops = state.shops.filter((x) => x.platform === 'Noon' && x.noon)
  const shop = shops.find((x) => x.id === id) || shops.find((x) => x.noonLinked) || shops[0]
  const mode = choice || (shop?.noonLinked ? 'official' : 'live')
  return (
    <Page
      title={m('title')}
      subtitle={m('sub')}
      actions={<Button onClick={() => go('noon')}>{t('noon')}</Button>}
    >
      <div className="stack noon finance">
        {!shop ? (
          <Empty title={t('nSetup')} text={m('noShop')}>
            <Button onClick={() => go('noon')}>{t('noon')}</Button>
          </Empty>
        ) : (
          <>
            <div className="n-banner">
              <Select
                label={t('nShop')}
                value={shop.id}
                items={shops.map((x) => [x.id, x.name + ' · ' + x.code])}
                onChange={(v) => {
                  pick(v)
                  change('')
                }}
              />
              <Select
                label={m('book')}
                value={mode}
                items={values(['live', 'demo', 'official'], m)}
                onChange={change}
              />
              <div>
                <strong dir="ltr">
                  {shop.noon.country} · {shop.currency} / {shop.noon.fulfillment}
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
            <Workspace
              key={[shop.id, shop.noon.rev, mode].join(':')}
              shop={shop}
              m={m}
              demo={mode === 'demo'}
              official={mode === 'official'}
            />
          </>
        )}
      </div>
    </Page>
  )
}

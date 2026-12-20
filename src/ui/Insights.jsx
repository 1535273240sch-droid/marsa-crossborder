import PublicMarket from './PublicMarket.jsx'
import Selection, { SelectionDigest, SelectionOverview } from './Selection.jsx'
import DiscussionPanel, { DiscussionEvidence, DiscussionDigest } from './DiscussionPanel.jsx'
import { MessagesSquare } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  CalendarClock,
  ChartNoAxesColumn,
  ChevronRight,
  Clock3,
  Database,
  Download,
  ExternalLink,
  FileUp,
  Globe2,
  Inbox,
  Layers,
  ListOrdered,
  PackageCheck,
  PackageSearch,
  Radar,
  RefreshCw,
  Save,
  Search,
  Send,
  SlidersHorizontal,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react'
import {
  useApp,
  Button,
  CheckBox,
  Empty,
  Field,
  IconBtn,
  Input,
  Modal,
  Notice,
  Select,
  Tag,
  External,
} from './base.jsx'
import { api, isExtension } from '../client.mjs'
import { insightLocale } from '../insight-i18n.mjs'
import { insightCategories } from '../insight-rank.mjs'
import { outputCsv } from '../finance-files.mjs'
import { sheets, plainTable } from '../noon-files.mjs'

const defaults = {
  category: 'all',
  perCategory: 5,
  days: 30,
  minScore: 0,
  maxCost: null,
  minMargin: null,
  query: '',
  white: false,
}
const tabs = {
  selection: Radar,
  rank: ListOrdered,
  topics: Search,
  social: MessagesSquare,
  sources: Database,
  inbox: Inbox,
}
const templates = {
  noon_ads: [
    'Campaign Name',
    'SKU',
    'Query',
    'Views',
    'Clicks',
    'Orders',
    'Revenue',
    'Spend',
    'ROAS',
    'CTR',
    'CPC',
  ],
  noon_search: [
    'Search Query',
    'Search Query Volume',
    'Previous Volume',
    'Search Frequency Rank',
    'Spiking',
    'Category',
    'SKU',
    'Product Name',
  ],
  google_trends: ['Query', 'Index', 'Previous Index'],
  custom: [
    'Keyword',
    'Search Volume',
    'Previous Volume',
    'Rank',
    'Spiking',
    'Category',
    'SKU',
    'Product Name',
  ],
}
const percent = (c, n) => (n == null ? '—' : c.num(n, 2) + '%')
function Period({ row }) {
  return (
    <bdi dir="ltr">
      {row.from}
      {row.to && row.to !== row.from && ' – ' + row.to}
    </bdi>
  )
}
function SourceLink({ c, url }) {
  return /^https:\/\//i.test(url) ? (
    <a className="link" target="_blank" rel="noopener noreferrer" href={url}>
      {c.i('sourceDetail')} <ExternalLink size={14} />
    </a>
  ) : null
}
function exportRows(c, rows) {
  const fields = [
    'category',
    'label',
    'term',
    'score',
    'confidence',
    'status',
    'unit',
    'volume',
    'range',
    'rank',
    'growth',
    'views',
    'clicks',
    'orders',
    'spend',
    'revenue',
    'matchBy',
  ]
  const productFields = ['name', 'source', 'sourceTime', 'buyCNY', 'sell', 'profit', 'margin']
  outputCsv((c.demo ? 'TEST-' : '') + 'MARSA-' + c.country + '-' + c.tab, [
    [
      'country',
      'currency',
      'categoryPosition',
      ...fields,
      'terms',
      'sources',
      'reasons',
      ...productFields,
      'signalPeriods',
    ],
    ...rows.map(({ topic: x, place }) => [
      c.country,
      c.currency,
      place,
      ...fields.map((k) => x[k]),
      x.terms?.join(' | '),
      x.sources?.join(' | '),
      x.reasons?.map(c.reason).join(' | '),
      ...productFields.map((k) => x.product?.[k]),
      x.signals?.map((s) => [s.source, s.from, s.to].join(' ')).join(' | '),
    ]),
  ])
}
function metric(c, x) {
  const { i, num } = c
  if ((x.source === 'google_ads' || x.sources?.[0] === 'google_ads') && x.volume != null)
    return i('monthly') + ' ' + num(x.volume)
  if (x.unit === 'suggestion') return i('suggestion')
  if (x.unit === 'range' && x.range) return i('range') + ' ' + x.range
  if (x.unit === 'rank' && x.rank != null) return i('position') + ' ' + num(x.rank)
  if (x.volume != null) return i(x.unit || 'count') + ' ' + num(x.volume)
  if (x.rank != null) return i('position') + ' ' + num(x.rank)
  for (const key of ['orders', 'clicks', 'views']) if (x[key] != null) return i(key) + ' ' + num(x[key])
  if (x.rising) return i('rising')
  return '—'
}
function Keyword({ x, c }) {
  const [first, second] = c.lang === 'ar' ? [x.term, x.label] : [x.label || x.term, x.term]
  return (
    <div className="mi-key">
      <strong>
        <bdi>{first}</bdi>
      </strong>
      {second && second !== first && (
        <small>
          <bdi>{second}</bdi>
        </small>
      )}
    </div>
  )
}
function Score({ x, c }) {
  return (
    <div className="mi-score">
      <b>{c.num(x.score)}</b>
      <span className="mi-bar">
        <span style={{ width: x.score + '%' }} />
      </span>
      <small>
        {c.i('confidence')} · {c.i(x.confidence)}
      </small>
    </div>
  )
}
function TopicRows({ c, items, ranked = false }) {
  const { i, num, money, currency } = c
  return items.map((x, n) => {
    const p = x.product,
      weak = x.status === 'watch'
    return (
      <button
        type="button"
        key={x.id}
        className="mi-entry"
        data-insight="open"
        data-insight-topic={x.id}
        data-insight-status={x.status}
        aria-label={i('open') + ' · ' + x.term}
        onClick={() => c.open(x)}
      >
        <span className="mi-position">{ranked ? num(n + 1) : <Search size={14} />}</span>
        <Keyword c={c} x={x} />
        <Score c={c} x={x} />
        <div className="mi-metric">
          <bdi>{metric(c, x)}</bdi>
          {x.growth != null && (
            <small className={x.growth > 0 ? 'positive' : x.growth < 0 ? 'negative' : ''}>
              {i('growth')}{' '}
              <bdi dir="ltr">
                {x.growth > 0 ? '+' : ''}
                {percent(c, x.growth)}
              </bdi>
            </small>
          )}
          {x.growth == null && x.clicks != null && x.orders != null && (
            <small>
              {i('clicks')} {num(x.clicks)}
            </small>
          )}
        </div>
        <div className="mi-origin">
          <bdi>
            {x.sources?.map((k) => i(k)).join(' · ')}
            {x.discussion ? ' · ' + i('socialCount') + ' ' + num(x.discussion.mentions) : ''}
          </bdi>
          <small>{ranked ? x.reasons?.slice(0, 2).map(c.reason).join(' · ') : i(x.category)}</small>
        </div>
        <div className="mi-match">
          {!weak && p ? (
            <>
              <bdi>{p.name}</bdi>
              <small className={p.profit == null ? '' : p.profit > 0 ? 'positive' : 'negative'}>
                {p.profit == null ? (
                  i('noProfit')
                ) : (
                  <bdi>
                    {money(p.profit, currency)}
                    {p.margin != null ? ' · ' + percent(c, p.margin) : ''}
                  </bdi>
                )}
              </small>
            </>
          ) : (
            <>
              <Tag>{i(weak ? 'watch' : 'opportunity')}</Tag>
              {weak && <small>{x.reasons?.map(c.reason)[0]}</small>}
            </>
          )}
        </div>
        <ChevronRight className="mirror mi-arrow" size={17} />
      </button>
    )
  })
}
function ColumnHeads({ c }) {
  return (
    <div className="mi-cols" aria-hidden="true">
      <span>#</span>
      {['term', 'score', 'metric', 'source', 'opportunityHead'].map((k) => (
        <span key={k}>{c.i(k)}</span>
      ))}
    </div>
  )
}
function Groups({ c, groups }) {
  return groups.map((g) => (
    <section key={g.category} className="panel mi-table" data-insight-group={g.category}>
      <h2>
        <Layers size={17} />
        {c.i(g.category)} <small>{c.num(g.items.length)}</small>
      </h2>
      <ColumnHeads c={c} />
      <TopicRows c={c} items={g.items} ranked />
    </section>
  ))
}
function Product({ c, topic: x }) {
  const { i, t, state, go, money, currency, country, demo } = c
  const p = x.product
  const [record, setRecord] = useState()
  useEffect(() => {
    if (!p) return
    let active = true
    api('detail', { kind: 'product', id: p.id }).then(
      (value) => {
        if (active) setRecord(value)
      },
      () => {
        if (active) setRecord(null)
      },
    )
    return () => {
      active = false
    }
  }, [p?.id, p?.sourceTime])
  if (!p)
    return x.status === 'watch' ? null : (
      <Notice>
        {i('opportunity')} · {c.reason('sourcing')}
      </Notice>
    )
  const item = (record ? [record] : []).find(
    (v) =>
      v.id === p.id &&
      !!v.sample === demo &&
      v.sourceTime === p.sourceTime &&
      !v.takenDown &&
      (!v.expiresAt || Date.parse(v.expiresAt) > Date.now()) &&
      (!v.market?.country || v.market.country === country),
  )
  const handoff = () => {
    const key = 'MARSA-advisor-' + state.user.id
    const id = sessionStorage.getItem(key)
    const shop = state.shops.find((s) => s.id === id)
    if (shop?.noon?.country !== country) sessionStorage.setItem(key, country)
    go('advisor', item)
  }
  return (
    <div className="mi-product stack compact">
      <div className="row wrap spread">
        <h3>
          <bdi>{p.name}</bdi>
        </h3>
        {x.matchBy && <small>{c.reason(x.matchBy)}</small>}
      </div>
      <small>
        <bdi>{p.source}</bdi> · {c.date(p.sourceTime)}
      </small>
      <div className="mi-values">
        {[
          [t('a_buyCNY'), money(p.buyCNY, 'CNY')],
          [t('a_sell'), money(p.sell, currency)],
          [i('profit'), money(p.profit, currency)],
          [t('a_estimate'), percent(c, p.margin)],
        ].map(([label, value]) => (
          <div key={label}>
            <small>{label}</small>
            <bdi>{value}</bdi>
          </div>
        ))}
      </div>
      <small>{p.profit == null ? i('noProfit') : i('profitNote')}</small>
      {item ? (
        <div className="row wrap spread">
          <External href={item.url} />
          <Button variant="primary" icon={ArrowUpRight} data-insight="advisor" onClick={handoff}>
            {i('advisor')}
          </Button>
        </div>
      ) : (
        <small>{record === undefined ? t('a_busy') : i('expired')}</small>
      )}
    </div>
  )
}
function Detail({ c, topic: x }) {
  const { i, num, currency, money } = c
  const signals = x.signals || []
  return (
    <Modal wide title={i('detail') + ' · ' + i(x.category)} close={() => c.open(null)}>
      <div data-insight="detail" className="stack">
        <div className="row spread wrap">
          <Keyword c={c} x={x} />
          <Score c={c} x={x} />
        </div>
        {x.terms?.length > 1 && (
          <p>
            {i('terms')} ·{' '}
            {x.terms.map((s) => (
              <bdi className="mi-term" key={s}>
                {s}
              </bdi>
            ))}
          </p>
        )}
        <div className="row wrap">
          <Tag tone={x.status === 'matched' ? 'ok' : ''}>{i(x.status)}</Tag>
          {x.reasons?.map((key) => (
            <span key={key}>{c.reason(key)}</span>
          ))}
        </div>
        {x.discussion && <DiscussionEvidence c={c} item={x.discussion} bonus={x.discussionBonus} />}
        <Product c={c} topic={x} />
        <div className="row wrap spread">
          <h3>
            {i('record')} · {num(x.signalCount ?? signals.length)}
          </h3>
          {x.signalCount > signals.length && (
            <small>{i('shown', { n: num(signals.length), m: num(x.signalCount) })}</small>
          )}
        </div>
        {!signals.length && <small>{x.sources?.map((k) => i(k)).join(' · ')}</small>}
        {signals.map((s, n) => {
          const batch = c.data.batches.find((b) => b.id === s.batchId)
          const details = [
            ['previous', s.previous],
            ['position', s.rank],
            ['growth', s.growthPct],
            ['views', s.views],
            ['clicks', s.clicks],
            ['orders', s.orders],
            ['spend', s.spend],
            ['revenue', s.revenue],
          ]
          return (
            <div className="mi-proof stack compact" key={n}>
              <div className="row wrap spread">
                <strong>
                  <bdi>{s.term}</bdi>
                </strong>
                <small>
                  <bdi>{i(s.source)}</bdi> · <Period row={s} />
                </small>
              </div>
              <div className="row wrap">
                {s.rank == null && s.volume == null && !s.range ? null : <b>{metric(c, s)}</b>}
                {details
                  .filter(([k, v]) => v != null && (k !== 'position' || s.volume != null || s.range))
                  .map(([k, v]) => (
                    <span key={k}>
                      {i(k)}{' '}
                      <bdi>
                        {k === 'growth'
                          ? percent(c, v)
                          : ['spend', 'revenue'].includes(k)
                            ? money(v, currency)
                            : num(v)}
                      </bdi>
                    </span>
                  ))}
                {s.rising && <Tag>{i('rising')}</Tag>}
              </div>
              {(s.sku || s.product) && (
                <small>
                  <bdi>{s.sku}</bdi> <bdi>{s.product}</bdi>
                </small>
              )}
              <div className="row wrap spread">
                <small>{s.observedAt ? c.date(s.observedAt) : batch?.at ? c.date(batch.at) : ''}</small>
                <SourceLink
                  c={c}
                  url={
                    batch?.sourceUrl ||
                    (s.source === 'google_rss' ? 'https://trends.google.com/trending' : '')
                  }
                />
              </div>
            </div>
          )
        })}
        <small>{i('basis')}</small>
        {x.sources?.includes('google_rss') && <small>{i('trendsNote')}</small>}
      </div>
    </Modal>
  )
}
function ImportReport({ c }) {
  const { i, t, num, country, currency, run } = c
  const [source, setSource] = useState('noon_ads'),
    [from, setFrom] = useState(''),
    [to, setTo] = useState('')
  const [tables, setTables] = useState([]),
    [sheet, setSheet] = useState('0'),
    [confirmed, confirm] = useState(false)
  const [error, fail] = useState(''),
    [reading, wait] = useState(false)
  const input = useRef()
  const doc = tables[Number(sheet)]
  const read = async (e) => {
    const file = e.target.files[0]
    fail('')
    setTables([])
    confirm(false)
    setSheet('0')
    if (!file) return
    wait(true)
    try {
      if (!file.size || file.size > 8 * 1024 * 1024) throw Error('fileSize')
      const ext = file.name.split('.').at(-1).toLowerCase()
      if (!['csv', 'tsv', 'xlsx'].includes(ext)) throw Error()
      const docs =
        ext === 'xlsx'
          ? sheets(new Uint8Array(await file.arrayBuffer()), true)
          : [plainTable(await file.text(), ext === 'tsv' ? '\t' : ',', true)]
      const list = docs.filter((d) => d.rows.some((r) => r.values.some(Boolean)))
      if (!list.length) throw Error()
      setTables(list)
    } catch (err) {
      fail(err.message === 'fileSize' ? 'fileSize' : 'badFile')
    } finally {
      wait(false)
    }
  }
  const submit = async (e) => {
    e.preventDefault()
    if (!doc || !confirmed) return
    if (doc.rows.length > 5001) return fail('fileSize')
    const r = await run('import', {
      source,
      from,
      to,
      matrix: doc.rows.map((r) => r.values),
      confirm: true,
    })
    if (r) {
      setTables([])
      confirm(false)
      input.current.value = ''
    }
  }
  return (
    <form
      className="panel stack compact"
      onSubmit={submit}
      data-insight="import-form"
      onChange={(e) => {
        if (e.target.name !== 'confirm') confirm(false)
      }}
    >
      <div className="row wrap spread">
        <h2>
          <FileUp />
          {i('ingest')} · {i(country)} <small>{currency}</small>
        </h2>
        <Button
          data-insight="template"
          icon={Download}
          className="sm"
          onClick={() => outputCsv('MARSA-' + country + '-' + source, [templates[source]])}
        >
          {i('template')}
        </Button>
      </div>
      <div className="mi-formgrid">
        <Select
          data-insight="source"
          label={t('source')}
          items={Object.keys(templates).map((k) => [k, i(k)])}
          value={source}
          onChange={setSource}
        />
        <Input
          data-insight="from"
          type="date"
          required
          label={i('from')}
          value={from}
          max={to || undefined}
          onChange={setFrom}
        />
        <Input
          data-insight="to"
          type="date"
          required
          label={i('to')}
          value={to}
          min={from || undefined}
          onChange={setTo}
        />
      </div>
      <small>
        {i('hint_' + source)} {i('fileHint')}
      </small>
      <div className="mi-formgrid">
        <Field label={i('file')}>
          <input
            ref={input}
            data-insight="file"
            type="file"
            required
            accept=".csv,.tsv,.xlsx"
            onChange={read}
            disabled={reading}
          />
        </Field>
        {doc?.sheet && (
          <Select
            data-insight="sheet"
            label={i('sheet')}
            items={tables.map((d, j) => [String(j), d.sheet])}
            value={sheet}
            onChange={(v) => {
              setSheet(v)
              fail('')
            }}
          />
        )}
        {doc && <small>{i('fileRows', { n: num(doc.rows.length) })}</small>}
      </div>
      {error && <Notice error>{i(error)}</Notice>}
      <p>{i('importPrivacy')}</p>
      <div className="row wrap spread">
        <CheckBox checked={confirmed} data-insight="confirm" name="confirm" onChange={confirm}>
          {i('confirm')}
        </CheckBox>
        <Button
          data-insight="import"
          type="submit"
          icon={FileUp}
          variant="primary"
          disabled={c.viewer || reading || !doc || !confirmed || !from || !to}
        >
          {i('import')}
        </Button>
      </div>
    </form>
  )
}
function GoogleAccess({ c }) {
  const {
    i,
    run,
    data: { sources },
  } = c
  const [manual, setManual] = useState('')
  const [error, setError] = useState(false)
  const authorize = async () => {
    setError(false)
    setManual('')
    const response = await run('authorize', { confirm: true })
    if (!response) return
    let url
    try {
      url = new URL(response.authorizationUrl)
    } catch {
      return setError(true)
    }
    if (
      url?.origin !== 'https://accounts.google.com' ||
      url.pathname !== '/o/oauth2/v2/auth' ||
      url.username ||
      url.password ||
      url.hash
    )
      return setError(true)
    setManual(url.href)
    if (isExtension) await chrome.tabs.create({ url: url.href }).catch(() => {})
    else window.open(url.href, '_blank', 'noopener,noreferrer')
  }
  const disconnect = async () => {
    if (!window.confirm(i('disconnectNote'))) return
    setManual('')
    setError(false)
    await run('disconnect', { confirm: true })
  }
  return (
    <div className="stack compact">
      <small>{i('oauthHint')}</small>
      <div className="row wrap">
        {sources.suggest ? (
          <>
            <Tag tone="ok">{i('connected')}</Tag>
            <Button className="sm" data-insight="disconnect" disabled={c.viewer} onClick={disconnect}>
              {i('disconnect')}
            </Button>
          </>
        ) : (
          <Button
            className="sm"
            data-insight="authorize"
            disabled={c.viewer}
            icon={ExternalLink}
            onClick={authorize}
          >
            {i('authorize')}
          </Button>
        )}
        <Button className="sm" data-insight="auth-refresh" icon={RefreshCw} onClick={() => run('read')}>
          {i('authRefresh')}
        </Button>
      </div>
      {manual && !sources.suggest && (
        <a className="link" target="_blank" rel="noopener noreferrer" href={manual}>
          {i('authOpen')} <ExternalLink size={14} />
        </a>
      )}
      {error && <Notice error>{i('authError')}</Notice>}
    </div>
  )
}
function NoonReports({ c }) {
  const {
    i,
    country,
    run,
    viewer,
    data: { sources },
  } = c
  const yesterday = new Date(Date.now() + ((country === 'SA' ? 3 : 4) - 24) * 3600000)
    .toISOString()
    .slice(0, 10)
  const [from, start] = useState(yesterday),
    [to, end] = useState(yesterday)
  const [pending, pendingAt] = useState('')
  const request = async ({ shop, name, code, source }) => {
    if (
      !window.confirm(
        [i('noonConfirm'), i(country) + ' · ' + name, i(source) + ' · ' + code, from + ' – ' + to].join(
          '\n',
        ),
      )
    )
      return
    const r = await run('noon', { shop, code, from, to, confirm: true })
    pendingAt(r?.exportPending ? [shop, code, from, to].join('|') : '')
  }
  return (
    <section className="panel stack compact">
      <h2>
        <Database />
        {i('noonSync')} · {i(country)}
      </h2>
      {!sources.noon?.length ? (
        <p>{i('noonOnly')}</p>
      ) : (
        <>
          <small>{i('noonMerge')}</small>
          <div className="grid two">
            <Input
              label={i('from')}
              type="date"
              data-insight="noon-from"
              value={from}
              onChange={start}
              max={to || undefined}
            />
            <Input
              label={i('to')}
              type="date"
              data-insight="noon-to"
              value={to}
              onChange={end}
              min={from || undefined}
            />
          </div>
          {sources.noon.map((x) => (
            <div className="mi-batch row wrap spread" key={x.shop + '|' + x.code}>
              <div className="stack tight">
                <strong>
                  <bdi>{x.name}</bdi> · {i(x.source)}
                </strong>
                <small>
                  <bdi>{x.code}</bdi>
                </small>
                {pending === [x.shop, x.code, from, to].join('|') && <small>{i('noonPending')}</small>}
              </div>
              <Button
                className="sm"
                data-insight="noon-pull"
                icon={RefreshCw}
                onClick={() => request(x)}
                disabled={viewer || !from || !to || from > to}
              >
                {i('noonAction')}
              </Button>
            </div>
          ))}
        </>
      )}
    </section>
  )
}
function Sources({ c }) {
  const {
    data: { sources, batches },
    demo,
    i,
    run,
    num,
    date,
  } = c
  const [seed, set] = useState('')
  return (
    <>
      {!demo && (
        <>
          {(sources.publicSources || Object.keys(c.data.openData || {}).length > 0) && (
            <PublicMarket c={c} />
          )}
          <div className="mi-sourcegrid">
            <div className="panel stack compact">
              <div className="row wrap spread">
                <h2>
                  <Globe2 />
                  Google Trends
                </h2>
                <SourceLink c={c} url="https://trends.google.com/trending" />
              </div>
              <p>{i('trendsNote')}</p>
              {!sources.google && <small>{i('unavailable')}</small>}
              {sources.feed && (
                <div>
                  <Button
                    data-insight="feed"
                    disabled={c.viewer}
                    icon={RefreshCw}
                    onClick={() => run('feed')}
                  >
                    {i('refreshFeed')}
                  </Button>
                </div>
              )}
            </div>
            <form
              className="panel stack compact"
              onSubmit={(e) => {
                e.preventDefault()
                if (seed.trim() && sources.suggest) run('suggest', { seed: seed.trim() })
              }}
            >
              <h2>
                <Search />
                {i('google_ads')}
              </h2>
              <p>{i('suggestHint')}</p>
              {sources.oauth && <GoogleAccess c={c} />}
              {sources.suggest ? (
                <div className="mi-inputrow">
                  <input
                    type="text"
                    dir="auto"
                    data-insight="keyword"
                    maxLength={60}
                    aria-label={i('seedTerm')}
                    placeholder={i('seedTerm')}
                    value={seed}
                    onChange={(e) => set(e.target.value)}
                  />
                  <Button data-insight="suggest" type="submit" disabled={c.viewer || !seed.trim()}>
                    {i('suggestAction')}
                  </Button>
                </div>
              ) : (
                !sources.oauth && <small>{i('noPlanner')}</small>
              )}
            </form>
          </div>
          <NoonReports c={c} />
          <ImportReport c={c} />
        </>
      )}
      <div className="panel stack compact">
        <h2>
          <Database />
          {i('batches')} <small>{num(batches.length)}</small>
        </h2>
        {!batches.length && <p>{i('noUpdate')}</p>}
        {batches.map((b) => (
          <div key={b.id} data-insight-batch={b.id} className="mi-batch row spread wrap">
            <div className="stack tight">
              <strong>
                <bdi>{i(b.source)}</bdi> · {num(b.count)}
              </strong>
              {b.label && (
                <small>
                  <bdi>{b.label}</bdi>
                </small>
              )}
              <small>
                {i('dates')} · <Period row={b} />
              </small>
            </div>
            <div className="stack tight">
              <small>
                {i('updated')} · {date(b.at)}
              </small>
              <SourceLink c={c} url={b.sourceUrl} />
            </div>
            <div className="row wrap">
              {b.active === false ? (
                <Tag>{i('inactive')}</Tag>
              ) : (
                <Button
                  className="sm"
                  data-insight="remove"
                  disabled={c.viewer}
                  icon={Undo2}
                  onClick={() => {
                    if (window.confirm(i('removeNote'))) run('remove', { id: b.id, confirm: true })
                  }}
                >
                  {i('remove')}
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>
    </>
  )
}
function FilterSummary({ c, filters: f }) {
  const { num, i } = c
  return (
    <small>
      {[
        f.categories
          ? f.categories.map((k) => i(k)).join(' / ')
          : i(f.category === 'all' ? 'allCategories' : f.category),
        i('days', { n: num(f.days) }),
        i('top', { n: num(f.perCategory) }),
        f.query,
        f.minScore > 0 && i('minScore') + ' ' + num(f.minScore),
        f.minMargin != null && i('minMargin') + ' ' + percent(c, f.minMargin),
        f.maxCost != null && i('maxCost') + ' ' + c.money(f.maxCost, 'CNY'),
        f.white && i('a_white'),
      ]
        .filter(Boolean)
        .join(' · ')}
    </small>
  )
}
function Filters({ c }) {
  const { i, t, filters, apply } = c
  const [expanded, show] = useState(false)
  const [draft, edit] = useState(filters)
  const change = (key, v) => edit({ ...draft, [key]: v })
  const submit = async (e) => {
    e.preventDefault()
    const update = { ...draft }
    for (const k of ['days', 'perCategory', 'minScore', 'minMargin', 'maxCost'])
      update[k] = update[k] === '' ? defaults[k] : update[k] == null ? null : Number(update[k])
    if (await apply(update)) show(false)
  }
  return (
    <form className={'stack compact mi-filters' + (expanded ? ' expanded' : '')} onSubmit={submit}>
      <div className="row wrap">
        <Select
          data-insight="category"
          aria-label={t('category')}
          items={[['all', i('allCategories')], ...insightCategories.map((k) => [k, i(k)])]}
          value={filters.category}
          onChange={(category) => apply({ ...filters, category })}
        />
        <Button
          icon={SlidersHorizontal}
          data-insight="filters"
          aria-expanded={expanded}
          onClick={() => {
            edit(filters)
            show(!expanded)
          }}
        >
          {i('filter')}
        </Button>
        <Button
          icon={Download}
          data-insight="export"
          disabled={!c.rows.length}
          onClick={() => exportRows(c, c.rows)}
        >
          {t('export')}
        </Button>
      </div>
      {expanded && (
        <>
          <div className="mi-formgrid">
            <Input
              label={i('query')}
              dir="auto"
              value={draft.query}
              maxLength={70}
              onChange={(v) => change('query', v)}
              data-insight="query"
            />
            {[
              ['days', 1, 365],
              ['perCategory', 1, 20],
              ['minScore', 0, 100],
              ['minMargin', 0, 100, '%'],
              ['maxCost', 0, 100000000, 'CNY'],
            ].map(([k, min, max, unit]) => (
              <Input
                key={k}
                data-insight={k}
                type="number"
                min={min}
                max={max}
                step={unit ? 'any' : 1}
                unit={unit}
                required={min === 1}
                label={i(k === 'days' ? 'daysField' : k)}
                value={draft[k]}
                onChange={(v) => change(k, v)}
              />
            ))}
          </div>
          <small>{i('filterNote')}</small>
          <div className="row wrap spread">
            <CheckBox data-insight="white" checked={draft.white} onChange={(v) => change('white', v)}>
              {t('a_white')}
            </CheckBox>
            <div className="row wrap">
              <Button
                data-insight="reset"
                onClick={async () => {
                  if (await apply(defaults)) show(false)
                }}
              >
                {t('reset')}
              </Button>
              <Button type="submit" data-insight="apply" variant="primary">
                {i('apply')}
              </Button>
            </div>
          </div>
        </>
      )}
    </form>
  )
}
function Report({ c, report: r }) {
  if (!r) return null
  return (
    <section className="panel stack compact mi-report" data-insight="report">
      <div className="row wrap spread">
        <h2>
          <ChartNoAxesColumn />
          {c.i('analyze')}
        </h2>
        <small>{c.date(r.at)}</small>
      </div>
      {r.summary && (
        <div>
          <small>{c.i('fallback')}</small>
          <div dir="auto">{r.summary}</div>
        </div>
      )}
      {r.warning && (
        <Notice error>
          {c.t(r.warning)} · {c.t('a_rules')}
        </Notice>
      )}
      {r.answer && (
        <div className="mi-answer">
          <strong>
            <Sparkles size={16} /> <bdi>{r.model || r.engine}</bdi>
          </strong>
          <div dir="auto">{r.answer}</div>
        </div>
      )}
    </section>
  )
}
function Results({ c }) {
  const {
    i,
    t,
    tab,
    filters,
    data: { stats, topics, groups, models, report },
    restricted,
    choose,
    demo,
  } = c
  const [limit, setLimit] = useState(25)
  const isRank = tab === 'rank'
  const watch = topics.filter((x) => x.status === 'watch')
  const watching = c.onlyWatch && watch.length > 0
  const visible = watching ? watch : topics
  const hasData = c.data.batches.some((b) => b.active !== false)
  return (
    <>
      <div className="mi-actions">
        <Filters key={JSON.stringify(filters)} c={c} />
        <div className="row wrap mi-analyze">
          <Select
            aria-label={t('a_model')}
            data-insight="provider"
            value={c.provider}
            onChange={c.select}
            items={[
              ['rules', t('a_rules')],
              ...models.map((m) => [
                m.id,
                t(m.local ? 'a_local' : 'a_cloud') + ' · ' + m.model + ' / ' + m.id,
              ]),
            ]}
          />
          <Button
            data-insight="analyze"
            icon={Sparkles}
            variant="secondary"
            disabled={
              restricted ||
              (!topics.length && !c.data.discussions?.items.length && !c.data.openGroups?.length)
            }
            onClick={() => c.run('analyze')}
          >
            {i('analyze')}
          </Button>
          <Button
            data-insight="push"
            icon={Send}
            variant="primary"
            disabled={
              restricted ||
              (!topics.length && !c.data.discussions?.items.length && !c.data.openGroups?.length)
            }
            onClick={() => c.run('push')}
          >
            {i('push')}
          </Button>
        </div>
      </div>
      {c.model && !c.model.local && (
        <CheckBox data-insight="consent" checked={c.consent} onChange={c.approve}>
          {i('consent')}
        </CheckBox>
      )}
      <div className="row spread wrap">
        <FilterSummary c={c} filters={filters} />
        {c.model ? (
          <small>
            {t('a_quota')} ·{' '}
            <bdi dir="ltr">
              {c.model.calls} / {c.model.maxCalls}
            </bdi>
          </small>
        ) : (
          !models.length && <small>{t('a_noModel')}</small>
        )}
      </div>
      <Report c={c} report={c.currentLanguage ? report : null} />
      {isRank && !groups.length && watch.length > 0 ? (
        <>
          <div className="row wrap spread">
            <div className="stack tight">
              <h3>{i('noRank')}</h3>
              <small>
                {topics.every((x) => x.sources?.length === 1 && x.sources[0] === 'google_rss')
                  ? i('trendsNote')
                  : i('watchNote')}
              </small>
            </div>
            <div className="row wrap">
              <Button className="sm" icon={Search} onClick={() => choose('topics', true)}>
                {i('watchLink')} · {c.num(watch.length)}
              </Button>
              {!demo && (
                <Button
                  className="sm"
                  data-insight="ingest"
                  icon={FileUp}
                  onClick={() => choose('sources')}
                >
                  {i('ingest')}
                </Button>
              )}
            </div>
          </div>
          <div className="panel mi-table" data-insight="watch-preview">
            <h2>
              <Search />
              {i('topics')}
              <small>{i('shown', { n: c.num(Math.min(5, watch.length)), m: c.num(watch.length) })}</small>
            </h2>
            <ColumnHeads c={c} />
            <TopicRows c={c} items={watch.slice(0, 5)} />
          </div>
        </>
      ) : !topics.length ? (
        <div className="panel mi-empty">
          <Empty
            icon={PackageSearch}
            title={i(!hasData ? (demo ? 'emptyDemo' : 'emptyReal') : 'noMatch')}
            text={i(!hasData ? (demo ? 'demoNote' : 'emptyHint') : 'broaden')}
          >
            {hasData && <Button onClick={() => c.apply(defaults)}>{t('reset')}</Button>}
            {!demo && (
              <Button data-insight="ingest" icon={FileUp} onClick={() => choose('sources')}>
                {i('ingest')}
              </Button>
            )}
          </Empty>
        </div>
      ) : isRank ? (
        <>
          <Groups c={c} groups={groups} />
          <small>{i('basis')}</small>
          {watch.length > 0 && (
            <div>
              <Button variant="link" onClick={() => choose('topics', true)}>
                {i('watchLink')}
                <ChevronRight size={16} className="mirror" />
              </Button>
            </div>
          )}
        </>
      ) : (
        <>
          {watch.length > 0 && (
            <CheckBox data-insight="watch" checked={watching} onChange={c.setOnlyWatch}>
              {i('watchLink')} · {c.num(watch.length)}
            </CheckBox>
          )}
          {stats.topics > topics.length && <small>{i('topicCap', { n: c.num(topics.length) })}</small>}
          <div className="panel mi-table">
            <h2>
              <Search />
              {i('topics')}{' '}
              <small>
                {i('shown', { n: c.num(Math.min(limit, visible.length)), m: c.num(visible.length) })}
              </small>
            </h2>
            <ColumnHeads c={c} />
            <TopicRows c={c} items={visible.slice(0, limit)} />
          </div>
          {visible.length > limit && <Button onClick={() => setLimit(limit + 25)}>{i('showMore')}</Button>}
          <small>
            {i('watchNote')} {i('basis')}
          </small>
        </>
      )}
    </>
  )
}
function Notifications({ c }) {
  const [allowed, set] = useState(null),
    [failed, fail] = useState(false)
  useEffect(() => {
    chrome.permissions
      .contains({ permissions: ['notifications'] })
      .then(set)
      .catch(() => fail(true))
  }, [])
  const toggle = async () => {
    try {
      const ok = await chrome.permissions[allowed ? 'remove' : 'request']({
        permissions: ['notifications'],
      })
      fail(!ok)
      if (ok) {
        set(!allowed)
        chrome.runtime.sendMessage('badge').catch(() => {})
      }
    } catch {
      fail(true)
    }
  }
  return (
    <div className="row wrap">
      <Button data-insight="notifications" className="sm" disabled={allowed == null} onClick={toggle}>
        {c.t(allowed ? 'a_disable' : 'a_notify')}
      </Button>
      <small>{c.i(failed ? 'denied' : 'desktop')}</small>
    </div>
  )
}
function Schedule({ c }) {
  const {
    data: { schedule: s, models, sources },
    filters,
    i,
    t,
    run,
    demo,
  } = c
  const [enabled, enable] = useState(!!s),
    [hour, setHour] = useState(String(s?.hour ?? 9))
  const [refresh, update] = useState(s?.refresh ?? true)
  const [publicRefresh, updatePublic] = useState(!!s?.publicRefresh)
  const [expanded, updateExpanded] = useState(!!s?.expanded)
  const [socialRefresh, updateSocial] = useState(!!s?.socialRefresh)
  const [useCurrent, setCurrent] = useState(!s?.filters)
  const model = models.find((m) => m.id === 'local' && m.local)
  const [provider, set] = useState(model ? s?.provider || 'local' : 'rules')
  const baseFilters = useCurrent ? filters : s?.filters
  const [chosen, setChosen] = useState(null)
  const interest =
    chosen ??
    baseFilters?.categories ??
    (baseFilters?.category && baseFilters.category !== 'all' ? [baseFilters.category] : [])
  const selected = { ...baseFilters, category: 'all', categories: interest.length ? interest : undefined }
  const toggle = (key) =>
    setChosen(insightCategories.filter((k) => (k === key ? !interest.includes(k) : interest.includes(k))))
  const canRefresh = !demo && !!(sources.google || sources.feed || sources.noonDaily)
  return (
    <form
      className="panel stack compact"
      onSubmit={(e) => {
        e.preventDefault()
        run('schedule', {
          enabled,
          hour: Number(hour),
          refresh: canRefresh && refresh,
          publicRefresh: !!(!demo && sources.publicSources && publicRefresh),
          expanded: !!(!demo && sources.publicSources && publicRefresh && expanded),
          socialRefresh: !!(!demo && sources.social && socialRefresh),
          provider,
          filters: selected,
          confirm: true,
          consent: false,
        })
      }}
    >
      <div className="row wrap spread">
        <h2>
          <CalendarClock />
          {i('schedule')} <Tag tone={s ? 'ok' : ''}>{t(s ? 'a_active' : 'a_paused')}</Tag>
        </h2>
        {s?.last && (
          <small>
            {i('lastRun')} · {s.last} ·{' '}
            {['sent', 'same'].includes(s.status) ? t('a_' + s.status) : i(s.status)}
          </small>
        )}
      </div>
      {s?.warning && <Notice error>{t(s.warning)}</Notice>}
      <p>{i('scheduleHint')}</p>
      <div className="row wrap mi-schedule">
        <CheckBox data-insight="enabled" checked={enabled} onChange={enable}>
          {t('a_enable')}
        </CheckBox>
        <Input
          label={t('a_hour') + ' · ' + i(c.country)}
          data-insight="hour"
          type="number"
          min={0}
          max={23}
          required
          disabled={!enabled}
          value={hour}
          onChange={setHour}
        />
        <Select
          label={t('a_model')}
          data-insight="daily-model"
          disabled={!enabled}
          items={[
            ['rules', t('a_rules')],
            ...(model ? [['local', t('a_local') + ' · ' + model.model]] : []),
          ]}
          value={provider}
          onChange={set}
        />
      </div>
      {canRefresh && (
        <CheckBox data-insight="refresh" checked={refresh} disabled={!enabled} onChange={update}>
          {sources.noonDaily ? (
            <span>
              {i('linkedSources')} ·{' '}
              {[sources.google && 'Google Trends', sources.feed && i('feed'), 'NOON']
                .filter(Boolean)
                .join(' / ')}
              <br />
              <small>{i('noonDaily')}</small>
            </span>
          ) : (
            i('refresh')
          )}
        </CheckBox>
      )}
      {!demo && sources.publicSources && (
        <CheckBox
          data-insight="public-refresh"
          checked={publicRefresh}
          disabled={!enabled}
          onChange={updatePublic}
        >
          {i('publicRefresh')}
        </CheckBox>
      )}
      {!demo && sources.publicSources && publicRefresh && (
        <CheckBox data-insight="expanded" checked={expanded} disabled={!enabled} onChange={updateExpanded}>
          {c.lang === 'ar'
            ? 'تضمين الوسوم العربية وكتالوج العناية في السعودية أو مستلزمات الأطفال في الإمارات'
            : '同时更新阿语地区标签和本地补充目录（沙特美妆日用、阿联酋母婴）'}
        </CheckBox>
      )}
      {!demo && sources.social && (
        <CheckBox
          data-insight="social-refresh"
          checked={socialRefresh}
          disabled={!enabled}
          onChange={updateSocial}
        >
          {i('socialRefresh')}
        </CheckBox>
      )}
      {s?.filters && (
        <CheckBox
          data-insight="use-filters"
          checked={useCurrent}
          disabled={!enabled}
          onChange={(v) => {
            setCurrent(v)
            setChosen(null)
          }}
        >
          {i('useFilters')}
        </CheckBox>
      )}
      <section className="sl-subscribe">
        <h3>{c.lang === 'ar' ? 'فئات التقرير اليومي' : '日报关注品类'}</h3>
        <div className="row wrap" role="group" aria-label={c.lang === 'ar' ? 'الفئات' : '订阅品类'}>
          <button
            type="button"
            data-subscribe="all"
            aria-pressed={!interest.length}
            disabled={!enabled}
            onClick={() => setChosen([])}
          >
            {i('allCategories')}
          </button>
          {insightCategories.map((k) => (
            <button
              type="button"
              key={k}
              data-subscribe={k}
              aria-pressed={interest.includes(k)}
              disabled={!enabled}
              onClick={() => toggle(k)}
            >
              {i(k)}
            </button>
          ))}
        </div>
        <small>
          {c.lang === 'ar'
            ? 'اختر فئة أو أكثر. حذف آخر اختيار يعيد كل الفئات. لا يؤثر ذلك في شاشة اليوم.'
            : '可多选，取消最后一项恢复全部品类。只影响定时日报。'}
        </small>
      </section>
      <div className="row wrap spread">
        <div>
          <small>{i(useCurrent ? 'useFilters' : 'savedFilters')} · </small>
          <FilterSummary c={c} filters={selected} />
        </div>
        <Button variant="primary" data-insight="schedule" disabled={c.viewer} type="submit" icon={Save}>
          {i('saveSchedule')}
        </Button>
      </div>
      {isExtension && <Notifications c={c} />}
    </form>
  )
}
function Letter({ c, letter: x, first }) {
  const [show, set] = useState(first)
  const { t, i, date } = c
  return (
    <details
      className="panel mi-letter"
      data-insight="letter"
      open={show}
      onToggle={(e) => set(e.currentTarget.open)}
    >
      <summary>
        {!x.read && <Tag tone="ok">{i('unread')}</Tag>} {date(x.at)} ·{' '}
        {t(x.scheduled ? 'a_auto' : 'a_manual')} · {i('recommended')}{' '}
        {x.groups.reduce((n, g) => n + g.items.length, 0)} · {i('watch')}{' '}
        {x.watchCount ?? x.watch?.length ?? 0}
      </summary>
      {show && (
        <div className="stack compact">
          {x.filters?.categories && <FilterSummary c={c} filters={x.filters} />}
          <Report c={c} report={x.report} />
          <SelectionDigest c={c} brief={x.selection} />
          <DiscussionDigest c={c} items={x.discussionItems} />
          <Groups c={c} groups={x.groups} />
          {!!x.watch?.length && (
            <section className="panel mi-table">
              <h2>
                {i('watch')}{' '}
                <small>{i('shown', { n: x.watch.length, m: x.watchCount ?? x.watch.length })}</small>
              </h2>
              <ColumnHeads c={c} />
              <TopicRows c={c} items={x.watch} />
            </section>
          )}
        </div>
      )}
    </details>
  )
}
function Reports({ c }) {
  const {
    i,
    t,
    num,
    data: { schedule, inbox },
  } = c
  return (
    <>
      <Schedule key={JSON.stringify(schedule)} c={c} />
      <div className="row wrap spread">
        <h2>
          <Inbox />
          {i('letters')} <small>{num(inbox.length)}</small>
        </h2>
        <div className="row wrap">
          <IconBtn
            data-insight="reload"
            icon={RefreshCw}
            label={t('m_refresh')}
            onClick={() => c.run('read')}
          />
          <Button className="sm" data-insight="ack" disabled={!c.unread} onClick={() => c.run('ack')}>
            {t('a_allRead')}
          </Button>
          {!!inbox.length && !c.viewer && (
            <Button
              className="sm"
              data-insight="clear-inbox"
              onClick={() => {
                if (window.confirm(i('clearConfirm'))) c.run('clearInbox', { confirm: true })
              }}
            >
              {i('clearInbox')}
            </Button>
          )}
        </div>
      </div>
      {!inbox.length && (
        <Empty title={i('noLetters')} icon={Inbox}>
          <Button onClick={() => c.choose('rank')}>{i('rank')}</Button>
        </Empty>
      )}
      {inbox.map((x, n) => (
        <Letter key={x.id} c={c} letter={x} first={!n} />
      ))}
    </>
  )
}
function Overview({ c }) {
  const { i, demo, data, country, num, date } = c
  const batches = (data?.batches || [])
    .filter((b) => b.active !== false)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
  const sources = [...new Set(batches.map((b) => b.source))]
  return (
    <div className="mi-overview">
      <div className="row wrap spread">
        <div className="mi-countries" role="group" aria-label={i('market')}>
          {['SA', 'AE'].map((code) => (
            <button
              type="button"
              key={code}
              aria-pressed={country === code}
              data-insight-country={code}
              onClick={() => c.market(code)}
            >
              <bdi dir="ltr">{code}</bdi>
              {i(code)} <small>{code === 'SA' ? 'SAR' : 'AED'}</small>
            </button>
          ))}
        </div>
        {data && c.tab !== 'selection' && (
          <div className="mi-meta">
            <button type="button" data-insight="source-info" onClick={() => c.choose('sources')}>
              <Database size={14} />{' '}
              <bdi>{sources.length ? sources.map((k) => i(k)).join(' · ') : i('noUpdate')}</bdi>
              <ChevronRight size={14} className="mirror" />
            </button>
            {!!batches.length && (
              <small>
                <Clock3 size={13} /> {i('updated')} · {date(batches[0].at)}
              </small>
            )}
          </div>
        )}
      </div>
      {data && c.tab === 'selection' && <SelectionOverview c={c} />}
      {data && c.tab !== 'selection' && (
        <div className="mi-stats">
          {[
            ['signals', Radar],
            ['topics', Search],
            ['recommended', ListOrdered],
            ['matched', PackageCheck],
          ].map(([k, Icon]) => (
            <div key={k}>
              <small>
                <Icon size={15} />
                {i(k === 'topics' ? 'totalTopics' : k)}
              </small>
              <strong data-insight-stat={k}>{num(data.stats[k])}</strong>
            </div>
          ))}
        </div>
      )}
      {demo && <div className="mi-demo">{i('demoNote')}</div>}
    </div>
  )
}
function Board({ country, market, demo, setDemo, tab, setTab }) {
  const app = useApp()
  const { t, lang, num, reload } = app
  const { i, reason } = insightLocale(lang, t)
  const [data, setData] = useState(null),
    [filters, setFilters] = useState(defaults)
  const [onlyWatch, setOnlyWatch] = useState(false)
  const [busy, wait] = useState('read'),
    [error, fail] = useState(null),
    [message, say] = useState('')
  const [chosen, setChosen] = useState(''),
    [consent, approve] = useState(false),
    [topic, open] = useState(null)
  const provider = chosen || data?.models.find((m) => m.local)?.id || 'rules'
  const model = data?.models.find((m) => m.id === provider)
  const viewer = app.state.team?.role === 'viewer'
  const restricted = viewer || !!(model && !model.local && !consent)
  const currency = country === 'SA' ? 'SAR' : 'AED'
  const pending = useRef(false),
    feedback = useRef(null),
    lastLang = useRef(lang)
  const run = async (op, args = {}) => {
    if (pending.current) return
    if (viewer && !['read', 'ack'].includes(op)) return fail({ code: 'forbidden' })
    pending.current = true
    approve(false)
    wait(op)
    fail(null)
    say('')
    const analyzing = op === 'analyze' || op === 'push'
    try {
      const r = await api('insights', {
        op,
        country,
        demo,
        lang,
        filters,
        provider: analyzing ? provider : 'rules',
        consent: analyzing && consent,
        ...args,
      })
      setData({ ...r, reportLanguage: lang })
      if (!r.topics.some((x) => x.status === 'watch')) setOnlyWatch(false)
      if (op === 'read' && args.filters) setFilters(args.filters)
      if (r.publicRead && !r.publicRead.ok)
        fail({ code: Object.values(r.openData).find((p) => p.error)?.error || 'insightNetwork' })
      else if (r.publicRead) {
        if (tab !== 'selection')
          say(i('publicRead', { ok: num(r.publicRead.ok), total: num(r.publicRead.total) }))
      } else if (op === 'planSave') say(t('selectionSaved'))
      else if (op === 'addQuotes')
        say(
          lang === 'ar'
            ? 'حُفظت عروض الأسعار · ' + num(r.addedQuotes)
            : '已新增 ' + num(r.addedQuotes) + ' 条报价，请逐项核对规格。',
        )
      else if (op === 'planRemove') say(t('selectionRemoved'))
      else if (r.exportPending) say(i('noonPending'))
      else if (r.pushed != null) say(t(r.pushed ? 'a_sent' : 'a_same'))
      else if (r.duplicate) say(i('duplicate'))
      else if (r.discussionImport && (op === 'socialFeed' || op === 'socialImport')) {
        const x = r.discussionImport
        say(
          i('socialAccepted', {
            all: num(x.input),
            kept: num(x.accepted),
            dup: num(x.duplicates),
            ads: num(x.ads),
            other: num(x.unmatched),
          }),
        )
      } else if (r.imported != null) say(i('added', { n: num(r.imported) }))
      else if (op === 'remove') say(i('removed'))
      else if (op === 'clearInbox') say(i('cleared'))
      else if (op === 'disconnect') say(i('disconnected'))
      else if (['seed', 'schedule', 'ack', 'collect', 'suggest', 'feed', 'import'].includes(op))
        say(t('saveDone'))
      if (!['read', 'analyze'].includes(op)) reload().catch(() => say(i('refreshFail')))
      return r
    } catch (e) {
      fail({ code: e.code || 'internal', detail: e.detail })
    } finally {
      pending.current = false
      wait('')
      requestAnimationFrame(() => feedback.current?.scrollIntoView({ block: 'nearest' }))
    }
  }
  useEffect(() => {
    run('read')
  }, [])
  useEffect(() => {
    if (!busy && lastLang.current !== lang) {
      lastLang.current = lang
      run('read')
    }
  }, [lang, busy])
  const choose = (k, watch = false) => {
    if (k === tab) return
    setOnlyWatch(watch)
    setTab(k)
    if (watch) window.scrollTo(0, 0)
    say('')
    fail(null)
    if (k === 'selection' || (tab === 'selection' && (filters.category !== 'all' || filters.query)))
      run('read', { filters: defaults })
    else if (k === 'inbox' || tab === 'inbox') run('read')
  }
  const unread = data?.inbox.filter((x) => !x.read).length || 0
  const rows = !data
    ? []
    : tab === 'rank'
      ? data.groups.flatMap((g) => g.items.map((topic, index) => ({ topic, place: index + 1 })))
      : data.topics.filter((x) => !onlyWatch || x.status === 'watch').map((topic) => ({ topic }))
  const c = {
    ...app,
    date: (value) =>
      new Date(value).toLocaleString(lang === 'ar' ? 'ar' : 'zh-CN', {
        timeZone: country === 'SA' ? 'Asia/Riyadh' : 'Asia/Dubai',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }),
    viewer,
    error,
    busy,
    currentLanguage: data?.reportLanguage === lang,
    reason,
    i,
    topic,
    data,
    country,
    market,
    demo,
    currency,
    tab,
    choose,
    filters,
    provider,
    model,
    consent,
    approve,
    restricted,
    select: (v) => {
      setChosen(v)
      approve(false)
    },
    open,
    rows,
    onlyWatch,
    setOnlyWatch,
    run,
    unread,
    apply: (f) => run('read', { filters: f }),
  }
  return (
    <section className="page insights" data-insight="workspace" aria-busy={!!busy}>
      <fieldset disabled={!!busy} className="stack">
        <header className="page-head">
          <h1>{i(tab === 'selection' ? 'selection' : 'title')}</h1>
          <div className="row wrap">
            <div className="mi-mode" role="group" aria-label={i('scope')}>
              {['real', 'demo'].map((k) => (
                <button
                  type="button"
                  key={k}
                  data-insight-mode={k}
                  aria-pressed={(k === 'demo') === demo}
                  onClick={() => {
                    if (tab === 'selection' && k === 'demo') setTab('rank')
                    else if (k === 'real' && app.state.user.local) setTab('selection')
                    setDemo(k === 'demo')
                  }}
                >
                  {i(k)}
                </button>
              ))}
            </div>
            {data?.sources?.publicSources && !demo && tab !== 'sources' && (
              <Button data-open="go" icon={Database} onClick={() => choose('sources')}>
                {tab === 'selection' ? (lang === 'ar' ? 'تفاصيل المصادر' : '来源明细') : i('publicGo')}
              </Button>
            )}
            {data &&
              (demo ? (
                <Button
                  disabled={viewer}
                  data-insight="seed"
                  variant="primary"
                  icon={Layers}
                  onClick={() => run('seed')}
                >
                  {i('seed')}
                </Button>
              ) : tab === 'selection' && data.sources.publicSources ? (
                <Button
                  data-selection="collect"
                  variant="primary"
                  icon={RefreshCw}
                  disabled={viewer}
                  onClick={() => run('publicRead', { source: 'all', expanded: true, confirm: true })}
                >
                  {lang === 'ar' ? 'جمع وفرز المنتجات' : '一键采集选品'}
                </Button>
              ) : (
                <Button
                  data-insight="collect"
                  variant="primary"
                  icon={RefreshCw}
                  disabled={viewer || !data.sources.google}
                  title={!data.sources.google ? i('unavailable') : undefined}
                  onClick={() => run('collect')}
                >
                  {i('collect')}
                </Button>
              ))}
          </div>
        </header>
        <Overview c={c} />
        {viewer && <small>{i('viewer')}</small>}
        {data && (
          <nav className="mi-tabs">
            {Object.entries(tabs).map(([k, Icon]) => (
              <button key={k} data-insight-tab={k} aria-pressed={tab === k} onClick={() => choose(k)}>
                <Icon size={17} />
                {i(k)}
                {k === 'inbox' && !!unread && <b>{num(unread)}</b>}
              </button>
            ))}
          </nav>
        )}
        <div className="mi-feedback" ref={feedback}>
          {busy && <Notice>{t('a_busy')}</Notice>}
          {error && (
            <Notice error>
              {error.code === 'forbidden' ? i('noAccess') : t(error.code, error.detail)}
              {data && <IconBtn label={t('close')} icon={X} onClick={() => fail(null)} />}
            </Notice>
          )}
          {!busy && data?.refreshError && (
            <Notice error>
              {i('refreshError')} · {t(data.refreshError)}
            </Notice>
          )}
          {message && <Notice>{message}</Notice>}
        </div>
        {!data && !busy && (
          <div>
            <Button icon={RefreshCw} onClick={() => run('read')}>
              {t('retry')}
            </Button>
          </div>
        )}
        {data &&
          (tab === 'selection' ? (
            <Selection c={c} report={<Report c={c} report={c.currentLanguage ? c.data.report : null} />} />
          ) : tab === 'social' ? (
            <DiscussionPanel c={c} />
          ) : tab === 'sources' ? (
            <Sources c={c} />
          ) : tab === 'inbox' ? (
            <Reports c={c} />
          ) : (
            <Results c={c} key={tab} />
          ))}
      </fieldset>
      {topic && <Detail c={c} topic={topic} />}
    </section>
  )
}
export default function Insights() {
  const { state } = useApp()
  const params = new URLSearchParams(location.search)
  const [country, market] = useState(params.get('market') === 'AE' ? 'AE' : 'SA')
  const [demo, setDemo] = useState(params.get('mode') === 'demo')
  const [tab, setTab] = useState(
    params.get('inbox') === '1' ? 'inbox' : state.user.local && !demo ? 'selection' : 'rank',
  )
  return <Board key={country + demo} {...{ country, market, demo, setDemo, tab, setTab }} />
}

import Meta from './Meta.jsx'
import { useEffect, useRef, useState } from 'react'
import {
  Sparkles,
  Send,
  ArrowUpRight,
  Flame,
  Inbox,
  FileDown,
  RefreshCw,
  Save,
  PackageSearch,
  MessageSquare,
  Users,
  Bell,
  Settings2,
  Plus,
  Undo2,
} from 'lucide-react'
import {
  useApp,
  Button,
  Input,
  Select,
  Notice,
  Tag,
  Page,
  CheckBox,
  ProductImage,
  External,
  CopyText,
  Field,
  Empty,
} from './base.jsx'
import { api, isExtension, serviceUrl, hosted } from '../client.mjs'
import { categories } from '../domain.mjs'
import {
  defaultsAI,
  copyFields,
  promotionFields,
  leadStages,
  marketHeaders,
  candidate,
} from '../advisor.mjs'
import { outputCsv } from '../finance-files.mjs'
const tabs = {
  chat: MessageSquare,
  rank: Flame,
  alerts: Inbox,
  create: Sparkles,
  crm: Users,
  meta: MessageSquare,
  settings: Settings2,
}
const multi = [
  'body',
  'notice',
  'instructions',
  'note',
  'long_description_en',
  'long_description_ar',
  'followup',
]
const area = (k, title, value, onChange, n = 1000) =>
  multi.includes(k) ? (
    <Field key={k} label={title}>
      <textarea
        rows="3"
        maxLength={n}
        dir="auto"
        value={value || ''}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  ) : (
    <Input key={k} label={title} value={value || ''} onChange={onChange} maxLength={n} dir="auto" />
  )
const moneyKeys = ['profit', 'netSales', 'ads', 'spend', 'revenue', 'cpl', 'cac', 'sell', 'adSpend']
const percents = ['growth', 'margin', 'estimate', 'evidence', 'conversion']
const names = ['nEn', 'nAr', 'nDescEn', 'nDescAr', 'nBulletEn', 'nBulletAr']
const list = (keys, a) => keys.map((k) => [k, a(k)])
function Numbers({ c, values }) {
  return (
    <div className="a-stats">
      {values.map(([k, x]) => (
        <div key={k}>
          <small>{c.a(k)}</small>
          <strong dir="auto" className={x < 0 ? 'a-down' : ''} data-ai={k}>
            {c.format(k, x)}
          </strong>
        </div>
      ))}
    </div>
  )
}
function Report({ c, row }) {
  const { a, t, choose } = c
  if (!row) return null
  const obj = row.facts
  const stats = Object.entries(obj || {}).filter(([k]) => !['currency', 'from', 'to', 'ops'].includes(k))
  return (
    <section className="panel stack a-report">
      <div className="row wrap spread">
        <div className="row">
          <Sparkles size={19} />
          <b>{row.model || a('rules')}</b>
        </div>
        <small>{c.date(row.at)}</small>
      </div>
      {row.question && (
        <div className="a-question" dir="auto">
          {row.question}
        </div>
      )}
      {row.refreshError && (
        <Notice error>
          {a('stale')} · {t(row.refreshError)}
        </Notice>
      )}
      {row.warning && (
        <Notice error>
          {t(row.warning)} · {a('rules')}
        </Notice>
      )}
      {row.pushed != null && <Notice>{a(row.pushed ? 'sent' : 'same')}</Notice>}
      {obj && (
        <>
          {obj.currency && (
            <small>
              {obj.from ? obj.from + ' → ' + obj.to : a('allTime')} · {obj.currency}
            </small>
          )}
          <Numbers c={c} values={stats} />
          {obj.ops?.map((o, i) => (
            <div key={i}>
              <p>
                {a('ops')} · {o.system} / {o.source} · {c.date(o.time)}
              </p>
              <Numbers c={c} values={['late', 'risk', 'returns'].map((k) => [k, o[k]])} />
            </div>
          ))}
          {!stats.length && !obj.ops?.length && <p>{a('noData')}</p>}
          <div className="row wrap">
            {row.task === 'leads' ? (
              <Button onClick={() => choose('crm')}>{a('crm')}</Button>
            ) : (
              <>
                <Button onClick={() => c.go('finance')}>{t('finance')}</Button>
                <Button onClick={() => c.go('fulfillment')}>{t('fulfillment')}</Button>
              </>
            )}
          </div>
        </>
      )}
      {row.answer && (
        <div className="a-answer" dir="auto">
          {row.answer}
        </div>
      )}
      {row.short && <Notice error>{a('partial')}</Notice>}
      {row.items && <Picks c={c} row={row} />}
      {row.draft && (
        <div className="a-answer" dir="auto">
          {Object.values(row.draft).join('\n')}
        </div>
      )}
    </section>
  )
}
function Picks({ c, row }) {
  const { a, t, format, products, go, prepare } = c
  const cols = [
    'name',
    'source',
    'sourceTime',
    'score',
    'evidence',
    'heat',
    'sales7',
    'growth',
    'competition',
    'buyCNY',
    'sell',
    'profit',
    'margin',
    'white',
  ]
  return (
    <>
      <div className="row wrap spread">
        <h2>
          {a('selection')} · {row.items.length}
        </h2>
        {row.scanned != null && (
          <small>
            {a('scanned')} · {row.scanned}
          </small>
        )}
        <Button
          icon={FileDown}
          disabled={!row.items.length}
          onClick={() =>
            outputCsv((c.demo ? 'TEST-' : '') + 'MARSA-' + c.country + '-picks', [
              cols,
              ...row.items.map((x) => cols.map((k) => x[k])),
            ])
          }
        >
          {a('export')}
        </Button>
      </div>
      {row.rules && (
        <div className="row wrap">
          {Object.entries(row.rules)
            .filter(([k, v]) => v !== '' && v != null && v !== false && v !== 0 && v !== 'all')
            .map(([k, v]) => (
              <Tag key={k}>
                {k === 'category' ? t(k) : a(k)} {v === true ? '' : k === 'category' ? t(v) : v}
              </Tag>
            ))}
        </div>
      )}
      {!row.items.length && (
        <Empty title={a('empty')} text={a('basis')} icon={PackageSearch}>
          <Button onClick={() => c.choose('settings')}>{a('market')}</Button>
        </Empty>
      )}
      {row.items.map((x, i) => {
        const p = products.find((p) => p.id === x.id)
        const valid = p && p.sourceTime === x.sourceTime
        return (
          <article className="a-item" key={x.id}>
            <div className="a-title">
              <div className="a-photo">{p ? <ProductImage product={p} /> : <PackageSearch />}</div>
              <div>
                <bdi>
                  <strong>
                    {i + 1} · {(c.lang === 'ar' && p?.arabic) || x.name}
                  </strong>
                </bdi>
                <small>
                  {x.source} · {c.date(x.sourceTime)} · {t(x.category)}
                </small>
                {p && <External href={p.url} />}
              </div>
              <div className="a-score">
                <b>{x.score}</b>
                <small>{a('score')}</small>
              </div>
            </div>
            <Numbers
              c={c}
              values={[
                ['heat', x.heat],
                ['sales7', x.sales7],
                ['growth', x.growth],
                ['competition', x.competition],
                ['buyCNY', x.buyCNY],
                ['sell', x.sell],
                ['estimate', x.margin],
              ]}
            />
            <div className="row wrap spread">
              <small>
                {a('evidence')} {format('evidence', x.evidence)}
                {x.white === 'yes' ? ' · ' + t('supply') : ''}
              </small>
              {valid ? (
                <div className="row wrap">
                  <Button onClick={() => go('cost', p)}>{t('toCalc')}</Button>
                  <Button onClick={() => go('noon', p)}>{t('noon')}</Button>
                  <Button variant="primary" onClick={() => prepare(x.id)}>
                    {a('create')}
                  </Button>
                </div>
              ) : (
                <small>{a('expired')}</small>
              )}
            </div>
          </article>
        )
      })}
      <small>
        {a('basis')} {a('priceHint')}
      </small>
    </>
  )
}
function Chat({ c }) {
  const { a, t, data, run, products, question, write, choose } = c
  const submit = async () => {
    if (await run('ask', { question })) write('')
  }
  const last = c.result || data.messages[0]
  return (
    <>
      <section className="panel stack a-chat">
        <div className="row wrap">
          <span className="a-spark">
            <Sparkles size={22} />
          </span>
          <h2>{a('greet')}</h2>
        </div>
        <div className="a-input">
          <textarea
            aria-label={a('chat')}
            value={question}
            maxLength={700}
            onChange={(e) => write(e.target.value)}
            placeholder={a('prompt')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.shiftKey) {
                e.preventDefault()
                if (question.trim()) submit()
              }
            }}
          />
          <div className="row spread wrap">
            <div className="row">
              <Tag>{c.model?.model || a('rules')}</Tag>
              <small>{question.length} / 700</small>
            </div>
            <Button variant="primary" icon={Send} disabled={!question.trim()} onClick={submit}>
              {a('send')}
            </Button>
          </div>
        </div>
        <div className="row wrap a-suggest">
          {['q1', 'q2', 'q3', 'q4'].map((k) => (
            <Button key={k} onClick={() => write(a(k))}>
              {a(k)}
            </Button>
          ))}
        </div>
        <small>{a('privacy')}</small>
      </section>
      <Numbers
        c={c}
        values={[
          ['products', products.length],
          ['signals', products.filter((p) => candidate(p, c.country, c.demo)).length],
          ['unread', data.inbox.filter((x) => !x.read).length],
          ['leads', data.leads.length],
        ]}
      />
      <div className="a-quick">
        {[
          ['picks', Flame, () => c.pick(true)],
          ['create', Sparkles, () => choose('create')],
          ['crm', Users, () => choose('crm')],
        ].map(([k, Icon, f]) => (
          <button type="button" key={k} onClick={f}>
            <Icon size={20} />
            <strong>{a(k)}</strong>
            <ArrowUpRight size={17} />
          </button>
        ))}
      </div>
      {last && <Report c={c} row={last} />}
      {data.messages.length > 0 && (
        <section className="panel stack">
          <div className="row wrap spread">
            <h2>{a('history')}</h2>
            <Button
              variant="quiet"
              onClick={() => {
                if (window.confirm(a('clear') + '?')) run('clear')
              }}
            >
              {a('clear')}
            </Button>
          </div>
          {data.messages
            .filter((m) => m.id !== last?.id)
            .map((m) => (
              <details key={m.id}>
                <summary>
                  {c.date(m.at)} · {m.question || a(m.task)} · {m.model || a('rules')}
                </summary>
                <Report c={c} row={m} />
              </details>
            ))}
        </section>
      )}
    </>
  )
}
function Ranking({ c }) {
  const { a, t, rules: r, setRules: set } = c
  const update = (k, v) => set({ ...r, [k]: v })
  return (
    <>
      <section className="panel stack">
        <div className="row spread wrap">
          <h2>{a('rank')}</h2>
          <Button icon={Undo2} variant="quiet" onClick={() => set(defaultsAI)}>
            {a('reset')}
          </Button>
        </div>
        <div className="noon-grid">
          <Select
            label={t('category')}
            items={['all', ...categories]}
            value={r.category}
            onChange={(v) => update('category', v)}
          />
          <Input label={a('query')} value={r.query} onChange={(v) => update('query', v)} />
          {['maxCost', 'minMargin', 'maxWeight', 'maxCompetition', 'minScore', 'limit', 'days'].map((k) => (
            <Input inputMode="decimal" key={k} label={a(k)} value={r[k]} onChange={(v) => update(k, v)} />
          ))}
        </div>
        <CheckBox checked={r.white} onChange={(v) => update('white', v)}>
          {a('white')}
        </CheckBox>
        <small>{a('basis')}</small>
        <div className="row wrap">
          <Button variant="primary" icon={Flame} onClick={() => c.pick(true)}>
            {a('picks')}
          </Button>
          <Button onClick={() => c.pick(false)}>{a('preview')}</Button>
          <Button onClick={() => c.choose('settings')}>{a('market')}</Button>
        </div>
      </section>
      {c.result?.items && <Report c={c} row={c.result} />}
    </>
  )
}
function Alerts({ c }) {
  const { a, t, run, data } = c
  const [enabled, toggle] = useState(!!data.schedule),
    [hour, set] = useState(data.schedule?.hour ?? 9),
    [permitted, enable] = useState(false)
  useEffect(() => {
    if (isExtension) chrome.permissions.contains({ permissions: ['notifications'] }).then(enable)
  }, [])
  const toggleNotice = async () => {
    const v = await (permitted
      ? chrome.permissions.remove({ permissions: ['notifications'] })
      : chrome.permissions.request({ permissions: ['notifications'] }))
    if (v) {
      enable(!permitted)
      chrome.runtime.sendMessage('badge').catch(() => {})
    }
  }
  return (
    <>
      <section className="panel stack">
        <div className="row spread wrap">
          <h2>{a('schedule')}</h2>
          <Tag>{a(data.schedule ? 'active' : 'paused')}</Tag>
        </div>
        <small>{a('scheduleHint')}</small>
        <div className="row wrap">
          <CheckBox checked={enabled} onChange={toggle}>
            {a('enable')}
          </CheckBox>
          <Input label={a('hour')} inputMode="decimal" value={hour} onChange={set} />
          <Button
            variant="primary"
            disabled={hour === ''}
            onClick={() => run('schedule', { enabled, hour: Number(hour) })}
          >
            {a('save')}
          </Button>
          {isExtension && (
            <Button icon={Bell} onClick={toggleNotice}>
              {a(permitted ? 'disable' : 'notify')}
            </Button>
          )}
        </div>
        {data.schedule && (
          <div className="row wrap">
            <Tag>{data.schedule.provider === 'local' ? a('local') : a('rules')}</Tag>
            <small>
              {data.schedule.hour}:00 · {data.schedule.last}{' '}
              {data.schedule.status && a(data.schedule.status)}{' '}
              {data.schedule.warning && t(data.schedule.warning)}
            </small>
            <Button
              onClick={() => {
                c.setRules(data.schedule.rules)
                c.choose('rank')
              }}
            >
              {a('rank')}
            </Button>
          </div>
        )}
      </section>
      <div className="row wrap spread">
        <h2>
          {a('inbox')} · {data.inbox.length}
        </h2>
        <Button onClick={() => run('ack')}>{a('allRead')}</Button>
      </div>
      {!data.inbox.length && (
        <Empty title={a('none')} icon={Inbox}>
          <Button onClick={() => c.choose('rank')}>{a('rank')}</Button>
        </Empty>
      )}
      {data.inbox.map((v, i) => (
        <details key={v.id} className="panel" open={i === 0}>
          <summary>
            {!v.read ? '● ' : ''}
            {c.date(v.at)} · {a(v.scheduled ? 'auto' : 'manual')} · {v.items.length}
          </summary>
          <Report c={c} row={{ ...v, ...v.report }} />
        </details>
      ))}
    </>
  )
}
function Config({ c }) {
  const { a, t, data, run, model } = c
  const [yes, approve] = useState(false)
  const upload = async (e) => {
    const f = e.target.files[0]
    e.target.value = ''
    if (!f) return
    if (f.size > 2048000) return c.setError(t('fileSize'))
    const r = await run('import', { csv: await f.text() })
    if (r) approve(false)
  }
  return (
    <>
      <section className="panel stack">
        <h2>{a('model')}</h2>
        {data.models.length ? (
          data.models.map((x) => (
            <div className="row spread wrap a-provider" key={x.id}>
              <div>
                <strong>
                  {x.id} · {x.model}
                </strong>
                <p>{a(x.local ? 'local' : 'cloud')}</p>
              </div>
              <small>
                {a('quota')} · {x.calls} / {x.maxCalls}　{a('tokens')} · {x.tokens}
              </small>
            </div>
          ))
        ) : (
          <p>{a('noModel')}</p>
        )}
        <small>{a('install')}</small>
        {model && (
          <div>
            <Button icon={RefreshCw} onClick={() => run('check')}>
              {a('check')}
            </Button>
          </div>
        )}
      </section>
      <section className="panel stack">
        <h2>{a('market')}</h2>
        <p>{a('importHint')}</p>
        <small>{a('priceHint')}</small>
        <div>
          <Button icon={FileDown} onClick={() => outputCsv('MARSA-market', [marketHeaders])}>
            {a('template')}
          </Button>
        </div>
        {!c.demo && (
          <>
            <CheckBox checked={yes} onChange={approve}>
              {a('confirmImport')}
            </CheckBox>
            <label className="field">
              <span>{a('import')}</span>
              <input type="file" disabled={!yes} accept=".csv" onChange={upload} />
            </label>
          </>
        )}
      </section>
    </>
  )
}
function Create({ c }) {
  const { a, t, run, products, active, setActive } = c
  const p = products.find((p) => p.id === active) || products[0]
  if (!p)
    return (
      <Empty title={a('empty')} text={a('pickProduct')}>
        <Button onClick={() => c.choose('settings')}>{a('market')}</Button>
      </Empty>
    )
  return (
    <>
      <section className="panel stack">
        <Select
          label={a('pickProduct')}
          value={p.id}
          items={products.map((x) => [x.id, ((c.lang === 'ar' && x.arabic) || x.name) + ' · ' + x.source])}
          onChange={setActive}
        />
      </section>
      <Creative key={p.id} c={c} p={p} />
    </>
  )
}
function Creative({ c, p }) {
  const { a, t, run, go } = c
  const recent = (k) => c.data.messages.find((m) => m.product === p.id && m.task === k)
  const [draft, update] = useState(recent('promote')?.draft || {}),
    [copy, edit] = useState(recent('copy')?.draft || {})
  const [language, setLanguage] = useState(recent('promote')?.language || 'ar'),
    [instructions, note] = useState(''),
    [channel, via] = useState(recent('promote')?.channel || 'Social')
  const [verified, accept] = useState(false),
    [notice, write] = useState(''),
    [spend, cost] = useState('0'),
    [days, setDays] = useState('30')
  const generate = async (op) => {
    const v = await run(op, { product: p.id, language, instructions, channel })
    if (v) {
      if (op === 'copy') edit(v.result.draft)
      else update(v.result.draft)
      accept(false)
    }
  }
  const publish = async () => {
    const v = await run('publish', {
      form: {
        product: p.id,
        channel,
        title: draft.headline,
        body: draft.body,
        notice,
        lang: language,
        spend: Number(spend),
        days: Number(days),
      },
    })
    if (v) c.choose('crm')
  }
  return (
    <>
      <section className="panel stack">
        <div className="a-title">
          <div className="a-photo">
            <ProductImage product={p} />
          </div>
          <div>
            <strong>{p.name}</strong>
            <p>{p.spec}</p>
          </div>
          <External href={p.url} />
        </div>
        <div className="noon-grid">
          <Select
            label={a('language')}
            items={[
              ['ar', 'العربية'],
              ['en', 'English'],
              ['zh', '中文'],
            ]}
            value={language}
            onChange={(v) => {
              setLanguage(v)
              accept(false)
            }}
          />
          <Input
            label={a('channel')}
            maxLength={40}
            value={channel}
            onChange={(v) => {
              via(v)
              accept(false)
            }}
          />
        </div>
        {area('instructions', a('instructions'), instructions, note, 120)}
        <div className="row wrap">
          <Button variant="primary" icon={Sparkles} onClick={() => generate('promote')}>
            {a('promote')}
          </Button>
          <Button icon={PackageSearch} onClick={() => generate('copy')}>
            {a('copy')}
          </Button>
        </div>
        <small>{a('draftHint')}</small>
      </section>
      {!!copy.product_title_en && (
        <section className="panel stack">
          <h2>{a('copy')}</h2>
          <div className="noon-grid pair-cols">
            {copyFields.map((k, i) => area(k, t(names[i]), copy[k], (v) => edit({ ...copy, [k]: v })))}
          </div>
          <div>
            <Button
              variant="primary"
              disabled={!c.shop}
              onClick={() => go('noon', { ...p, aiShop: c.shop.id, aiCopy: copy })}
            >
              {a('handoff')}
            </Button>
          </div>
          {!c.shop && <small>{t('nSetup')}</small>}
        </section>
      )}
      <section className="panel stack">
        <h2>{a('draft')}</h2>
        {promotionFields.map((k) =>
          area(
            k,
            a(k),
            draft[k],
            (v) => {
              update({ ...draft, [k]: v })
              accept(false)
            },
            k === 'headline' ? 160 : 1500,
          ),
        )}
        {c.demo || c.data.sandbox ? (
          <small>{a('blocked')}</small>
        ) : (
          <>
            <div>
              <Button
                disabled={!draft.body?.trim()}
                onClick={() => {
                  c.setMetaDraft([draft.headline, draft.body].filter(Boolean).join('\n\n'))
                  c.choose('meta')
                  window.scrollTo(0, 0)
                }}
              >
                {c.lang === 'ar' ? 'نقل المسودة إلى فيسبوك' : '带入 Facebook 发帖草稿'}
              </Button>
            </div>
            <h2>{a('publish')}</h2>
            <small>{a(hosted ? 'publicHint' : 'localHint')}</small>
            {area(
              'notice',
              a('notice'),
              notice,
              (v) => {
                write(v)
                accept(false)
              },
              600,
            )}
            <div className="noon-grid">
              <Input
                label={a('spend') + ' ' + c.currency}
                value={spend}
                inputMode="decimal"
                onChange={cost}
              />
              <Input label={a('duration')} value={days} inputMode="decimal" onChange={setDays} />
            </div>
            <CheckBox checked={verified} onChange={accept}>
              {a('review')}
            </CheckBox>
            <div>
              <Button
                icon={Send}
                disabled={
                  !verified ||
                  !notice.trim() ||
                  !draft.headline?.trim() ||
                  !draft.body?.trim() ||
                  !channel.trim() ||
                  !spend
                }
                variant="primary"
                onClick={publish}
              >
                {a('publish')}
              </Button>
            </div>
          </>
        )}
      </section>
    </>
  )
}
function Campaign({ c, x }) {
  const { a, run } = c
  const [spend, set] = useState(String(x.spend)),
    expired = Date.parse(x.expiresAt) <= Date.now()
  const change = (paused) => run('campaign', { id: x.id, rev: x.rev, paused, spend: Number(spend) })
  const url = serviceUrl + x.link
  return (
    <section className="panel stack">
      <div className="row wrap spread">
        <h3 dir="auto">{x.title}</h3>
        <Tag>
          {x.channel} · {a(expired ? 'expiredLink' : x.paused ? 'paused' : 'active')}
        </Tag>
      </div>
      <Numbers
        c={c}
        values={[
          ['leads', x.count],
          ['won', x.won],
          ['revenue', x.revenue],
          ['conversion', x.count ? (100 * x.won) / x.count : null],
          ['cpl', x.cpl],
          ['cac', x.cac],
        ]}
      />
      {!expired && !x.paused && (
        <div className="row wrap">
          <CopyText value={url} />
          <a href={url} rel="noreferrer" target="_blank">
            {a('open')}
          </a>
        </div>
      )}
      <div className="row wrap">
        <Input label={a('spend') + ' ' + c.currency} value={spend} inputMode="decimal" onChange={set} />
        <Button disabled={!spend} onClick={() => change(x.paused)}>
          {a('save')}
        </Button>
        <Button disabled={expired || !spend} onClick={() => change(!x.paused)}>
          {a(x.paused ? 'resume' : 'pause')}
        </Button>
        <small>{c.date(x.expiresAt)}</small>
      </div>
    </section>
  )
}
function Lead({ c, x }) {
  const { a, data, run } = c,
    cam = data.campaigns.find((t) => t.id === x.campaign)
  const [stage, move] = useState(x.stage),
    [note, set] = useState(x.note),
    [revenue, amount] = useState(String(x.revenue)),
    [next, remind] = useState(x.next),
    [text, fill] = useState('')
  const submit = async () => {
    if (stage === 'optout' && !window.confirm(a('optWarn'))) return
    await run('lead', {
      id: x.id,
      rev: x.rev,
      form: { stage, note, next, revenue: stage === 'won' ? Number(revenue) : 0 },
    })
  }
  const follow = async () => {
    const r = await run('follow', {
      lead: x.id,
      product: x.product,
      channel: x.channel,
      language: cam?.lang,
    })
    if (r) fill(r.result.answer)
  }
  return (
    <details className="panel a-lead">
      <summary>
        {x.name || '—'}　·　{a(x.stage)}　·　{cam?.title}　·　{c.date(x.consent)} {x.next && ' · ' + x.next}
      </summary>
      {x.stage !== 'optout' && (
        <div className="stack">
          <CopyText value={x.contact} />
          <div className="noon-grid">
            <Select label={a('stage')} value={stage} onChange={move} items={list(leadStages, a)} />
            {stage === 'won' && (
              <Input label={a('revenue')} value={revenue} onChange={amount} inputMode="decimal" />
            )}
            <Input label={a('next')} type="date" value={next} onChange={remind} />
          </div>
          {area('note', a('note'), note, set, 600)}
          <div className="row wrap">
            <Button variant="primary" icon={Save} onClick={submit}>
              {a('save')}
            </Button>
            <Button icon={Sparkles} disabled={stage === 'optout'} onClick={follow}>
              {a('follow')}
            </Button>
          </div>
          {text && (
            <div className="a-answer">
              <CopyText value={text} />
            </div>
          )}
        </div>
      )}
    </details>
  )
}
function CRM({ c }) {
  const { a, t, run, data } = c
  const [filter, set] = useState('')
  const rows = data.leads.filter((l) => !filter || l.stage === filter)
  const download = () =>
    outputCsv('MARSA-' + c.country + '-CRM', [
      ['campaign', 'channel', 'status', 'consent', 'next', 'revenue', 'currency'],
      ...rows.map((x) => [
        data.campaigns.find((v) => v.id === x.campaign)?.title,
        x.channel,
        x.stage,
        x.consent,
        x.next,
        x.revenue,
        c.currency,
      ]),
    ])
  return (
    <>
      <div className="row spread wrap">
        <h2>
          {a('campaigns')} · {data.campaigns.length}
        </h2>
        <div className="row wrap">
          <Button icon={RefreshCw} onClick={() => run('read')}>
            {t('m_refresh')}
          </Button>
          <Button icon={Plus} variant="primary" onClick={() => c.choose('create')}>
            {a('create')}
          </Button>
        </div>
      </div>
      <small>{a(hosted ? 'publicHint' : 'localHint')}</small>
      {data.campaigns.map((x) => (
        <Campaign key={x.id + ':' + x.rev} c={c} x={x} />
      ))}
      <div className="row wrap spread">
        <h2>
          {a('leads')} · {rows.length}
        </h2>
        <div className="row wrap">
          <Select
            aria-label={a('stage')}
            items={[['', t('all')], ...list(leadStages, a)]}
            value={filter}
            onChange={set}
          />
          <Button disabled={!rows.length} icon={FileDown} onClick={download}>
            {a('export')}
          </Button>
        </div>
      </div>
      <p>{a('leadHint')}</p>
      {rows.map((x) => (
        <Lead key={x.id + ':' + x.rev} c={c} x={x} />
      ))}
    </>
  )
}
function Board({ shop, country, demo, product, a }) {
  const app = useApp(),
    { lang, state, go, t, num, money, date, reload } = app
  const [data, set] = useState(null),
    [result, show] = useState(null),
    [tab, choose] = useState(product ? 'create' : 'chat')
  const [provider, select] = useState(''),
    [consent, approve] = useState(false),
    [question, write] = useState('')
  const [rules, setRules] = useState(defaultsAI),
    [busy, wait] = useState(false),
    [error, setError] = useState(''),
    [message, say] = useState('')
  const [metaDraft, setMetaDraft] = useState('')
  const [active, setActive] = useState(product?.id || '')
  const products = state.products.filter(
    (p) => !!p.sample === demo && (!p.market?.country || p.market.country === country),
  )
  const currency = country === 'SA' ? 'SAR' : 'AED'
  const pending = useRef(false),
    banner = useRef(null)
  const selected = provider || data?.models.find((p) => p.local)?.id || 'rules'
  const model = data?.models.find((p) => p.id === selected)
  const run = async (op, args = {}) => {
    if (pending.current) return
    pending.current = true
    wait(true)
    setError('')
    say('')
    try {
      const r = await api('advisor', {
        op,
        shop: shop?.id,
        rev: shop?.noon.rev,
        demo,
        country,
        provider: selected,
        consent,
        lang,
        rules,
        confirm: true,
        ...args,
      })
      const { result, ...next } = r
      set(next)
      if (result) show(result)
      if (op === 'clear') show(null)
      if (op === 'read' && r.schedule && tab === 'chat' && !data) setRules(r.schedule.rules)
      if (op === 'publish') say(a('newLink'))
      if (['campaign', 'schedule', 'lead', 'clear', 'ack'].includes(op)) say(a('saved'))
      if (r.tested) say(a('ready') + ' · ' + r.tested + ' · ' + r.reply)
      if (r.imported) say(a('imported') + ' · ' + r.imported.inserted + ' / ' + r.imported.updated)
      if (['ack', 'pick', 'import', 'lead', 'publish'].includes(op)) await reload()
      if (r.imported || r.tested || op === 'publish' || op === 'lead')
        banner.current?.scrollIntoView({ block: 'nearest' })
      if (op === 'ask' || op === 'pick')
        requestAnimationFrame(() => document.querySelector('.a-report')?.scrollIntoView({ block: 'start' }))
      return r
    } catch (e) {
      setError(t(e.code || 'internal', e.detail))
      banner.current?.scrollIntoView({ block: 'center' })
    } finally {
      wait(false)
      pending.current = false
    }
  }
  useEffect(() => {
    run('read')
  }, [])
  const pick = (push) => run('pick', { push, refresh: true })
  const format = (k, v) =>
    v == null
      ? '—'
      : moneyKeys.includes(k)
        ? money(v, currency)
        : percents.includes(k)
          ? num(v, 2) + '%'
          : k === 'buyCNY'
            ? money(v, 'CNY')
            : num(v, 2)
  const prepare = (id) => {
    setActive(id)
    choose('create')
    window.scrollTo(0, 0)
  }
  const c = {
    ...app,
    shop,
    country,
    currency,
    demo,
    a,
    data,
    run,
    result,
    products,
    model,
    choose,
    question,
    write,
    rules,
    setRules,
    active,
    setActive,
    metaDraft,
    setMetaDraft,
    format,
    prepare,
    pick,
    setError,
  }
  const View = {
    chat: Chat,
    rank: Ranking,
    create: Create,
    crm: CRM,
    meta: Meta,
    alerts: Alerts,
    settings: Config,
  }[tab]
  return (
    <>
      <div ref={banner} className="a-messages">
        {error && <Notice error>{error}</Notice>}
        {message && <Notice>{message}</Notice>}
        {busy && <Notice>{a('busy')}</Notice>}
      </div>
      {data ? (
        <fieldset disabled={busy} className="stack">
          <div className="row wrap n-links a-tabs">
            {Object.entries(tabs).map(([k, I]) => (
              <Button
                data-advisor-tab={k}
                key={k}
                icon={I}
                aria-pressed={tab === k}
                onClick={() => {
                  choose(k)
                  setError('')
                  say('')
                  if (k === 'crm' || k === 'alerts') run('read')
                }}
              >
                {k === 'meta' ? 'Facebook' : a(k)}
              </Button>
            ))}
          </div>
          {tab !== 'meta' && (
            <>
              <div className="row wrap spread a-config">
                <div className="row wrap">
                  <Select
                    aria-label={a('model')}
                    items={[
                      ['rules', a('rules')],
                      ...data.models.map((v) => [
                        v.id,
                        a(v.local ? 'local' : 'cloud') + ' · ' + v.model + ' / ' + v.id,
                      ]),
                    ]}
                    value={selected}
                    onChange={(v) => {
                      select(v)
                      approve(false)
                    }}
                  />
                  {model && (
                    <small>
                      {model.calls} / {model.maxCalls}
                    </small>
                  )}
                </div>
                {!demo && !products.length && (
                  <Button icon={FileDown} onClick={() => choose('settings')}>
                    {a('market')}
                  </Button>
                )}
                {demo && !products.length && (
                  <Button variant="primary" onClick={() => app.run(() => app.mutate('examples'))}>
                    {a('seed')}
                  </Button>
                )}
              </div>
              {model && !model.local && (
                <CheckBox checked={consent} onChange={approve}>
                  {a('agree')}
                </CheckBox>
              )}
              {demo ? (
                <div className="a-test">{a('demoHint')}</div>
              ) : (
                <small>{a(state.cfg.hot ? 'sourceOk' : 'noSource')}</small>
              )}
              {!data.models.length && tab !== 'settings' && <small>{a('noModel')}</small>}
            </>
          )}
          <View c={c} />
        </fieldset>
      ) : (
        !busy && (
          <Button icon={RefreshCw} onClick={() => run('read')}>
            {t('m_refresh')}
          </Button>
        )
      )}
    </>
  )
}
export default function Advisor({ product }) {
  const { state, t } = useApp()
  const a = (k) => t('a_' + k)
  const choices = state.shops.filter((x) => x.platform === 'Noon' && x.noon)
  const storage = 'MARSA-advisor-' + state.user.id
  const [id, set] = useState(sessionStorage.getItem(storage) || choices[0]?.id || 'SA')
  const [mode, change] = useState(product?.sample ? 'demo' : 'real')
  const shop = choices.find((x) => x.id === id)
  const country = shop?.noon.country || (id === 'AE' ? 'AE' : 'SA')
  const select = (v) => {
    set(v)
    sessionStorage.setItem(storage, v)
  }
  const scope = shop?.id || country
  return (
    <Page title={t('advisor')} subtitle={a('sub')}>
      <div className="advisor noon stack">
        <div className="n-banner">
          <Select
            label={a('shop')}
            items={[
              ...choices.map((x) => [x.id, x.code + ' · ' + x.noon.country + ' / ' + x.currency]),
              ['SA', a('standalone') + ' · SA / SAR'],
              ['AE', a('standalone') + ' · AE / AED'],
            ]}
            value={scope}
            onChange={select}
          />
          <Select label={a('scope')} items={list(['real', 'demo'], a)} value={mode} onChange={change} />
          <div className="a-wordmark">
            <Sparkles size={20} /> MARSA <b>AI</b>
          </div>
        </div>
        <Board
          key={[scope, shop?.noon.rev, mode].join('|')}
          {...{ shop, country, a, product }}
          demo={mode === 'demo'}
        />
      </div>
    </Page>
  )
}

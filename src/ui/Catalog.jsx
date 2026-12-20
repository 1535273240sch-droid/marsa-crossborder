import { useState, useEffect } from 'react'
import { api } from '../client.mjs'
import {
  Bookmark,
  Check,
  RefreshCw,
  SlidersHorizontal,
  Calculator,
  ImagePlus,
  Upload,
  ListFilter,
  Flame,
  PackagePlus,
  Inbox,
} from 'lucide-react'
import {
  useApp,
  Button,
  IconBtn,
  Tag,
  Page,
  Filter,
  Select,
  Input,
  CheckBox,
  Modal,
  Empty,
  Notice,
  Pair,
  ProductImage,
  Tabs,
  Export,
  Import,
  External,
  ConfirmRemove,
} from './base.jsx'
import { categories, classify } from '../domain.mjs'

export function eligible(p, prefs) {
  return (
    p.recommended &&
    prefs.categories.includes(p.category) &&
    (prefs.minScore === 0 || (p.score != null && p.score >= prefs.minScore))
  )
}
export function prodName(p, lang) {
  return lang === 'ar' && p.arabic ? p.arabic : p.name
}
function productSpec(p, lang) {
  return lang === 'ar' && p.arabicSpec ? p.arabicSpec : p.spec || '—'
}
function Preferences({ supply, close }) {
  const { t, state, mutate, run } = useApp()
  const [draft, setDraft] = useState(state.user.prefs)
  return (
    <Modal title={t(supply ? 'rules' : 'subscriptions')} close={close}>
      <div className="stack">
        <p>{t(supply ? 'ruleHint' : 'subscribeHint')}</p>
        {supply ? (
          ['either', 'both', 'blank', 'oem'].map((value) => (
            <label key={value} className="check">
              <input
                type="radio"
                name="rule"
                checked={draft.rule === value}
                onChange={() => setDraft({ ...draft, rule: value })}
              />
              {t(value)}
            </label>
          ))
        ) : (
          <>
            <div className="grid two">
              {categories.map((key) => (
                <CheckBox
                  key={key}
                  checked={draft.categories.includes(key)}
                  onChange={(checked) =>
                    setDraft({
                      ...draft,
                      categories: checked
                        ? [...draft.categories, key]
                        : draft.categories.filter((v) => v !== key),
                    })
                  }
                >
                  {t(key)}
                </CheckBox>
              ))}
            </div>
            <Input
              label={t('minScore')}
              min={0}
              max={100}
              type="number"
              value={draft.minScore}
              onChange={(v) => setDraft({ ...draft, minScore: v })}
            />
          </>
        )}
        <Button
          variant="primary"
          onClick={() =>
            run(async () => {
              await mutate(
                'prefs',
                supply
                  ? { rule: draft.rule }
                  : { categories: draft.categories, minScore: Number(draft.minScore) },
              )
              close()
            }, t('saveDone'))
          }
        >
          {t('save')}
        </Button>
      </div>
    </Modal>
  )
}
function Prices({ p }) {
  const { money, t, num } = useApp()
  return (
    <bdi>
      {p.price == null ? t('noPrice') : money(p.price, p.currency)}
      {p.max != null && p.max !== p.price ? ' – ' + num(p.max) : ''}
    </bdi>
  )
}
function Star({ p }) {
  const { t, run, mutate } = useApp()
  return (
    <IconBtn
      className={'star ' + (p.saved ? 'marked' : '')}
      label={t(p.saved ? 'unsave' : 'saveItem')}
      icon={Bookmark}
      onClick={() =>
        run(() => mutate('mark', { id: p.id, saved: !p.saved }), t(p.saved ? 'unsave' : 'saved'))
      }
    />
  )
}
function Classification({ p }) {
  const { state, t } = useApp()
  const status = classify(p, state.user.prefs.rule)
  return (
    <Tag tone={status === 'yes' ? 'ok' : status === 'pending' ? 'amber' : ''}>
      {t({ yes: 'whiteLabel', no: 'notWhite', pending: 'pending' }[status])}
    </Tag>
  )
}
function Detail({ p, close }) {
  const { t, lang, num, date, run, mutate, go } = useApp()
  return (
    <Modal title={t('details')} wide close={close}>
      <div className="product-detail">
        <div className="detail-img">
          <ProductImage product={p} />
        </div>
        <div className="stack compact">
          <div className="row spread">
            <h2 dir="auto">{prodName(p, lang)}</h2>
            <Star p={p} />
          </div>
          <div className="price">
            <Prices p={p} />
          </div>
          <div className="rows">
            <Pair label={t('category')}>{t(p.category)}</Pair>
            <Pair label={t('source')}>
              {p.source}
              {p.sample ? ' · ' + t('sample') : ''}
            </Pair>
            <Pair label={t('sourceId')}>{p.sourceId}</Pair>
            <Pair label={t('sourceTime')}>{date(p.sourceTime)}</Pair>
            <Pair label={t('moq')}>{num(p.moq)}</Pair>
            <Pair label={t('spec')}>{productSpec(p, lang)}</Pair>
            {!!p.tiers?.length && (
              <Pair label={t('tierPrices')}>
                <div>
                  {p.tiers.map((x) => (
                    <div key={x.min}>
                      {num(x.min)}+ · {num(x.price, 4)} {p.currency}
                    </div>
                  ))}
                </div>
              </Pair>
            )}
            {!!p.gallery?.length && (
              <div className="row wrap">
                {p.gallery.map((url) => (
                  <a href={url} key={url} target="_blank" rel="noreferrer">
                    <img
                      width="48"
                      height="48"
                      style={{ objectFit: 'cover' }}
                      referrerPolicy="no-referrer"
                      alt={p.name}
                      src={url}
                    />
                  </a>
                ))}
              </div>
            )}
            <Pair label={t('brandField')}>
              {p.brand === '' ? t('noBrand') : p.sample && p.brand ? t('sampleBrand') : p.brand}
            </Pair>
            <Pair label={t('oem')}>{p.oem == null ? '—' : t(p.oem ? 'yes' : 'no')}</Pair>
            {p.reason && <Pair label={t('reason')}>{p.sample ? t(p.reason) : p.reason}</Pair>}
          </div>
          <External href={p.url} />
          {p.source === '1688' && (
            <>
              <div className="row">
                <b>{t('review')}</b>
                <Classification p={p} />
                {p.review && <small>{t('reviewed')}</small>}
              </div>
              <div className="row wrap">
                {[
                  ['yes', 'whiteLabel'],
                  ['no', 'notWhite'],
                  ['', 'autoRule'],
                ].map(([k, label]) => (
                  <Button
                    key={k}
                    className="sm"
                    variant={p.review === k ? 'secondary' : ''}
                    onClick={() => run(() => mutate('mark', { id: p.id, review: k }), t('saveDone'))}
                  >
                    {t(label)}
                  </Button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
      <div className="row wrap end modal-footer">
        {['capture', 'manual'].includes(p.channel) && (
          <ConfirmRemove kind="product" id={p.id} onDone={close} />
        )}
        <Button onClick={() => go('advisor', p)}>{t('advisor')}</Button>
        <Button onClick={() => go('noon', p)}>{t('noon')}</Button>
        <Button icon={ImagePlus} onClick={() => go('studio', p)}>
          {t('toStudio')}
        </Button>
        <Button variant="primary" icon={Calculator} onClick={() => go('cost', p)}>
          {t('toCalc')}
        </Button>
      </div>
    </Modal>
  )
}
export default function Catalog({ page }) {
  const { state, t, num, lang, date, mutate, run, go } = useApp()
  const [modal, setModal] = useState(null)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [sort, setSort] = useState(page === 'library' ? 'sortNew' : 'sortScore')
  const [filter, setFilter] = useState(page === 'supply' ? 'yes' : 'all')
  const [busy, setBusy] = useState(false)
  const { cfg, catalog } = state
  const supply = page === 'supply',
    library = page === 'library',
    hot = page === 'hot'
  const [offset, jump] = useState(0)
  const [result, setResult] = useState(null),
    [error, setError] = useState('')
  const [term, search] = useState('')
  const [attempt, retry] = useState(0)
  const queryKey = JSON.stringify({ view: page, filter, category, sort, query: term, offset })
  const [detail, remember] = useState(null)
  useEffect(() => {
    if (query.slice(0, 300) === term) return
    const timer = setTimeout(() => {
      jump(0)
      search(query.slice(0, 300))
    }, 180)
    return () => clearTimeout(timer)
  }, [query, term])
  useEffect(() => {
    let active = true
    setError('')
    api('catalogPage', JSON.parse(queryKey))
      .then((value) => {
        if (!active) return
        setResult({ ...value, key: queryKey, version: catalog.revision })
      })
      .catch((e) => {
        if (active) setError(e.code || 'offline')
      })
    return () => {
      active = false
    }
  }, [queryKey, catalog.revision, attempt])
  const ready = result?.key === queryKey
  const selected = ready ? result.items : []
  const base = ready ? result.base : 0
  const total = ready ? result.total : 0
  const current = ready ? result.offset : 0
  const onPage = selected.find((p) => p.id === modal)
  const curr = onPage || (detail?.id === modal ? detail : null)
  useEffect(() => {
    if (!modal || modal !== detail?.id || !ready || onPage || result?.version !== catalog.revision) return
    let active = true
    api('detail', { kind: 'product', id: modal })
      .then((row) => {
        if (active) remember(row)
      })
      .catch(() => {
        if (active) setModal(null)
      })
    return () => {
      active = false
    }
  }, [modal, ready, !!onPage, result?.version, catalog.revision])
  const m = (zh, ar) => (lang === 'ar' ? ar : zh)
  const move = (pos) => {
    jump(pos)
    window.scrollTo(0, 0)
  }
  const pager = total > 24 && (
    <nav className="row wrap catalog-pager" aria-label={m('商品分页', 'صفحات المنتجات')}>
      <Button disabled={!current} onClick={() => move(Math.max(0, current - 24))}>
        {m('上一页', 'السابق')}
      </Button>
      <span dir="auto">
        {num(current + 1)}–{num(current + selected.length)} / {num(total)}
      </span>
      <Button disabled={current + 24 >= total} onClick={() => move(current + 24)}>
        {m('下一页', 'التالي')}
      </Button>
    </nav>
  )
  const close = () => setModal(null)
  const load = () =>
    run(async () => {
      setBusy(true)
      try {
        await mutate('refresh', { name: page })
      } finally {
        setBusy(false)
      }
    }, t('success'))
  const status = state.connections.find((c) => c.name === page)
  function inspect(p) {
    remember(p)
    setModal(p.id)
    if (p.unread) run(() => mutate('mark', { id: p.id, read: true }))
  }
  const filters = hot
    ? ['all', 'unread']
    : supply
      ? [['yes', t('whiteLabel')], 'pending', ['no', t('notWhite')], 'all']
      : [['all', t('allProducts')], 'saved']
  const showSample = ready && result.samples
  return (
    <Page
      title={t(page)}
      actions={
        <>
          {cfg[page] && (
            <Button icon={RefreshCw} busy={busy} onClick={load}>
              {t('refresh')}
            </Button>
          )}
          {!hot && (
            <Export
              kind="product"
              catalog={JSON.parse(queryKey)}
              count={term === query.slice(0, 300) && !error ? total : 0}
            />
          )}
          <Button icon={Upload} variant={library ? 'primary' : ''} onClick={() => setModal('import')}>
            {t('import')}
          </Button>
          {!library && (
            <Button icon={SlidersHorizontal} variant="primary" onClick={() => setModal('prefs')}>
              {t(supply ? 'rules' : 'subscriptions')}
            </Button>
          )}
        </>
      }
    >
      {status?.error && (
        <Notice error>
          {t(status.error)} · {t('feedError')}{' '}
          <Button className="sm" onClick={load}>
            {t('retry')}
          </Button>
        </Notice>
      )}
      <div className="catalog-tools">
        <div className="row wrap spread">
          <Tabs
            items={filters}
            value={filter}
            onChange={(v) => {
              jump(0)
              setFilter(v)
            }}
          />
          <div className="row wrap">
            <Filter value={query} set={setQuery} placeholder={t('productSearch')} />
            <Select
              aria-label={t('sortNew')}
              value={sort}
              items={['sortScore', 'sortNew', 'sortPrice']}
              onChange={(v) => {
                jump(0)
                setSort(v)
              }}
            />
          </div>
        </div>
        <div className="row wrap categories">
          {['all', ...categories].map((k) => (
            <button
              key={k}
              className={category === k ? 'active' : ''}
              onClick={() => {
                jump(0)
                setCategory(k)
              }}
            >
              {t(k)}
            </button>
          ))}
        </div>
      </div>
      <div className="row spread wrap counts">
        <div className="row wrap">
          <b>{t('count', { n: num(total) })}</b>
          {showSample && <small>{t('sampleNote')}</small>}
          {status?.success && (
            <small>
              {t('updated')} {date(status.success)}
            </small>
          )}
        </div>
        {pager}
        {hot && catalog.unread > 0 && (
          <Button variant="link" icon={Check} onClick={() => run(() => mutate('readAll'))}>
            {t('readAll')}
          </Button>
        )}
      </div>
      {error ? (
        <Notice error>
          {t(error)} <Button onClick={() => retry((v) => v + 1)}>{t('retry')}</Button>
        </Notice>
      ) : !ready ? (
        <div role="status" className="panel">
          {m('正在读取商品…', 'جارٍ تحميل المنتجات…')}
        </div>
      ) : selected.length ? (
        <div className="cards catalog-grid" data-total={total} data-offset={current}>
          {selected.map((p) => (
            <article className="item" key={p.id}>
              <div className="photo-wrap">
                <button
                  className={'photo ' + (p.sample ? p.image : '')}
                  aria-label={prodName(p, lang)}
                  onClick={() => inspect(p)}
                >
                  <ProductImage product={p} />
                </button>
                <div className="photo-tags">
                  {p.sample && <Tag>{t('sample')}</Tag>}
                  {supply && <Classification p={p} />}
                </div>
                <Star p={p} />
              </div>
              <div className="item-text">
                <div className="row spread">
                  <button className="product-name" dir="auto" onClick={() => inspect(p)}>
                    {prodName(p, lang)}
                  </button>
                  {p.score != null && (
                    <span className="score" title={t('score')}>
                      <Flame size={14} fill="currentColor" />
                      {num(p.score)}
                    </span>
                  )}
                </div>
                <div className="row wrap spread">
                  <span className="price">
                    <Prices p={p} />
                  </span>
                  <small>{t(p.category)}</small>
                </div>
                <div className="reason">
                  {supply ? (
                    <>
                      {t('moq')} {num(p.moq)} · {productSpec(p, lang)}
                    </>
                  ) : p.reason ? (
                    p.sample ? (
                      t(p.reason)
                    ) : (
                      p.reason
                    )
                  ) : (
                    productSpec(p, lang)
                  )}
                </div>
                <div className="row spread footer">
                  <small title={date(p.sourceTime)}>
                    <bdi>{p.source}</bdi> · {date(p.sourceTime, true)}
                  </small>
                  <Button variant="link" icon={Calculator} onClick={() => go('cost', p)}>
                    {t('toCalc')}
                  </Button>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="panel">
          <Empty
            icon={base ? ListFilter : Inbox}
            title={t(base.length ? 'noMatches' : 'noProducts')}
            text={!base ? t(supply ? 'startSupply' : hot ? 'startHot' : 'startCatalog') : null}
          >
            {!base && !catalog.samples && (
              <Button
                variant="primary"
                icon={PackagePlus}
                onClick={() => run(() => mutate('examples'), t('examplesInfo'))}
              >
                {t('loadExamples')}
              </Button>
            )}
            {base > 0 && (
              <Button
                onClick={() => {
                  jump(0)
                  setFilter('all')
                  setQuery('')
                  setCategory('all')
                }}
              >
                {t('reset')}
              </Button>
            )}
          </Empty>
        </div>
      )}
      {modal === 'prefs' && <Preferences {...{ supply, close }} />}
      {modal === 'import' && <Import close={close} />}
      {curr && <Detail p={curr} close={close} />}
    </Page>
  )
}

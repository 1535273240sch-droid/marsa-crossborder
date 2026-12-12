import { useState } from 'react'
import {
  History,
  Save,
  Plus,
  RefreshCw,
  Box,
  Truck,
  Coins,
  ChartNoAxesColumn,
  ChevronRight,
} from 'lucide-react'
import {
  useApp,
  Button,
  IconBtn,
  Page,
  Select,
  Input,
  Pair,
  Notice,
  Empty,
  Modal,
  Tag,
  Export,
  ConfirmRemove,
} from './base.jsx'
import { api } from '../client.mjs'
import { calculate, starting, currencies, convert, lengthUnits, massUnits } from '../domain.mjs'
import { prodName } from './Catalog.jsx'
import { unitForQuantity } from '../domain.mjs'
function initial(product, lang) {
  return product
    ? {
        ...starting,
        price: unitForQuantity(product, product.moq ?? product.tiers?.[0]?.min ?? 1) ?? '',
        qty: product.moq ?? product.tiers?.[0]?.min ?? 1,
        from: product.currency || 'CNY',
        name: prodName(product, lang),
        productId: product.id,
        priceSource: product.source,
        priceTime: product.sourceTime,
        sample: product.sample,
      }
    : { ...starting }
}
export default function Calculator({ product }) {
  const { t, num, money, date, state, lang, run, mutate } = useApp()
  const [v, set] = useState(() => initial(product, lang))
  const [attempt, attempted] = useState(false),
    [history, show] = useState(false),
    [busy, setBusy] = useState(false),
    [fetching, setFetch] = useState(false)
  const linked = state.products.find((p) => p.id === v.productId)
  const result = calculate(v)
  const valid = !Object.keys(result.errors).length
  const same = v.from === v.to
  const setOne = (key, value) => {
    const extra = {}
    if (key === 'qty' && linked?.tiers?.length && linked.currency === v.from)
      extra.price = unitForQuantity(linked, value) ?? ''
    if (key === 'lengthUnit')
      for (const k of ['length', 'width', 'height'])
        extra[k] = convert(v[k], v.lengthUnit, value, lengthUnits)
    if (key === 'weightUnit') extra.weight = convert(v.weight, v.weightUnit, value, massUnits)
    if (key === 'from' || key === 'to')
      Object.assign(extra, { rate: '', rateTime: null, rateSource: 'manual', provider: null })
    if (key === 'price' || key === 'from')
      Object.assign(extra, { priceSource: 'manual', priceTime: new Date().toISOString(), productId: null })
    if (key === 'rate')
      Object.assign(extra, { rateSource: 'manual', rateTime: new Date().toISOString(), provider: null })
    set({ ...v, ...extra, [key]: value })
  }
  const bind = (key) => ({ value: v[key] ?? '', onChange: (x) => setOne(key, x), label: t(key), name: key })
  function input(k, unit, label) {
    return (
      <Input
        {...bind(k)}
        label={label || t(k)}
        error={(attempt || v[k] !== '') && result.errors[k]}
        unit={unit}
        inputMode="decimal"
        dir="ltr"
        placeholder={k === 'sale' ? t('optional') : '—'}
      />
    )
  }
  function load(sheet) {
    set(sheet)
    attempted(false)
    show(false)
  }
  async function quote(daily = false) {
    const { from, to } = v
    setFetch(true)
    try {
      const { rate, rateSource, rateTime, provider } = await api('quote', {
        from,
        to,
        daily: daily === true,
      })
      set((prev) =>
        prev.from === from && prev.to === to ? { ...prev, rate, rateSource, rateTime, provider } : prev,
      )
    } finally {
      setFetch(false)
    }
  }
  async function save() {
    attempted(true)
    if (!valid || !v.name.trim()) return
    setBusy(true)
    try {
      const saved = await mutate('saveSheet', v)
      load(saved)
      run(() => true, t('saveDone'))
    } finally {
      setBusy(false)
    }
  }
  const amt = (k, c = v.from) => (valid ? money(result[k], c) : '—')
  const kg = (k) => (valid ? num(result[k], 5) + ' kg' : '—')
  return (
    <Page
      title={t('cost')}
      actions={
        <>
          <Button icon={Plus} onClick={() => load({ ...starting })}>
            {t('newSheet')}
          </Button>
          <Button icon={History} onClick={() => show(true)}>
            {t('history')} ({num(state.sheets.length)})
          </Button>
        </>
      }
    >
      <div className="calc-layout">
        <div className="stack">
          <section className="panel stack">
            <h2>
              <Box />
              {t('calcTitle')}
            </h2>
            <Input
              {...bind('name')}
              label={t('sheetName')}
              maxLength="140"
              error={attempt && !v.name.trim() ? 'needName' : ''}
            />
            {(v.sample || v.priceSource) && (
              <div className="row wrap">
                {v.sample && <Tag tone="amber">{t('sample')}</Tag>}
                <small>
                  {t('source')} · {v.priceSource === 'manual' ? t('manual') : v.priceSource} ·{' '}
                  {date(v.priceTime)}
                </small>
              </div>
            )}
            <div className="grid three">
              <Select {...bind('from')} items={currencies} />
              {input('price', v.from)}
              {input('qty')}
            </div>
            {!!linked?.tiers?.length && (
              <small>
                {t('tierPrices')} ·{' '}
                {linked.tiers.map((x) => num(x.min) + '+ ' + money(x.price, linked.currency)).join(' / ')}
              </small>
            )}
            <div className="grid three">
              <Select {...bind('lengthUnit')} items={Object.keys(lengthUnits)} />
              <Select {...bind('weightUnit')} items={Object.keys(massUnits)} />
              {input('weight', v.weightUnit)}
            </div>
            <div className="grid three">
              {input('length', v.lengthUnit)}
              {input('width', v.lengthUnit)}
              {input('height', v.lengthUnit)}
            </div>
            <small>{t('packageHint')}</small>
          </section>
          <section className="panel stack">
            <h2>
              <Truck />
              {t('rates')}
            </h2>
            <div className="grid two">
              {input('divisor')}
              <Select
                {...bind('step')}
                items={[['0', t('exact')], ...['0.01', '0.1', '0.5', '1'].map((v) => [v, num(v)])]}
              />
            </div>
            <div className="grid three">
              {input('perKg', v.from)}
              {input('base', v.from)}
              {input('minimum', v.from)}
            </div>
            <small>
              {t('pricingHint')} {t('formula')}
            </small>
          </section>
          <section className="panel stack">
            <h2>
              <Coins />
              {t('exchange')}
            </h2>
            <div className="grid two">
              <Select {...bind('to')} items={currencies} />
              {same ? (
                <Input label={t('rate')} value="1" disabled />
              ) : (
                input('rate', v.to, '1 ' + v.from + ' =')
              )}
            </div>
            <div className="row spread wrap">
              <small>
                {t('source')} · {same ? t('equal') : v.provider || t('manual')}{' '}
                {!same && v.rateTime && ' · ' + date(v.rateTime)}
              </small>
              {!same && (
                <div className="stack compact">
                  <Button icon={RefreshCw} busy={fetching} onClick={() => run(() => quote(true))}>
                    {t('dailyRate')}
                  </Button>
                  <a
                    className="guide-link"
                    href="https://www.exchangerate-api.com"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Rates By Exchange Rate API
                  </a>
                </div>
              )}
              {state.cfg.exchange && !same && (
                <Button icon={RefreshCw} busy={fetching} onClick={() => run(quote)}>
                  {t('getRate')}
                </Button>
              )}
            </div>
          </section>
          <section className="panel stack">
            <h2>
              <ChartNoAxesColumn />
              {t('additional')}
            </h2>
            <div className="grid two">
              {input('other', v.from, t('extra'))}
              {input('duty', '%')}
              {input('commission', '%')}
              {input('sale', v.to)}
            </div>
          </section>
        </div>
        <aside className="panel stack cost-result">
          <h2>{t('summary')}</h2>
          <div className="total-block">
            <span>{t('converted')}</span>
            <strong dir="auto">{amt('converted', v.to)}</strong>
            <div>
              {t('unit')} <bdi>{amt('unit', v.to)}</bdi>
            </div>
          </div>
          {!valid && <small>{t('completeFields')}</small>}
          <div className="rows">
            <Pair label={t('volume')}>{valid ? num(result.volume, 8) + ' m³' : '—'}</Pair>
            <Pair label={t('actual')}>{kg('actual')}</Pair>
            <Pair label={t('dimensional')}>{kg('dimensional')}</Pair>
            <Pair strong label={t('charge')}>
              {kg('charge')}
            </Pair>
          </div>
          <div className="rows">
            {['goods', 'freight', 'tax', 'other', 'total'].map((k) => (
              <Pair strong={k === 'total'} key={k} label={t(k === 'other' ? 'extra' : k)}>
                {amt(k)}
              </Pair>
            ))}
          </div>
          <div className="rows">
            <Pair label={t('breakEven')}>{amt('breakEven', v.to)}</Pair>
            {Number(v.sale) > 0 && (
              <>
                <Pair label={t('revenue')}>{amt('revenue', v.to)}</Pair>
                <Pair label={t('fees')}>{amt('fees', v.to)}</Pair>
                <Pair label={t('profit')} strong>
                  <span className={result.profit < 0 ? 'negative' : 'positive'}>{amt('profit', v.to)}</span>
                </Pair>
                <Pair label={t('margin')}>{valid ? num(result.margin, 2) + '%' : '—'}</Pair>
              </>
            )}
          </div>
          {attempt && !valid && <Notice error>{t('completeFields')}</Notice>}
          <Button icon={Save} variant="primary" busy={busy} onClick={() => run(save)}>
            {t('saveSheet')}
          </Button>
        </aside>
      </div>
      {history && (
        <Modal title={t('history')} close={() => show(false)}>
          <div className="stack">
            <Export kind="sheet" ids={state.sheets.map((s) => s.id)} />
            {!state.sheets.length ? (
              <Empty />
            ) : (
              state.sheets.map((sheet) => (
                <div className="history-line" key={sheet.id}>
                  <button onClick={() => load(sheet)}>
                    <bdi>{sheet.name}</bdi>
                    <small>
                      {money(sheet.result.converted, sheet.to)} · {date(sheet.updated)}
                    </small>
                  </button>
                  <IconBtn
                    label={t('edit')}
                    icon={ChevronRight}
                    className="mirror"
                    onClick={() => load(sheet)}
                  />
                  <ConfirmRemove
                    kind="sheet"
                    id={sheet.id}
                    onDone={() => v.id === sheet.id && load({ ...starting })}
                  />
                </div>
              ))
            )}
          </div>
        </Modal>
      )}
    </Page>
  )
}

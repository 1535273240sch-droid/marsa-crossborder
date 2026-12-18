import { extractInsightPage } from '../insight-page.mjs'
import { readNoonPage } from '../noon-page.mjs'
import { useState, useEffect } from 'react'
import {
  Radar,
  Sparkles,
  ArrowUpRight,
  ScanLine,
  BookmarkPlus,
  Calculator,
  Truck,
  Images,
  ChevronRight,
} from 'lucide-react'
import {
  useApp,
  Brand,
  SwitchLang,
  Select,
  Input,
  Button,
  Notice,
  Tabs,
  Pair,
  ProductImage,
} from './base.jsx'
import {
  currencies,
  categories,
  convert,
  lengthUnits,
  massUnits,
  cleanProductUrl,
  safeUrl,
  numberOrNull,
} from '../domain.mjs'
import { api, openApp } from '../client.mjs'
import { readPage } from '../capture.mjs'
function Quick() {
  const { t, money, num } = useApp()
  const [v, set] = useState({ sale: '', cost: '', freight: '0', commission: '0', currency: 'SAR' })
  const valid =
    ['sale', 'cost', 'freight', 'commission'].every((k) => numberOrNull(v[k]) !== null) &&
    Number(v.commission) <= 100 &&
    Number(v.sale) > 0
  const profit = v.sale * (1 - v.commission / 100) - Number(v.cost) - Number(v.freight)
  return (
    <div className="stack">
      <Select
        label={t('currency')}
        value={v.currency}
        onChange={(currency) => set({ ...v, currency })}
        items={currencies}
      />
      <div className="grid two">
        {['sale', 'cost', 'freight', 'commission'].map((k) => (
          <Input
            key={k}
            inputMode="decimal"
            label={t(k === 'cost' ? 'calcQuick' : k)}
            value={v[k]}
            onChange={(x) => set({ ...v, [k]: x })}
            unit={k === 'commission' ? '%' : v.currency}
          />
        ))}
      </div>
      <Pair label={t('profit')} strong>
        {valid ? money(profit, v.currency) : '—'}
      </Pair>
      <Pair label={t('margin')}>{valid ? num((100 * profit) / v.sale, 2) + '%' : '—'}</Pair>
      <Button icon={Calculator} onClick={() => openApp('cost')}>
        {t('cost')}
      </Button>
    </div>
  )
}
function Units() {
  const { t, num } = useApp()
  const [value, set] = useState('1'),
    [type, choose] = useState('massValue'),
    [unit, change] = useState('kg')
  const units = type === 'massValue' ? massUnits : lengthUnits
  return (
    <div className="stack">
      <Select
        value={type}
        items={['massValue', 'lengthValue']}
        onChange={(k) => {
          choose(k)
          change(k === 'massValue' ? 'kg' : 'cm')
        }}
        aria-label={t('unitTool')}
      />
      <div className="grid two">
        <Input value={value} inputMode="decimal" label={t('value')} onChange={set} />
        <Select
          label={t(type === 'massValue' ? 'weightUnit' : 'lengthUnit')}
          value={unit}
          items={Object.keys(units)}
          onChange={change}
        />
      </div>
      {Object.keys(units).map((k) => (
        <Pair key={k} label={k}>
          {numberOrNull(value) === null ? '—' : num(convert(value, unit, k, units), 7)}
        </Pair>
      ))}
    </div>
  )
}
function MarketTable() {
  const { t, num, lang } = useApp()
  const [batch, set] = useState(null),
    [country, choose] = useState('SA'),
    [from, start] = useState(''),
    [to, end] = useState('')
  const [error, fail] = useState(''),
    [busy, working] = useState(false)
  async function grab() {
    working(true)
    fail('')
    set(null)
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
      const [result] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: extractInsightPage,
      })
      if (!result?.result?.matrix) fail(t('insightPage'))
      else set(result.result)
    } catch {
      fail(t('insightPage'))
    } finally {
      working(false)
    }
  }
  async function save() {
    working(true)
    fail('')
    try {
      await api('insights', {
        op: 'import',
        country,
        lang,
        from,
        to,
        source: batch.source,
        matrix: batch.matrix,
        demo: false,
        confirm: true,
      })
      set(null)
      await chrome.tabs.create({
        url: chrome.runtime.getURL('index.html?market=' + country + '&mode=real#insights'),
      })
    } catch (e) {
      fail(t(e.code || 'internal', e.detail))
    } finally {
      working(false)
    }
  }
  return (
    <div className="stack compact">
      <Button icon={Radar} data-insight="capture-page" onClick={grab} busy={busy}>
        {t('insightGrab')}
      </Button>
      {error && <Notice error>{error}</Notice>}
      {batch && (
        <>
          <small>{t('insightHint')}</small>
          <bdi>
            {batch.source === 'noon_ads' ? 'NOON Ads' : 'NOON Search'} · {num(batch.matrix.length - 1)}
          </bdi>
          <small dir="auto">{batch.matrix[0].join(' · ')}</small>
          <Select value={country} onChange={choose} items={['SA', 'AE']} aria-label={t('country')} />
          <Input type="date" label={t('insightFrom')} value={from} onChange={start} />
          <Input type="date" label={t('insightTo')} value={to} onChange={end} />
          <Button
            variant="primary"
            data-insight="save-page"
            disabled={!from || !to || from > to || busy}
            onClick={save}
          >
            {t('insightSave')}
          </Button>
        </>
      )}
    </div>
  )
}
function Capture() {
  const { t, num, state, mutate } = useApp()
  const [items, setItems] = useState([]),
    [index, change] = useState(0),
    [error, setError] = useState(''),
    [msg, notify] = useState(''),
    [busy, loading] = useState(false)
  const p = items[index]
  const [seller, context] = useState(null)
  useEffect(() => {
    chrome.tabs
      .query({ active: true, currentWindow: true })
      .then(([tab]) => {
        if (/^https:\/\/[a-z0-9-]+\.noon\.partners\//i.test(tab?.url || '')) context({ page: 'nPanel' })
      })
      .catch(() => {})
  }, [])
  async function inspect() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
      const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readNoonPage })
      context(res.result || { page: 'nPanel', unknown: true })
    } catch {
      context({ page: 'nPanel', unknown: true })
    }
  }
  function manual() {
    setItems([
      {
        manual: true,
        name: '',
        url: '',
        source: '',
        sourceId: '',
        price: '',
        max: '',
        image: '',
        currency: '',
        category: 'other',
        spec: '',
      },
    ])
    change(0)
    setError('')
    notify('')
  }
  async function grab() {
    loading(true)
    setError('')
    notify('')
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
      const [data] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readPage })
      const products = data.result.map((row) => ({
        ...row,
        url: cleanProductUrl(row.url),
        image: /^http:\/\/127\.0\.0\.1:47821\/examples\/[a-z]+\.jpg$/.test(row.image)
          ? new URL(row.image).pathname.slice(1)
          : safeUrl(row.image, true),
        currency: currencies.includes(row.currency) ? row.currency : '',
      }))
      setItems(products)
      change(0)
      if (!products.length) setError('wrongPage')
    } catch {
      setError('captureFail')
    } finally {
      loading(false)
    }
  }
  function bind(k) {
    return {
      label: t(k),
      value: p[k],
      onChange: (value) => setItems(items.map((o, i) => (i === index ? { ...o, [k]: value } : o))),
    }
  }
  async function save(all = false) {
    loading(true)
    setError('')
    notify('')
    try {
      const selected = all ? items : [p]
      const invalid = selected.findIndex(
        (v) =>
          !v.name.trim() ||
          !v.source.trim() ||
          (!v.sourceId && !cleanProductUrl(v.url)) ||
          (v.price && !v.currency) ||
          (v.url && !safeUrl(v.url)),
      )
      if (invalid >= 0) {
        if (all) change(invalid)
        setError('invalid')
        return
      }
      const out = await mutate('capture', {
        items: selected.map((v) => ({
          ...v,
          image: v.image.startsWith('examples/') ? 'http://127.0.0.1:47821/' + v.image : v.image,
        })),
      })
      notify(
        out.inserted && !all
          ? t('captured')
          : t('importResult', { n: num(out.inserted), m: num(out.updated) }),
      )
    } catch (e) {
      if (all && e.detail?.row) change(e.detail.row - 1)
      setError(e.code)
    } finally {
      loading(false)
    }
  }
  const latest = state.products.filter((x) => x.channel === 'capture').slice(0, 3)
  return (
    <div className="stack compact">
      {seller && (
        <section className="stack compact noon-context">
          <h3>NOON · {t(seller.page)}</h3>
          <small>{t('nPage')}</small>
          <Button variant="primary" icon={ScanLine} onClick={inspect}>
            {t('nRead')}
          </Button>
          {(seller.unknown || seller.denied || seller.busy) && (
            <Notice error>{t(seller.denied ? 'forbidden' : seller.busy ? 'loading' : 'nNoTable')}</Notice>
          )}
          {seller.cols && (
            <>
              <small>{seller.cols.join(' · ')}</small>
              <b>
                {t('nRows')} {seller.count}
              </b>
              {seller.needsAttention != null && (
                <small>
                  {t('nUnknown')} · {seller.needsAttention}
                </small>
              )}
            </>
          )}
          <MarketTable />
          <Button onClick={() => openApp('noon')}>{t('noon')}</Button>
          <Button onClick={() => openApp(seller.page === 'nOrder' ? 'shipping' : 'cost')}>
            {t(seller.page === 'nOrder' ? 'shipping' : 'cost')}
          </Button>
        </section>
      )}
      <p>{t('grabHint')}</p>
      <div className="row">
        <Button className="grow" variant="primary" icon={ScanLine} onClick={grab} busy={busy}>
          {t('grab')}
        </Button>
        <Button onClick={manual}>{t('manualProduct')}</Button>
      </div>
      {error && <Notice error>{t(error, { row: num(index + 1) })}</Notice>}
      {msg && <Notice>{msg}</Notice>}
      {p ? (
        <>
          <div className="row">
            {p.image && (
              <div className="mini">
                <ProductImage product={p} />
              </div>
            )}
            <bdi>{p.source}</bdi>
            {p.sourceId && <small>{p.sourceId}</small>}
          </div>
          {items.length > 1 && (
            <>
              <Select
                label={t('detected', { n: num(items.length) })}
                items={items.map((v, i) => [i, v.name])}
                value={index}
                onChange={(x) => {
                  change(Number(x))
                  setError('')
                  notify('')
                }}
              />
              <small>{t('bulkHint')}</small>
            </>
          )}
          {(!!p.gallery?.length || !!p.tiers?.length) && (
            <small>{t('detectedDetails', { n: p.gallery.length, m: p.tiers.length })}</small>
          )}
          {p.manual && (
            <>
              <div className="grid two">
                <Input {...bind('source')} />
                <Input {...bind('sourceId')} />
              </div>
              <Input {...bind('url')} label={t('sourceLink')} />
            </>
          )}
          <Input {...bind('name')} />
          <div className="grid three">
            <Input {...bind('price')} inputMode="decimal" />
            <Input {...bind('max')} inputMode="decimal" label={t('highPrice')} />
            <Select {...bind('currency')} items={[['', '—'], ...currencies]} />
          </div>
          <div className="grid two">
            <Select {...bind('category')} items={categories} />
            <Input {...bind('spec')} />
          </div>
          <div className="row">
            <Button
              className="grow"
              icon={BookmarkPlus}
              variant="secondary"
              disabled={busy}
              onClick={() => save()}
            >
              {t('addLibrary')}
            </Button>
            {items.length > 1 && (
              <Button variant="primary" disabled={busy} onClick={() => save(true)}>
                {t('saveAll', { n: num(items.length) })}
              </Button>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="row wrap shortcuts">
            {[
              ['insights', Radar],
              ['advisor', Sparkles],
              ['cost', Calculator],
              ['shipping', Truck],
              ['studio', Images],
            ].map(([k, icon]) => (
              <Button key={k} icon={icon} onClick={() => openApp(k)}>
                {t(k)}
              </Button>
            ))}
          </div>
          {!!latest.length && (
            <>
              <h3>{t('recent')}</h3>
              {latest.map((row) => (
                <button key={row.id} className="recent" onClick={() => openApp('library')}>
                  <span>{row.name}</span>
                  <ChevronRight size={16} className="mirror" />
                </button>
              ))}
            </>
          )}
        </>
      )}
    </div>
  )
}
export default function Popup() {
  const { t } = useApp()
  const [current, set] = useState('capture')
  return (
    <main className="popup stack">
      <div className="row spread">
        <Brand />
        <SwitchLang />
      </div>
      <Tabs items={['capture', 'unitTool', 'profitTool']} value={current} onChange={set} />
      {current === 'capture' ? <Capture /> : current === 'unitTool' ? <Units /> : <Quick />}
      <Button icon={ArrowUpRight} variant="link" onClick={() => openApp('hot')}>
        {t('openApp')}
      </Button>
    </main>
  )
}

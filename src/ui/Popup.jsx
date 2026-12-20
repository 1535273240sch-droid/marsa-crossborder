import { extractInsightPage } from '../insight-page.mjs'
import { readNoonPage } from '../noon-page.mjs'
import NoonSession from './NoonSession.jsx'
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
  download,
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
  csv,
} from '../domain.mjs'
import { api, openApp, popup } from '../client.mjs'
import { loadDrafts, changeDrafts, exportDrafts, draftKey } from '../local-drafts.mjs'
import { readPage } from '../capture.mjs'
function Quick({ standalone }) {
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
      {!standalone && (
        <Button icon={Calculator} onClick={() => openApp('cost')}>
          {t('cost')}
        </Button>
      )}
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
function MarketTable({ standalone }) {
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
          {standalone ? (
            <Button
              onClick={() => {
                const [keys, ...rows] = batch.matrix
                download(
                  'MARSA-' + batch.source + '.csv',
                  csv(
                    rows.map((row) => Object.fromEntries(keys.map((key, i) => [key, row[i]]))),
                    keys,
                  ),
                )
              }}
            >
              {t('export')}
            </Button>
          ) : (
            <>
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
        </>
      )}
    </div>
  )
}
function SellerPreview({ seller, inspect }) {
  const { lang, t, num, state } = useApp()
  const m = (zh, ar) => (lang === 'ar' ? ar : zh)
  const label = {
    sales: m('销售额', 'المبيعات'),
    adSales: m('广告销售额', 'مبيعات الإعلانات'),
    live: m('在售 SKU', 'المنتجات النشطة'),
    units: m('销量', 'الوحدات المباعة'),
    impressions: m('商品曝光', 'مرات الظهور'),
    conversion: m('转化率', 'معدل التحويل'),
    pending: m('待处理订单', 'الطلبات المعلقة'),
    returns: m('退货列表总数', 'عدد المرتجعات'),
    entity: m('主体资质', 'الكيان القانوني'),
    product: m('添加商品', 'إضافة منتجات'),
    fulfillment: m('设置履约', 'إعداد الشحن'),
    count: t('nRows'),
    needsAttention: m('需检查的商品', 'منتجات للمراجعة'),
    market: m('可进入站点', 'الأسواق المتاحة'),
  }
  const title =
    {
      welcome: m('店铺入口', 'المتاجر'),
      dashboard: m('店铺仪表盘', 'لوحة المتجر'),
      guide: m('入驻进度', 'إعداد المتجر'),
      returns: m('客户退货', 'المرتجعات'),
      adsSetup: m('广告入门', 'إعداد الإعلانات'),
      chooseMarket: m('选择分析站点', 'اختيار السوق'),
      warehouses: m('仓库', 'المستودعات'),
      finance: m('财务', 'المالية'),
      reports: m('报表', 'التقارير'),
    }[seller.view] || t(seller.page)
  const money = seller.country === 'SA' ? 'SAR' : seller.country === 'AE' ? 'AED' : ''
  const rows = Object.entries({
    ...seller.metrics,
    ...seller.checks,
    ...(seller.markets ? { market: seller.markets.join(' / ') } : {}),
    ...(seller.count != null ? { count: seller.count } : {}),
    ...(seller.needsAttention != null ? { needsAttention: seller.needsAttention } : {}),
  }).map(([id, raw]) => {
    const unit = ['sales', 'adSales'].includes(id) ? money : id === 'conversion' ? '%' : ''
    const value = raw === 'complete' ? m('已完成', 'مكتمل') : raw === 'required' ? m('必填', 'مطلوب') : raw
    return { id, unit, value, name: label[id] }
  })
  function exportSummary() {
    const time = seller.at
    download(
      'MARSA-NOON-' + (seller.country || 'page') + '-' + time.replace(/[:.]/g, '-') + '.csv',
      csv(
        rows.map((r) => ({
          snapshot_utc: time,
          source: 'NOON visible page',
          market: seller.country || '',
          view: title,
          ...r,
        })),
        ['snapshot_utc', 'source', 'market', 'view', 'id', 'name', 'value', 'unit'],
      ),
    )
  }
  return (
    <>
      <div className="row spread">
        <h3>
          NOON · {title} {seller.country}
        </h3>
        <small>{!state || state.user.local ? m('本机 · 只读', 'محلي · قراءة') : m('只读', 'قراءة')}</small>
      </div>
      <small>
        {m('当前页面快照，不含账号和客户信息。', 'ملخص الصفحة الحالية دون بيانات الحساب والعملاء.')}
      </small>
      {seller.view === 'adsSetup' && (
        <small>{m('当前是广告入门页，未读取投放报表。', 'هذه صفحة إعداد الإعلانات.')}</small>
      )}
      {seller.view === 'chooseMarket' && (
        <small>
          {m('先在 Vantage 选择国家和账户，再打开报表。', 'اختر السوق والحساب في Vantage أولاً.')}
        </small>
      )}
      {seller.empty && <small>{m('当前筛选没有记录。', 'لا توجد نتائج للتصفية الحالية.')}</small>}
      {rows.length > 0 && (
        <div className="noon-quick">
          {rows.map((r) => (
            <div key={r.id}>
              <small>{r.name}</small>
              <bdi>
                {typeof r.value === 'number' ? num(r.value) : r.value} {r.unit}
              </bdi>
            </div>
          ))}
        </div>
      )}
      {seller.view === 'dashboard' && (
        <small>{m('时间范围按后台各卡片显示，未识别的数值留空。', 'الفترات حسب مؤشرات الصفحة فقط.')}</small>
      )}
      <div className="row wrap">
        <Button variant="primary" icon={ScanLine} onClick={inspect}>
          {t('nRead')}
        </Button>
        {rows.length > 0 && (
          <Button data-test="noon-overview-export" onClick={exportSummary}>
            {m('导出摘要 CSV', 'تصدير CSV')}
          </Button>
        )}
      </div>
      {(seller.unknown || seller.denied || seller.busy) && (
        <Notice error>
          {seller.denied
            ? m('当前页面提示无卖家关联或无访问权限。', 'لا يوجد بائع مرتبط أو لا يوجد وصول.')
            : t(seller.busy ? 'loading' : 'nNoTable')}
        </Notice>
      )}
      {!!seller.cols?.length && <small>{seller.cols.join(' · ')}</small>}
    </>
  )
}
function Capture({ standalone }) {
  const { t, num, state, mutate, noonSession } = useApp()
  const [items, setItems] = useState([]),
    [index, change] = useState(0),
    [error, setError] = useState(''),
    [msg, notify] = useState(''),
    [busy, loading] = useState(false)
  const p = items[index]
  const [seller, context] = useState(null)
  const [drafts, setDrafts] = useState([])
  const [draftIndex, selectDraft] = useState(0)
  const draft = drafts[draftIndex] || drafts[0]
  const showDrafts = standalone || state?.user.local
  useEffect(() => {
    if (!showDrafts) return
    let current = true
    const read = () =>
      loadDrafts()
        .then((rows) => {
          if (current) setDrafts(rows)
        })
        .catch(() => {
          if (current) setError('draftFailed')
        })
    const changed = (changes, area) => {
      if (area === 'local' && changes[draftKey]) read()
    }
    chrome.storage.onChanged.addListener(changed)
    read()
    return () => {
      current = false
      chrome.storage.onChanged.removeListener(changed)
    }
  }, [showDrafts])
  async function syncDrafts() {
    if (!state?.user.local || standalone || !drafts.length) return
    loading(true)
    notify('')
    setError('')
    try {
      const out = await mutate('capture', { items: drafts.map((row) => row.item) })
      if (out.inserted + out.updated === drafts.length)
        setDrafts(
          await changeDrafts(
            [],
            drafts.map((row) => row.id),
          ),
        )
      else setError('draftSkipped')
      notify(t('importResult', { n: num(out.inserted), m: num(out.updated) }))
    } catch (e) {
      setError(e.code || 'draftFailed')
      if (e.detail?.row) selectDraft(e.detail.row - 1)
    } finally {
      loading(false)
    }
  }
  useEffect(() => {
    if (noonSession.paused) context(null)
    else if (popup) inspect()
  }, [noonSession.paused])
  async function inspect() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
      if (
        !/^https:\/\/(?:welcome|noon-store|noon-catalog|fbp|directship|fbn|mp-partners-fbp-returns|vantage|admanager|noon-payments)\.noon\.partners\//i.test(
          tab?.url || '',
        )
      )
        return context(null)
      const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readNoonPage })
      context(res?.result ? { ...res.result, at: new Date().toISOString() } : null)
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
      if (standalone) {
        setDrafts(await changeDrafts(selected))
        notify(t('deviceDraftSaved'))
        setItems([])
        selectDraft(0)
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
      setError(typeof e.code === 'string' ? e.code : standalone ? 'draftFailed' : 'internal')
    } finally {
      loading(false)
    }
  }
  const latest = standalone ? [] : state.products.filter((x) => x.channel === 'capture').slice(0, 3)
  return (
    <div className="stack compact">
      {showDrafts && <NoonSession compact />}
      {seller && !noonSession.paused && (
        <section className="stack compact noon-context">
          <SellerPreview seller={seller} inspect={inspect} />
          {['dashboard', 'chooseMarket', 'adsSetup'].includes(seller.view) || seller.unknown ? (
            <MarketTable standalone={standalone} />
          ) : null}
          {!standalone && (
            <>
              <Button onClick={() => openApp('noon')}>{t('noon')}</Button>
              <Button onClick={() => openApp(seller.page === 'nOrder' ? 'shipping' : 'cost')}>
                {t(seller.page === 'nOrder' ? 'shipping' : 'cost')}
              </Button>
            </>
          )}
        </section>
      )}
      {popup && <p>{t('grabHint')}</p>}
      <div className="row">
        {popup && (
          <Button className="grow" variant="primary" icon={ScanLine} onClick={grab} busy={busy}>
            {t('grab')}
          </Button>
        )}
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
              {t(standalone ? 'draftSave' : 'addLibrary')}
            </Button>
            {items.length > 1 && (
              <Button variant="primary" disabled={busy} onClick={() => save(true)}>
                {t('saveAll', { n: num(items.length) })}
              </Button>
            )}
          </div>
        </>
      ) : (
        !standalone && (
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
        )
      )}
      {showDrafts && draft && (
        <section className="stack compact noon-context" data-test="drafts">
          <h3>{t('draftCount', { n: num(drafts.length) })}</h3>
          <Select
            aria-label={t('draftSave')}
            items={drafts.map(({ item }, i) => [i, item.name + ' · ' + item.source])}
            value={drafts.indexOf(draft)}
            onChange={(v) => selectDraft(Number(v))}
          />
          <small>{t('draftHint')}</small>
          <div className="row wrap">
            <Button onClick={() => download('MARSA-products.csv', exportDrafts(drafts))}>
              {t('export')}
            </Button>
            <Button
              variant="link"
              disabled={busy}
              onClick={async () => {
                if (!confirm(t('draftRemove') + ' · ' + draft.item.name + '?')) return
                try {
                  setDrafts(await changeDrafts([], [draft.id]))
                  selectDraft(0)
                } catch {
                  setError('draftFailed')
                }
              }}
            >
              {t('draftRemove')}
            </Button>
          </div>
          {!standalone && (
            <Button variant="primary" busy={busy} onClick={syncDrafts}>
              {t('draftImport')}
            </Button>
          )}
        </section>
      )}
    </div>
  )
}
export default function Popup({ standalone = false, reason }) {
  const { t } = useApp()
  const [current, set] = useState('capture')
  return (
    <main className={'popup stack' + (!popup ? ' standalone-tools' : '')}>
      <div className="row spread">
        <Brand />
        <SwitchLang />
      </div>
      <Tabs items={['capture', 'unitTool', 'profitTool']} value={current} onChange={set} />
      {standalone && (
        <div className="stack compact noon-context">
          <div className="row spread">
            <h3>{t('standalone')}</h3>
            <Button variant="link" onClick={() => location.reload()}>
              {t('reconnect')}
            </Button>
          </div>
          <small>{t(reason === 'forbidden' ? 'deviceFolder' : 'standaloneHint')}</small>
        </div>
      )}
      {current === 'capture' ? (
        <Capture standalone={standalone} />
      ) : current === 'unitTool' ? (
        <Units />
      ) : (
        <Quick standalone={standalone} />
      )}
      {popup && (
        <Button icon={ArrowUpRight} variant="link" onClick={() => openApp('hot')}>
          {t('openApp')}
        </Button>
      )}
    </main>
  )
}

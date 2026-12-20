import { useEffect, useState, useRef } from 'react'
import NoonSession from './NoonSession.jsx'
import { matchingShop } from '../noon-observation.mjs'
import {
  Check,
  Plus,
  Download,
  ArrowUp,
  ArrowDown,
  PackageOpen,
  Store,
  ArrowLeft,
  ImagePlus,
  Trash2,
  ClipboardList,
  RefreshCw,
} from 'lucide-react'
import {
  useApp,
  Button,
  Input,
  Select,
  CheckBox,
  Notice,
  Page,
  Field,
  Tabs,
  Tag,
  Empty,
  IconBtn,
  Filter,
} from './base.jsx'
import { api } from '../client.mjs'
import { digits } from '../domain.mjs'
import {
  kinds,
  columns,
  margin,
  suggest,
  checkRow,
  sites,
  diagnose,
  offerCols,
  receiptCols,
  keyOf,
} from '../noon.mjs'
import { delimited, saveFile, readTable, scopeReceipts } from '../noon-files.mjs'
const types = { nis: 'nNis', price: 'nPrice', stock: 'nStock' }
const statuses = { void: 'noonVoid', pending: 'nPending', ok: 'nOK', failed: 'nFail' }
const modes = { new: 'nCreate', hold: 'nHold', existing: 'nExisting' }
const labels = {
  brand: 'nName',
  product_title_en: 'nEn',
  product_title_ar: 'nAr',
  family: 'nFamily',
  product_type: 'nType',
  product_subtype: 'nSubtype',
  long_description_en: 'nDescEn',
  long_description_ar: 'nDescAr',
  feature_bullet_1_en: 'nBulletEn',
  feature_bullet_1_ar: 'nBulletAr',
  barcode: 'nBarcode',
  price: 'nRegular',
  sale_price: 'nSale',
  sale_start: 'nStart',
  sale_end: 'nEnd',
  stock_gross: 'nGross',
  cost: 'nUnit',
  freight: 'nShip',
  ad: 'nAd',
  fee: 'nFee',
  loss: 'nRisk',
  floor: 'nFloor',
  ceiling: 'nCeil',
  sku: 'noon SKU',
  partner_sku: 'Partner SKU',
}
const txt = (t, key) => t(labels[key] || key)
const options = (t, o) => Object.entries(o).map(([k, v]) => [k, t(v)])
const match = (row, q) =>
  !q ||
  [row.partner_sku, row.sku, row.barcode, row.title, row.product_title_en, row.product_title_ar]
    .join(' ')
    .toLowerCase()
    .includes(q.trim().toLowerCase())
const makeSku = () => 'M-' + crypto.randomUUID().slice(0, 8).toUpperCase()
const amountKeys = [
  'price',
  'sale_price',
  'stock_gross',
  'cost',
  'freight',
  'fee',
  'ad',
  'loss',
  'commission',
  'floor',
  'ceiling',
]
const nameOf = (r, products) =>
  products.find((p) => p.id === r.product)?.name || r.product_title_en || r.sku
function initial(product) {
  return {
    mode: 'hold',
    partner_sku: makeSku(),
    brandState: 'unknown',
    brand: product.brand || '',
    reviewed: false,
    images: [
      ...new Set([product.image, ...(product.gallery || [])].filter((x) => x?.startsWith('https://'))),
    ].slice(0, 9),
    freight: '0',
    fee: '0',
    ad: '0',
    commission: '0',
    loss: '0',
  }
}
function Setup({ shop, execute, locked }) {
  const { t, lang } = useApp()
  const [v, set] = useState(
    shop.noon || {
      country: shop.currency === 'AED' ? 'AE' : 'SA',
      ...(shop.browserProject ? { project: shop.browserProject, store: shop.code } : {}),
      model: 'noon',
      fulfillment: 'FBP',
      warehouse: '',
    },
  )
  const [checked, mark] = useState(false)
  function change(k, val) {
    mark(false)
    set({ ...v, [k]: val, ...(k === 'fulfillment' ? { warehouse: '' } : {}) })
  }
  const input = (k, label, example) => (
    <Input
      label={t(label)}
      value={v[k]}
      name={k}
      onChange={(x) => change(k, x.trim())}
      placeholder={example}
      dir="ltr"
      maxLength={96}
      required
    />
  )
  return (
    <section className="panel stack">
      <h2>
        <Store size={18} />
        {shop.browserProject ? (lang === 'ar' ? 'إعداد ملف المنتج' : '刊登文件设置') : t('nSetup')}
      </h2>
      <p>
        {shop.browserProject
          ? lang === 'ar'
            ? 'تم تعبئة المتجر والمشروع. تحقق من الشريك ومعلومات الشحن قبل إنشاء الملف.'
            : '官网已识别项目、店铺和站点。制作刊登文件时，再核对合作伙伴编号和履约信息。'
          : t('nParams')}
      </p>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (checked) execute({ op: 'bind', profile: v, rev: shop.noon?.rev || 0 }, 'nList')
        }}
      >
        <fieldset className="noon-grid" disabled={locked}>
          <Select
            label={t('nCountry')}
            items={[
              ['SA', 'SA · SAR'],
              ['AE', 'AE · AED'],
            ]}
            value={v.country}
            onChange={(x) => change('country', x)}
          />
          {input('project', 'nProject', 'PRJ…')}
          {input('store', 'nStore', 'STR…')}
          {input('partner', 'nPartner', '00001')}
          {input('model', 'nModel', 'noon')}
          <Select
            label={t('nFulfill')}
            value={v.fulfillment}
            items={['FBP', 'FBN']}
            onChange={(x) => change('fulfillment', x)}
          />
          {v.fulfillment === 'FBP' && input('warehouse', 'nWhCode', 'WH-01')}
        </fieldset>
        {locked ? (
          <Notice>{t('nLocked')}</Notice>
        ) : (
          <>
            {shop.currency !== sites[v.country] && <Notice error>{t('nScope')}</Notice>}
            <CheckBox checked={checked} onChange={mark}>
              {t('nVerify')} · {shop.name} / {v.country} / {shop.currency}
            </CheckBox>
            <div>
              <Button
                type="submit"
                variant="primary"
                disabled={!checked || shop.currency !== sites[v.country]}
              >
                {shop.browserProject ? (lang === 'ar' ? 'حفظ محليًا' : '保存本机设置') : t('nBind')}
              </Button>
            </div>
          </>
        )}
      </form>
    </section>
  )
}
function Editor({ shop, row, product, offers, execute, close }) {
  const { t, state, money, go } = useApp()
  const [id, choose] = useState(row?.product || product?.id || state.products[0]?.id)
  const p = state.products.find((x) => x.id === id)
  const [v, set] = useState(
      () =>
        row || {
          ...initial(p || {}),
          ...(product?.id === p?.id && product?.aiShop === shop.id && product.aiCopy
            ? { ...product.aiCopy, mode: 'new' }
            : {}),
        },
    ),
    [q, search] = useState(''),
    [hint, tell] = useState('')
  const [names, write] = useState({ en: '', ar: '', facts: '' })
  const from = useRef(null)
  if (!p)
    return (
      <Empty title={t('nInput')}>
        <Button onClick={() => go('library')}>{t('library')}</Button>
        <Button onClick={close}>{t('cancel')}</Button>
      </Empty>
    )
  const update = (patch) => {
    tell('')
    set((old) => ({ ...old, reviewed: false, allowLoss: false, ...patch }))
  }
  const hit = offers
    .filter((o) => match(o, q) || (!q && o.barcode && o.barcode === v.barcode))
    .sort(
      (a, b) =>
        Number(!!v.barcode && b.barcode === v.barcode) - Number(!!v.barcode && a.barcode === v.barcode),
    )
  const input = (k, props = {}) => (
    <Input
      key={k}
      label={txt(t, k)}
      name={k}
      value={v[k]}
      onChange={(val) => update({ [k]: amountKeys.includes(k) ? digits(val).trim() : val })}
      dir={k.endsWith('_ar') ? 'rtl' : 'ltr'}
      maxLength={240}
      inputMode={amountKeys.includes(k) ? 'decimal' : undefined}
      {...props}
    />
  )
  const tick = (k, label) => (
    <CheckBox
      checked={v[k]}
      name={k}
      onChange={(val) => (k === 'reviewed' ? set({ ...v, reviewed: val }) : update({ [k]: val }))}
    >
      {t(label)}
    </CheckBox>
  )
  const area = (k, label = txt(t, k)) => (
    <Field label={label}>
      <textarea
        rows="3"
        dir={k.endsWith('_ar') ? 'rtl' : 'ltr'}
        maxLength={k === 'extra' ? 8000 : 5000}
        name={k}
        value={v[k] || ''}
        onChange={(e) => update({ [k]: e.target.value })}
      />
    </Field>
  )
  const move = (a, b) => {
    if (a == null || a === b) return
    const images = v.images.slice()
    images.splice(b, 0, images.splice(a, 1)[0])
    update({ images })
  }
  const sheet = state.sheets.find((s) => s.productId === p.id && s.to === shop.currency)
  const m = margin(v),
    sale = margin(v, v.sale_price || '')
  function generate() {
    const data = suggest(
      p.name,
      v.brandState === 'approved' ? v.brand : '',
      names.facts,
      names.en,
      names.ar,
    )
    if (!Object.keys(data).length) return tell(t('nNoWord'))
    update(Object.fromEntries(Object.entries(data).filter(([k]) => !v[k])))
    tell(t('nSuggest'))
  }
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        execute({ op: 'save', id: row?.id, rev: row?.rev, product: p.id, values: v }, 'nList')
      }}
    >
      <section className="panel stack">
        <div className="row spread wrap">
          <h2>{t('nNew')}</h2>
          <Button icon={ArrowLeft} onClick={close}>
            {t('cancel')}
          </Button>
        </div>
        <Select
          label={t('nSource')}
          disabled={!!row}
          value={p.id}
          items={state.products.map((x) => [x.id, x.name + ' · ' + x.sourceId])}
          onChange={(x) => {
            choose(x)
            set(initial(state.products.find((a) => a.id === x)))
            write({ en: '', ar: '', facts: '' })
            search('')
            tell('')
          }}
        />
        <div className="row wrap">
          <Tag>{p.source}</Tag>
          <bdi>{p.spec}</bdi>
          <b>{money(p.price, p.currency)}</b>
          {p.previousQuote && (
            <small>
              {t('nPrevious')} {money(p.previousQuote.price, p.previousQuote.currency)}
            </small>
          )}
          {p.sample && <Tag tone="amber">{t('nTest')}</Tag>}
        </div>
        <div className="noon-grid">
          <Select
            label={t('nEntry')}
            name="mode"
            value={v.mode}
            items={options(t, modes)}
            onChange={(x) => update({ mode: x, sku: '' })}
          />
          {input('partner_sku', { required: true, disabled: !!row, maxLength: 100 })}
          {input('barcode')}
          {v.mode === 'existing' && input('sku')}
        </div>
        {v.mode === 'existing' && (
          <>
            <Filter value={q} set={search} placeholder={t('nFind')} />
            {!hit.length ? (
              <small>{t('nNoResult')}</small>
            ) : (
              hit.slice(0, 6).map((o) => (
                <div className="row spread wrap" key={o.id}>
                  <bdi>
                    {o.partner_sku} · {o.sku} · {o.brand} {o.title} {o.barcode}
                  </bdi>
                  <Button
                    disabled={!o.sku || (!!row && row.partner_sku !== o.partner_sku)}
                    onClick={() =>
                      update({ partner_sku: o.partner_sku, sku: o.sku, barcode: o.barcode, price: o.price })
                    }
                  >
                    {t('nPick')}
                  </Button>
                </div>
              ))
            )}
          </>
        )}
        {v.mode === 'hold' && <Notice>{t('nMatch')}</Notice>}
      </section>
      {v.mode === 'new' && (
        <>
          <section className="panel stack">
            <h2>{t('nCreate')}</h2>
            <div className="noon-grid">
              <Select
                label={t('nBrandState')}
                name="brandState"
                value={v.brandState}
                items={options(t, {
                  unknown: 'nUnknown',
                  none: 'nNone',
                  approved: 'nApproved',
                  restricted: 'nRestricted',
                })}
                onChange={(x) => update({ brandState: x })}
              />
              {v.brandState !== 'none' && input('brand')}
              {['en', 'ar', 'facts'].map((k, i) => (
                <Input
                  key={k}
                  label={t(['nTypeEN', 'nTypeAR', 'nFacts'][i])}
                  dir={k === 'ar' ? 'rtl' : 'ltr'}
                  value={names[k]}
                  onChange={(x) => write({ ...names, [k]: x })}
                />
              ))}
            </div>
            <div>
              <Button onClick={generate}>{t('nGen')}</Button>
            </div>
            <small>{hint || t('nSuggest')}</small>
            <div className="noon-grid">
              {['family', 'product_type', 'product_subtype'].map((k) => input(k))}
            </div>
            <div className="noon-grid pair-cols">
              {input('product_title_en')}
              {input('product_title_ar')}
              {area('long_description_en')}
              {area('long_description_ar')}
              {input('feature_bullet_1_en')}
              {input('feature_bullet_1_ar')}
            </div>
            {area('extra', t('nAttrsTitle'))}
            <small>{t('nAttrs')}</small>
          </section>
          <section className="panel stack">
            <h2>
              {t('nImageTitle')} · {v.images.length}/9
            </h2>
            <small>{t('nImgHint')}</small>
            {v.images.map((url, i) => (
              <div
                key={i}
                className="n-image"
                draggable
                onDragStart={() => {
                  from.current = i
                }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault()
                  move(from.current, i)
                  from.current = null
                }}
                onDragEnd={() => {
                  from.current = null
                }}
              >
                <b>{i + 1}</b>
                <Input
                  label={'JPEG ' + (i + 1)}
                  dir="ltr"
                  value={url}
                  placeholder="https://…/photo.jpeg"
                  onChange={(x) => update({ images: v.images.map((a, j) => (i === j ? x.trim() : a)) })}
                />
                <div className="row wrap">
                  <Button disabled={!i} onClick={() => move(i, 0)}>
                    {t('nHead')}
                  </Button>
                  <IconBtn label={t('nUp')} icon={ArrowUp} disabled={!i} onClick={() => move(i, i - 1)} />
                  <IconBtn
                    label={t('nDown')}
                    icon={ArrowDown}
                    disabled={i === v.images.length - 1}
                    onClick={() => move(i, i + 1)}
                  />
                  <IconBtn
                    label={t('remove')}
                    icon={Trash2}
                    onClick={() => update({ images: v.images.filter((_, j) => i !== j) })}
                  />
                </div>
              </div>
            ))}
            <div>
              <Button
                icon={ImagePlus}
                disabled={v.images.length >= 9}
                onClick={() => update({ images: [...v.images, ''] })}
              >
                {t('nAddImage')}
              </Button>
            </div>
            {tick('rights', 'nRights')}
          </section>
        </>
      )}
      <section className="panel stack">
        <h2>
          {t('nRate')} · {shop.currency} · {shop.noon.country === 'SA' ? 'Asia/Riyadh' : 'Asia/Dubai'}
        </h2>
        <div className="noon-grid">
          {['price', 'floor', 'ceiling', 'sale_price'].map((k) => input(k))}
          {input('sale_start', { type: 'date' })}
          {input('sale_end', { type: 'date' })}
          {shop.noon.fulfillment === 'FBP' && input('stock_gross')}
        </div>
      </section>
      <section className="panel stack">
        <h2>
          {t('profit')} · {shop.currency}
        </h2>
        <small>{t('nEstimate')}</small>
        {sheet && (
          <div>
            <Button onClick={() => update({ cost: String(sheet.result.unit.toFixed(2)) })}>
              {t('nApply')} · {money(sheet.result.unit, shop.currency)} · {sheet.name}
            </Button>
          </div>
        )}
        <div className="noon-grid">
          {['cost', 'commission', 'freight', 'fee', 'ad', 'loss'].map((k) =>
            input(k, { unit: k === 'commission' ? '%' : shop.currency }),
          )}
        </div>
        <div className="noon-grid n-metrics">
          {[
            [t('breakEven'), m?.breakEven],
            [t('profit'), m?.profit],
            [t('nSale') + ' · ' + t('profit'), sale?.profit],
          ].map(([k, x]) => (
            <div key={k}>
              <small>{k}</small>
              <strong>{money(x, shop.currency)}</strong>
            </div>
          ))}
        </div>
        {(m?.profit < 0 || sale?.profit < 0) && tick('allowLoss', 'nAllow')}
      </section>
      <div className="panel stack">
        <small>{t('nReviewMsg')}</small>
        {tick('reviewed', 'nReview')}
        <div className="row wrap">
          <Button variant="primary" type="submit" icon={Check}>
            {t('save')}
          </Button>
          <Button onClick={close}>{t('cancel')}</Button>
        </div>
      </div>
    </form>
  )
}
function FileInput({ onFile, label }) {
  const { t } = useApp()
  return (
    <Field label={label || t('nChoose')}>
      <input
        type="file"
        accept=".csv,.tsv,.xlsx"
        onChange={(e) => {
          const file = e.target.files[0]
          e.target.value = ''
          if (file) onFile(file)
        }}
      />
    </Field>
  )
}
function RowTable({ headers, rows }) {
  return (
    <div className="n-scroll">
      <table>
        <thead>
          <tr>
            {headers.map((h, i) => (
              <th key={i}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, k) => (
                <td key={k}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Batch({ shop, items, offers, batches, execute, retry, report }) {
  const { t } = useApp()
  const [kind, change] = useState(retry?.kind || 'nis')
  const [template, load] = useState(null),
    [selection, select] = useState(
      retry?.lines.filter((x) => x.status === 'failed').map((x) => x.id) || [],
    ),
    [confirmed, mark] = useState(false),
    [extra, requireKeys] = useState('')
  const seq = useRef(0)
  const keys = template?.keys || columns[kind]
  const required = [
    ...keys.filter((x, i) => template?.header[i].includes('*')),
    ...extra.split(/,|，/).map(keyOf).filter(Boolean),
  ]
  const valid = required.every((k) => keys.includes(k))
  const entries = items
    .filter((r) => !retry || retry.lines.some((l) => l.id === r.id && l.status === 'failed'))
    .map((r) => {
      const offer = offers.find((o) => o.partner_sku === r.partner_sku)
      const checked = checkRow(shop.noon, { ...r, linked: !!offer?.sku }, kind, keys, required)
      const prev = batches.find((b) => b.kind === kind && b.lines.some((l) => l.id === r.id))
      const previous = prev?.lines.find((l) => l.id === r.id)
      if (kind === 'nis' && offer) checked.problems.push('nLinked')
      if (
        (retry && prev?.id !== retry.id) ||
        previous?.status === 'pending' ||
        (previous?.status === 'ok' && (kind === 'nis' || previous.rev === r.rev))
      )
        checked.problems.push('nLockedRow')
      return { r, offer, ...checked }
    })
  const chosen = entries.filter((x) => selection.includes(x.r.id))
  const ready = entries.filter((x) => !x.problems.length)
  const body = chosen.map((o) => o.cells)
  function reset() {
    seq.current++
    load(null)
    mark(false)
    report('')
    requireKeys('')
  }
  async function attach(file) {
    reset()
    const pending = seq.current
    try {
      const parsed = await readTable(file, kind)
      if (pending === seq.current) load(parsed)
    } catch (e) {
      if (pending === seq.current) report(e)
    }
  }
  async function make() {
    const output = template.write(body)
    const result = await execute(
      {
        op: 'batch',
        kind,
        confirm: confirmed,
        header: template.header,
        required,
        retry: retry?.id,
        selection: chosen.map(({ r }) => ({ id: r.id, rev: r.rev })),
      },
      'nResults',
    )
    if (result && JSON.stringify(body) === JSON.stringify(result.cells))
      saveFile(
        (result.batch.demo ? 'TEST-' : '') +
          shop.noon.country +
          '-' +
          kind +
          '-' +
          result.batch.id +
          '.' +
          template.ext,
        output,
      )
  }
  return (
    <section className="panel stack" key={kind}>
      <div className="row wrap spread">
        <h2>{retry ? t('nRet') + ' · ' + retry.id.slice(0, 8) : t('nFiles')}</h2>
        <Tag>{t('nFileOnly')}</Tag>
      </div>
      <div className="noon-grid">
        <Select
          label={t('nFiles')}
          disabled={!!retry}
          value={kind}
          items={options(t, types)}
          onChange={(x) => {
            reset()
            change(x)
            select([])
          }}
        />
        <FileInput label={t('nTemplate')} onFile={attach} />
        <div className="row wrap">
          <Button
            icon={Download}
            onClick={() => saveFile('DEMO-' + kind + '.csv', delimited([columns[kind]]))}
          >
            {t('nExample')}
          </Button>
        </div>
      </div>
      <small>{t('nTemplateHint')}</small>
      {template && (
        <>
          <bdi>
            {template.filename} · {template.sheet} · {keys.length}
          </bdi>
          <small dir="ltr">{template.header.join(' · ')}</small>
          <Input
            label={t('nRequired')}
            dir="ltr"
            value={extra}
            onChange={(x) => {
              requireKeys(x)
              mark(false)
            }}
          />
          {!valid && <Notice error>{t('nHeader')}</Notice>}
        </>
      )}
      {kind === 'stock' && shop.noon.fulfillment !== 'FBP' && <Notice error>{t('nWarehouse')}</Notice>}
      <div className="row wrap spread">
        <h3>
          {t('nPreview')} · {chosen.length} / {entries.length}
        </h3>
        <Button
          onClick={() => {
            mark(false)
            select(ready.every((x) => selection.includes(x.r.id)) ? [] : ready.map((x) => x.r.id))
          }}
        >
          {t('nPick')} · {t('nReady')} {ready.length}
        </Button>
      </div>
      {!entries.length ? (
        <Notice>{t(retry ? 'nEmptyBatch' : 'nEmpty')}</Notice>
      ) : (
        <RowTable
          headers={[t('nPick'), 'Partner SKU', t('nPreview'), t('nValidation')]}
          rows={entries.map(({ r, offer, problems }) => [
            <CheckBox
              checked={selection.includes(r.id)}
              onChange={(on) => {
                mark(false)
                select(on ? [...selection, r.id] : selection.filter((x) => x !== r.id))
              }}
            >
              {r.sample ? t('sample') : ''}
            </CheckBox>,
            <bdi>{r.partner_sku}</bdi>,
            kind === 'nis'
              ? r.product_title_en
              : kind === 'price'
                ? (offer?.price || '—') + ' → ' + r.price + ' ' + shop.currency
                : shop.noon.warehouse + ' · ' + r.stock_gross,
            problems.length ? (
              <span className="n-warn">{problems.map((k) => txt(t, k)).join(' · ')}</span>
            ) : (
              <Tag tone="ok">{t('nReady')}</Tag>
            ),
          ])}
        />
      )}
      {!!template && !!body.length && <RowTable headers={template.header} rows={body} />}
      {chosen.some((o) => o.r.sample) && <Notice error>{t('nTest')}</Notice>}
      <CheckBox checked={confirmed} onChange={mark}>
        {t('nFileCheck')} · {shop.noon.country} / {shop.code} · {chosen.length}
      </CheckBox>
      {chosen.some((o) => o.r.sample) && chosen.some((o) => !o.r.sample) && (
        <Notice error>{t('nMixed')}</Notice>
      )}
      <div>
        <Button
          icon={Download}
          variant="primary"
          disabled={
            (chosen.some((o) => o.r.sample) && chosen.some((o) => !o.r.sample)) ||
            !confirmed ||
            !valid ||
            !template ||
            !chosen.length ||
            chosen.length > 1000 ||
            chosen.some((x) => x.problems.length)
          }
          onClick={() => make().catch(report)}
        >
          {t('nExport')}
        </Button>
      </div>
    </section>
  )
}
function Results({ batches, execute, again, shop, report }) {
  const { t, date } = useApp()
  const [id, choose] = useState(''),
    [confirmed, mark] = useState(false),
    [file, load] = useState(null)
  const seq = useRef(0)
  const b = batches.find((x) => x.id === id) || batches[0]
  if (!b) return <Empty title={t('nEmpty')} />
  const data = b.lines,
    failed = data.filter((x) => x.status === 'failed')
  const reset = () => {
    seq.current++
    mark(false)
    load(null)
    report('')
  }
  async function handle(f) {
    reset()
    const request = seq.current
    try {
      const table = await readTable(f, 'receipt')
      if (seq.current === request) load(table)
    } catch (e) {
      report(e)
    }
  }
  return (
    <section className="panel stack">
      <Select
        label={t('nBatchCount')}
        value={b.id}
        onChange={(x) => {
          reset()
          choose(x)
        }}
        items={batches.map((x) => [
          x.id,
          date(x.created) + ' · ' + t(types[x.kind]) + ' · ' + x.id.slice(0, 8),
        ])}
      />
      {b.demo && <Notice error>{t('nTest')}</Notice>}
      <div className="row wrap">
        {Object.entries(statuses).map(([k, l]) => (
          <Tag key={k} tone={k === 'ok' ? 'ok' : 'amber'}>
            {t(l)} · {data.filter((x) => x.status === k).length}
          </Tag>
        ))}
      </div>
      <RowTable
        headers={['Partner SKU', t('nResults'), t('nIssue')]}
        rows={data.map((l) => [l.partner_sku, t(statuses[l.status]), l.reason || '—'])}
      />
      <div className="row wrap">
        <Button
          icon={Download}
          onClick={() =>
            saveFile(
              'results-' + b.id + '.csv',
              delimited([
                ['batch_id', ...receiptCols],
                ...data
                  .filter((x) => x.status === 'pending')
                  .map((x) => [b.id, shop.noon.country, shop.noon.partner, x.partner_sku, '', '']),
              ]),
            )
          }
        >
          {t('nExportResult')}
        </Button>
        <Button disabled={!failed.length} onClick={() => again(b)}>
          {t('nRet')} · {failed.length}
        </Button>
      </div>
      {data.every((l) => l.status === 'pending') && (
        <div>
          <Button
            variant="link"
            onClick={async () => {
              if (
                confirm(t('nVoidAsk')) &&
                (await execute({ op: 'void', id: b.id, rev: b.rev, confirm: true }))
              )
                reset()
            }}
          >
            {t('nVoid')}
          </Button>
        </div>
      )}
      {data.some((l) => l.status === 'pending') && (
        <>
          <p>
            {t('nHintRet')} · <bdi>status = success / failed</bdi>
          </p>
          <FileInput onFile={handle} />
          {file && (
            <>
              <bdi>
                {file.filename} · {file.records.length}
              </bdi>
              <CheckBox checked={confirmed} onChange={mark}>
                {t('nConfirmRet')} · {shop.noon.country} / {shop.code} / {b.id.slice(0, 8)}
              </CheckBox>
              <div>
                <Button
                  variant="primary"
                  disabled={!confirmed}
                  onClick={async () => {
                    if (
                      await execute({
                        op: 'receipt',
                        id: b.id,
                        rev: b.rev,
                        confirm: true,
                        rows: scopeReceipts(shop.noon, file.records),
                      })
                    )
                      reset()
                  }}
                >
                  {t('nReceipt')}
                </Button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  )
}
function Offers({ offers, shop, execute, report, gateway }) {
  const { t, date, money } = useApp()
  const [q, search] = useState(''),
    [file, load] = useState(null),
    [confirmed, mark] = useState(false)
  const seq = useRef(0)
  async function upload(f) {
    const request = ++seq.current
    report('')
    load(null)
    mark(false)
    try {
      const table = await readTable(f, 'offers')
      if (request === seq.current) load(table)
    } catch (e) {
      report(e)
    }
  }
  const [filter, setFilter] = useState('nShowAll')
  const list = offers.filter(
    (x) =>
      match(x, q) &&
      (filter === 'nShowAll' ||
        (filter === 'nLive' && x.live_status === true) ||
        (filter === 'nOffline' && x.live_status === false) ||
        (filter === 'nInactive' && x.is_active === false) ||
        (filter === 'nOut' && x.active_net_stock === 0) ||
        (filter === 'nIssue' && x.offer_issues) ||
        (filter === 'nUnknown' && x.live_status == null)),
  )
  return (
    <section className="panel stack">
      <h2>{t('nOffers')}</h2>
      <p>{t('nOfferHint')}</p>
      <div className="row wrap">
        <FileInput onFile={upload} />
        <Button
          icon={Download}
          onClick={() => saveFile('offers.csv', delimited([[...offerCols, 'title', 'brand', 'barcode']]))}
        >
          {t('nExample')}
        </Button>
        {gateway && (
          <Button
            icon={RefreshCw}
            onClick={() => confirm(t('nPullAsk')) && execute({ op: 'pull', confirm: true })}
          >
            {t('nPull')}
          </Button>
        )}
      </div>
      {file && (
        <>
          <bdi>
            {file.filename} · {file.records.length}
          </bdi>
          <CheckBox checked={confirmed} onChange={mark}>
            {t('nVerify')} · {shop.code} / {shop.noon.country}
          </CheckBox>
          <div>
            <Button
              variant="primary"
              disabled={!confirmed}
              onClick={async () => {
                if (await execute({ op: 'offers', rows: file.records, confirm: true })) load(null)
              }}
            >
              {t('nImport')}
            </Button>
          </div>
        </>
      )}
      <div className="noon-grid">
        <Filter placeholder={t('nFind')} value={q} set={search} />
        <Select
          label={t('nFilter')}
          items={['nShowAll', 'nLive', 'nOffline', 'nInactive', 'nOut', 'nIssue', 'nUnknown'].map((k) => [
            k,
            t(k),
          ])}
          value={filter}
          onChange={setFilter}
        />
      </div>
      {list.length ? (
        <RowTable
          headers={[
            'Partner SKU',
            'noon SKU',
            t('nRegular'),
            t('nNet'),
            t('nActiveColumn'),
            t('nLiveColumn'),
            t('nOffers'),
            'QC',
            t('nIssue'),
            t('nStamp'),
          ]}
          rows={list.map((o) => [
            o.partner_sku,
            o.sku,
            o.price ? money(o.price, shop.currency) : '—',
            o.active_net_stock ?? '—',
            t(o.is_active == null ? 'nUnknown' : o.is_active ? 'nEnabled' : 'nInactive'),
            t(o.live_status == null ? 'nUnknown' : o.live_status ? 'nLive' : 'nOffline'),
            t(diagnose(o)),
            o.qc_status,
            o.offer_issues,
            date(o.observed_at),
          ])}
        />
      ) : (
        <Notice>{t('nEmpty')}</Notice>
      )}
    </section>
  )
}
function Checklist({ shop, execute, viewer, items, batches, choose }) {
  const { t } = useApp()
  const fields = { entity: 'nEntity', catalog: 'nAccess', fulfillment: 'nDispatch' }
  const states = { pending: 'nTodo', done: 'nChecked', denied: 'nNoAccess', missing: 'nUnset' }
  const [values, set] = useState(
    shop.readiness || { entity: 'pending', catalog: 'pending', fulfillment: 'pending' },
  )
  const latest = new Map()
  for (const b of batches)
    for (const l of b.lines) {
      const key = b.kind + '-' + l.id
      if (!latest.has(key)) latest.set(key, l.status)
    }
  const count = (key) => [...latest.values()].filter((k) => k === key).length
  const completed = Object.keys(fields).filter((k) => shop.readiness?.[k] === 'done').length
  return (
    <section className="panel stack">
      <details open={items.length === 0 && completed !== 3}>
        <summary style={{ cursor: 'pointer' }}>
          <strong>
            {t('nGettingStarted')} · {completed} / 3
          </strong>
        </summary>
        <p>{t('nCheckInfo')}</p>
        <fieldset disabled={viewer} className="noon-grid">
          {Object.entries(fields).map(([k, label]) => (
            <Select
              key={k}
              name={k}
              label={t(label)}
              items={options(t, states)}
              value={values[k]}
              onChange={(v) => set({ ...values, [k]: v })}
            />
          ))}
          <Button
            disabled={Object.keys(fields).every((k) => values[k] === shop.readiness?.[k])}
            onClick={() => execute({ op: 'checklist', rev: shop.readiness?.rev || 0, values })}
          >
            {t('nSaveSteps')}
          </Button>
        </fieldset>
      </details>
      <div className="row wrap">
        <Tag>
          {t('nRecheck')} · {items.filter((r) => !r.reviewed).length}
        </Tag>
        <Button disabled={viewer || !batches.length} onClick={() => choose('nResults')}>
          {t('nWaiting')} · {count('pending')} / {t('nFix')} · {count('failed')}
        </Button>
      </div>
    </section>
  )
}
function Desk({ shop, product }) {
  const { state, go, t, money, reload } = useApp()
  const profile = shop.noon
  const [data, fill] = useState(null),
    [tab, change] = useState(profile ? (product ? 'editor' : 'nList') : 'nSetup'),
    [editing, edit] = useState(null),
    [retry, again] = useState(null),
    [busy, lock] = useState(false),
    [err, alert] = useState(''),
    [q, search] = useState('')
  const viewer = state.team?.role === 'viewer'
  const report = (e) => {
    if (!e) return alert('')
    const key = e.code || e.message
    alert(t(/^[a-zA-Z]+$/.test(key) ? key : 'nHeader') + (e.detail?.field ? ' · ' + e.detail.field : ''))
  }
  const refresh = async () => {
    const res = await api('noon', { op: 'read', shop: shop.id })
    fill(res)
  }
  useEffect(() => {
    refresh().catch(report)
  }, [shop.id])
  function choose(next) {
    alert('')
    edit(null)
    again(null)
    change(next)
    window.scrollTo(0, 0)
  }
  const execute = async (d, next) => {
    if (viewer || busy) return
    lock(true)
    alert('')
    try {
      const v = await api('noon', { ...d, shop: shop.id, scope: profile?.rev })
      if (d.op === 'bind' || d.op === 'checklist') await reload()
      if (next) choose(next)
      try {
        await refresh()
      } catch (e) {
        report(e)
      }
      return v
    } catch (e) {
      report(e)
    } finally {
      lock(false)
    }
  }
  const props = { ...data, shop, execute, report }
  const actions = viewer ? ['nList', 'nSetup'] : ['nList', 'nFiles', 'nResults', 'nOffers', 'nSetup']
  const filtered =
    data?.items.filter(
      (o) => match(o, q) || nameOf(o, state.products)?.toLowerCase().includes(q.trim().toLowerCase()),
    ) || []
  return (
    <>
      {viewer && <Notice>{t('nViewer')}</Notice>}
      {profile && (
        <div className="row wrap n-links">
          {actions.map((k) => (
            <Button key={k} aria-pressed={tab === k} onClick={() => choose(k)}>
              {t(k)}
            </Button>
          ))}
        </div>
      )}
      {err && <Notice error>{err}</Notice>}
      {!data ? (
        <Button icon={RefreshCw} onClick={() => refresh().catch(report)}>
          {t('retry')}
        </Button>
      ) : (
        <fieldset disabled={busy} className="stack n-desk">
          {!profile || tab === 'nSetup' ? (
            <Setup
              {...props}
              locked={viewer || !!(data.items.length || data.offers.length || data.batches.length)}
            />
          ) : tab === 'editor' && !viewer ? (
            <Editor {...props} close={() => choose('nList')} row={editing} product={product} />
          ) : tab === 'nFiles' ? (
            <Batch {...props} retry={retry} />
          ) : tab === 'nResults' ? (
            <Results
              {...props}
              again={(b) => {
                choose('nFiles')
                again(b)
              }}
            />
          ) : tab === 'nOffers' ? (
            <Offers {...props} />
          ) : (
            <>
              <div className="noon-grid n-metrics">
                {[
                  [t('nList'), data.items.length],
                  [
                    t('nLive'),
                    data.offers.some((o) => o.live_status !== null)
                      ? data.offers.filter((o) => o.live_status).length
                      : '—',
                  ],
                  [t('nBatchCount'), data.batches.length],
                ].map(([k, v]) => (
                  <div key={k}>
                    <small>{k}</small>
                    <strong>{v}</strong>
                  </div>
                ))}
              </div>
              <Checklist key={shop.readiness?.rev || 0} {...props} viewer={viewer} choose={choose} />
              <section className="panel stack">
                <div className="row wrap spread">
                  <Filter value={q} set={search} placeholder={t('nFind')} />
                  <Button
                    variant="primary"
                    icon={Plus}
                    disabled={viewer || !state.products.length}
                    onClick={() => choose('editor')}
                  >
                    {t('nNew')}
                  </Button>
                </div>
                {!filtered.length ? (
                  <Empty
                    icon={PackageOpen}
                    title={t(state.products.length ? 'nEmpty' : 'nInput')}
                    text={t('nFileOnly')}
                  >
                    <Button onClick={() => go('library')}>{t('library')}</Button>
                  </Empty>
                ) : (
                  filtered.map((r) => {
                    const offer = data.offers.find((o) => o.partner_sku === r.partner_sku)
                    return (
                      <article key={r.id} className="n-line">
                        <div>
                          <small>
                            <bdi>{r.partner_sku}</bdi> · {t(modes[r.mode])}{' '}
                            {r.sample ? ' · ' + t('sample') : ''}
                          </small>
                          <h3>{nameOf(r, state.products)}</h3>
                          <small>{r.product_title_en || r.sku}</small>
                        </div>
                        <div>
                          <strong>{r.price ? money(r.price, shop.currency) : '—'}</strong>
                          <div>
                            <small>
                              {t('nNet')} · {offer?.active_net_stock ?? '—'}
                            </small>
                          </div>
                        </div>
                        <div>
                          <Tag tone={offer?.live_status ? 'ok' : 'amber'}>{t(diagnose(offer))}</Tag>
                          <div>
                            <small>{offer?.offer_issues}</small>
                          </div>
                        </div>
                        <div className="row wrap">
                          <Button
                            disabled={viewer}
                            onClick={() => {
                              edit(r)
                              change('editor')
                            }}
                          >
                            {t('edit')}
                          </Button>
                          <IconBtn
                            label={t('remove')}
                            icon={Trash2}
                            disabled={
                              viewer || data.batches.some((b) => b.lines.some((l) => l.id === r.id))
                            }
                            onClick={() =>
                              confirm(t('remove') + ' ' + r.partner_sku + '?') &&
                              execute({ op: 'remove', id: r.id, rev: r.rev })
                            }
                          />
                        </div>
                      </article>
                    )
                  })
                )}
              </section>
            </>
          )}
        </fieldset>
      )}
    </>
  )
}
export default function Noon({ product }) {
  const { state, go, t, noonSession, lang } = useApp()
  const shops = state.shops.filter((s) => s.platform === 'Noon')
  const [id, choose] = useState(product?.aiShop || '')
  const auto = matchingShop(shops, noonSession.current)
  const active = noonSession.current?.view === 'store'
  const shop = shops.find((s) => s.id === id) || auto || (!active ? shops[0] : null)
  const p = shop?.noon
  return (
    <Page
      title={t('nTitle')}
      subtitle={t('nSub')}
      actions={
        <Button icon={Store} onClick={() => go('stores')}>
          {t(state.user.local ? 'stores' : 'nOAuthShops')}
        </Button>
      }
    >
      <div className="noon stack">
        {state.user.local && <NoonSession onPrepare={() => choose('')} />}
        {active && shop && shop.id !== auto?.id && (
          <Notice error>
            {lang === 'ar'
              ? 'المتجر المحدد يدويًا يختلف عن المتجر المفتوح.'
              : '当前手动选择的本机档案与官网店铺不一致，操作前请核对。'}
          </Notice>
        )}
        {!shop && active ? (
          shops.length > 0 ? (
            <Select
              label={t('nShop')}
              items={[['', '—'], ...shops.map((s) => [s.id, s.name + ' · ' + s.code])]}
              value=""
              onChange={choose}
            />
          ) : null
        ) : !shop ? (
          <Empty icon={ClipboardList} title={t('nSetup')} text={t('nNoShop')}>
            <Button variant="primary" onClick={() => go('stores')}>
              {t('stores')}
            </Button>
          </Empty>
        ) : (
          <>
            <div className="n-banner">
              <Select
                label={t('nShop')}
                items={shops.map((s) => [s.id, s.name + ' · ' + s.code + ' / ' + s.currency])}
                value={shop.id}
                onChange={choose}
              />
              <div>
                <strong dir="ltr">
                  {p ? p.country + ' · ' + shop.currency + ' / ' + p.fulfillment : shop.currency}
                </strong>
                <div>
                  <bdi>
                    {p
                      ? [p.project, p.store, p.partner, p.warehouse, p.model].filter(Boolean).join(' · ')
                      : t('nUnknown')}
                  </bdi>
                </div>
              </div>
              <div className="n-brand" dir="ltr">
                noon
              </div>
            </div>
            <Desk key={shop.id} shop={shop} product={product} />
          </>
        )}
      </div>
    </Page>
  )
}

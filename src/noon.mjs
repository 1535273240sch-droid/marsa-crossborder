import Decimal from 'decimal.js'
import { digits, numberOrNull, safeUrl } from './domain.mjs'

export const sites = { SA: 'SAR', AE: 'AED' }
export const kinds = ['nis', 'price', 'stock']
export const imageKeys = Array.from({ length: 9 }, (_, i) => 'image_url_' + (i + 1))
export const common = ['country_code', 'id_partner', 'partner_sku']
export const columns = {
  price: [...common, 'price', 'sale_price', 'sale_start', 'sale_end', 'is_active'],
  stock: [...common, 'noon_warehouse_code', 'stock_gross'],
  nis: [
    'partner_sku',
    'family',
    'product_type',
    'product_subtype',
    'brand',
    'product_title_en',
    'product_title_ar',
    'long_description_en',
    'long_description_ar',
    'feature_bullet_1_en',
    'feature_bullet_1_ar',
    'barcode',
    ...imageKeys,
  ],
}
export const offerCols = [
  ...common,
  'sku',
  'business_model',
  'offer_code',
  'currency',
  'price',
  'is_active',
  'live_status',
  'active_net_stock',
  'offer_issues',
  'qc_status',
]
export const receiptCols = [...common, 'status', 'reason']
const alias = {
  seller_sku: 'partner_sku',
  partner_sku_unique: 'partner_sku',
  psku: 'partner_sku',
  partner_id: 'id_partner',
  country: 'country_code',
  product_title: 'product_title_en',
  title: 'product_title_en',
  title_en: 'product_title_en',
  title_ar: 'product_title_ar',
  english_title: 'product_title_en',
  arabic_title: 'product_title_ar',
  brand_name: 'brand',
  type: 'product_type',
  subtype: 'product_subtype',
  product_sub_type: 'product_subtype',
  product_family: 'family',
  sale_start_date: 'sale_start',
  sale_end_date: 'sale_end',
  description_en: 'long_description_en',
  description_ar: 'long_description_ar',
  stock_gross_value: 'stock_gross',
  image_url: 'image_url_1',
  main_image_url: 'image_url_1',
  noon_sku: 'sku',
  x_noon_sku: 'sku',
  comments: 'reason',
  error_message: 'reason',
  error: 'reason',
  import_status: 'status',
  国家代码: 'country_code',
  卖家sku: 'partner_sku',
  商家sku: 'partner_sku',
  状态: 'status',
  原因: 'reason',
  错误信息: 'reason',
  价格: 'price',
  实时状态: 'live_status',
  卖家状态: 'is_active',
  活跃净库存: 'active_net_stock',
  报价问题: 'offer_issues',
}
export function keyOf(raw) {
  const k = raw
    .trim()
    .toLowerCase()
    .replace(/\*/g, '')
    .replace(/[\s./()\-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^image_?(?:url_?)?(\d+)$/, 'image_url_$1')
  return Object.hasOwn(alias, k) ? alias[k] : k
}
export const isUnsafe = (v) =>
  /^[\s\uFEFF]*[=+\-@]|[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(String(v ?? ''))
export function attributes(raw = '') {
  const entries = []
  for (const line of raw.split(/\r?\n/).filter((x) => x.trim())) {
    const i = line.indexOf('='),
      key = keyOf(line.slice(0, i)),
      value = line.slice(i + 1).trim()
    if (
      i < 1 ||
      !value ||
      !validKey(key) ||
      entries.some(([k]) => k === key) ||
      isUnsafe(value) ||
      [...Object.values(columns).flat(), 'sku', 'psku_code', 'offer_code'].includes(key)
    )
      return null
    entries.push([key, value])
  }
  return Object.fromEntries(entries)
}
const validKey = (k) =>
  /^[a-z\u4e00-\u9fff][a-z0-9_\u4e00-\u9fff]{0,95}$/.test(k) &&
  !Object.hasOwn(Object.prototype, k) &&
  k !== 'prototype'
export function parseHeaders(header, kind) {
  const keys = header.map(keyOf)
  if (
    !keys.length ||
    keys.length > 420 ||
    keys.some((k) => !validKey(k)) ||
    new Set(keys).size !== keys.length
  )
    throw Error('nHeader')
  const required = {
    nis: ['partner_sku', 'brand', 'product_title_en', 'image_url_1'],
    price: [...common, 'price'],
    stock: columns.stock,
    offers: [...common, 'live_status', 'is_active'],
    receipt: ['partner_sku', 'status'],
  }[kind]
  if (!required || required.some((k) => !keys.includes(k))) throw Error('nHeader')
  if (kinds.includes(kind)) {
    const clash = new Set(
      Object.entries(columns)
        .filter(([type]) => type !== kind)
        .flatMap(([, v]) => v)
        .filter((k) => !columns[kind].includes(k) && !common.includes(k)),
    )
    if (keys.some((k) => clash.has(k))) throw Error('nHeader')
  }
  return keys
}
const priceOk = (v) => /^\d{1,8}(?:\.\d{1,2})?$/.test(digits(v)) && Number(digits(v)) > 0
const dayOk = (v) =>
  /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v
export function margin(p, price = p.price) {
  if (
    !priceOk(price) ||
    !priceOk(p.cost) ||
    ![p.freight, p.ad, p.fee, p.commission, p.loss].every((v) => numberOrNull(v) != null) ||
    numberOrNull(p.commission) >= 100
  )
    return null
  const D = Decimal.clone({ precision: 24 }),
    base = new D(digits(p.cost))
      .plus(digits(p.freight))
      .plus(digits(p.ad))
      .plus(digits(p.fee))
      .plus(digits(p.loss)),
    factor = new D(1).minus(new D(digits(p.commission)).div(100))
  const profit = factor.mul(digits(price)).minus(base)
  return {
    breakEven: base.div(factor).toDecimalPlaces(2, D.ROUND_CEIL).toNumber(),
    profit: profit.toDecimalPlaces(2).toNumber(),
    pct: profit.div(digits(price)).mul(100).toDecimalPlaces(2).toNumber(),
  }
}
export function checkRow(profile, p, kind, keys = columns[kind], required = []) {
  const problems = [],
    need = (test, key) => {
      if (!test) problems.push(key)
    }
  const extra = attributes(p.extra)
  need(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(p.partner_sku), 'partner_sku')
  need(p.reviewed, 'nReview')
  need(p.mode !== 'hold', 'nMatch')
  if (p.mode === 'existing') need(/^[a-z0-9][a-z0-9._-]*$/i.test(p.sku), 'sku')
  if (kind === 'nis') {
    need(p.mode === 'new', 'nNewOnly')
    for (const k of ['family', 'product_type', 'product_subtype', 'product_title_en']) need(p[k]?.trim(), k)
    need(/[a-z]/i.test(p.product_title_en) && !/\p{Script=Han}/u.test(p.product_title_en), 'nEnglish')
    const bilingual = keys.includes('product_title_ar')
    if (bilingual) need(/\p{Script=Arabic}/u.test(p.product_title_ar), 'nArabic')
    need(
      p.brandState === 'none' ||
        (p.brandState === 'approved' && p.brand && !/^(?:generic|unbranded|no brand)$/i.test(p.brand)),
      'nBrand',
    )
    need(p.rights, 'nRights')
    need(
      p.images.length > 0 &&
        p.images.length <= 9 &&
        new Set(p.images).size === p.images.length &&
        p.images.every(
          (x) =>
            safeUrl(x, true) &&
            /\.jpe?g$/i.test(x) &&
            !/[?#]/.test(x) &&
            !/^https:\/\/(?:localhost|127\.|0\.0\.0\.0|\[::1\])/i.test(x),
        ),
      'nImages',
    )
    need(
      p.images.every((_, i) => keys.includes(imageKeys[i])),
      'nImageCols',
    )
    need(extra && Object.keys(extra).every((k) => keys.includes(k)), 'nAttrs')
    if (p.barcode) need(/^[a-z0-9._-]{3,64}$/i.test(p.barcode), 'barcode')
  } else {
    need(p.mode === 'existing' || p.linked, 'nLinked')
    if (kind === 'price') {
      need(priceOk(p.price), 'price')
      if (p.cost) need(margin(p) !== null, 'nEstimate')
      if (p.sale_price || p.sale_start || p.sale_end) {
        need(priceOk(p.sale_price) && +p.sale_price < +p.price, 'sale_price')
        need(dayOk(p.sale_start) && dayOk(p.sale_end) && p.sale_start <= p.sale_end, 'sale_start')
        need(
          ['sale_price', 'sale_start', 'sale_end'].every((k) => keys.includes(k)),
          'nHeader',
        )
      }
      for (const v of [p.price, p.sale_price].filter(Boolean)) {
        if (
          (p.floor && (!priceOk(p.floor) || +v < +p.floor)) ||
          (p.ceiling && (!priceOk(p.ceiling) || +v > +p.ceiling))
        )
          problems.push('nRange')
        const m = margin(p, v)
        if (m && +v < m.breakEven && !p.allowLoss) problems.push('nLoss')
      }
    } else {
      need(profile.fulfillment === 'FBP' && profile.warehouse, 'nWarehouse')
      need(/^[1-9]\d{0,6}$/.test(p.stock_gross), 'stock_gross')
    }
  }
  const values = {
    ...extra,
    ...Object.fromEntries(columns[kind].map((k) => [k, p[k] ?? ''])),
    country_code: profile.country,
    id_partner: profile.partner,
    partner_sku: p.partner_sku,
  }
  if (kind === 'nis') {
    values.brand = p.brandState === 'none' ? 'Generic' : p.brand
    imageKeys.forEach((k, i) => (values[k] = p.images[i] || ''))
  }
  if (kind === 'stock') values.noon_warehouse_code = profile.warehouse
  for (const k of ['price', 'sale_price', 'stock_gross']) if (values[k]) values[k] = digits(values[k])
  // Price updates must never silently enable or disable an offer.
  if (kind === 'price') values.is_active = ''
  const cells = keys.map((k) => (Object.hasOwn(values, k) ? String(values[k]) : ''))
  keys.forEach((k, i) => {
    if ((required.includes(k) && !cells[i]) || isUnsafe(cells[i])) problems.push(k)
  })
  return { cells, problems: [...new Set(problems)] }
}

export function diagnose(offer) {
  if (!offer) return 'nUnknown'
  if (offer.live_status === true) return 'nLive'
  if (offer.is_active === false) return 'nInactive'
  if (offer.offer_issues) return 'nIssue'
  if (offer.active_net_stock === 0) return 'nOut'
  return offer.live_status === false ? 'nOffline' : 'nUnknown'
}

// Compose editable bilingual drafts only from the selected type and confirmed facts.
const lexicon = [
  ['mug|马克杯|陶瓷杯', 'Mug', 'كوب', 'home_kitchen', 'drinkware', 'mug'],
  ['bottle|水瓶|水杯|保温杯', 'Water Bottle', 'زجاجة مياه', 'home_kitchen', 'drinkware', 'water_bottle'],
  ['headphone|earbud|耳机', 'Headphones', 'سماعات رأس', 'electronics', 'audio', 'headphones'],
  ['bag|手提包|背包|购物袋', 'Bag', 'حقيبة', 'fashion', 'bags', 'bag'],
  ['lamp|台灯', 'Lamp', 'مصباح', 'home_kitchen', 'lighting', 'lamp'],
  ['phone case|手机壳', 'Phone Case', 'غطاء هاتف', 'electronics', 'accessories', 'phone_case'],
]
export function suggest(name, brand = '', facts = '', en = '', ar = '') {
  const found = lexicon.find(([pattern]) => new RegExp(pattern, 'i').test(name))
  const [, english, arabic, family, product_type, product_subtype] = found || []
  const data = found ? { family, product_type, product_subtype } : {}
  const model = facts.trim()
  for (const [locale, text] of [
    ['en', en || english],
    ['ar', ar || arabic],
  ]) {
    if (!text) continue
    const title = [brand, text, model].filter(Boolean).join(' ')
    data['product_title_' + locale] = title
    data['long_description_' + locale] = [text, brand, model].filter(Boolean).join(' · ')
    data['feature_bullet_1_' + locale] = model || text
  }
  return data
}

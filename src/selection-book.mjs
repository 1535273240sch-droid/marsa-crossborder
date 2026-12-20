import { marketBook } from './market-book.mjs'
import { planFields } from './selection.mjs'

const words = {
  trial: ['可核样', 'مراجعة عيّنة'],
  cost: ['补成本', 'استكمال التكلفة'],
  check: ['核需求', 'فحص الطلب'],
  quote: ['仅比价', 'مقارنة الأسعار'],
  observe: ['再观察', 'متابعة'],
  risk: ['先排险', 'مراجعة المخاطر'],
  stale: ['待更新', 'تحتاج تحديثاً'],
  watch: ['已关注', 'متابَع'],
  quoteStage: ['询价中', 'طلب سعر'],
  sample: ['核样中', 'فحص عينة'],
  paused: ['已暂缓', 'مؤجل'],
  orders: ['有广告归因订单', 'طلبات منسوبة للإعلان'],
  costOK: ['利润及降价试算通过', 'تحقّق الهامش واختبار خفض السعر'],
  needCost: ['补全单件成本', 'أكمل تكلفة الوحدة'],
  needSpec: ['确认同款规格', 'طابِق المواصفات'],
  complaints: ['投诉集中', 'شكاوى متكررة'],
  emptyAds: ['多次点击无订单', 'نقرات كثيرة بلا طلبات'],
  supplierLoss: ['货源原测算未盈利', 'تقدير المورّد غير مربح'],
  conflict: ['品类归属冲突', 'تعارض الفئة'],
  offerChanged: ['参考报价变化或失效', 'تغيّر السعر أو انتهى العرض'],
  itemChanged: ['对应商品或广告记录已变，重新核对同款', 'تغيّر المنتج أو الإعلان، أعد مطابقة الصنف'],
  adDeficit: ['广告花费已达到或超过归因销售额', 'تكلفة الإعلان تساوي المبيعات المنسوبة أو تتجاوزها'],
  costPerOrder: ['每单广告费', 'تكلفة الإعلان للطلب'],
  conversion: ['点击转化率', 'معدل تحويل النقرات'],
  roas: ['广告回报倍数', 'عائد الإنفاق الإعلاني'],
  acos: ['广告费占比', 'نسبة تكلفة الإعلان'],
  planAge: ['成本方案超过两周', 'تقديرات أقدم من أسبوعين'],
  lowMargin: ['未达目标利润', 'الهامش المستهدف غير متحقق'],
  priceDrop: ['降价一成将不盈利', 'لا ربح بعد تخفيض ١٠٪'],
  search: ['有站内搜索', 'يوجد بحث في نون'],
  intent: ['有求购线索', 'توجد استفسارات شراء'],
  prices: ['有在售标价', 'أسعار متاحة'],
  needOrders: ['待核实成交', 'تحقق من الطلبات'],
  weak: ['购买证据不足', 'دليل الشراء غير كافٍ'],
  noPrice: ['缺少有效报价', 'لا يوجد سعر صالح'],
  noEvidence: ['缺少当前来源', 'لا يوجد مصدر حديث'],
  price: ['预计含税售价', 'سعر البيع شامل الضريبة'],
  purchase: ['单件采购价', 'سعر شراء الوحدة'],
  fx: ['1 元人民币可换', 'قيمة يوان واحد'],
  freight: ['单件物流费', 'شحن الوحدة'],
  other: ['广告、退货及其他成本', 'الإعلانات والمرتجعات وأخرى'],
  fee: ['按含税价收费', 'رسوم من سعر البيع'],
  vat: ['含税售价中的税率', 'نسبة ضريبة البيع'],
  target: ['目标利润率', 'هامش الربح المستهدف'],
  landed: ['单件固定成本', 'تكلفة الوحدة الثابتة'],
  profit: ['预计单件利润', 'ربح الوحدة المتوقع'],
  ceiling: ['最高采购价', 'أقصى سعر شراء'],
  targetPrice: ['达标售价', 'سعر الهامش المطلوب'],
  breakEven: ['保本售价', 'سعر التعادل'],
  margin: ['预计利润率', 'هامش الربح المتوقع'],
  downside: ['降价 10% 后利润', 'الربح بعد خفض ١٠٪'],
}
export const labelFor = (lang, key) => words[key]?.[lang === 'ar' ? 1 : 0] || '—'
export const nameFor = (lang, row) => (lang === 'ar' ? row.ar : row.label) || row.label
export const stageLabel = (lang, k) => labelFor(lang, k === 'quote' ? 'quoteStage' : k)
export const sourceNames = (c, r) =>
  [
    ...new Set(
      r.sources.map((k) => c.data.openData?.[k]?.name || (k === 'social_demo' ? c.i('demo') : c.i(k))),
    ),
  ].join(' · ')
export const costUnit = (name, currency) =>
  ['fee', 'vat', 'target', 'margin'].includes(name)
    ? '%'
    : ['purchase', 'ceiling'].includes(name)
      ? 'CNY'
      : currency
export const modelResults = [
  'ceiling',
  'breakEven',
  'targetPrice',
  'landed',
  'profit',
  'margin',
  'downside',
]

// Create a shareable report of the filtered list. Product notes are deliberately private.
// Only original URL strings are written. We never emit formula cells or active hyperlinks.
export function selectionBook(c, rows) {
  const { country, demo, currency, lang, i, data } = c
  const rtl = lang === 'ar'
  const tr = (zh, ar) => (rtl ? ar : zh)
  const k = (id) => labelFor(lang, id)
  const yes = tr('是', 'نعم'),
    no = tr('否', 'لا')
  const date = data.selection.day
  const modes = demo ? tr('练习 · 合成数据', 'تدريب · بيانات تجريبية') : tr('正式区', 'البيانات الفعلية')
  const headers = [
    tr('数据区', 'الوضع'),
    tr('市场', 'السوق'),
    tr('当地日期', 'التاريخ المحلي'),
    tr('品类', 'الفئة'),
    tr('商品主题', 'المنتج'),
  ]
  const id = (x) => [modes, country, date, i(x.category), nameFor(lang, x)]
  const summary = [
    [
      ...headers,
      tr('建议', 'التوصية'),
      tr('依据', 'السبب'),
      tr('跟进', 'المتابعة'),
      tr('来源', 'المصادر'),
      tr('代表词', 'الكلمة'),
      tr('广告归因订单', 'طلبات الإعلان'),
      tr('广告报告期末', 'نهاية التقرير'),
      tr('公开求购片段', 'استفسارات عامة'),
      tr('授权求购片段', 'استفسارات مرخصة'),
      tr('有货有效报价', 'عروض متاحة'),
      tr('币种', 'العملة'),
      tr('最低价', 'الأدنى'),
      tr('中位价', 'الوسيط'),
      tr('最高价', 'الأعلى'),
      k('ceiling') + ' CNY',
      k('profit'),
      k('margin') + ' %',
      k('downside'),
      tr('广告商品编号', 'رمز المنتج الإعلاني'),
      tr('广告花费', 'تكلفة الإعلان'),
      tr('广告归因销售额', 'المبيعات المنسوبة'),
      k('costPerOrder'),
      k('conversion') + ' %',
      k('roas'),
      k('acos') + ' %',
    ],
  ]
  const plans = [
    [
      ...headers,
      tr('规格', 'المواصفات'),
      tr('已核同款', 'تمت المطابقة'),
      tr('更新 UTC', 'التحديث UTC'),
      ...[...Object.keys(planFields), ...modelResults].map((a) => k(a) + ' ' + costUnit(a, currency)),
      tr('关联报价原链接', 'رابط العرض'),
    ],
  ]
  const offers = [
    [
      ...headers,
      tr('商户', 'المتجر'),
      tr('商品原名', 'العنوان الأصلي'),
      tr('有货', 'متوفر'),
      tr('币种', 'العملة'),
      tr('在售标价', 'السعر المتاح'),
      tr('上次同链接采样', 'العينة السابقة للرابط'),
      tr('上次同链接标价', 'السعر السابق'),
      tr('采集 UTC', 'القراءة UTC'),
      tr('发布时间（如有）', 'تاريخ النشر إن وُجد'),
      tr('原链接', 'الرابط'),
    ],
  ]
  const evidence = [
    [
      ...headers,
      tr('来源', 'المصدر'),
      tr('原词或主题', 'العبارة'),
      tr('起始', 'من'),
      tr('结束或采样时间', 'إلى أو وقت العينة'),
      tr('搜索量或指数', 'البحث أو المؤشر'),
      tr('搜索计量', 'وحدة القياس'),
      tr('点击', 'النقرات'),
      tr('归因订单', 'الطلبات'),
      tr('讨论片段', 'النقاشات'),
      tr('求购', 'الاستفسارات'),
      tr('投诉', 'الشكاوى'),
      tr('商品编号', 'رمز المنتج'),
      tr('广告花费', 'تكلفة الإعلان') + ' ' + currency,
      tr('归因销售额', 'المبيعات المنسوبة') + ' ' + currency,
    ],
  ]
  const health = [
    [
      tr('数据区', 'الوضع'),
      tr('市场', 'السوق'),
      tr('来源', 'المصدر'),
      tr('状态', 'الحالة'),
      tr('读取 UTC', 'القراءة UTC'),
      tr('返回', 'الوارد'),
      tr('保留', 'المقبول'),
      tr('缺失查询', 'الاستعلامات المتعذرة'),
      tr('来源链接', 'الرابط'),
    ],
  ]
  const topicMap = new Map(data.topics.map((x) => [x.id, x]))
  const parts = Object.values(data.openData)
  const hasPublic = [data.openData.posts, data.openData.forum].some((p) => p && !p.error && !p.outdated)
  const hasCatalog = parts.some((p) => p.currency && !p.error && !p.outdated)
  for (const r of rows) {
    const prefix = id(r)
    const p = r.plan
    summary.push([
      ...prefix,
      k(r.decision),
      r.reasons.map(k).join(' · '),
      p ? stageLabel(lang, p.stage) : null,
      sourceNames(c, r),
      r.metricTerm || r.term,
      r.metricSource === (demo ? 'demo' : 'noon_ads') ? r.orders : null,
      r.metricDate,
      hasPublic ? (r.public?.buy ?? 0) : null,
      r.licensed?.buy,
      hasCatalog ? (r.public?.priced ?? 0) : null,
      currency,
      r.public?.low,
      r.public?.median,
      r.public?.high,
      r.calc?.ceiling,
      r.calc?.profit,
      r.calc?.margin,
      r.calc?.downside,
      r.metricSku,
      r.ad?.spend,
      r.ad?.revenue,
      r.ad?.costPerOrder,
      r.ad?.conversion,
      r.ad?.roas,
      r.ad?.acos,
    ])
    if (p)
      plans.push([
        ...prefix,
        p.spec,
        p.confirmed && !r.itemChanged && !r.offerChanged && !r.expiredPlan ? yes : no,
        p.at,
        ...Object.keys(planFields).map((a) => p[a]),
        ...modelResults.map((a) => r.calc?.[a]),
        r.offers.find((o) => o.ref === p.offer)?.url,
      ])
    for (const o of r.offers)
      offers.push([
        ...prefix,
        o.shop,
        o.title,
        o.available ? yes : no,
        currency,
        o.available ? o.price : null,
        o.last?.day,
        o.last?.price,
        o.at,
        o.published,
        o.url,
      ])
    for (const s of topicMap.get(r.topicId)?.signals || [])
      evidence.push([
        ...prefix,
        i(s.source),
        s.term,
        s.from,
        s.observedAt || s.to,
        s.volume,
        s.unit,
        nullish(s.clicks),
        nullish(s.orders),
        null,
        null,
        null,
        s.sku,
        s.spend,
        s.revenue,
      ])
    if (r.licensed)
      evidence.push([
        ...prefix,
        demo ? i('demo') : i('social'),
        r.licensed.channels.join(' / '),
        data.discussions.start,
        date,
        null,
        null,
        null,
        null,
        r.licensed.mentions,
        r.licensed.buy,
        r.licensed.complaint,
      ])
    for (const key of ['posts', 'forum']) {
      const part = data.openData[key]
      if (part?.outdated || part?.error) continue
      const item = part?.items?.find((x) => x.label === r.label)
      if (item)
        evidence.push([
          ...prefix,
          part.name,
          nameFor(lang, r),
          null,
          part.at,
          null,
          null,
          null,
          null,
          item.mentions,
          item.buy,
          item.complaint,
        ])
    }
  }
  for (const part of parts)
    health.push([
      modes,
      country,
      part.name || part.key,
      part.error
        ? c.t(part.error)
        : part.outdated
          ? tr('已过期', 'منتهي')
          : part.missing?.length
            ? tr('部分失败', 'تعذر جزئي')
            : tr('读取完成', 'تم'),
      part.at,
      part.received,
      part.accepted,
      part.missing?.join(' · '),
      part.sourceQuery || part.link,
    ])
  for (const b of data.batches.filter((b) => b.active))
    health.push([
      modes,
      country,
      i(b.source),
      tr('已导入', 'تم الاستيراد'),
      b.at,
      null,
      b.count,
      null,
      b.sourceUrl,
    ])
  const rules = [
    [tr('项目', 'البند'), tr('说明', 'التفاصيل')],
    [
      modes,
      tr(
        '当前筛选结果。空白表示未知或不适用。跟进备注不导出。',
        'النتائج المفلترة. الفراغ يعني غير معروف أو غير منطبق. لا يتم تصدير الملاحظات.',
      ),
    ],
    [
      tr('成交', 'الطلبات'),
      tr(
        '采用代表性广告记录，不累计不同口径的报告。成交证据不等同于实际结算。',
        'سجل إعلاني مرجعي دون جمع تقارير مختلفة. راجع التسوية الفعلية.',
      ),
    ],
    [
      tr('广告口径', 'مقاييس الإعلان'),
      tr(
        '每单广告费为花费除以归因订单，点击转化率为归因订单除以点击。广告回报倍数为归因销售额除以花费，广告费占比为花费除以归因销售额。分母为零或缺失则留空。每单费用不等同于单件费用，未自动计入试算。',
        'تكلفة الطلب هي الإنفاق على الطلبات المنسوبة، والتحويل هو الطلبات على النقرات. العائد هو المبيعات على الإنفاق ونسبة التكلفة هي العكس. المقام صفر أو مفقود يترك فراغاً. لا تضاف تكلفة الطلب إلى تكلفة الوحدة تلقائياً.',
      ),
    ],
    [
      tr('讨论', 'النقاشات'),
      tr(
        '公开近 14 天、授权近 7 天，分别统计。片段数不能代表独立买家数。',
        'عامة آخر ١٤ يوماً ومرخصة آخر ٧ أيام بشكل منفصل. لا تمثل عدداً فريداً للمشترين.',
      ),
    ],
    [
      tr('比价', 'الأسعار'),
      tr(
        '同一主题可能有多种规格，仅计有货且价格明确的样本。报价和热搜不能证明购买意愿。',
        'قد تختلف المواصفات. فقط أسعار متاحة ومحددة. لا تثبت الأسعار أو الترند نية الشراء.',
      ),
    ],
    [
      k('profit'),
      tr(
        '含税价去税后扣除按含税价计费的佣金、采购折算、物流和其他单件成本。利润率以含税价为分母。',
        'السعر دون الضريبة ناقص رسوم السعر الإجمالي والشراء المحوّل والشحن والتكاليف الأخرى. الهامش من السعر الشامل.',
      ),
    ],
    [
      k('ceiling'),
      tr(
        '按目标利润反推，单位为人民币，向下取到分。汇率为每元人民币可换当地货币。',
        'على أساس الهامش المطلوب، باليوان وتقريباً للأسفل. سعر الصرف هو العملة المحلية لليوان.',
      ),
    ],
    [
      k('downside'),
      tr(
        '仅调整预计售价，其余单位成本不变。试算用于比较，不能替代真实账单。',
        'يتغيّر سعر البيع فقط. هذه تقديرات للمقارنة ولا تحل محل الفواتير.',
      ),
    ],
  ]
  return marketBook(
    {
      [tr('今日选品', 'اختيارات اليوم')]: summary,
      [tr('成本试算', 'حساب التكلفة')]: plans,
      [tr('同款比价', 'مقارنة الأسعار')]: offers,
      [tr('需求证据', 'أدلة الطلب')]: evidence,
      [tr('来源状态', 'حالة المصادر')]: health,
      [tr('计算口径', 'المنهجية')]: rules,
    },
    rtl,
  )
}
function nullish(x) {
  return x ?? null
}

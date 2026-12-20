import { discussionProduct } from './insight-rank.mjs'
import { labelFor, nameFor } from './selection-book.mjs'

// This is a management summary, not a serialization of an application record.
// Keep only enumerated captions and aggregate figures. Do not copy search strings,
// seller SKUs, notes, supplier costs, free-form product names or source URLs.
export function briefModel(c, rows) {
  const { country, lang, currency, demo, i, data } = c
  const rtl = lang === 'ar'
  const tr = (zh, ar) => (rtl ? ar : zh)
  const number = (n, digits = 0) => (Number.isFinite(n) ? c.num(n, digits) : '—')
  const sources = Object.values(data.openData).filter((p) => p.scope !== 'global')
  const good = sources.filter((p) => !p.error && !p.outdated)
  const partial = sources.some((p) => p.error || p.outdated || p.missing?.length)
  const hasCatalog = good.some((p) => p.currency === currency)
  const hasForum = good.some((p) => p.key === 'posts' || p.key === 'forum')
  const counted = rows.filter((r) => r.fresh)
  const hasAds = counted.some((r) => r.metricSource === (demo ? 'demo' : 'noon_ads'))
  const sum = (k) => counted.reduce((total, r) => total + (r.public?.[k] || 0), 0)
  const count = (type) => rows.filter((r) => r.decision === type).length
  const prices = hasCatalog ? sum('priced') : null
  const inquiries = hasForum ? sum('buy') : null
  const trials = count('trial'),
    risks = count('risk')
  const eligible = counted.filter((r) => r.orderEvidence).length
  const scope =
    tr('当前筛选', 'النتائج المفلترة') +
    '  ' +
    number(rows.length) +
    ' / ' +
    number(data.selection.rows.length)
  const mode = demo ? tr('练习数据 · 禁止采购', 'تدريب · لا تشترِ') : tr('内部参考', 'للاستخدام الداخلي')
  const day = data.selection.day
  const title = i(country) + tr('选品简报', ' · ملخص الاختيار')
  const heading = demo
    ? tr('仅用于演练流程', 'بيانات للتدريب فقط')
    : !counted.length
      ? tr('先更新数据，再做判断', 'حدّث البيانات أولاً')
      : trials
        ? tr('先核样，再决定是否备货', 'راجع العينات قبل الشراء')
        : count('cost')
          ? tr('有归因订单，先算清成本', 'احسب التكلفة قبل طلب العينة')
          : count('check')
            ? tr('先核实需求和商品规格', 'تحقق من الطلب والمواصفات')
            : risks && !count('quote')
              ? tr('先处理风险项', 'راجع المخاطر أولاً')
              : prices
                ? tr('先比价，暂不建议备货', 'قارن الأسعار وأجّل الشراء')
                : tr('购买证据不足，继续观察', 'الأدلة محدودة، واصل المتابعة')
  const advice = demo
    ? tr('合成示例不代表市场表现。', 'هذه أمثلة افتراضية وليست بيانات سوق.')
    : !counted.length
      ? tr('当前只有历史跟进记录，请重新采集或导入最新报表。', 'جدّد المصادر أو استورد تقريراً حديثاً.')
      : trials
        ? tr(
            '向供应商核对样品、起订量和交期。核样通过前不要批量下单。',
            'اطلب عينة وتحقّق من الحد الأدنى وموعد التسليم قبل الشراء.',
          )
        : count('cost')
          ? tr(
              '按件核对采购、运费、佣金和广告成本，再试算降价一成后的利润。',
              'احسب تكاليف الوحدة والإعلان واختبر خفض السعر ١٠٪.',
            )
          : eligible
            ? tr('先核对归因商品、同款规格、费税和风险项。', 'راجع المنتج والمواصفات والتكاليف والمخاطر.')
            : tr(
                '补充同一市场的 NOON 搜索与广告报表，核实买家是否下单。',
                'استورد تقريري البحث والإعلانات من نون للسوق نفسها.',
              )
  const metrics = [
    [tr('有效报价', 'أسعار متاحة'), number(prices)],
    [tr('公开求购', 'طلبات عامة'), number(inquiries)],
    [tr('可核样', 'لمراجعة العينة'), number(trials)],
    [tr('需排险', 'مخاطر'), number(risks)],
  ]
  const priority = rows.filter((r) => r.fresh && r.plan?.stage !== 'paused')
  const flagged = priority.find((r) => r.decision === 'risk')
  const picks = priority.slice(0, 6)
  if (flagged && !picks.includes(flagged)) picks[5] = flagged
  const details = picks.map((r, j) => {
    const mapped = discussionProduct(r.label)
    const label = mapped ? nameFor(lang, mapped) : i(r.category) + ' · ' + number(j + 1)
    return {
      label,
      category: i(r.category),
      median: number(r.public?.median, 2),
      quotes: number(hasCatalog ? (r.public?.priced ?? 0) : null),
      orders: number(r.metricSource === (demo ? 'demo' : 'noon_ads') ? r.orders : null),
      action: labelFor(lang, r.decision),
      decision: r.decision,
    }
  })
  const health = sources.length
    ? tr('公开来源 ', 'المصادر العامة ') +
      number(good.length) +
      ' / ' +
      number(sources.length) +
      (partial ? tr(' · 部分缺失', ' · جزئية') : '')
    : tr('未读取公开来源', 'لا مصادر عامة')
  const basis = hasAds
    ? tr('广告归因订单取代表记录，实际成交以结算为准。', 'الطلبات من سجل إعلاني، راجع التسوية قبل القرار.')
    : tr('当前未见对应广告记录，不能据此判断销量。', 'لا توجد سجلات إعلانات مطابقة لتقدير المبيعات.')
  const definition = tr(
    '中位价取在售标价，型号可能不同。横线表示缺少数据。',
    'وسيط الأسعار المتاحة، قد تختلف الطرز. الشرطة تعني غياب البيانات.',
  )
  const empty = tr('没有待复核的有效商品。', 'لا توجد عناصر حالية للمراجعة.')
  const headings = [
    tr('商品', 'المنتج'),
    tr('报价数', 'الأسعار'),
    tr('中位价', 'الوسيط'),
    tr('归因单', 'الطلبات'),
    tr('建议', 'المقترح'),
  ]
  const first = details.find((r) => r.median !== '—')
  const lines = [
    [title, day, mode].join(' · '),
    scope + ' · ' + health,
    metrics.map(([key, value]) => key + ' ' + value).join(' · '),
    heading + tr('。', '. ') + advice,
    ...(first
      ? [
          first.label +
            tr('的标价中位数为 ', '، وسيط السعر ') +
            first.median +
            ' ' +
            currency +
            tr('，共 ', '، عدد الأسعار ') +
            first.quotes +
            tr(' 个有效报价。', '.'),
        ]
      : []),
    basis,
  ]
  return {
    rtl,
    mode,
    day,
    title,
    demo,
    heading,
    advice,
    scope,
    health,
    metrics,
    headings,
    details,
    currency,
    basis,
    definition,
    empty,
    partial,
    text: lines.join('\n'),
  }
}

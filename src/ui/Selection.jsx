import { useState } from 'react'
import {
  ArrowUpRight,
  ArrowRight,
  BadgeCheck,
  Bookmark,
  Calculator,
  ChevronDown,
  Download,
  FileUp,
  FileChartColumn,
  ListFilter,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { Button, CheckBox, Empty, Filter, Input, Modal, Notice, Select, Tag } from './base.jsx'
import { decisions, economics, matchSelection, planFields, stages } from '../selection.mjs'
import {
  costUnit,
  labelFor,
  modelResults,
  nameFor,
  selectionBook,
  sourceNames,
  stageLabel,
} from '../selection-book.mjs'
import { numberOrNull } from '../domain.mjs'
import { saveFile } from '../noon-files.mjs'
import QuoteImport from './QuoteImport.jsx'
import SelectionBrief from './SelectionBrief.jsx'
import { insightCategories } from '../insight-rank.mjs'
import '../selection.css'

const local = (c) => ({
  ar: c.lang === 'ar',
  tr: (zh, ar) => (c.lang === 'ar' ? ar : zh),
  k: (key) => labelFor(c.lang, key),
  name: (x) => nameFor(c.lang, x),
  n: (v, decimals = 0) => (v == null ? '—' : c.num(v, decimals)),
})
const valid = (p) => p && !p.error && !p.outdated
const rankValue = (r, demo) => (r.metricSource === (demo ? 'demo' : 'noon_ads') ? r.orders : null)
const range = (g, format) =>
  !g?.priced ? '—' : g.low === g.high ? format(g.low, 2) : format(g.low, 2) + ' – ' + format(g.high, 2)

export function SelectionOverview({ c }) {
  const { tr, n } = local(c)
  const { data } = c
  const rows = data.selection.rows
  const total = (key) => rows.filter((r) => r.decision === key).length
  const sources = Object.values(data.openData)
  const active = sources.filter(valid)
  const available = data.batches.filter((b) => b.active)
  const newest = [...active, ...available]
    .map((p) => p.at)
    .sort()
    .at(-1)
  return (
    <>
      <div className="sl-overline">
        <bdi>{data.selection.day}</bdi>
        <span>{tr('当地日期', 'التاريخ المحلي')}</span>
        <span>
          {newest
            ? tr('最近读取', 'آخر قراءة') + ' ' + c.date(newest)
            : tr('等待导入或采集', 'بانتظار جلب البيانات أو استيرادها')}
        </span>
      </div>
      <div className="sl-numbers">
        {[
          [tr('商品主题', 'موضوعات المنتجات'), rows.filter((r) => r.fresh).length],
          [tr('有广告订单', 'بطلبات إعلانية'), rows.filter((r) => r.orderEvidence).length],
          [tr('可核样', 'مراجعة عيّنة'), total('trial')],
          [tr('需排险', 'تحتاج مراجعة'), total('risk')],
          [tr('已跟进', 'قيد المتابعة'), rows.filter((r) => r.plan).length],
        ].map(([label, v], idx) => (
          <div key={label}>
            <small>{label}</small>
            <b data-selection-stat={idx}>{n(v)}</b>
          </div>
        ))}
      </div>
    </>
  )
}

export function SelectionDigest({ c, brief }) {
  const { tr, k, name, n } = local(c)
  if (!brief?.items?.length) return null
  return (
    <div className="sl-snapshot" data-selection="digest">
      <h3>
        {tr('当日跟进建议', 'مقترحات المتابعة')}{' '}
        <small>
          {brief.day} · {c.currency}
        </small>
      </h3>
      {brief.items.map((r, j) => (
        <div key={j}>
          <bdi>{name(r)}</bdi>
          <span className={'sl-badge ' + r.decision}>{k(r.decision)}</span>
          <span>{r.reasons.map(k).join(' · ')}</span>
          <bdi>
            {r.ceiling != null
              ? k('ceiling') + ' ¥' + n(r.ceiling, 2)
              : r.median != null
                ? tr('中位价 ', 'الوسيط ') + n(r.median, 2)
                : r.orders != null
                  ? tr('订单 ', 'الطلبات ') + n(r.orders)
                  : '—'}
          </bdi>
        </div>
      ))}
    </div>
  )
}

function Evidence({ c, row }) {
  const { tr, n } = local(c)
  const topic = c.data.topics.find((x) => x.id === row.topicId)
  const publicOk = [c.data.openData.posts, c.data.openData.forum].some(valid)
  const data = [
    [tr('广告归因订单', 'طلبات الإعلان'), n(rankValue(row, c.demo)), row.metricDate?.slice(0, 10)],
    [
      tr('公开求购 · 14 天', 'استفسارات عامة · ١٤ يوماً'),
      publicOk ? n(row.public?.buy || 0) : '—',
      tr('投诉 ', 'شكاوى ') + (publicOk ? n(row.public?.complaint || 0) : '—'),
    ],
    [
      tr('授权求购 · 7 天', 'طلبات مرخصة · ٧ أيام'),
      n(row.licensed?.buy),
      tr('投诉 ', 'شكاوى ') + n(row.licensed?.complaint),
    ],
    [tr('在售标价中位数', 'وسيط الأسعار'), n(row.public?.median, 2), c.currency],
  ]
  return (
    <div className="sl-evidence">
      <div className="sl-mini">
        {data.map(([a, b, d]) => (
          <div key={a}>
            <small>{a}</small>
            <bdi>{b}</bdi>
            <small>{d || '—'}</small>
          </div>
        ))}
      </div>
      <p>
        {tr('来源', 'المصادر')}　<bdi>{sourceNames(c, row) || '—'}</bdi>
      </p>
      {topic && (
        <div className="sl-signals">
          {topic.signals.slice(0, 6).map((s, j) => (
            <div key={j}>
              <bdi>{s.term}</bdi> <span>{c.i(s.source)}</span>
              <small>{s.observedAt?.slice(0, 10) || [s.from, s.to].filter(Boolean).join(' – ')}</small>
              <bdi>
                {s.orders != null
                  ? tr('归因订单 ', 'طلبات ') + n(s.orders)
                  : s.rank != null
                    ? tr('排名 ', 'الترتيب ') + n(s.rank)
                    : s.volume != null
                      ? (s.source === 'google_rss'
                          ? tr('热搜下限 ', 'حد الرائج ')
                          : s.source === 'google_trends'
                            ? tr('指数 ', 'المؤشر ')
                            : tr('搜索 ', 'البحث ')) + n(s.volume)
                      : '—'}
              </bdi>
            </div>
          ))}
        </div>
      )}
      <small>
        {tr(
          '搜索、讨论与广告记录分别统计。同一主题可能包含多个型号，归因订单不等于已结算销量。',
          'البحث والنقاشات والإعلانات منفصلة. قد تختلف الطرز، والطلبات المنسوبة ليست مبيعات مسوّاة.',
        )}
      </small>
    </div>
  )
}

function AdEvidence({ c, row }) {
  const { tr, k, n } = local(c)
  const ad = row.ad
  if (!ad) return null
  const value = (x, unit) => (x == null ? '—' : n(x, 2) + unit)
  const detail = [
    ['costPerOrder', ' ' + c.currency, tr('花费 ', 'الإنفاق ') + value(ad.spend, '')],
    ['conversion', '%', tr('点击 ', 'النقرات ') + n(row.clicks)],
    ['roas', '×', tr('归因销售额 ', 'المبيعات ') + value(ad.revenue, '')],
    ['acos', '%', tr('归因订单 ', 'الطلبات ') + n(row.orders)],
  ]
  return (
    <section className="sl-ads" data-selection="ad-summary">
      <div className="row spread wrap">
        <strong>
          {tr('广告对应商品', 'منتج الإعلان')} <bdi>{row.metricSku || tr('未提供编号', 'دون رمز')}</bdi>
        </strong>
        <bdi>{row.metricTerm}</bdi>
        <small>
          <bdi>
            {[...new Set([row.metricFrom, row.metricDate?.slice(0, 10)].filter(Boolean))].join(' – ')}
          </bdi>{' '}
          · {c.currency}
        </small>
      </div>
      <div className="sl-mini">
        {detail.map(([key, unit, caption]) => (
          <div key={key}>
            <small>{k(key)}</small>
            <bdi dir="ltr" data-selection-ad={key}>
              {value(ad[key], unit)}
            </bdi>
            <small>{caption}</small>
          </div>
        ))}
      </div>
      <small>
        {tr(
          '按这一条广告记录计算。每单可能含多件，广告费需按件分摊后填入其他成本，避免重复扣除。',
          'من سجل إعلاني واحد. قد يحتوي الطلب عدة وحدات. وزّع التكلفة على الوحدات وأدرجها مرة واحدة ضمن التكاليف الأخرى.',
        )}
      </small>
    </section>
  )
}

const blankPlan = { stage: 'watch', spec: '', note: '', confirmed: false, offer: null }
function Editor({ c, row, close }) {
  const { tr, k, n, name } = local(c)
  const { currency, viewer } = c
  const needsReview = row.itemChanged || row.offerChanged || row.expiredPlan
  const [draft, setDraft] = useState(() => ({
    ...blankPlan,
    ...row.plan,
    ...(needsReview ? { confirmed: false } : {}),
  }))
  const [dirty, setDirty] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const edit = (changes) => {
    setDraft((d) => ({ ...d, ...changes }))
    setDirty(true)
    setError('')
  }
  const [evidence, showEvidence] = useState(false)
  const [prices, showPrices] = useState(!!row.offers.length && !row.plan)
  const parsed = {
    stage: draft.stage,
    spec: draft.spec.trim(),
    note: draft.note.trim(),
    confirmed: draft.confirmed,
    offer: draft.offer,
  }
  for (const key of Object.keys(planFields)) {
    const raw = draft[key]
    parsed[key] = raw == null || String(raw).trim() === '' ? null : (numberOrNull(raw) ?? NaN)
  }
  const calc = economics(parsed)
  const latest = row.offers.find((o) => o.ref === draft.offer && o.available && o.price > 0)
  const invalid = !!calc.invalid || (parsed.confirmed && !parsed.spec) || (draft.offer && !latest)
  const submit = async (remove = false) => {
    if (viewer || submitting || (!remove && invalid)) return
    if (
      remove &&
      !window.confirm(
        tr('移除这项跟进及成本方案？原始报表会保留。', 'هل تزيل خطة المتابعة والتكاليف؟ ستبقى التقارير.'),
      )
    )
      return
    setSubmitting(true)
    setError('')
    const r = await c.run(remove ? 'planRemove' : 'planSave', {
      key: row.key,
      version: row.version,
      confirm: true,
      ...(remove ? {} : { plan: parsed, reviewed: needsReview === true && parsed.confirmed }),
    })
    if (r) close()
    else {
      setSubmitting(false)
      setError(
        tr(
          '操作未完成。请检查字段或关闭后刷新数据。',
          'لم يتم الحفظ. تحقق من الحقول أو أغلق ثم حدّث البيانات.',
        ),
      )
    }
  }
  const cancel = () => {
    if (
      !submitting &&
      (!dirty || window.confirm(tr('放弃尚未保存的修改？', 'تجاهل التعديلات غير المحفوظة؟')))
    )
      close()
  }
  const useOffer = (o) => {
    edit({ offer: o.ref, price: o.price, confirmed: false })
    showPrices(false)
  }
  const inputs = (keys) =>
    keys.map((id) => (
      <Input
        key={id}
        label={k(id)}
        data-selection-field={id}
        unit={costUnit(id, currency)}
        dir="ltr"
        inputMode="decimal"
        autoComplete="off"
        maxLength={18}
        value={draft[id]}
        onChange={(v) => edit({ [id]: v })}
        error={calc.invalid === id ? tr('请核对数值范围与小数位', 'راجع النطاق وعدد المنازل العشرية') : ''}
        placeholder={tr('待填', 'أدخل القيمة')}
      />
    ))
  return (
    <Modal title={name(row)} close={cancel} wide>
      <div className="sl-editor stack" data-selection="editor">
        <div className="row spread wrap">
          <div className="row wrap">
            <Tag>
              {c.i(c.country)} · {currency}
            </Tag>
            <span className={'sl-badge ' + row.decision}>{k(row.decision)}</span>
            <small>{row.reasons.map(k).join(' · ')}</small>
          </div>
          <Button
            className="sm"
            icon={ChevronDown}
            data-selection="evidence"
            aria-expanded={evidence}
            onClick={() => showEvidence(!evidence)}
          >
            {tr('查看依据', 'عرض الأدلة')}
          </Button>
        </div>
        {evidence && <Evidence c={c} row={row} />}
        <AdEvidence c={c} row={row} />
        {!!row.offers.length && (
          <section className="sl-quotes">
            <button
              className="sl-expand"
              type="button"
              aria-expanded={prices}
              onClick={() => showPrices(!prices)}
            >
              <span>
                {tr('公开比价', 'الأسعار العامة')} · {n(row.public?.priced || 0)}{' '}
                {tr('份有效报价', 'عروض صالحة')}
              </span>
              <bdi>
                {range(row.public, n)} {currency}
              </bdi>
              <ChevronDown size={16} />
            </button>
            {prices && (
              <>
                <small>
                  {tr(
                    '先核对型号和包装数量，再选用一条标价试算。不同规格的中位数仅用于了解市场。',
                    'طابق الطراز والعبوة قبل استخدام السعر. الوسيط للمقارنة فقط.',
                  )}
                </small>
                <div className="sl-scroll">
                  {row.offers.map((o) => (
                    <div key={o.ref} className="sl-quote">
                      <div>
                        <a href={o.url} target="_blank" rel="noopener noreferrer">
                          <bdi>{o.title}</bdi> <ArrowUpRight size={13} />
                        </a>
                        <small>
                          {o.shop} · {c.date(o.at)}{' '}
                          {o.last && (
                            <bdi>
                              {' '}
                              · {tr('同链接上次', 'آخر سعر للرابط')} {o.last.day}　{n(o.last.price, 2)}
                            </bdi>
                          )}
                        </small>
                      </div>
                      <bdi>{!o.available ? tr('缺货', 'نفد') : o.price ? n(o.price, 2) : '—'}</bdi>
                      <Button
                        className="sm"
                        data-use-offer={o.ref}
                        disabled={!o.available || !o.price || viewer}
                        onClick={() => useOffer(o)}
                      >
                        {draft.offer === o.ref ? tr('已选用', 'محدد') : tr('用此价', 'اختيار')}
                      </Button>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>
        )}
        {draft.offer && (
          <div className="row spread wrap sl-note">
            <small>
              {tr('参考商品', 'العرض المرجعي')}　
              <bdi>{latest?.title || tr('报价已失效，请解除关联', 'العرض غير متاح. ألغِ الربط.')}</bdi>
              {row.offerChanged &&
                draft.offer === row.plan?.offer &&
                tr(' · 价格已变，请重新核对', ' · تغير السعر، راجعه من جديد')}
            </small>
            <Button
              className="sm"
              onClick={() => edit({ offer: null, confirmed: false })}
              disabled={viewer}
            >
              {tr('解除关联', 'إلغاء الربط')}
            </Button>
          </div>
        )}
        {row.product && (
          <div className="row spread wrap sl-note">
            <div>
              <small>
                {tr('商品库匹配', 'منتج مطابق')} · {c.reason(row.matchBy)}
              </small>
              　<bdi>{row.product.name}</bdi>
            </div>
            {row.inputHint && (
              <Button
                className="sm"
                disabled={viewer}
                onClick={() => edit({ ...row.inputHint, offer: null, confirmed: false })}
              >
                {tr('填入货源参数', 'استخدام بيانات المورد')}
              </Button>
            )}
          </div>
        )}

        <fieldset disabled={viewer || submitting} className="sl-fields">
          <div className="sl-title">
            <h3>
              <Calculator size={17} /> {tr('单件利润试算', 'حساب ربح الوحدة')}
            </h3>
            <small>
              {tr(
                '按当地币种计算，无费用请填 0。未填项保持未知。',
                'القيم بالعملة المحلية. اكتب ٠ عند انعدام التكلفة. الخانة الفارغة مجهولة.',
              )}
            </small>
          </div>
          <div className="sl-params">
            {inputs(['price', 'purchase', 'fx', 'target', 'freight', 'other', 'fee', 'vat'])}
          </div>
          <div className="sl-results">
            {modelResults.map((id) => (
              <div key={id}>
                <small>
                  {k(id)} · {costUnit(id, currency)}
                </small>
                <bdi
                  data-selection-result={id}
                  className={calc[id] <= 0 && calc[id] != null ? 'sl-negative' : ''}
                >
                  {n(calc[id], 2)}
                </bdi>
              </div>
            ))}
          </div>
          {calc.impossible ? (
            <Notice error>
              {tr(
                '当前费率和目标利润率没有可行售价，请核对费率。',
                'لا يوجد سعر يحقق الهدف بهذه النسب. راجع القيم.',
              )}
            </Notice>
          ) : calc.ready ? (
            <p className={!calc.passes || calc.downside <= 0 ? 'sl-negative' : 'sl-positive'}>
              {!calc.passes
                ? tr(
                    '当前成本达不到目标。请重新议价或调整售价。',
                    'التكلفة تتجاوز الهدف. تفاوض أو عدّل السعر.',
                  )
                : calc.downside <= 0
                  ? tr(
                      '当前达到目标，但降价一成就会失去利润。',
                      'يتحقق الهدف لكن ينعدم الربح عند تخفيض ١٠٪.',
                    )
                  : tr('当前测算达到目标，降价一成后仍有利润。', 'يتحقق الهدف ويبقى ربح بعد تخفيض ١٠٪.')}
            </p>
          ) : (
            <small>
              {tr('待补', 'أكمل')}　{calc.missing.map(k).join(' · ')}　
              {tr('采购价暂缺时仍可反推最高采购价。', 'يمكن حساب سقف الشراء قبل وصول عرض المورد.')}
            </small>
          )}
          <details className="sl-method">
            <summary>{tr('费用口径与计算方法', 'طريقة احتساب التكاليف')}</summary>
            <p>
              {tr(
                '汇率填写 1 元人民币可换的当地货币。用含税售价去掉所填税率对应的税款，再减去按含税价计算的平台费、采购折算、物流及其他单件成本。其他成本请计入广告、退货、关税和包装等摊销。利润率以含税售价为分母。采购上限按目标利润率反推，向下取到分。请按自己的合同和税务口径填报，实际利润以结算对账为准。',
                'أدخل قيمة يوان واحد بالعملة المحلية. نخصم الضريبة ثم الرسوم على السعر الإجمالي والشراء والشحن وسائر تكاليف الوحدة بما فيها الإعلان والمرتجعات والجمارك والتغليف. الهامش من السعر الشامل. سقف الشراء مقرب للأسفل. راجع عقدك وتسوياتك الفعلية.',
              )}
            </p>
          </details>
          <div className="sl-follow">
            <Select
              label={tr('跟进进度', 'مرحلة المتابعة')}
              value={draft.stage}
              data-selection-field="stage"
              items={stages.map((s) => [s, stageLabel(c.lang, s)])}
              onChange={(stage) => edit({ stage })}
            />
            <Input
              label={tr('核对规格', 'المواصفات')}
              value={draft.spec}
              maxLength={88}
              placeholder={tr('型号、尺寸、装量', 'الطراز والمقاس والعبوة')}
              data-selection-field="spec"
              onChange={(spec) => edit({ spec, confirmed: false })}
            />
          </div>
          {needsReview && (
            <Notice error>
              {tr(
                '上次确认已失效。请重新核对商品编号、广告词、报价和全部费用，再确认同款。',
                'انتهى التأكيد السابق. راجع رمز المنتج وكلمة الإعلان والعرض والتكاليف ثم أعد تأكيد المطابقة.',
              )}
            </Notice>
          )}
          <CheckBox
            checked={draft.confirmed}
            disabled={!parsed.spec}
            data-selection-field="confirmed"
            onChange={(confirmed) => edit({ confirmed })}
          >
            {row.orderEvidence
              ? tr(
                  '已核对广告对应商品与供应商报价，确认规格一致',
                  'طابقت منتج الإعلان مع عرض المورّد والمواصفات',
                )
              : tr('已核对供应商、规格及报价，确认可比', 'تحققت من المورد والمواصفات وقابلية مقارنة العرض')}
          </CheckBox>
          <Input
            label={tr('跟进备注 · 不导出', 'ملاحظات خاصة غير مُصدّرة')}
            value={draft.note}
            maxLength={180}
            data-selection-field="note"
            onChange={(note) => edit({ note })}
            placeholder={tr(
              '例如，周五前确认样品费。不填联系方式或密钥。',
              'مثال: التأكد من تكلفة العينة. دون بيانات شخصية أو مفاتيح.',
            )}
          />
        </fieldset>
        {error && <Notice error>{c.error?.code ? c.t(c.error.code) : error}</Notice>}
        <div className="sl-editor-footer row spread wrap">
          {row.plan && !viewer ? (
            <Button
              icon={Trash2}
              className="sm"
              data-selection="remove"
              onClick={() => submit(true)}
              disabled={submitting}
            >
              {tr('移除跟进', 'حذف المتابعة')}
            </Button>
          ) : (
            <small>
              {tr('仅保存在当前市场，不会下单或刊登。', 'حفظ في هذه السوق فقط، دون طلب أو نشر.')}
            </small>
          )}
          {!viewer && (
            <Button
              icon={Bookmark}
              variant="primary"
              data-selection="save"
              onClick={() => submit()}
              busy={submitting}
              disabled={!!invalid}
            >
              {tr('保存跟进', 'حفظ المتابعة')}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  )
}

const emptyFilters = { category: 'all', decision: 'all', stage: 'all', query: '' }
function SourceHealth({ c, parts, active, refresh }) {
  const { tr, n } = local(c)
  const partial = parts.filter((p) => p.error || p.outdated || p.missing?.length)
  const status = (p) =>
    p.error
      ? c.t(p.error)
      : p.outdated
        ? tr('已过期', 'منتهي')
        : p.missing?.length
          ? tr('部分缺失', 'بيانات جزئية') + ' · ' + p.missing.join(' / ')
          : tr('已读取', 'تمت القراءة')
  const stock = c.data.listings.filter((o) => o.available && o.price > 0).length
  const count = ['posts', 'forum'].reduce(
    (a, k) => a + (valid(c.data.openData[k]) ? c.data.openData[k].accepted : 0),
    0,
  )
  return (
    <details className={'sl-health ' + (partial.length ? 'has-error' : '')} data-selection="health">
      <summary>
        <span>
          {tr('公开来源', 'مصادر عامة')}{' '}
          <bdi>
            {n(active.length)} / {n(parts.length)}
          </bdi>
        </span>
        <span>
          {tr('有效报价', 'أسعار صالحة')}{' '}
          {n(active.some((p) => ['offers', 'as2', 'kidilo', 'adwa'].includes(p.key)) ? stock : null)}
        </span>
        <span>
          {tr('商品讨论', 'نقاشات المنتجات')}{' '}
          {n(active.some((p) => ['posts', 'forum'].includes(p.key)) ? count : null)}
        </span>
        {partial.length > 0 && <b>{tr('有缺失，查看原因', 'بيانات ناقصة، راجع السبب')}</b>}
        <ChevronDown size={15} />
      </summary>
      <div className="sl-health-body">
        {parts.map((p) => (
          <div key={p.key} className="sl-status">
            <div>
              <bdi>
                {p.name ||
                  {
                    trends: 'Google Trends',
                    posts: 'Mastodon',
                    forum: 'Hacker News',
                    adwa: 'Adwa Trading',
                    kidilo: 'Kidilo',
                    as2: 'AS2',
                    offers: c.country === 'AE' ? 'Ambly Trading' : 'UBlue',
                  }[p.key]}
              </bdi>
              <small>
                {c.date(p.at)} {p.cached && tr('· 使用缓存', '· مخزّن')}
              </small>
            </div>
            <span>{status(p)}</span>
            <small>
              {tr('保留 / 返回', 'احتُفظ / الوارد')}{' '}
              <bdi>
                {n(p.accepted)} / {n(p.received)}
              </bdi>
            </small>
            <Button
              className="sm"
              disabled={c.viewer || !c.data.sources.publicSources}
              onClick={() => refresh(p.key)}
            >
              {tr('重新读取', 'إعادة القراءة')}
            </Button>
          </div>
        ))}
        <small>
          {tr(
            '每个目录只取当地当年最新 30 件，按商家日期筛选。热搜取 24 小时，公开讨论取同年近 14 天的地区标签和关键词，无法证明用户居住地。来源通常缓存 10 分钟。',
            'آخر ٣٠ سلعة لكل متجر خلال السنة حسب مرشح النشر، والبحث لآخر ٢٤ ساعة، والنقاشات لآخر ١٤ يوماً من السنة. الموقع غير مؤكد. التخزين المؤقت ١٠ دقائق.',
          )}
        </small>
      </div>
    </details>
  )
}

export default function Selection({ c, report }) {
  const { tr, k, n, name } = local(c)
  const { data, i, t, country, demo, choose, run, viewer, currency } = c
  const [filters, edit] = useState(emptyFilters)
  const [limit, more] = useState(30)
  const [focused, focus] = useState(null)
  const [batch, showBatch] = useState(false)
  const [brief, showBrief] = useState(false)
  const [exportError, failed] = useState(false)
  const rows = data.selection.rows
  const parts = Object.values(data.openData)
  const active = parts.filter(valid)
  const clipped = data.stats.topics > data.topics.length
  const scoped = !!c.filters.query || c.filters.category !== 'all'
  const categories = clipped || scoped ? insightCategories : [...new Set(rows.map((r) => r.category))]
  const refine = () => {
    const next = { ...c.filters, query: filters.query.trim().slice(0, 160), category: filters.category }
    return c.apply(next)
  }
  const resetAll = () => {
    edit(emptyFilters)
    more(30)
    if (scoped) c.apply({ ...c.filters, category: 'all', query: '' })
  }
  const visible = rows.filter((r) => matchSelection(r, filters))
  const newData = rows.some((r) => r.fresh)
  const change = (key, value) => {
    edit({ ...filters, [key]: value })
    more(30)
  }
  const refresh = (source) => run('publicRead', { source, confirm: true, expanded: true })
  const download = () => {
    failed(false)
    try {
      saveFile(
        'Marsa-' + (demo ? 'DEMO-' : '') + 'Selection-' + country + '-' + data.selection.day + '.xlsx',
        selectionBook(c, visible),
      )
    } catch {
      failed(true)
    }
  }
  const importNow = () => {
    choose('sources')
    requestAnimationFrame(() =>
      document.querySelector('[data-insight=import-form]')?.scrollIntoView({ block: 'start' }),
    )
  }
  const publicOk = [data.openData.posts, data.openData.forum].some(valid)
  const hasOrders = rows.some((r) => r.orderEvidence)
  const signal = rows.some((r) => r.searchEvidence || r.licensed?.buy || r.public?.buy)
  const canRead = !demo && data.sources.publicSources
  const flagged = parts.length > 0 && !active.length
  const none = !rows.length
  const filtered = Object.keys(emptyFilters).some((key) => emptyFilters[key] !== filters[key])
  return (
    <div className="sl-board" data-selection="board">
      <div className="sl-summary">
        <div className="sl-summary-copy">
          <h2>
            {none
              ? flagged
                ? tr('公开来源未更新', 'تعذر التحديث')
                : tr('从一个市场开始', 'ابدأ بسوق واحدة')
              : hasOrders
                ? tr('先核对有成交证据的商品', 'راجع المنتجات ذات الطلبات أولاً')
                : signal
                  ? tr('先核需求，再找货源', 'تحقق من الطلب قبل التوريد')
                  : tr('先比价，暂不建议备货', 'قارن الأسعار قبل أي شراء')}
          </h2>
          <p>
            {none
              ? canRead
                ? tr(
                    '一键读取 Google 热搜、地区公开讨论和商家目录。手里有 NOON 搜索或广告报表，也可以直接导入。',
                    'اجلب رائج Google والنقاشات والأسعار أو استورد تقرير البحث أو الإعلان من نون.',
                  )
                : demo
                  ? tr(
                      '载入练习数据，试试从核对证据到算利润。',
                      'حمّل بيانات التدريب لتجربة التحقق وحساب الربح.',
                    )
                  : tr(
                      '可导入有权使用的站内报表或讨论样本。',
                      'استورد التقارير أو النقاشات التي يحق لك استخدامها.',
                    )
              : hasOrders
                ? tr(
                    '先排除投诉和亏损风险。核对同款规格、成本与降价影响后，再决定是否询价打样。',
                    'راجع الشكاوى والخسائر أولاً. طابق المواصفات والتكلفة وأثر تخفيض السعر قبل طلب عينة.',
                  )
                : tr(
                    '当前没有可用于核样的广告订单证据。公开标价、热搜和讨论仅供参考。补充同一市场的 NOON 报表再判断。',
                    'لا توجد طلبات إعلانية كافية. الأسعار والرائج والنقاشات للاستئناس. أدخل تقرير نون للسوق نفسها.',
                  )}
          </p>
        </div>
        <div className="row wrap sl-tools">
          {!demo && (
            <Button icon={FileUp} disabled={viewer} data-selection="import" onClick={importNow}>
              {tr('导入报表', 'استيراد تقرير')}
            </Button>
          )}
          {!viewer && visible.some((r) => r.fresh && !r.plan) && (
            <Button icon={Calculator} data-selection="quotes-open" onClick={() => showBatch(true)}>
              {tr('批量试算', 'حساب دفعة')}
            </Button>
          )}
          <Button
            icon={Download}
            variant="secondary"
            disabled={!visible.length}
            data-selection="book"
            onClick={download}
          >
            {tr('导出选品表', 'تصدير Excel')}
          </Button>
        </div>
      </div>
      {parts.length > 0 && <SourceHealth {...{ c, parts, active, refresh }} />}
      {flagged && (
        <Notice error>
          {tr(
            '没有取得本市场今天的公开结果。请展开来源排查，历史报价未参与判断。',
            'لا نتائج عامة لليوم. راجع المصادر. استُبعدت الأسعار القديمة.',
          )}
        </Notice>
      )}
      {exportError && (
        <Notice error>
          {tr('表格生成失败，请缩小筛选范围后重试。', 'تعذر إنشاء الجدول، قلل النتائج وحاول مجدداً.')}
        </Notice>
      )}

      {(!none || clipped || scoped) && (
        <>
          <div className="sl-actions">
            <div className="row wrap">
              <Select
                aria-label={t('a_model')}
                data-selection="provider"
                value={c.provider}
                onChange={c.select}
                items={[
                  ['rules', t('a_rules')],
                  ...data.models.map((m) => [
                    m.id,
                    (m.local ? t('a_local') : t('a_cloud')) + ' · ' + m.model,
                  ]),
                ]}
              />
              <Button
                icon={Sparkles}
                disabled={c.restricted || !newData}
                data-selection="analyze"
                onClick={() => run('analyze')}
              >
                {i('analyze')}
              </Button>
            </div>
            <div className="row wrap">
              <Button
                icon={FileChartColumn}
                data-selection="brief-open"
                disabled={!visible.length}
                onClick={() => showBrief(true)}
              >
                {tr('一页简报', 'ملخص الاختيار')}
              </Button>
              <Button
                icon={Send}
                disabled={c.restricted || !newData}
                data-selection="push"
                onClick={() => run('push')}
              >
                {tr('推送到选品日报', 'إرسال إلى التقارير')}
              </Button>
              <Button
                variant="link"
                icon={SlidersHorizontal}
                data-selection="schedule"
                onClick={() => choose('inbox')}
              >
                {tr('设置每日推送', 'إعداد الجدولة')}
              </Button>
            </div>
          </div>
          {c.model && !c.model.local && (
            <CheckBox checked={c.consent} onChange={c.approve}>
              {i('consent')}
            </CheckBox>
          )}
          {report}
          <div className="sl-filters">
            <Filter
              value={filters.query}
              set={(v) => change('query', v)}
              placeholder={tr('搜品名、型号或关键词', 'اسم المنتج أو الطراز أو الكلمة')}
            />
            <Select
              aria-label={tr('按品类', 'حسب الفئة')}
              data-selection="category"
              items={[['all', tr('全部品类', 'كل الفئات')], ...categories.map((x) => [x, i(x)])]}
              value={filters.category}
              onChange={(v) => change('category', v)}
            />
            <Select
              aria-label={tr('按建议', 'حسب التوصية')}
              data-selection="decision"
              items={[['all', tr('全部建议', 'كل التوصيات')], ...decisions.map((x) => [x, k(x)])]}
              value={filters.decision}
              onChange={(v) => change('decision', v)}
            />
            <Select
              aria-label={tr('按进度', 'حسب المتابعة')}
              data-selection="stage"
              items={[
                ['all', tr('全部进度', 'كل المراحل')],
                ['saved', tr('仅已跟进', 'المتابعة فقط')],
                ...stages.map((x) => [x, stageLabel(c.lang, x)]),
              ]}
              value={filters.stage}
              onChange={(v) => change('stage', v)}
            />
            {(filtered || scoped) && (
              <Button variant="link" onClick={resetAll} data-selection="reset">
                {tr('重置', 'إعادة ضبط')}
              </Button>
            )}
          </div>
          {(clipped || scoped) && (
            <div className="sl-meta">
              <small>
                {clipped
                  ? tr(
                      '共 ' +
                        n(data.stats.topics) +
                        ' 个关键词主题，已合并前 200 项与公开样本。缩小条件后可检索全部报表。',
                      'يُعرض أول ٢٠٠ موضوع مع العينات العامة. ضيّق البحث لفحص جميع التقارير.',
                    )
                  : tr('报表检索范围', 'نطاق البحث في التقارير') +
                    ' · ' +
                    [c.filters.query, c.filters.category !== 'all' ? i(c.filters.category) : '']
                      .filter(Boolean)
                      .join(' / ')}
              </small>
              <Button className="sm" data-selection="refine" onClick={refine}>
                {tr('检索全部报表', 'البحث في جميع التقارير')}
              </Button>
            </div>
          )}
          <div className="sl-meta">
            <span>
              {tr('当前结果', 'النتائج')}{' '}
              <bdi>
                {n(visible.length)} / {n(rows.length)}
              </bdi>{' '}
              · {currency}
            </span>
            <small>
              {tr(
                '表格按筛选导出，日报按订阅条件生成。',
                'التصدير حسب الفلاتر والتقرير حسب إعدادات الاشتراك.',
              )}
            </small>
          </div>
          {!!visible.length && (
            <section className="sl-list">
              <div className="sl-listhead">
                {[
                  tr('商品与品类', 'المنتج والفئة'),
                  tr('购买证据', 'دليل الشراء'),
                  tr('标价中位数', 'وسيط الأسعار'),
                  tr('预计单件利润', 'ربح الوحدة'),
                  tr('下一步', 'الخطوة التالية'),
                ].map((x) => (
                  <span key={x}>{x}</span>
                ))}
                <span />
              </div>
              {visible.slice(0, limit).map((r) => {
                const ad = rankValue(r, demo)
                return (
                  <button
                    className="sl-item"
                    type="button"
                    key={r.key}
                    data-selection-row={r.label}
                    data-decision={r.decision}
                    onClick={() => focus(r)}
                  >
                    <span className="sl-name">
                      <span>
                        <bdi>{name(r)}</bdi>
                        {r.plan && <Bookmark size={14} fill="currentColor" />}
                      </span>
                      <small>
                        {i(r.category)}
                        {r.plan ? ' · ' + stageLabel(c.lang, r.plan.stage) : ''}
                      </small>
                    </span>
                    <span className="sl-intent">
                      <bdi>
                        {ad != null
                          ? tr('归因订单 ', 'طلبات الإعلان ') + n(ad)
                          : r.searchEvidence
                            ? tr('站内搜索', 'بحث في نون')
                            : r.licensed?.buy
                              ? tr('授权求购 ', 'استفسارات مرخصة ') + n(r.licensed.buy)
                              : r.public?.buy
                                ? tr('公开求购 ', 'طلبات عامة ') + n(r.public.buy)
                                : tr('待核实', 'غير مؤكد')}
                      </bdi>
                      <small>
                        {r.licensed?.buy && ad != null
                          ? tr('授权求购 ', 'استفسارات مرخصة ') + n(r.licensed.buy)
                          : publicOk
                            ? tr('公开讨论 ', 'نقاشات عامة ') + n(r.public?.mentions || 0)
                            : tr('公开讨论 —', 'نقاش عام —')}
                      </small>
                    </span>
                    <span className="sl-money">
                      <bdi>{n(r.public?.median, 2)}</bdi>
                      <small>
                        {tr('报价 ', 'عروض ')}
                        {n(r.public?.priced)}
                      </small>
                    </span>
                    <span className="sl-money">
                      <bdi className={r.calc?.profit <= 0 ? 'sl-negative' : ''}>{n(r.calc?.profit, 2)}</bdi>
                      <small>{r.calc?.ready ? n(r.calc.margin, 2) + '%' : tr('待测算', 'لم يُحسب')}</small>
                    </span>
                    <span className="sl-advice">
                      <span className={'sl-badge ' + r.decision}>{k(r.decision)}</span>
                      <small>{r.reasons.map(k).join(' · ')}</small>
                    </span>
                    <ArrowRight size={16} className="mirror" />
                  </button>
                )
              })}
            </section>
          )}
          {visible.length > limit && (
            <Button onClick={() => more(limit + 30)}>{tr('查看更多', 'عرض المزيد')}</Button>
          )}
          {!visible.length && (
            <Empty title={tr('当前条件没有匹配商品', 'لا توجد منتجات مطابقة')}>
              <Button onClick={resetAll}>{tr('显示全部', 'عرض الكل')}</Button>
            </Empty>
          )}
        </>
      )}
      {none && !demo && !scoped && !clipped && (
        <section className="sl-start">
          {[
            [
              ListFilter,
              tr('按市场和品类整理', 'تصنيف السوق والفئة'),
              tr(
                '沙特、阿联酋单独核算。过滤重复、过期和不可用的报价。',
                'السعودية والإمارات منفصلتان مع استبعاد التكرار والعروض القديمة.',
              ),
            ],
            [
              Calculator,
              tr('反推采购上限', 'حساب سقف الشراء'),
              tr(
                '选取可比规格，填入平台费和运费，再看可接受的采购价。',
                'اختر المواصفات وأدخل الرسوم والشحن لمعرفة سقف الشراء.',
              ),
            ],
            [
              BadgeCheck,
              tr('保留每次跟进', 'متابعة المنتجات'),
              tr(
                '记录询价、核样和暂缓原因。日报和表格保留建议依据。',
                'سجّل حالة العرض والعينة والتأجيل. يحتفظ التقرير بسبب التوصية.',
              ),
            ],
          ].map(([Icon, a, b]) => (
            <div key={a}>
              <Icon size={20} />
              <h3>{a}</h3>
              <p>{b}</p>
            </div>
          ))}
        </section>
      )}
      {batch && <QuoteImport c={c} rows={visible} close={() => showBatch(false)} />}
      {brief && <SelectionBrief c={c} rows={visible} close={() => showBrief(false)} />}
      {focused && <Editor c={c} row={focused} close={() => focus(null)} />}
    </div>
  )
}

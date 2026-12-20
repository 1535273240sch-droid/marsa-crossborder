import { useState, useRef } from 'react'
import { MessagesSquare, FileUp, Download, RefreshCw, ChevronRight, ArrowUpRight } from 'lucide-react'
import { Button, Select, Tag, Notice, CheckBox } from './base.jsx'
import { discussionHeaders, platforms, parseDiscussions } from '../discussions.mjs'
import { plainTable } from '../noon-files.mjs'
import { outputCsv } from '../finance-files.mjs'
import '../discussions.css'

const labels = {
  interest: ['求购较多', 'اهتمام بالشراء'],
  risk: ['投诉集中', 'شكاوى متكررة'],
  observe: ['继续观察', 'للمتابعة'],
  buy: ['求购 / 询价', 'طلب وسعر'],
  praise: ['好评', 'إشادة'],
  complaint: ['投诉', 'شكاوى'],
  neutral: ['其他讨论', 'نقاشات أخرى'],
  battery: ['续航与充电', 'البطارية والشحن'],
  heat: ['发热', 'الحرارة'],
  size: ['尺寸', 'المقاس'],
  price: ['价格', 'السعر'],
  quality: ['质量', 'الجودة'],
  noise: ['噪音', 'الضوضاء'],
  other: ['其他问题', 'مشكلات أخرى'],
}
const platformNames = {
  youtube: 'YouTube',
  tiktok: 'TikTok',
  instagram: 'Instagram',
  facebook: 'Facebook',
  snapchat: 'Snapchat',
  reddit: 'Reddit',
  x: 'X',
  forum: 'Forum',
}
const tr = (c) => (zh, ar) => (c.lang === 'ar' ? ar : zh)
const name = (c, g) => (c.lang === 'ar' ? g.ar : g.label)
const label = (c, k) => tr(c)(...labels[k])
const trend = (c, x) =>
  x.change == null
    ? tr(c)('上期样本不足', 'عينة سابقة محدودة')
    : (x.change > 0 ? '+' : '') + c.num(x.change) + '%'
const channels = (c, g) =>
  Object.entries(g.channels)
    .map(([k, v]) => platformNames[k] + ' ' + c.num(v))
    .join(' · ')
const reasons = (c, g) =>
  Object.entries(g.pains)
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => label(c, k) + ' ' + c.num(n))
    .join(' · ')
const signals = ['buy', 'complaint', 'praise', 'neutral']

function Split({ c, g }) {
  return (
    <div className="sd-mix">
      <div className="sd-band" aria-hidden="true">
        {signals.map((k) => (
          <span key={k} className={'sd-' + k} style={{ flex: g[k] }} />
        ))}
      </div>
      <div className="sd-numbers">
        {signals.map((k) => (
          <span key={k}>
            <i className={'sd-' + k} />
            {label(c, k)} <b>{c.num(g[k])}</b>
          </span>
        ))}
      </div>
    </div>
  )
}

export function DiscussionEvidence({ c, item: g, bonus }) {
  const m = tr(c)
  return (
    <section className="sd-proof stack compact">
      <div className="row wrap spread">
        <h3>
          {c.i('social')} · {c.num(g.mentions)}
        </h3>
        <Tag tone={g.verdict === 'risk' ? 'amber' : ''}>{label(c, g.verdict)}</Tag>
      </div>
      <Split c={c} g={g} />
      <small>{channels(c, g)}</small>
      {g.complaint > 0 && (
        <small>
          {m('投诉涉及', 'الشكاوى')} · {reasons(c, g)}
        </small>
      )}
      <p>
        {g.verdict === 'risk'
          ? m('投诉集中，转入观察。请核对问题后再评估。', 'راجع أسباب الشكاوى أولاً.')
          : bonus
            ? m('求购信号和站内数据同时出现，计入需求分。', 'ظهرت مؤشرات شراء مع بيانات المتجر.') +
              ' +' +
              c.num(bonus)
            : m('仅作补充观察，未加分。', 'للمتابعة فقط دون نقاط إضافية.')}
      </p>
    </section>
  )
}
export function DiscussionDigest({ c, items }) {
  if (!items?.length) return null
  return (
    <section className="sd-proof stack compact">
      <h3>
        {c.i('social')} · {tr(c)('近 7 天样本', 'عينة آخر ٧ أيام')}
      </h3>
      {items.map((g) => (
        <div className="row spread wrap" key={g.label}>
          <strong>
            {name(c, g)} · {c.num(g.mentions)}
          </strong>
          <span>
            {label(c, 'buy')} {c.num(g.buy)} · {label(c, 'complaint')} {c.num(g.complaint)}
          </span>
          <small>{label(c, g.verdict)}</small>
        </div>
      ))}
    </section>
  )
}

function ImportPanel({ c }) {
  const m = tr(c),
    [pending, set] = useState(),
    [error, warn] = useState(''),
    [ok, accept] = useState(false)
  const file = useRef(),
    version = useRef(0)
  async function preview(e) {
    const file = e.target.files[0]
    e.target.value = ''
    const seq = ++version.current
    set(null)
    accept(false)
    warn('')
    if (!file) return
    try {
      if (file.size > 1024 * 1024 || !file.name.toLowerCase().endsWith('.csv'))
        return warn(c.t('socialSize'))
      const text = new TextDecoder('utf8', { fatal: true }).decode(await file.arrayBuffer())
      if (seq !== version.current) return
      const matrix = plainTable(text).rows.map((x) => x.values)
      const { summary } = parseDiscussions(matrix, c.country, c.data.discussions.end, (k) => k)
      set({ matrix, summary })
    } catch (err) {
      if (seq === version.current)
        warn(c.t(err.code?.startsWith('social') ? err.code : 'socialHeader', { row: err.row }))
    }
  }
  const submit = async () => {
    if (!ok || !pending) return
    if (await c.run('socialImport', { matrix: pending.matrix, confirm: true })) {
      set(null)
      accept(false)
    }
  }
  return (
    <section className="panel stack compact sd-import">
      <div className="row wrap spread">
        <h2>
          <FileUp size={18} />
          {m('导入授权样本', 'استيراد عينة مرخصة')}
        </h2>
        <Tag tone={c.data.sources.social ? 'ok' : 'amber'}>
          {c.data.sources.social
            ? m('网关已配置', 'البوابة مهيأة')
            : m('社媒网关未配置', 'البوابة غير مهيأة')}
        </Tag>
      </div>
      <p>
        {m(
          '只使用获准分析的公开、已脱敏片段。每行一条，最长 480 字。确认后发送至当前泊岸服务，库内仅留分类、日期、平台和去重标记。',
          'استخدم مقتطفات عامة مرخصة ومنزوعة الهوية حتى 480 حرفاً. تُرسل إلى خدمة مارسا عند التأكيد، ويُحفظ التصنيف والتاريخ والمنصة وبصمة التكرار.',
        )}
      </p>
      <div className="row wrap">
        <Button icon={Download} onClick={() => outputCsv('discussion-' + c.country, [discussionHeaders])}>
          {m('下载模板', 'تنزيل النموذج')}
        </Button>
        <input ref={file} data-social="file" type="file" hidden accept=".csv" onChange={preview} />
        <Button
          data-social="choose"
          variant="primary"
          icon={FileUp}
          disabled={c.viewer}
          onClick={() => file.current.click()}
        >
          {m('选择 CSV', 'اختيار CSV')}
        </Button>
        <Button
          data-social="feed"
          icon={RefreshCw}
          disabled={c.viewer || !c.data.sources.social}
          onClick={() => c.run('socialFeed', { confirm: true })}
        >
          {m('读取授权讨论源', 'قراءة المصدر المرخص')}
        </Button>
      </div>
      <small dir="ltr">
        {c.country} · {platforms.join(' / ')} · YYYY-MM-DD · UTF-8
      </small>
      {error && <Notice error>{error}</Notice>}
      {pending && (
        <>
          <div className="sd-proof" data-social="preview">
            <strong>
              {m('本机预检', 'معاينة محلية')} · {c.num(pending.summary.accepted)} /{' '}
              {c.num(pending.summary.input)}
            </strong>
            <p>
              {m('重复', 'متكرر')} {pending.summary.duplicates} · {m('推广', 'إعلان')} {pending.summary.ads}{' '}
              · {m('未识别', 'غير معروف')} {pending.summary.unmatched}
            </p>
          </div>
          <CheckBox data-social="consent" checked={ok} onChange={accept}>
            {m(
              '我有权分析这些数据，已核对国家、日期并去除个人信息。',
              'لدي حق التحليل وتحققت من البلد والتاريخ وأزلت البيانات الشخصية.',
            )}
          </CheckBox>
          <div className="row wrap">
            <Button data-social="commit" variant="primary" disabled={!ok || c.viewer} onClick={submit}>
              {m('确认导入讨论', 'تأكيد الاستيراد')}
            </Button>
            <Button
              onClick={() => {
                set(null)
                accept(false)
              }}
            >
              {c.t('cancel')}
            </Button>
          </div>
        </>
      )}
    </section>
  )
}

export default function DiscussionPanel({ c }) {
  const m = tr(c),
    data = c.data.discussions
  const [category, filter] = useState('all'),
    [sort, order] = useState('mentions')
  const groups = [...new Set(data.items.map((x) => x.category))]
  const selected = groups.includes(category) ? category : 'all'
  const rows = data.items
    .filter((x) => selected === 'all' || x.category === selected)
    .sort((a, b) => b[sort] - a[sort] || b.mentions - a.mentions)
  const topics = new Map([...c.data.topics, ...c.data.groups.flatMap((x) => x.items)].map((x) => [x.id, x]))
  const sum = (k) => rows.reduce((n, g) => n + g[k], 0)
  const output = () =>
    outputCsv((c.demo ? 'TEST-' : '') + 'social-' + c.country + '-' + data.end, [
      [
        'country',
        'demo',
        'from',
        'to',
        'product',
        'category',
        'mentions',
        'previous',
        'change_pct',
        'buy',
        'complaints',
        'praise',
        'other',
        'platforms',
        'issues',
        'verdict',
      ],
      ...rows.map((g) => [
        c.country,
        c.demo,
        data.start,
        data.end,
        name(c, g),
        g.category,
        g.mentions,
        g.previous,
        g.change ?? '',
        g.buy,
        g.complaint,
        g.praise,
        g.neutral,
        channels(c, g),
        reasons(c, g),
        g.verdict,
      ]),
    ])
  return (
    <div className="stack sd" data-social="panel">
      <section className="panel stack compact">
        <div className="row wrap spread">
          <h2>
            <MessagesSquare size={19} />
            {m('大家在讨论哪些商品', 'المنتجات الأكثر تداولاً')}
          </h2>
          <div className="row wrap">
            {c.demo && <Tag tone="amber">{m('模拟样本', 'عينة تدريبية')}</Tag>}
            <small>
              <bdi dir="ltr">
                {data.start} – {data.end}
              </bdi>{' '}
              · {c.i(c.country)}
            </small>
            <Button icon={Download} data-social="export" disabled={!rows.length} onClick={output}>
              {c.t('export')}
            </Button>
          </div>
        </div>
        <p>
          {m(
            '按样本标注的国家统计，服务器位置不参与判断。阿联酋样本不代表迪拜市。讨论数、询价数都不能当作订单。',
            'البلد من مصدر العينة ولا يُستنتج من موقع الخادم. بيانات الإمارات لا تخص دبي وحدها. النقاشات والاستفسارات ليست مبيعات.',
          )}
        </p>
        <div className="sd-stats">
          {[
            ['mentions', m('讨论条数', 'نقاشات')],
            ['buy', label(c, 'buy')],
            ['complaint', label(c, 'complaint')],
            ['products', m('商品主题', 'منتجات')],
          ].map(([k, text]) => (
            <div key={k}>
              <small>{text}</small>
              <strong data-social-total={k}>{c.num(k === 'products' ? rows.length : sum(k))}</strong>
            </div>
          ))}
        </div>
        <div className="row wrap spread">
          <div className="row wrap">
            <Select
              aria-label={m('筛选品类', 'الفئة')}
              data-social="category"
              value={selected}
              items={[['all', m('全部品类', 'كل الفئات')], ...groups.map((k) => [k, c.i(k)])]}
              onChange={filter}
            />
            <Select
              aria-label={m('排序方式', 'ترتيب')}
              value={sort}
              data-social="sort"
              items={['mentions', 'buy', 'complaint'].map((k, i) => [
                k,
                [
                  m('讨论最多', 'الأكثر تداولاً'),
                  m('求购最多', 'الأكثر طلباً'),
                  m('投诉最多', 'الأكثر شكاوى'),
                ][i],
              ])}
              onChange={order}
            />
          </div>
          <Button icon={ArrowUpRight} onClick={() => c.choose('rank')}>
            {m('查看推荐与生成日报', 'التوصيات والتقرير')}
          </Button>
        </div>
        <small>
          {m(
            '近 7 天与前 7 天比较。上期少于 3 条时不计算增幅。图中每根柱代表一天，深色为本期。',
            'آخر 7 أيام مقابل الأيام السبعة السابقة. لا يُحسب التغير إن كانت العينة السابقة أقل من 3. اللون الداكن للأسبوع الحالي.',
          )}
          {data.duplicates > 0 && ' · ' + m('跨批去重 ', 'تكرار محذوف ') + c.num(data.duplicates)}
        </small>
      </section>
      {!rows.length && (
        <div className="panel stack compact">
          <h3>{m('近 7 天暂无有效样本', 'لا توجد عينة حديثة')}</h3>
          <p>
            {c.demo
              ? m('点击上方「载入练习数据」，查看合成样例。', 'حمّل بيانات التدريب في الأعلى.')
              : m('可在下方导入文件，或请管理员配置授权网关。', 'استورد ملفاً أو اطلب إعداد البوابة.')}
          </p>
        </div>
      )}
      {rows.map((g, index) => {
        const topic = topics.get(c.country + ':item:' + g.label)
        const max = Math.max(...g.timeline)
        return (
          <article className="sd-item" key={g.label} data-social-item={g.label}>
            <div className="stack compact sd-title">
              <div className="row wrap">
                <small dir="ltr">{String(index + 1).padStart(2, '0')}</small>
                <h3>{name(c, g)}</h3>
                <Tag>{c.i(g.category)}</Tag>
              </div>
              <small>{channels(c, g)}</small>
              <span className="sd-spark" aria-hidden="true" dir="ltr">
                {g.timeline.map((v, j) => (
                  <i key={j} style={{ height: v ? Math.round((100 * v) / max) + '%' : '2px' }} />
                ))}
              </span>
              <small>
                {m('本期', 'الحالي')} {c.num(g.mentions)} · {m('上期', 'السابق')} {c.num(g.previous)} ·{' '}
                <bdi>{trend(c, g)}</bdi>
              </small>
            </div>
            <div className="stack compact">
              <Split c={c} g={g} />
              {g.complaint > 0 && (
                <small>
                  {m('问题', 'المشكلات')} · {reasons(c, g)}
                </small>
              )}
            </div>
            <div className="stack compact sd-verdict">
              <div>
                <Tag tone={g.verdict === 'risk' ? 'amber' : g.verdict === 'interest' ? 'ok' : ''}>
                  {label(c, g.verdict)}
                </Tag>
              </div>
              {topic ? (
                <Button data-social="detail" icon={ChevronRight} onClick={() => c.open(topic)}>
                  {topic.status === 'watch'
                    ? m('查看观察依据', 'أسباب المتابعة')
                    : m('查看选品依据', 'أسباب الاختيار')}
                  {topic.discussionBonus > 0 && ' +' + c.num(topic.discussionBonus)}
                </Button>
              ) : (
                <small>
                  {m(
                    '当前选品结果未匹配，需核对站内数据或筛选条件。',
                    'لا تطابق. راجع بيانات المتجر والمرشحات.',
                  )}
                </small>
              )}
            </div>
          </article>
        )
      })}
      {!c.demo && <ImportPanel c={c} />}
      <div className="row wrap spread">
        <small>
          {m(
            '按词典和语句规则分类，可能误判反讽或多商品讨论。可在数据来源中撤回批次。',
            'تصنيف بالقواعد وقد يخطئ في السخرية أو تعدد المنتجات. يمكن سحب الدفعة من المصادر.',
          )}
        </small>
        <Button onClick={() => c.choose('sources')}>{c.i('sources')}</Button>
      </div>
    </div>
  )
}

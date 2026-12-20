import { useState } from 'react'
import { RefreshCw, Download, ExternalLink, Trash2 } from 'lucide-react'
import { Button, Select, Tag, Notice } from './base.jsx'
import { outputCsv } from '../finance-files.mjs'
import { saveFile } from '../noon-files.mjs'
import { marketBook } from '../market-book.mjs'
import '../public-market.css'
const actions = {
  risk: ['核查投诉', 'تحقق من الشكاوى'],
  verify: ['核对站内需求', 'تحقق من الطلب'],
  observe: ['继续观察', 'متابعة'],
  unpriced: ['缺少在售报价', 'لا سعر متاح'],
  price: ['仅供比价', 'للمقارنة فقط'],
}
const focusOptions = [
  ['power', '充电宝', 'بنك طاقة'],
  ['earphones', '耳机', 'سماعات رأس'],
  ['lens', '相机镜头', 'عدسة كاميرا'],
  ['fan', '便携风扇', 'مروحة محمولة'],
]
function Link({ url, children }) {
  return (
    <a className="link om-link" href={url} target="_blank" rel="noopener noreferrer">
      {children}
      <ExternalLink size={13} />
    </a>
  )
}
const fresh = (s) => s && !s.error && !s.outdated
export default function PublicMarket({ c }) {
  const {
    data: { openData: d = {}, openGroups: groups = [], sources },
    lang,
    country,
    currency,
    num,
    i,
    date,
    run,
    viewer,
  } = c
  const [filter, filterBy] = useState('all'),
    [pick, setPick] = useState('all'),
    [query, setQuery] = useState('power'),
    [global, show] = useState(null)
  const ar = lang === 'ar',
    m = (z, a) => (ar ? a : z),
    label = (g) => (ar ? g.ar : g.label)
  const city = country === 'AE' ? 'Dubai' : 'Riyadh'
  const shop = country === 'AE' ? 'Ambly Trading' : 'UBlue'
  const cards = [
    ['trends', 'Google Trends', m('国家热搜', 'رائج في البلد')],
    [
      'posts',
      'Mastodon',
      d.posts?.tags?.map((tag) => '#' + tag).join(' · ') ||
        '#' + city.toLowerCase() + (country === 'AE' ? ' · #uae' : ' · #saudiarabia'),
    ],
    ['forum', 'Hacker News', city + (country === 'AE' ? ' · UAE' : ' · Saudi Arabia')],
    ['offers', shop, m('当年最新上架', 'الأحدث لهذا العام')],
    ...(country === 'AE' ? [['as2', 'AS2', m('当年最新上架', 'الأحدث لهذا العام')]] : []),
    ...(d.adwa ? [['adwa', 'Adwa Trading', m('美妆与日用', 'العناية والتجميل')]] : []),
    ...(d.kidilo ? [['kidilo', 'Kidilo', m('母婴用品', 'مستلزمات الأطفال')]] : []),
  ].filter((x) => x[0] !== 'trends' || sources.google || d.trends)
  const collect = (source) =>
    run('publicRead', {
      source,
      confirm: true,
      expanded: !!(d.adwa || d.kidilo),
    })
  const stamp = c.data.discussions.end
  const exportEvidence = (parts, world = false, table = false) => {
    const detail = [
      ar
        ? [
            'النطاق',
            'المصدر',
            'وقت القراءة UTC',
            'الموقع أو الكلمة',
            'الوارد',
            'الصالح',
            'الحالة',
            'المنتج',
            'بحث Google',
            'حد البحث الأدنى',
            'تاريخ النشر UTC',
            'النقاشات',
            'طلب',
            'شكاوى',
            'العملة',
            'السعر',
            'التوفر',
            'اسم المنتج',
            'الرابط',
          ]
        : [
            '范围',
            '来源',
            '读取时间 UTC',
            '城市词或查询对象',
            '来源返回条数',
            '来源保留条数',
            '状态',
            '商品主题',
            'Google 热搜原词',
            '搜索量下限',
            '发布时间 UTC',
            '讨论条数',
            '求购询价',
            '投诉',
            '币种',
            '公开标价',
            '库存状态',
            '商品原名',
            '原始链接',
          ],
    ]
    detail[0].push(m('采集筛选区间或查询', 'الفترة أو الاستعلام'))
    for (const s of parts) {
      const meta = [
        world ? m('全球参考', 'عالمي') : country,
        s.name || s.key,
        s.at,
        s.city || (world ? label(s) : s.period),
        s.received,
        s.accepted,
        s.error
          ? error(s)
          : s.missing?.length
            ? m('部分失败 ', 'تعذر ') + s.missing.join(' / ')
            : s.outdated
              ? m('已过期', 'منتهي')
              : m('已读取', 'تمت القراءة'),
      ]
      const list = fresh(s) && s.items.length ? s.items : [{}]
      for (const [j, x] of list.entries()) {
        const cols = [...meta]
        if (j) {
          cols[4] = null
          cols[5] = null
        }
        detail.push([
          ...cols,
          label(x),
          x.term,
          x.volume,
          x.observedAt,
          x.mentions,
          x.buy,
          x.complaint,
          s.currency,
          x.price,
          x.available == null ? null : stock(x),
          x.title,
          x.url || s.link,
          s.sourceQuery || s.period,
        ])
      }
    }
    if (table) return detail
    outputCsv((world ? 'Global-reference-' : 'Market-evidence-' + country + '-') + stamp, detail)
  }
  const categories = [...new Set(groups.map((g) => g.category))]
  const selected = categories.includes(pick) ? pick : 'all'
  const rows = groups.filter(
    (g) => (selected === 'all' || selected === g.category) && (filter === 'all' || g.action === filter),
  )
  const offers = c.data.listings || []
  const catalog = [d.offers, d.as2, d.adwa, d.kidilo].some(fresh)
  const recent = Object.values(d).filter(fresh)
  const count = (k) => groups.reduce((n, g) => n + g[k], 0)
  const titles = (g) => [...new Set(g.sources.map((k) => d[k].name))].join(' / ')
  const ranks = (g) =>
    Object.entries(g.ranks)
      .map(([name, n]) => name + ' #' + n)
      .join(' / ')
  const distinct = recent.filter((p) => p.currency).reduce((n, p) => n + p.accepted, 0) - offers.length
  const posts = fresh(d.posts) || fresh(d.forum)
  const fields = ar
    ? [
        'السوق',
        'التاريخ',
        'الفئة',
        'المنتج',
        'المصادر',
        'النقاشات',
        'استفسار',
        'شكاوى',
        'النتائج',
        'متاح',
        'العملة',
        'أقل سعر متاح',
        'أعلى سعر متاح',
        'كلمات Google',
        'تطابق نون',
        'الإجراء',
      ]
    : [
        '市场',
        '当地日期',
        '品类',
        '商品主题',
        '来源',
        '地区话题讨论',
        '询价求购',
        '投诉',
        '目录条目',
        '标为有货',
        '币种',
        '在售最低标价',
        '在售最高标价',
        'Google 热词',
        '匹配 NOON 报表',
        '建议',
      ]
  const summary = () => [
    [
      ...fields,
      ...(ar
        ? [
            'أسعار متاحة',
            'ترتيب الأحدث',
            'القراءة السابقة',
            'أقل سعر سابق',
            'المتجر',
            'المنتج الأقل سعراً',
            'الرابط',
          ]
        : [
            '有效报价数',
            '本店上新顺序',
            '上次采样日',
            '上次最低价',
            '最低价商户',
            '最低价商品原名',
            '最低价原链接',
          ]),
    ],
    ...rows.map((g) => [
      country,
      stamp,
      i(g.category),
      label(g),
      titles(g),
      posts ? g.mentions : null,
      posts ? g.buy : null,
      posts ? g.complaint : null,
      catalog ? g.listings : null,
      catalog ? g.available : null,
      currency,
      g.low,
      g.high,
      g.terms.join(' / '),
      g.noon ? m('有', 'نعم') : '',
      m(...actions[g.action]),
      catalog ? g.priced : null,
      ranks(g),
      g.previous?.day,
      g.previous?.low,
      g.cheapest?.shop,
      g.cheapest?.title,
      g.cheapest?.url,
    ]),
  ]
  const output = () => outputCsv('Public-market-' + country + '-' + stamp, summary())
  const offerTable = () => [
    ar
      ? [
          'السوق',
          'وقت القراءة',
          'المصدر',
          'الفئة',
          'المنتج',
          'العنوان',
          'العملة',
          'السعر',
          'التوفر',
          'الرابط',
        ]
      : [
          '市场',
          '读取时间 UTC',
          '商家',
          '品类',
          '商品主题',
          '原始商品名',
          '币种',
          '公开标价',
          '库存状态',
          '原链接',
          '本店上新顺序',
        ],
    ...offers.map((g) => [
      country,
      g.at,
      g.shop,
      i(g.category || 'other'),
      label(g),
      g.title,
      currency,
      g.price,
      stock(g),
      g.url,
      g.rank,
    ]),
  ]
  const offerFile = () => outputCsv('Offers-' + country + '-' + stamp, offerTable())
  const stock = (g) => (g.available ? m('有货', 'متاح') : m('缺货', 'غير متاح'))
  const price = (g) => (g.low == null ? '—' : num(g.low) + (g.high !== g.low ? ' – ' + num(g.high) : ''))
  const error = (s) =>
    s.error === 'rateLimited'
      ? m('请求受限，稍后再试', 'محاولات كثيرة')
      : s.error === 'forbidden'
        ? m('上游拒绝读取', 'المصدر رفض الطلب')
        : c.t(s.error)
  const quality = [
    ar
      ? [
          'المصدر',
          'الحالة',
          'وارد',
          'مقبول',
          'قديم',
          'محمي أو طويل',
          'ترويج',
          'غير مطابق',
          'مكرر',
          'تم استبعاده',
          'فشل جزئي',
        ]
      : [
          '数据渠道',
          '状态',
          '返回',
          '保留',
          '过期',
          '隐私或超长',
          '营销',
          '无关或未识别',
          '重复讨论',
          '格式或重复商品',
          '缺失检索',
        ],
    ...cards.map(([key, title, desc]) => {
      const s = d[key],
        r = s?.rejected
      return [
        title + ' · ' + desc,
        !s
          ? m('未读', 'لم يقرأ')
          : s.error
            ? error(s)
            : s.outdated
              ? m('已过期', 'منتهي')
              : s.missing?.length
                ? m('部分失败', 'جزئي')
                : m('已读', 'تم'),
        s?.received,
        s?.accepted,
        r?.expired,
        r?.restricted,
        r?.promotional,
        r?.irrelevant,
        r?.duplicate,
        r?.invalidOrDuplicate ?? r?.invalid,
        s?.missing?.join(' / '),
      ]
    }),
  ]
  const download = () =>
    saveFile(
      'Marsa-' + country + '-' + stamp + '.xlsx',
      marketBook(
        {
          [m('选品表', 'الاختيار')]: summary(),
          [m('去重商品', 'المنتجات')]: offerTable(),
          [m('清洗记录', 'التنظيف')]: quality,
          [m('来源明细', 'المصادر')]: exportEvidence(Object.values(d), false, true),
          [m('统计说明', 'المنهج')]: [
            [m('项目', 'بند'), m('口径', 'منهج'), m('数量', 'عدد')],
            [
              m('地区讨论', 'النقاش'),
              m(
                '近14天城市和国家话题，按平台和日期去重。地点词不能证明常住地。',
                'آخر 14 يوماً. الوسم لا يثبت الإقامة.',
              ),
            ],
            [m('商品去重', 'مكرر'), m('合并的重复商品链接数', 'روابط مكررة بين الصفحات'), distinct],
            [
              m('需求', 'طلب'),
              m(
                '至少两条求购且达到讨论的30%，超过投诉并有第二渠道求购、热搜或站内报表同词。',
                'طلبان أو أكثر بنسبة 30% مع تأييد مستقل وعدد يتجاوز الشكاوى.',
              ),
            ],
            [
              m('时效', 'الفترة'),
              m(
                stamp.slice(0, 4) +
                  ' 年当地上架，按发布时间倒序每店最多 30 款，按商家接口日期条件筛选。热搜限近24小时。',
                'أحدث 30 منتجاً لكل متجر خلال السنة وفق مرشح التاريخ. آخر 24 ساعة للبحث.',
              ),
            ],
            [
              m('标价', 'الأسعار'),
              m(
                '同主题可能含不同规格，最低价只计有货有效报价。商家排序与销量不同。',
                'قد تختلف المواصفات. الأسعار للمتاح فقط. الترتيب لا يثبت المبيعات.',
              ),
            ],
            [
              m('范围', 'النطاق'),
              m(
                '选品表使用当前筛选，其余工作表覆盖当前市场。空白表示未取得或不适用。',
                'التصفية للورقة الأولى فقط. الفراغ يعني غياب البيانات.',
              ),
            ],
          ],
        },
        ar,
      ),
    )
  const displayNum = (v) => (v == null ? '—' : num(v))
  return (
    <section className="panel stack om" data-open="panel">
      <div className="row wrap spread">
        <div>
          <h2>{m('公开市场数据', 'بيانات السوق العامة')}</h2>
          <small>
            {stamp.slice(0, 4)} ·{' '}
            {m(
              '当地上新 · 讨论近 14 天 · 热搜近 24 小时',
              'أحدث المنتجات · نقاشات 14 يوماً · البحث 24 ساعة',
            )}
          </small>
        </div>
        <Button
          icon={RefreshCw}
          variant="primary"
          disabled={viewer || !sources.publicSources}
          data-open="all"
          onClick={() => collect('all')}
        >
          {m('一键采集并整理', 'جمع البيانات وتنظيمها')}
        </Button>
      </div>
      {!!recent.length && (
        <div className="om-score" data-open="score">
          {[
            [m('商品讨论', 'نقاشات'), posts ? count('mentions') : null],
            [m('询价求购', 'طلبات'), posts ? count('buy') : null],
            [
              m('待核验需求', 'للمراجعة'),
              posts ? groups.filter((g) => g.action === 'verify').length : null,
            ],
            [m('有效在售报价', 'أسعار متاحة'), catalog ? count('priced') : null],
          ].map(([k, v]) => (
            <div key={k}>
              <small>{k}</small>
              <strong>{displayNum(v)}</strong>
            </div>
          ))}
          <Button variant="primary" icon={Download} data-open="book" onClick={download}>
            {m('下载 Excel 选品表', 'تصدير Excel')}
          </Button>
        </div>
      )}
      {Object.keys(d).length > 0 && (
        <div className="row wrap">
          <Button data-open="evidence" icon={Download} onClick={() => exportEvidence(Object.values(d))}>
            {m('导出全部来源明细', 'تصدير تفاصيل المصادر')}
          </Button>
          <small>
            {m('含热搜原词、讨论统计、商品报价与链接', 'البحث وإحصاءات النقاش والأسعار والروابط')}
          </small>
        </div>
      )}
      <div className="om-cards">
        {cards.map(([key, title, desc]) => {
          const s = d[key]
          return (
            <div key={key} className="om-card" data-provider={key}>
              <strong>{s?.link ? <Link url={s.link}>{title}</Link> : title}</strong>
              <small>{desc}</small>
              {s?.error ? (
                <span className="om-warn" role="status">
                  {error(s)}
                </span>
              ) : s ? (
                <>
                  <b>
                    {num(s.accepted)} / {num(s.received)}{' '}
                    <small>{m('保留 / 返回', 'مقبول / إجمالي')}</small>
                  </b>
                  <small>
                    {date(s.at)} {s.cached && m('缓存', 'محفوظ')}
                  </small>
                </>
              ) : (
                <small>{m('尚未读取', 'لم تُقرأ بعد')}</small>
              )}
              {s?.missing?.length > 0 && (
                <span className="om-warn">
                  {m('部分失败 ', 'تعذر ')}
                  {s.missing.join(' / ')}
                </span>
              )}
              {s?.outdated && <Tag tone="amber">{m('已过期，请更新', 'بيانات قديمة')}</Tag>}
              <Button
                className="sm"
                disabled={viewer || !sources.publicSources || (key === 'trends' && !sources.google)}
                data-open={key}
                onClick={() => collect(key)}
              >
                {s?.error ? m('重试', 'أعد المحاولة') : m('单独读取', 'تحديث')}
              </Button>
            </div>
          )
        })}
      </div>
      <small>
        {m(
          '公开帖子按城市和国家标签或关键词抽样，取近 14 天内能识别商品的片段。标签不能证明居住地。同年商品按商家接口发布日期筛选，每店最多 30 款。标价和上新次序不代表销量。仅在获准范围内使用。',
          'عينة من منشورات آخر 14 يوماً باسم المدينة أو وسمها، وليست دليلاً على الإقامة. الأسعار من صفحة لكل قائمة. الأسعار والترتيب لا يمثلان المبيعات. استخدمها ضمن الحقوق المتاحة.',
        )}
      </small>
      {!!recent.length && (
        <details data-open="quality">
          <summary>
            {m('查看清洗记录', 'تفاصيل التنظيف')} · {m('链接去重', 'روابط مكررة')} {num(distinct)} ·{' '}
            {m('唯一商品', 'منتجات فريدة')} {num(offers.length)}
          </summary>
          <div className="om-scroll">
            <table>
              <thead>
                <tr>
                  {quality[0].map((t) => (
                    <th key={t}>{t}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {quality.slice(1).map((row) => (
                  <tr key={row[0]}>
                    {row.map((v, j) => (
                      <td key={j}>{v ?? '—'}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {posts && !count('mentions') && (
        <Notice>
          {m(
            '本次地区样本未识别出商品讨论。保留下方报价供比价，不据此判断购买需求。',
            'لم نجد نقاشات مطابقة لمنتج في العينة الإقليمية. الأسعار للمقارنة فقط.',
          )}
        </Notice>
      )}
      {!!groups.length && (
        <>
          <div className="row wrap spread">
            <h3>
              {m('选品核对表', 'قائمة التحقق')} · {num(rows.length)}
            </h3>
            <div className="row wrap">
              <Select
                data-open="action"
                aria-label={m('建议', 'التوصية')}
                value={filter}
                onChange={filterBy}
                items={[
                  ['all', m('全部建议', 'الكل')],
                  ...Object.entries(actions).map(([k, v]) => [k, m(...v)]),
                ]}
              />
              <Select
                data-open="category"
                aria-label={m('品类', 'الفئة')}
                value={selected}
                items={[['all', m('全部品类', 'كل الفئات')], ...categories.map((k) => [k, i(k)])]}
                onChange={setPick}
              />
              <Button icon={Download} data-open="export" onClick={output}>
                {m('导出选品表', 'تصدير الملخص')}
              </Button>
            </div>
          </div>
          <div className="om-scroll">
            <table>
              <thead>
                <tr>
                  {[
                    m('商品及来源', 'المنتج والمصدر'),
                    m('讨论', 'نقاش'),
                    m('求购', 'طلب'),
                    m('投诉', 'شكوى'),
                    m('有货 / 目录', 'متاح / الكل'),
                    m('标价', 'سعر') + ' ' + currency,
                    m('建议', 'التوصية'),
                  ].map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((g) => (
                  <tr data-open-row={g.label} key={g.label}>
                    <td>
                      <strong dir="auto">{label(g)}</strong>
                      <small>
                        {i(g.category)} · {titles(g)}
                        {g.noon ? ' · NOON' : ''}
                      </small>
                    </td>
                    {['mentions', 'buy', 'complaint'].map((k) => (
                      <td key={k}>{posts ? num(g[k]) : '—'}</td>
                    ))}
                    <td>{g.listings ? num(g.available) + ' / ' + num(g.listings) : '—'}</td>
                    <td dir="ltr">
                      {g.cheapest ? <Link url={g.cheapest.url}>{price(g)}</Link> : price(g)}
                      {g.previous && (
                        <small>
                          {g.previous.day} · {num(g.previous.low)}
                        </small>
                      )}
                      {ranks(g) && <small>{ranks(g)}</small>}
                    </td>
                    <td>
                      <Tag tone={g.action === 'risk' ? 'amber' : g.action === 'verify' ? 'ok' : ''}>
                        {m(...actions[g.action])}
                      </Tag>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <small>
            {m(
              '按商品主题合并不同规格。价格只统计有货且报价有效的条目。各平台各自去重，讨论数不代表独立人数。',
              'يشمل التصنيف مواصفات مختلفة. نطاق السعر للمنتجات المتاحة فقط. تُحذف التكرارات داخل كل منصة.',
            )}
          </small>
        </>
      )}
      {!!offers.length && (
        <details data-open="offer-list">
          <summary>
            {m('查看商品、报价和原链接', 'المنتجات والأسعار والروابط')} ({num(offers.length)})
          </summary>
          <div className="stack compact">
            <Button data-open="offer-export" icon={Download} onClick={offerFile}>
              {m('导出全部商品明细', 'تصدير المنتجات')}
            </Button>
            {offers.map((o) => (
              <div className="om-detail" key={o.url}>
                <Link url={o.url}>
                  <bdi>{o.title}</bdi>
                </Link>
                <span>
                  {o.shop} {o.rank ? '#' + o.rank : ''} · {stock(o)} · {displayNum(o.price)} {currency}
                </span>
              </div>
            ))}
          </div>
        </details>
      )}
      {fresh(d.trends) && (
        <details>
          <summary>
            {m('查看 Google 热搜原词', 'عمليات بحث Google')} ({num(d.trends.accepted)})
          </summary>
          <div className="stack compact">
            {d.trends.items.map((x, n) => (
              <div className="om-detail" key={n}>
                <bdi>{x.term}</bdi>
                <span dir="ltr">{x.volume == null ? '—' : num(x.volume) + '+'}</span>
              </div>
            ))}
          </div>
        </details>
      )}
      {sources.publicSources && (
        <details data-open="global">
          <summary>{m('另外看看全球商品讨论', 'نقاشات المنتجات عالمياً')}</summary>
          <p>
            {m(
              '单独查询 Hacker News 近 14 天的全球样本，仅供参考，不计入地区统计。',
              'عينة عالمية منفصلة من Hacker News خلال 14 يوماً، لا تدخل في بيانات السوق.',
            )}
          </p>
          <div className="row wrap">
            <Select
              aria-label={m('全球商品', 'المنتج العالمي')}
              items={focusOptions.map(([k, z, a]) => [k, m(z, a)])}
              value={query}
              onChange={(k) => {
                setQuery(k)
                show(null)
              }}
            />
            <Button
              disabled={viewer}
              data-open="query"
              onClick={async () => {
                show(null)
                show((await run('publicFocus', { source: query, confirm: true }))?.focus)
              }}
            >
              {m('查询全球样本', 'بحث عالمي')}
            </Button>
          </div>
          {global &&
            (global.error ? (
              <Notice error>{error(global)}</Notice>
            ) : (
              <div className="row wrap" data-open="world-result">
                <Link url={global.link}>{label(global)}</Link>
                <Button
                  data-open="world-csv"
                  icon={Download}
                  onClick={() => exportEvidence([global], true)}
                >
                  {m('导出全球参考', 'تصدير عالمي')}
                </Button>
                {m('有效讨论', 'نقاشات')} {num(global.accepted)} / {num(global.received)} ·{' '}
                {m('询价', 'طلب')} {num(global.items[0]?.buy || 0)} · {m('投诉', 'شكاوى')}{' '}
                {num(global.items[0]?.complaint || 0)}
              </div>
            ))}
        </details>
      )}
      {Object.keys(d).length > 0 && (
        <div className="row wrap spread">
          <small>
            {m(
              '每个来源缓存 10 分钟。清除本表后，Google 热搜批次仍可在数据来源中单独移除。',
              'تخزين مؤقت لعشر دقائق. احذف دفعة Google بشكل منفصل من المصادر.',
            )}
          </small>
          <Button
            disabled={viewer}
            icon={Trash2}
            data-open="clear"
            onClick={() => {
              if (confirm(m('清除当前市场的公开数据表？', 'مسح الجدول الحالي؟')))
                run('publicClear', { confirm: true })
            }}
          >
            {m('清除本表', 'مسح الجدول')}
          </Button>
        </div>
      )}
    </section>
  )
}

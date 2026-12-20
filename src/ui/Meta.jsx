import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Unplug,
  CheckCircle2,
  CircleAlert,
  RefreshCw,
  Send,
  FileDown,
  MessageCircle,
  IdCard,
  PencilLine,
} from 'lucide-react'
import { api } from '../client.mjs'
import { outputCsv } from '../finance-files.mjs'
import { Button, Field, Select, CheckBox, Modal, Notice } from './base.jsx'
import '../meta.css'

const labels = {
  posts: ['主页发帖', 'نشر منشور'],
  messages: ['主页消息', 'رسائل الصفحة'],
  leads: ['表单线索', 'عملاء النماذج'],
  disabled: ['未配置', 'غير مُعدّ'],
  disconnected: ['未连接', 'غير متصل'],
  active: ['已绑定', 'متصل'],
  expired: ['授权已失效', 'انتهى التفويض'],
  forbidden: ['此账号未获接入权限', 'لا يملك الحساب إذن الربط'],
  vault: ['无法读取加密记录，请管理员核对密钥', 'تعذر فتح السجل المشفر. راجع مفتاح الخادم'],
  metaNetwork: ['连接失败，请检查网络后重新核验。', 'تعذّر الاتصال. تحقق من الشبكة ثم أعد الفحص.'],
  metaPermission: [
    '权限或主页任务不足。请核对应用审核和主页分配。',
    'تحقق من أذونات التطبيق ومهام الصفحة.',
  ],
  metaDenied: ['已取消或拒绝授权。', 'تم إلغاء التفويض أو رفضه.'],
  metaExpired: ['令牌已失效，请重新授权。', 'انتهت صلاحية الرمز. أعد التفويض.'],
  metaInUse: ['此主页或 Facebook 账号已绑定其他泊岸账号。', 'الحساب أو الصفحة مرتبطان بحساب آخر.'],
  metaChanged: ['绑定已变化，切换主页前须断开原绑定。', 'تغيّر الربط. افصل الصفحة الحالية قبل تبديلها.'],
  metaTimeout: ['登录已过期，请重新开始。', 'انتهت مهلة تسجيل الدخول. حاول من جديد.'],
  metaReadOnly: ['管理员尚未开放此项操作。', 'لم يُفعّل المسؤول هذا الإجراء.'],
  metaNoPage: ['未获取可管理的主页，请检查主页访问权限。', 'لا توجد صفحة متاحة. راجع صلاحياتك.'],
  metaWindow: ['已超过 24 小时回复窗口。', 'انتهت مهلة الرد البالغة 24 ساعة.'],
  metaShared: ['应用已有其他订阅，请管理员先核对，避免覆盖。', 'توجد اشتراكات أخرى. راجع المسؤول.'],
  metaLimited: ['请求受限，请稍后再试。', 'تم بلوغ حد الطلبات. حاول لاحقاً.'],
  metaDuplicate: ['操作已记录，请先核对回执。', 'الطلب مسجّل. تحقق من الإيصال.'],
  metaUncertain: [
    '执行结果不确定，请先在 Meta 后台核对，避免重复发送。',
    'النتيجة غير مؤكدة. تحقق في Meta قبل تكرار الإرسال.',
  ],
  metaRejected: ['Meta 拒绝了请求，请核对应用和主页权限。', 'رفضت Meta الطلب. راجع الصلاحيات.'],
  metaProtocol: [
    '返回数据未通过核验，请核对应用、版本和订阅配置。',
    'تعذّر التحقق من الاستجابة. راجع إعداد التطبيق والإصدار.',
  ],
  metaPopup: ['请允许登录窗口，核对 HTTPS 回调域名后重试。', 'اسمح بنافذة الدخول وتأكد من عنوان HTTPS.'],
  forget: ['删除本地记录', 'حذف السجل المحلي'],
  metaVault: ['加密记录无法读取，请管理员检查密钥。', 'تعذّرت قراءة السجل المشفر. راجع المسؤول.'],
  metaConfirm: ['请先确认操作。', 'يرجى تأكيد الإجراء.'],
  sent: ['已受理', 'تم القبول'],
  uncertain: ['结果待核', 'تحقق من النتيجة'],
  rejected: ['未受理', 'لم يُقبل'],
  pending: ['等待拉取', 'قيد الجلب'],
  ready: ['已回传', 'مستلم'],
  failed: ['拉取失败', 'فشل الجلب'],
  post: ['发布到主页', 'نشر على الصفحة'],
  reply: ['回复此消息', 'الرد على الرسالة'],
  select: ['绑定此主页', 'ربط الصفحة'],
  subscribe: ['更新订阅', 'تحديث الاشتراك'],
  disconnect: ['仅断开本地连接', 'فصل محلي'],
  revoke: ['撤销 Meta 应用授权', 'إلغاء تفويض التطبيق'],
  retry: ['重试拉取', 'إعادة الجلب'],
  export: ['导出本页线索', 'تصدير الصفحة الحالية'],
}
const mapping = { messages: 'messages', leads: 'leadgen' }
const call = (op, params = {}) => api('meta', { ...params, op, demo: false })
export default function Meta({ c }) {
  const m = (zh, ar) => (c.lang === 'ar' ? ar : zh)
  if (c.demo)
    return (
      <section className="panel stack">
        <h2>Facebook</h2>
        <p>
          {m('练习区不连接 Facebook。请切换到正式区查看配置。', 'لا يوجد اتصال بفيسبوك في الوضع التجريبي.')}
        </p>
      </section>
    )
  return <Connection c={c} m={m} />
}
function Connection({ c, m }) {
  const [data, set] = useState(null),
    [busy, lock] = useState(false),
    [error, issue] = useState(''),
    [note, say] = useState('')
  const [dialog, ask] = useState(null),
    [page, choose] = useState(''),
    [fields, mark] = useState([]),
    [post, edit] = useState(c.metaDraft || '')
  const [answer, respond] = useState(''),
    [target, pick] = useState(null),
    [view, show] = useState('posts')
  const flow = useRef(null),
    pending = useRef(false),
    banner = useRef(null)
  const label = (k) => (labels[k] ? m(...labels[k]) : c.t(k || 'internal'))
  const date = (t) =>
    new Date(t).toLocaleString(c.lang === 'ar' ? 'ar-SA-u-ca-gregory' : 'zh-CN', { hour12: false })
  const active = data?.status === 'active'
  function stop() {
    flow.current?.()
    flow.current = null
  }
  function apply(v, quiet = false) {
    set(v)
    if (!quiet || data?.rev !== v.rev || data?.fields?.join() !== v.fields?.join()) mark(v.fields || [])
    if (!quiet || data?.selection !== v.selection) choose(v.pages?.[0]?.id || '')
    if (!v.phase || v.phase === 'select') stop()
    if (!v.messages?.some((x) => x.id === target?.id)) {
      pick(null)
      respond('')
    }
    if (v.features?.length && !v.features.includes(view)) show(v.features[0])
  }
  async function run(op = 'status', params = {}, quiet = false) {
    if (pending.current) return
    pending.current = true
    if (!quiet) {
      lock(true)
      issue('')
      say('')
    }
    try {
      const v = await call(op, { rev: data?.rev, offset: data?.offset || 0, ...params })
      apply(v, quiet)
      if (op === 'post') {
        edit('')
        c.setMetaDraft('')
      }
      if (op === 'reply') {
        respond('')
        pick(null)
      }
      if (op === 'disconnect' || op === 'revoke') {
        edit('')
        c.setMetaDraft('')
      }
      if (!['status', 'cancel'].includes(op))
        say(m('已更新', 'تم التحديث') + ' · ' + (op === 'check' ? m('权限已复核', 'تم التحقق') : label(op)))
    } catch (e) {
      issue(
        ['post', 'reply'].includes(op) && ['timeout', 'offline'].includes(e.code)
          ? 'metaUncertain'
          : e.code || 'internal',
      )
      if (op !== 'status')
        try {
          apply(await call('status'))
        } catch {
          set(null)
        }
      else if (!quiet) set(null)
    } finally {
      pending.current = false
      if (!quiet) {
        lock(false)
        if (op !== 'status') banner.current?.scrollIntoView({ block: 'nearest' })
      }
    }
  }
  useEffect(() => {
    run()
    return stop
  }, [])
  useEffect(() => {
    if (!['waiting', 'exchanging'].includes(data?.phase)) return
    const timer = setInterval(() => run('status', {}, true), 2500)
    return () => clearInterval(timer)
  }, [data?.phase])
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => {
      if (!dialog && !busy && !document.hidden) run('status', {}, true)
    }, 60000)
    return () => clearInterval(timer)
  }, [data, dialog, target, busy])
  function connect() {
    stop()
    issue('')
    say('')
    const origin = new URL(data.login).origin
    const child = window.open(data.login, '_blank')
    if (!child) return issue('metaPopup')
    const timeout = setTimeout(() => {
      stop()
      issue('metaPopup')
    }, 20000)
    const receive = async (e) => {
      if (e.data !== 'marsa-meta-ready' || e.origin !== origin || e.source !== child) return
      stop()
      try {
        const { ticket } = await call('begin', { confirm: true })
        child.postMessage({ type: 'marsa-meta-login', ticket }, origin)
        await run()
      } catch (e) {
        issue(e.code || 'metaPopup')
      }
    }
    window.addEventListener('message', receive)
    flow.current = () => {
      clearTimeout(timeout)
      window.removeEventListener('message', receive)
      lock(false)
    }
    lock(true)
  }
  const confirm = (op, body, params = {}) => ask({ op, body, params, rev: data.rev })
  const refresh = m('刷新状态', 'تحديث الحالة')
  const retry = (
    <Button icon={RefreshCw} onClick={() => run()} disabled={busy}>
      {refresh}
    </Button>
  )
  const title = m('Facebook 主页', 'صفحة فيسبوك')
  if (!data)
    return (
      <section className="panel stack">
        {error && <Notice error>{label(error)}</Notice>}
        {retry}
      </section>
    )
  const allowed = !['disabled', 'forbidden', 'vault'].includes(data.status)
  const selected = data.pages?.find((x) => x.id === page)
  const blocked = (f) => !data.features.includes(f) || data.page.missing[f]?.length !== 0
  const subscribed = (f) => data.fields.includes(mapping[f])
  const panel = active ? data.page : selected
  const names = { messages: label('messages'), leadgen: label('leads') }
  const remove = m(
    '将删除本地绑定、凭据、消息、线索和回执。已发布的帖子、已发出的消息和已导出的文件不会被删除。',
    'سيُحذف الربط المحلي والرموز والرسائل والعملاء والإيصالات. المنشورات والرسائل المرسلة والملفات المصدرة تبقى.',
  )
  const leadColumns = [
    m('时间', 'الوقت'),
    m('表单 ID', 'معرّف النموذج'),
    m('姓名', 'الاسم'),
    m('邮箱', 'البريد'),
    m('电话', 'الهاتف'),
  ]
  const leads = data.leads?.filter((v) => v.state === 'ready') || []
  const forget = (event) => (
    <Button
      variant="quiet"
      onClick={() =>
        confirm(
          'forget',
          m(
            '删除此条消息或线索，保留去重标记直到留存期结束。已导出文件和 Meta 原件不会改变。',
            'سيُحذف السجل محلياً مع الاحتفاظ بمعرّف منع التكرار فقط. لن تتغير الملفات المصدّرة أو بيانات Meta.',
          ),
          { eventKind: event.kind, eventId: event.id },
        )
      }
    >
      {label('forget')}
    </Button>
  )
  const act = () => {
    const { op, params, rev } = dialog
    ask(null)
    if (op === 'export') {
      const clean = (x) => (/^[\s\uFEFF]*[=+@-]/.test(x) ? "'" + x : x)
      return outputCsv('Facebook-leads', [
        leadColumns,
        ...leads.map((v) => [
          new Date(v.at).toISOString(),
          "'" + v.form,
          clean(v.name),
          clean(v.email),
          clean(v.phone),
        ]),
      ])
    }
    run(op, { ...params, rev, confirm: true })
  }
  const sections = (active && data.features?.filter((f) => f !== 'posts' && !blocked(f))) || []
  return (
    <div className="fb stack" data-fb={data.status}>
      <div ref={banner}>
        {(error || data.outcome) && <Notice error>{label(error || data.outcome)}</Notice>}
        {note && <Notice>{note}</Notice>}
      </div>
      <fieldset className="stack" disabled={busy}>
        <section className="panel stack fb-hero">
          <div className="row wrap spread">
            <div className="row wrap">
              <div className="fb-logo" aria-hidden="true">
                f
              </div>
              <div>
                <small>Meta · {data.version || 'Facebook Login'}</small>
                <h2>{active ? data.page.name : title}</h2>
              </div>
            </div>
            <div className="row wrap">
              <strong className={'fb-state ' + (active ? 'ok' : '')}>{label(data.status)}</strong>
              {retry}
            </div>
          </div>
          <small>
            {m(
              '按泊岸账号绑定一个 Facebook 主页，各站点共用。不会自动发布或私信。',
              'صفحة واحدة لكل حساب مارسا عبر الأسواق. لا نشر أو رد تلقائي.',
            )}
          </small>
          {data.status === 'forbidden' && (
            <small>
              {m(
                '请让管理员核对接入名单和团队角色。账号标识',
                'راجع المسؤول لتأكيد دورك وصلاحيتك. المعرّف',
              )}{' '}
              · {c.state.user.id}
            </small>
          )}
          {data.status === 'disabled' && (
            <>
              <p>
                {m(
                  '管理员需先配置 Meta 应用、公开 HTTPS 回调、服务端密钥与接入名单。具体步骤见 docs/Meta接入.md。',
                  'اطلب من المسؤول إعداد تطبيق Meta وعنوان HTTPS والمفاتيح وقائمة الوصول. راجع docs/Meta接入.md.',
                )}
              </p>
              <small dir="auto">
                {m('本机账号标识', 'معرّف الحساب')} · {c.state.user.id}
              </small>
            </>
          )}
          {allowed && (
            <>
              <small>
                {m(
                  '仅在 Facebook 官方页面登录。授权后请返回此页选择主页。',
                  'سجّل الدخول على موقع فيسبوك الرسمي فقط ثم عد لاختيار الصفحة.',
                )}
              </small>
              <details>
                <summary>{m('申请的权限和回调地址', 'الأذونات وعناوين الاستدعاء')}</summary>
                <p dir="ltr">{data.scopes.join(' · ')}</p>
                {['callback', 'webhook', 'deauthorize', 'delete'].map((k) => (
                  <div key={k} dir="ltr">
                    {new URL('/meta/' + k, data.login).href}
                  </div>
                ))}
                <small>
                  {m(
                    '消息及联系方式仅在本服务内加密保存，保留天数',
                    'الرسائل والبيانات مشفرة على الخادم. مدة الحفظ بالأيام',
                  )}{' '}
                  · {data.retentionDays}
                </small>
              </details>
              {data.phase ? (
                <div className="row wrap">
                  {selected ? (
                    <>
                      <Select
                        label={m('授权主页', 'الصفحة')}
                        items={data.pages.map((x) => [x.id, x.name + ' · ' + x.id])}
                        value={page}
                        onChange={choose}
                      />
                      <Button
                        variant="primary"
                        disabled={active && data.page.id !== page}
                        onClick={() => run('select', { selection: data.selection, page, confirm: true })}
                      >
                        {label('select')}
                      </Button>
                    </>
                  ) : (
                    <b>{m('等待 Facebook 返回授权结果…', 'بانتظار نتيجة التفويض…')}</b>
                  )}
                  <Button onClick={() => run('cancel')}>{m('取消连接流程', 'إلغاء الربط')}</Button>
                </div>
              ) : (
                <div className="row wrap">
                  <Button variant={active ? '' : 'primary'} icon={ArrowUpRight} onClick={connect}>
                    {active || data.status === 'expired'
                      ? m('重新授权', 'إعادة التفويض')
                      : m('使用 Facebook 登录并授权', 'الدخول والتفويض عبر فيسبوك')}
                  </Button>
                  {active && (
                    <Button onClick={() => run('check', { confirm: true })}>
                      {m('核验权限', 'فحص الأذونات')}
                    </Button>
                  )}
                </div>
              )}
            </>
          )}
          {active && (
            <small>
              {m('主页 ID', 'معرّف الصفحة')} · {data.page.id}　{m('上次核验', 'آخر فحص')} ·{' '}
              {date(data.checked)}　{m('到期', 'انتهاء الصلاحية')} · {date(data.expires)}
            </small>
          )}
        </section>
        {panel && (
          <div className="fb-status">
            {data.features.map((f) => {
              const missing = panel.missing[f]
              const ok = missing?.length === 0
              const Icon = ok ? CheckCircle2 : CircleAlert
              return (
                <div className="panel stack" key={f}>
                  <b className="row">
                    <Icon size={16} />
                    {label(f)}
                  </b>
                  <small className={ok ? '' : 'fb-warn'}>
                    {!missing
                      ? m('请重新核验权限', 'أعد فحص الأذونات')
                      : missing.length
                        ? m('缺少', 'ناقص') + ' · ' + missing.join(', ')
                        : m('权限已授予', 'أذونات متاحة')}
                  </small>
                  {active && f !== 'posts' && (
                    <small>{subscribed(f) ? m('已订阅', 'مشترك') : m('未订阅', 'غير مشترك')}</small>
                  )}
                  {active && f !== 'leads' && (
                    <small>
                      {(f === 'posts' ? data.allowPublish : data.allowReply)
                        ? m('逐条确认后发送', 'إرسال بعد التأكيد')
                        : m('管理员已关闭发送', 'الإرسال معطّل')}
                    </small>
                  )}
                </div>
              )
            })}
          </div>
        )}
        {active && (
          <>
            {sections.length > 0 && (
              <section className="panel stack">
                <h3>{m('主页事件订阅', 'اشتراكات الصفحة')}</h3>
                <small>
                  {m(
                    '确认后会更新整个应用在此主页的事件订阅，清空会取消订阅。需在 Meta 后台同时开启对应字段。重新授权后请重新确认。',
                    'حدّد الأحداث وأكّد. إزالة الكل تلغي اشتراك التطبيق. فعّل الحقول أيضاً في Meta.',
                  )}
                </small>
                <div className="row wrap">
                  {sections.map((f) => (
                    <CheckBox
                      key={f}
                      checked={fields.includes(mapping[f])}
                      onChange={(v) =>
                        mark(v ? [...fields, mapping[f]] : fields.filter((x) => x !== mapping[f]))
                      }
                    >
                      {label(f)}
                    </CheckBox>
                  ))}
                  <Button
                    onClick={() =>
                      confirm(
                        'subscribe',
                        fields.length
                          ? fields.map((x) => names[x]).join(' · ')
                          : m('取消本主页全部订阅', 'إلغاء كل الاشتراكات'),
                        { fields },
                      )
                    }
                  >
                    {label('subscribe')}
                  </Button>
                </div>
              </section>
            )}
            <section className="panel stack">
              <div className="row wrap">
                {data.features.map((f) => (
                  <Button
                    key={f}
                    icon={{ posts: PencilLine, messages: MessageCircle, leads: IdCard }[f]}
                    aria-pressed={view === f}
                    variant={view === f ? 'primary' : ''}
                    onClick={() => {
                      show(f)
                      if (data.offset) run('status', { offset: 0 })
                    }}
                  >
                    {label(f)}
                  </Button>
                ))}
              </div>
              {blocked(view) ? (
                <Notice error>{label('metaPermission')}</Notice>
              ) : view === 'posts' ? (
                <>
                  <Field label={m('主页帖子正文', 'نص المنشور')}>
                    <textarea
                      name="metaPost"
                      rows="5"
                      dir="auto"
                      maxLength={5000}
                      value={post}
                      onChange={(e) => edit(e.target.value)}
                    />
                  </Field>
                  <div>
                    <Button
                      icon={Send}
                      disabled={!data.allowPublish || !post.trim()}
                      onClick={() => confirm('post', post, { text: post, requestId: crypto.randomUUID() })}
                    >
                      {label('post')}
                    </Button>
                  </div>
                </>
              ) : view === 'messages' ? (
                <>
                  <small>
                    {m(
                      '仅接收订阅后的文字消息。只允许在用户发来消息后 24 小时内人工回复，不能主动群发。',
                      'تظهر الرسائل النصية بعد الاشتراك. الرد اليدوي فقط خلال 24 ساعة، دون رسائل جماعية.',
                    )}
                  </small>
                  {!data.messages.length && <p>{m('暂无收到的文字消息', 'لا توجد رسائل نصية')}</p>}
                  {data.messages.map((x) => (
                    <div className="fb-message" key={x.id}>
                      <small>
                        {x.from} · {date(x.at)}
                      </small>
                      <p dir="auto">{x.text}</p>
                      <div className="row wrap spread">
                        <small>
                          {m('可回复至', 'الرد متاح حتى')} {date(x.until)}
                        </small>
                        {forget(x)}
                        <Button
                          disabled={!data.allowReply || !subscribed('messages') || Date.now() >= x.until}
                          onClick={() => {
                            pick(x)
                            respond('')
                          }}
                        >
                          {label('reply')}
                        </Button>
                      </div>
                    </div>
                  ))}
                  {target && (
                    <>
                      <Field label={m('回复', 'ردّ') + ' · ' + target.from}>
                        <textarea
                          name="metaReply"
                          rows="3"
                          maxLength={2000}
                          dir="auto"
                          value={answer}
                          onChange={(e) => respond(e.target.value)}
                        />
                      </Field>
                      <div>
                        <Button
                          icon={Send}
                          disabled={
                            !answer.trim() ||
                            !data.allowReply ||
                            !subscribed('messages') ||
                            Date.now() >= target.until
                          }
                          onClick={() =>
                            confirm('reply', target.from + ' · ' + target.text + '\n\n' + answer, {
                              text: answer,
                              messageId: target.id,
                              requestId: crypto.randomUUID(),
                            })
                          }
                        >
                          {m('确认回复内容', 'مراجعة الرد')}
                        </Button>
                      </div>
                    </>
                  )}
                </>
              ) : (
                <>
                  <small>
                    {m(
                      '只用于表单约定的目的。留资不会自动开启 Messenger 回复窗口。',
                      'استخدم البيانات لغرض النموذج فقط. إرسال النموذج لا يفتح مهلة الرد في Messenger.',
                    )}
                  </small>
                  {!data.leads.length ? (
                    <p>{m('暂无广告表单线索', 'لا يوجد عملاء من النماذج')}</p>
                  ) : (
                    <>
                      <div className="fb-table">
                        <table>
                          <thead>
                            <tr>
                              {[...leadColumns, m('状态', 'الحالة')].map((h) => (
                                <th key={h}>{h}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {data.leads.map((v) => (
                              <tr key={v.id}>
                                {[date(v.at), v.form, v.name, v.email, v.phone].map((val, i) => (
                                  <td key={i} dir="auto">
                                    {val || '—'}
                                  </td>
                                ))}
                                <td>
                                  {label(v.state)}
                                  {v.problem && <small>{label(v.problem)}</small>}
                                  {forget(v)}
                                  {v.state === 'failed' && (
                                    <Button
                                      disabled={!subscribed('leads')}
                                      onClick={() => run('retry', { leadId: v.id, confirm: true })}
                                    >
                                      {label('retry')}
                                    </Button>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div>
                        <Button
                          icon={FileDown}
                          disabled={!leads.length}
                          onClick={() =>
                            confirm(
                              'export',
                              m(
                                '包含个人联系方式。请确认有导出授权并妥善保管。',
                                'يتضمن معلومات اتصال. تأكد من إذن التصدير واحفظ الملف بأمان.',
                              ),
                            )
                          }
                        >
                          {label('export')} · {leads.length}
                        </Button>
                      </div>
                    </>
                  )}
                </>
              )}
              {view !== 'posts' && (data.more || data.offset > 0) && (
                <div className="row wrap">
                  <Button
                    disabled={!data.offset}
                    onClick={() => run('status', { offset: data.offset - 50 })}
                  >
                    {m('上一页', 'السابق')}
                  </Button>
                  {1 + data.offset / 50}
                  <Button disabled={!data.more} onClick={() => run('status', { offset: data.offset + 50 })}>
                    {m('下一页', 'التالي')}
                  </Button>
                </div>
              )}
            </section>
            {!!data.writes.length && (
              <section className="panel stack">
                <h3>{m('最近的发送记录', 'آخر عمليات الإرسال')}</h3>
                {data.writes.map((x) => (
                  <div key={x.id}>
                    {date(x.at)} · {label(x.op)} · {label(x.state)} {x.receipt && <code>{x.receipt}</code>}
                  </div>
                ))}
              </section>
            )}
          </>
        )}
        {data.rev && (
          <section className="panel stack">
            <small>
              {m(
                '仅断开会清除本地数据，远端权限和订阅仍可能保留。需要时先取消订阅，再撤权。',
                'الفصل المحلي يحذف البيانات المحلية فقط. ألغِ الاشتراك أولاً ثم التفويض عند الحاجة.',
              )}
            </small>
            <div className="row wrap">
              <Button icon={Unplug} onClick={() => confirm('disconnect', remove)}>
                {label('disconnect')}
              </Button>
              {active && (
                <Button
                  onClick={() =>
                    confirm(
                      'revoke',
                      m(
                        '将撤销此 Facebook 用户对整个应用的授权，可能影响其他主页。',
                        'يلغي هذا تفويض التطبيق بالكامل وقد يؤثر في صفحات أخرى.',
                      ) +
                        ' ' +
                        remove,
                    )
                  }
                >
                  {label('revoke')}
                </Button>
              )}
            </div>
          </section>
        )}
      </fieldset>
      {dialog && (
        <Modal title={label(dialog.op)} close={() => ask(null)}>
          <div className="stack">
            {active && (
              <strong>
                {data.page.name} · {data.page.id}
              </strong>
            )}
            <p className="fb-preview" dir="auto">
              {dialog.body}
            </p>
            {['reply', 'post'].includes(dialog.op) && (
              <b>
                {m(
                  '确认后将通过 Meta 正式发送，请复核对象与内容。',
                  'سيُرسل المحتوى عبر Meta بعد التأكيد. راجع الوجهة والنص.',
                )}
              </b>
            )}
            <div className="row wrap">
              <Button onClick={() => ask(null)}>{m('取消', 'إلغاء')}</Button>
              <Button variant="primary" onClick={act} disabled={busy || data.rev !== dialog.rev}>
                {m('确认', 'تأكيد')}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

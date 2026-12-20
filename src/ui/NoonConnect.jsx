import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  RefreshCw,
  ShieldCheck,
  Unplug,
  Boxes,
  ClipboardList,
  ReceiptText,
} from 'lucide-react'
import { useApp, Button, Input, Notice, Tag, Select, Modal } from './base.jsx'
import { api } from '../client.mjs'
import '../noon-connect.css'

const captions = {
  sandbox: ['演练环境 · 禁止访问店铺', 'التدريب · لا اتصال بالمتجر'],
  disabled: ['未配置官方应用', 'لم يتم إعداد التطبيق'],
  forbidden: ['当前账号未获接入权限', 'لا تملك إذن الربط'],
  disconnected: ['等待授权', 'بانتظار التفويض'],
  authorized: ['已授权 · 待匹配', 'تم التفويض · اختر متجراً'],
  bound: ['已匹配仓库', 'تم ربط المستودع'],
  blocked: ['绑定已暂停', 'الربط متوقف'],
  expired: ['凭据失效，请重新授权', 'انتهت الصلاحية، أعد التفويض'],
  waiting: ['等待在 NOON 确认', 'بانتظار موافقة نون'],
  exchanging: ['正在验证授权和仓库', 'جارٍ التحقق من التفويض والمستودع'],
  oauthDenied: ['授权已取消或被拒绝', 'تم رفض التفويض أو إلغاؤه'],
  oauthTimeout: ['授权已超时，请重新开始', 'انتهت المهلة، ابدأ من جديد'],
  oauthVault: ['无法读取加密记录，请管理员核对原密钥', 'تعذّر فتح السجل، راجع مفتاح الخادم'],
  oauthIssuer: ['授权来源校验失败', 'فشل التحقق من مصدر التفويض'],
  oauthSku: ['未找到可查询的 SKU，请展开下方输入框补充', 'أدخل رمز المنتج أدناه'],
  oauthOrders: ['该仓库未启用 FBPI，请使用 DirectShip 文件', 'استخدم ملف DirectShip لهذا المستودع'],
  popup: ['请允许弹出窗口并检查 HTTPS 回调配置', 'اسمح بالنافذة وتحقق من عنوان الرجوع'],
}
const request = (op = 'status', data = {}) => api('noonConnect', { op, ...data })
export default function NoonConnect() {
  const { lang, t, date, go, reload, state } = useApp()
  const m = (zh, ar) => (lang === 'ar' ? ar : zh)
  const label = (k) => (captions[k] ? m(...captions[k]) : t(k))
  const [d, set] = useState(),
    [busy, lock] = useState(false),
    [error, warn] = useState(''),
    [confirm, ask] = useState(false)
  const [skus, edit] = useState(''),
    [code, choose] = useState(''),
    [from, start] = useState(''),
    [to, end] = useState('')
  const flow = useRef(),
    pending = useRef(false)
  function stop() {
    flow.current?.()
    flow.current = null
  }
  async function apply(v) {
    set(v)
    if (!v.phase) stop()
    if ((v.shop || null) !== (state.shops.find((x) => x.noonLinked)?.id || null)) await reload()
  }
  async function run(op = 'status', args = {}) {
    if (pending.current) return
    pending.current = true
    lock(true)
    warn('')
    try {
      if (op === 'batch') {
        for (const step of [...(d.target.system === 'FBPI' ? ['orders'] : []), 'stocks', 'catalog']) {
          try {
            await apply(
              await request('sync', {
                step,
                confirm: true,
                rev: d.rev,
                ...(step === 'stocks' ? args : {}),
              }),
            )
          } catch (e) {
            const v = await request()
            await apply(v)
            if (v.status !== 'bound' || v.rev !== d.rev || !v.receipts[step]?.error) throw e
          }
        }
      } else await apply(await request(op, { rev: d?.rev, confirm: true, ...args }))
    } catch (e) {
      warn(e.code || 'internal')
      if (op !== 'status')
        try {
          await apply(await request())
        } catch {
          set(null)
        }
      else set(null)
    } finally {
      pending.current = false
      lock(false)
    }
  }
  useEffect(() => {
    run()
    return stop
  }, [])
  useEffect(() => {
    const ms = d?.phase ? 1800 : d?.job && !d.job.complete ? 15000 : 0
    if (!ms) return
    const id = setInterval(() => {
      if (!document.hidden) run()
    }, ms)
    return () => clearInterval(id)
  }, [d])
  function login() {
    stop()
    warn('')
    const origin = new URL(d.login).origin
    const win = window.open(d.login, '_blank')
    if (!win) return warn('popup')
    lock(true)
    const timer = setTimeout(() => {
      stop()
      warn('popup')
    }, 20000)
    const receive = async (e) => {
      if (e.origin !== origin || e.source !== win || e.data !== 'marsa-noon-ready') return
      stop()
      try {
        const { ticket } = await request('begin', { confirm: true, rev: d.rev })
        win.postMessage({ type: 'marsa-noon-login', ticket }, origin)
        await run()
      } catch (e) {
        warn(e.code || 'popup')
      }
    }
    window.addEventListener('message', receive)
    flow.current = () => {
      clearTimeout(timer)
      window.removeEventListener('message', receive)
      lock(false)
    }
  }
  const status = d?.phase || d?.status,
    bound = status === 'bound',
    job = d?.job
  const blocked = busy || d?.busy,
    skuList = skus.trim() ? skus.trim().split(/[\s,，]+/) : []
  const receipt = (key) => {
    const v = d.receipts[key]
    if (key === 'orders' && d.target.system !== 'FBPI') return label('oauthOrders')
    if (!v) return m('未核验', 'غير متحقق')
    return (
      <>
        {v.error ? (
          <span className="nc-error">{label(v.error)}</span>
        ) : key === 'catalog' ? (
          m('可见 ' + v.ok + ' 类 · 匹配 ' + v.matched + ' 类', 'متاح ' + v.ok + ' · مطابق ' + v.matched)
        ) : (
          <>
            {key === 'orders' ? m('返回 ', 'طلبات ') : m('已核验 ', 'تم التحقق ')}
            {v.ok}
            {key === 'orders' ? m(' 笔', '') : m(' 个 SKU', ' SKU')}
            {v.failed > 0 && (
              <span className="nc-error">
                {' '}
                · {m('失败 ', 'فشل ')}
                {v.failed}
              </span>
            )}
          </>
        )}
        <small>{date(v.at)}</small>
      </>
    )
  }
  const disconnect = m('断开本地连接', 'فصل الاتصال المحلي')
  const err = error || d?.error || d?.outcome
  const steps = [
    m('配置应用', 'إعداد التطبيق'),
    m('本人授权', 'التفويض'),
    m('绑定仓库', 'ربط المستودع'),
    m('核验数据', 'التحقق من البيانات'),
  ]
  const verified = (key) => {
    const v = d?.receipts?.[key]
    return v && !v.error && !v.failed && v.ok > 0
  }
  const needed = ['stocks', ...(d?.target?.system === 'FBPI' ? ['orders'] : []), 'finance']
  const passed = bound ? needed.filter((k) => (k === 'finance' ? d.rows > 0 : verified(k))).length : 0
  const stage = !d?.login ? 0 : bound ? 3 : status === 'authorized' ? 2 : 1
  return (
    <section className="panel stack nc" data-noon-access={status || 'loading'}>
      <div className="row wrap spread">
        <div className="row wrap">
          <h2>
            <ShieldCheck size={19} />
            {m('NOON 官方授权', 'تفويض نون')}
          </h2>
          {status && <Tag tone={bound && !d.fixture ? 'ok' : 'amber'}>{label(status)}</Tag>}
          {d?.fixture && <Tag tone="amber">{m('模拟接口 · 非真实店铺', 'محاكاة فقط')}</Tag>}
        </div>
        <div className="row wrap">
          <Button icon={RefreshCw} disabled={blocked} onClick={() => run()}>
            {m('刷新连接', 'تحديث الربط')}
          </Button>
          {['disconnected', 'expired'].includes(status) && (
            <Button icon={ArrowUpRight} variant="primary" disabled={blocked} onClick={login}>
              {m('前往 NOON 登录授权', 'تسجيل الدخول إلى نون')}
            </Button>
          )}
          {status === 'waiting' && (
            <Button disabled={blocked} onClick={() => run('cancel')}>
              {t('cancel')}
            </Button>
          )}
          {d?.rev && !d.phase && (
            <Button icon={Unplug} disabled={blocked} onClick={() => ask(true)}>
              {disconnect}
            </Button>
          )}
        </div>
      </div>
      {err && <Notice error>{label(err)}</Notice>}
      {d && !['sandbox', 'forbidden'].includes(status) && (
        <div className="nc-steps" data-noon-progress={stage}>
          {steps.map((s, k) => (
            <div key={k} className={k < stage ? 'done' : k === stage ? 'active' : ''}>
              <strong>
                {k + 1} · {s}
              </strong>
              <small>
                {k < stage
                  ? m('已完成', 'تم')
                  : k === 3 && bound
                    ? m('有数据回执 ', 'نتائج ') + passed + ' / ' + needed.length
                    : k === stage
                      ? label(status)
                      : m('等待上一步', 'بانتظار الخطوة السابقة')}
              </small>
            </div>
          ))}
        </div>
      )}
      {bound && (
        <small>
          {d.fixture ? m('本页仅展示模拟结果。', 'محاكاة فقط. ') : ''}
          {m(
            '核验按库存、适用的 FBPI 订单及已入账财务数据分别统计。空结果或部分失败需复核。',
            'يُحتسب المخزون وطلبات FBPI عند انطباقها والتقارير المالية المستوردة. راجع النتائج الفارغة والجزئية.',
          )}
        </small>
      )}
      {['disabled', 'forbidden'].includes(status) && (
        <div className="nc-help">
          {status === 'disabled' && (
            <div className="row wrap">
              <a
                href="https://noon-docs.noonpartners.dev/docs/authorization/getting-credentials-oauth"
                className="link"
                target="_blank"
                rel="noreferrer noopener"
              >
                {m('查看 NOON 官方接入指南', 'دليل نون الرسمي')} ↗
              </a>
              <small>
                {m(
                  '集成商请先确认 Integration Access 已获批且为 Active。',
                  'يجب أن يكون تطبيق Integration Access معتمداً ونشطاً.',
                )}
              </small>
            </div>
          )}
          <p>
            {m(
              '请管理员配置获批的 NOON 集成应用、HTTPS 回调和店铺范围。手动新增店铺仅创建本地档案。',
              'اطلب من المسؤول إعداد التطبيق المعتمد وعنوان الرجوع ونطاق المتجر. الإضافة اليدوية محلية فقط.',
            )}
          </p>
          <details>
            <summary>{m('查看接入所需资料', 'متطلبات الربط')}</summary>
            <p>
              {m(
                '管理员需要此工作台账号 ID、项目码、Partner ID、商户码、站点和仓库编码。密码和密钥请留在官方页面或服务器。',
                'يلزم معرّف الحساب والمشروع والشريك والتاجر والبلد والمستودع. لا تشارك كلمات المرور أو المفاتيح.',
              )}
            </p>
            <code dir="ltr">{state.user.id}</code>
          </details>
        </div>
      )}
      {['disconnected', 'expired', 'waiting'].includes(status) && (
        <p>
          {m(
            '仅在 oauth.noon.partners 登录。确认后 NOON 会签发服务凭据，存放在服务器。唯一匹配的店铺将自动绑定。',
            'سجّل دخولك على oauth.noon.partners فقط. تحفظ بيانات الخدمة على الخادم ويربط المتجر المطابق تلقائياً.',
          )}
        </p>
      )}
      {status === 'authorized' && (
        <div className="row wrap">
          <bdi>{d.project}</bdi>
          {d.choices?.map((x) => (
            <Button key={x.id} disabled={blocked} onClick={() => run('discover', { choice: x.id })}>
              {m('绑定', 'ربط')} · {x.country} / {x.store} / {x.warehouse} · {x.system}
            </Button>
          ))}
          <Button disabled={blocked} onClick={() => run('discover')}>
            {m('重新匹配仓库', 'إعادة المطابقة')}
          </Button>
        </div>
      )}
      {bound && (
        <>
          <div className="row wrap spread">
            <bdi dir="ltr">
              {d.project} / {d.target.country} · {d.target.store} / {d.target.warehouse} · {d.target.system}
            </bdi>
            <small>
              {m('仓库匹配于 ', 'تاريخ المطابقة ')}
              {date(d.verified)}
            </small>
          </div>
          <div className="nc-grid" aria-live="polite">
            <div>
              <h3>
                <ClipboardList size={16} />
                {m('近 7 天订单', 'طلبات آخر ٧ أيام')}
              </h3>
              {receipt('orders')}
            </div>
            <div>
              <h3>
                <Boxes size={16} />
                {m('库存 SKU', 'المخزون')}
              </h3>
              {receipt('stocks')}
            </div>
            <div>
              <h3>
                <ReceiptText size={16} />
                {m('财务报表目录', 'فئات التقارير')}
              </h3>
              {receipt('catalog')}
            </div>
          </div>
          <div className="row wrap spread">
            <Button
              variant="primary"
              icon={RefreshCw}
              busy={busy}
              disabled={blocked}
              onClick={() => run('batch', { skus: skuList })}
            >
              {d.target.system === 'FBPI'
                ? m('同步订单、库存并检查报表', 'مزامنة الطلبات والمخزون وفحص التقارير')
                : m('同步库存并检查报表', 'مزامنة المخزون وفحص التقارير')}
            </Button>
            <div className="row wrap">
              <Button onClick={() => go('fulfillment')}>{m('查看订单与库存', 'الطلبات والمخزون')}</Button>
              <Button onClick={() => go('finance')}>{m('查看官方账本', 'دفتر نون')}</Button>
            </div>
          </div>
          <details open={d.receipts.stocks?.error === 'oauthSku' || undefined}>
            <summary>
              {m(
                '指定库存 SKU · 默认查询已映射、历史库存和订单中的 SKU',
                'تحديد رموز المنتجات بدلاً من الرموز المعروفة',
              )}
            </summary>
            <Input
              label={m('Partner SKU，多个用逗号隔开', 'رموز المنتجات مفصولة بفواصل')}
              dir="ltr"
              value={skus}
              onChange={edit}
            />
          </details>
          <div className="nc-ledger">
            <div className="row wrap spread">
              <h3>
                {m('财务同步', 'مزامنة الحسابات')} · {d.rows} {m('行已入账', 'سطر مرحّل')}
              </h3>
              {job && (
                <small>
                  {job.code} · {job.from} – {job.to} · {date(job.at)}
                </small>
              )}
            </div>
            {!d.reports.length ? (
              <p>
                {m(
                  '管理员尚未配置报表代码及下载域名。目录可见不代表已入账。',
                  'لم تُضبط فئات التقارير ونطاقات التنزيل بعد.',
                )}
              </p>
            ) : (
              <div className="row wrap nc-form">
                <Select
                  label={m('报表', 'التقرير')}
                  value={code || d.reports[0].code}
                  items={d.reports.map((x) => [x.code, t('m_' + x.kind) + ' · ' + x.code])}
                  onChange={choose}
                />
                <Input type="date" label={m('起始日', 'من')} value={from} onChange={start} />
                <Input type="date" label={m('截止日', 'إلى')} value={to} onChange={end} />
                <Button
                  disabled={blocked || !from || !to || from > to || (job && !job.complete)}
                  onClick={() => run('sync', { step: 'report', code: code || d.reports[0].code, from, to })}
                >
                  {m('申请报表并自动入账', 'طلب التقرير وترحيله')}
                </Button>
              </div>
            )}
            {job && (
              <div className="row wrap">
                {d.paused && !job.complete && (
                  <Tag tone="amber">{m('自动检查已暂停，请在官方账本恢复', 'المتابعة متوقفة مؤقتاً')}</Tag>
                )}
                <bdi>
                  {job.error
                    ? label(job.error)
                    : job.imported != null
                      ? m(
                          '本次入账 ' + job.imported + ' 行 · 重复 ' + job.duplicate + ' 行',
                          'رُحّل ' + job.imported + ' · مكرر ' + job.duplicate,
                        )
                      : job.status}
                </bdi>
                {!job.complete && (
                  <Button
                    disabled={blocked}
                    onClick={() => run('sync', { step: 'checkReport', job: job.id })}
                  >
                    {m('核对报表进度', 'تحقق من التقرير')}
                  </Button>
                )}
              </div>
            )}
          </div>
          <small>
            {m(
              '仅拉取数据和申请报表。同步不会发货、改库存或修改结算。各项显示最近一次操作结果。',
              'قراءة وطلب تقارير فقط. لا شحن أو تعديل للمخزون أو التسويات.',
            )}
          </small>
        </>
      )}
      {confirm && (
        <Modal title={disconnect} close={() => ask(false)}>
          <p>
            {m(
              '将删除本服务保存的加密凭据并停止新增同步，保留历史业务记录。请另在 NOON 后台撤销授权。',
              'يُحذف المفتاح المحلي وتبقى السجلات السابقة. ألغ التفويض أيضاً في نون.',
            )}
          </p>
          <Button
            onClick={() => {
              ask(false)
              edit('')
              choose('')
              run('disconnect')
            }}
          >
            {m('确认断开', 'تأكيد الفصل')}
          </Button>
        </Modal>
      )}
    </section>
  )
}

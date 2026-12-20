import { useState, useEffect } from 'react'
import NoonModules from './NoonModules.jsx'
import { Store, ArrowUpRight } from 'lucide-react'
import { useApp, Button } from './base.jsx'
import { api, isExtension, openApp } from '../client.mjs'
import { observationKey, pauseKey, region, matchingShop, maxObservationAge } from '../noon-observation.mjs'

export function useNoonSession(enabled) {
  const [row, set] = useState(null)
  const [paused, pause] = useState(false)
  useEffect(() => {
    if (!enabled) {
      set(null)
      return
    }
    let alive = true,
      seq = 0,
      poll,
      timeout
    const apply = (v) => {
      if (!alive) return
      clearTimeout(timeout)
      const remaining = Number(v?.at) + maxObservationAge - Date.now()
      if (!v?.value || !(remaining > 0)) {
        set(null)
        return
      }
      set(v)
      timeout = setTimeout(() => set(null), remaining)
    }
    const load = async () => {
      if (document.hidden || !alive) return
      const n = ++seq
      try {
        if (isExtension) {
          const stopped = !!(await chrome.storage.local.get(pauseKey))[pauseKey]
          if (!alive || n !== seq) return
          pause(stopped)
          if (stopped) {
            apply(null)
            return
          }
          await chrome.runtime.sendMessage({ type: 'noon-peek' })
          const data = await chrome.storage.session.get(observationKey)
          if (n === seq) apply(data[observationKey])
        } else {
          const view = await api('noonVisible')
          if (n === seq) apply(view)
        }
      } catch {
        if (n === seq) apply(null)
      }
    }
    const changed = (data, area) => {
      if (area === 'local' && data[pauseKey]) load()
      if (area === 'session' && data[observationKey]) apply(data[observationKey].newValue)
    }
    if (isExtension) chrome.storage.onChanged.addListener(changed)
    else poll = setInterval(load, 4000)
    document.addEventListener('visibilitychange', load)
    load()
    return () => {
      alive = false
      clearInterval(poll)
      clearTimeout(timeout)
      document.removeEventListener('visibilitychange', load)
      if (isExtension) chrome.storage.onChanged.removeListener(changed)
    }
  }, [enabled])
  return { current: enabled && !paused ? row?.value : null, paused }
}

export default function NoonSession({ compact = false, mini = false, onPrepare }) {
  const { noonSession, lang, state, num, go, run, mutate } = useApp()
  const [busy, set] = useState(false)
  const { current: v, paused } = noonSession
  const m = (zh, ar) => (lang === 'ar' ? ar : zh)
  if (!isExtension && !state?.user.local) return null
  if (!v && (mini || (compact && !paused))) return null
  const current = v?.view === 'store'
  const site = current ? region(v.store) : null
  const match = current && matchingShop(state?.shops || [], v)
  const labels = {
    sales: m('销售额', 'المبيعات'),
    adSales: m('广告销售', 'مبيعات الإعلانات'),
    live: m('在售 SKU', 'المنتجات النشطة'),
    units: m('销量', 'الوحدات المباعة'),
    impressions: m('商品曝光', 'مرات الظهور'),
    conversion: m('转化率', 'معدل التحويل'),
    pending: m('待处理订单', 'طلبات معلقة'),
  }
  const place = (k) => (k === 'AE' ? m('阿联酋', 'الإمارات') : m('沙特', 'السعودية'))
  const heading = paused
    ? m('已暂停识别', 'تم إيقاف التعرف')
    : current
      ? m('当前店铺', 'المتجر الحالي')
      : v
        ? m('已识别店铺入口', 'المتاجر المتاحة')
        : m('跟随官网店铺', 'المتابعة من الموقع')
  async function prepare() {
    set(true)
    try {
      await run(async () => {
        const shop = await mutate('noonPrepare', { store: v.store, project: v.project })
        onPrepare(shop.id)
      })
    } finally {
      set(false)
    }
  }
  if (mini)
    return (
      <button className="noon-top" onClick={() => go('stores')} data-testid="noon-top">
        <Store size={15} />{' '}
        <bdi>
          NOON ·{' '}
          {current
            ? site.country + ' · ' + v.store
            : v.stores
                .map((s) => region(s).country)
                .filter((c, i, list) => list.indexOf(c) === i)
                .join(' / ')}
        </bdi>
      </button>
    )
  return (
    <section
      data-noon-session={paused ? 'paused' : v?.view || 'idle'}
      className={'noon-session' + (compact ? ' small' : '')}
    >
      <div className="row wrap spread">
        <strong className="row">
          <Store size={17} />
          NOON · {heading}
        </strong>
        {v && <span className="noon-observed">{m('官网页面 · 只读', 'صفحة نون · قراءة')}</span>}
      </div>
      {current ? (
        <>
          <div className="ns-identity">
            <b>
              {place(site.country)} · {site.currency}
            </b>{' '}
            <bdi>{v.store}</bdi>
            <bdi>{v.project}</bdi>
          </div>
          {!compact && Object.keys(v.metrics).length > 0 && (
            <div className="ns-metrics">
              {Object.entries(v.metrics).map(([k, x]) => (
                <div key={k}>
                  <small>{labels[k]}</small>
                  <bdi>
                    {num(x)}
                    {['sales', 'adSales'].includes(k) ? ' ' + site.currency : k === 'conversion' ? '%' : ''}
                  </bdi>
                </div>
              ))}
            </div>
          )}
          {!compact && (
            <small>
              {match ? m('已匹配本机店铺 · ', 'تمت المطابقة · ') + match.name + ' · ' : ''}
              {m(
                '指标以当前店铺页显示的时段为准。切换店铺后自动更新。',
                'الفترات حسب مؤشرات نون. تتحدث عند تبديل المتجر.',
              )}
            </small>
          )}
          <NoonModules current={v} compact={compact} />
          {onPrepare && !match && (
            <div className="row wrap">
              <Button variant="primary" busy={busy} onClick={prepare}>
                {m('用此店铺准备刊登', 'تجهيز المنتج لهذا المتجر')}
              </Button>
              <small>
                {m('保存店铺编号和项目号到本机，自动填写已知信息。', 'حفظ معرّفي المتجر والمشروع محليًا.')}
              </small>
            </div>
          )}
        </>
      ) : v ? (
        <>
          <div className="ns-identity">
            {v.stores.map((s) => (
              <bdi key={s}>
                {region(s).country} · {s}
              </bdi>
            ))}
          </div>
          <small>
            {m(
              '在 NOON 打开要使用的店铺，工作台会自动跟随。',
              'افتح المتجر المطلوب على نون للتعرف عليه آليًا.',
            )}
          </small>
        </>
      ) : (
        <small>
          {paused
            ? m('暂停期间不会读取店铺页面。', 'لن تقرأ الإضافة صفحات المتجر.')
            : m(
                '在装有泊岸的浏览器登录 NOON，进入店铺首页。插件会自动打开临时后台页，只读同步六项列表。',
                'افتح الصفحة الرئيسية للمتجر في متصفح الإضافة بعد تسجيل الدخول إلى نون.',
              )}
        </small>
      )}
      <div className="row wrap spread">
        {compact && state?.user.local && v ? (
          <Button variant="link" icon={ArrowUpRight} onClick={() => openApp('stores')}>
            {m('查看店铺', 'عرض المتجر')}
          </Button>
        ) : !compact && !paused ? (
          <a className="link" href="https://welcome.noon.partners/" target="_blank" rel="noreferrer">
            {m('打开 NOON 官网 ↗', 'فتح نون ↗')}
          </a>
        ) : null}
        {isExtension && (
          <Button
            variant="link"
            onClick={() => run(() => chrome.storage.local.set({ [pauseKey]: !paused }))}
          >
            {paused ? m('恢复识别', 'استئناف') : m('暂停识别', 'إيقاف مؤقت')}
          </Button>
        )}
      </div>
    </section>
  )
}

import { createRoot } from 'react-dom/client'
import { useEffect, useState, useRef, useCallback } from 'react'
import {
  Sparkles,
  Radar,
  ChartNoAxesCombined,
  PackageCheck,
  ClipboardList,
  Users,
  Store,
  Compass,
  Layers,
  Package,
  Calculator,
  Truck,
  Images,
  ScrollText,
  Settings,
  Menu,
  LogOut,
  ArrowRight,
  ShieldCheck,
  LoaderCircle,
  RefreshCw,
  X,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react'
import {
  Context,
  useApp,
  Brand,
  SwitchLang,
  Button,
  Input,
  CopyText,
  Notice,
  IconBtn,
  CheckBox,
} from './ui/base.jsx'
import {
  api,
  token,
  language,
  pin,
  isExtension,
  popup,
  hosted,
  personal,
  serviceUrl,
  tokenKey,
  localKey,
  enterWorkspace,
} from './client.mjs'
import { locale } from './i18n.mjs'
import Catalog from './ui/Catalog.jsx'
import CalculatorView from './ui/Calculator.jsx'
import Shipping, { Logs, Settings as Account } from './ui/Shipping.jsx'
import Studio from './ui/Studio.jsx'
import Popup from './ui/Popup.jsx'
import NoonSession, { useNoonSession } from './ui/NoonSession.jsx'
import './style.css'
import './screens.css'
import { Team, Stores } from './ui/Workspace.jsx'
import './workspace.css'
import Noon from './ui/Noon.jsx'
import './noon.css'
import Fulfillment from './ui/Fulfillment.jsx'
import './fulfillment.css'
import Finance from './ui/Finance.jsx'
import './finance.css'
import Advisor from './ui/Advisor.jsx'
import './advisor.css'
import './fog.css'
import Insights from './ui/Insights.jsx'
import './insights.css'
const groups = [
  [
    'catalog',
    ['insights', Radar],
    ['advisor', Sparkles],
    ['hot', Compass],
    ['supply', Layers],
    ['library', Package],
  ],
  ['tools', ['cost', Calculator], ['shipping', Truck], ['studio', Images]],
  [
    'businessTools',
    ['team', Users],
    ['stores', Store],
    ['noon', ClipboardList],
    ['fulfillment', PackageCheck],
    ['finance', ChartNoAxesCombined],
  ],
  ['system', ['logs', ScrollText], ['settings', Settings]],
]
const pages = groups.flatMap((g) => g.slice(1).map((i) => i[0]))
function hashPage() {
  const p = location.hash.slice(1)
  return pages.includes(p) ? p : personal ? 'insights' : 'hot'
}
function Login({ reload }) {
  const { lang, t, run } = useApp()
  const [mode, change] = useState('login')
  const [signup, setSignup] = useState('')
  const [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [recovery, setCode] = useState('')
  const [busy, set] = useState(false),
    [error, alert] = useState('')
  const [newCode, remember] = useState('')
  const [example, tryExamples] = useState(false)
  function navigate(m) {
    change(m)
    alert('')
    setCode('')
    setPassword('')
  }
  async function enter() {
    if (example) await api('examples')
    await reload()
  }
  async function submit(e) {
    e.preventDefault()
    alert('')
    set(true)
    try {
      const result = await api(mode, {
        email,
        password,
        lang,
        recovery,
        signup: mode === 'register' ? signup : undefined,
      })
      await token(result.token)
      setPassword('')
      if (result.recoveryCode) {
        remember(result.recoveryCode)
        return
      }
      await reload()
    } catch (ex) {
      alert(ex.code || 'internal')
    } finally {
      set(false)
    }
  }
  return (
    <div className={'login ' + (popup ? 'small' : '')}>
      {!popup && (
        <section className="voyage">
          <Brand />
          <div>
            <h1>{t('intro')}</h1>
            <p>{t('intro2')}</p>
          </div>
        </section>
      )}
      <main>
        {!popup && (
          <div className="login-lang">
            <SwitchLang />
          </div>
        )}
        <div className="auth">
          <div className="row spread compact-brand">
            <Brand />
            <SwitchLang />
          </div>
          {newCode ? (
            <div className="stack">
              <ShieldCheck color="#00685c" size={38} />
              <h1>{t('saveCode')}</h1>
              <p>{t('recoveryHint')}</p>
              <div className="recovery">
                <CopyText value={newCode} />
              </div>
              {mode === 'register' && (
                <CheckBox checked={example} onChange={tryExamples}>
                  {t('loadExamples')}
                </CheckBox>
              )}
              {example && <small>{t('examplesInfo')}</small>}
              <Button variant="primary" onClick={() => run(enter)}>
                {t('savedCode')}
              </Button>
            </div>
          ) : (
            <form className="stack" onSubmit={submit}>
              <div className="form-title">
                <h1>{t({ login: 'welcome', register: 'join', recover: 'recover' }[mode])}</h1>
                <p>{t({ login: 'accountHint', register: 'registerHint', recover: 'resetHint' }[mode])}</p>
              </div>
              <Input
                label={t('email')}
                value={email}
                onChange={setEmail}
                type="email"
                dir="ltr"
                placeholder="name@example.com"
                autoComplete="username"
                maxLength={180}
                required
              />
              {hosted && <small dir="ltr">{serviceUrl}</small>}
              {hosted && mode === 'register' && (
                <Input
                  label={t('signupCode')}
                  type="password"
                  autoComplete="off"
                  value={signup}
                  onChange={setSignup}
                  required
                />
              )}
              {mode === 'recover' && (
                <Input label={t('recovery')} dir="ltr" value={recovery} onChange={setCode} required />
              )}
              <Input
                label={t(mode === 'recover' ? 'newPassword' : 'password')}
                value={password}
                type="password"
                dir="ltr"
                onChange={setPassword}
                placeholder={t('passwordHint')}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                required
                maxLength={128}
              />
              {mode === 'login' && (
                <div className="row end forgot">
                  <Button variant="link" onClick={() => navigate('recover')}>
                    {t('forgot')}
                  </Button>
                </div>
              )}
              {error && <Notice error>{t(error)}</Notice>}
              {error === 'offline' && <p>{t('networkHelp')}</p>}
              {error === 'changedKey' && (
                <Button
                  onClick={async () => {
                    await pin(null)
                    location.reload()
                  }}
                >
                  {t('resetPin')}
                </Button>
              )}
              <Button variant="primary" type="submit" busy={busy}>
                {t(mode)} <ArrowRight size={16} className="mirror" />
              </Button>
              <div className="row center">
                {mode === 'login' ? (
                  <>
                    <p>{t('newUser')}</p>
                    <Button variant="link" onClick={() => navigate('register')}>
                      {t('register')}
                    </Button>
                  </>
                ) : (
                  <Button variant="link" onClick={() => navigate('login')}>
                    {t('backLogin')}
                  </Button>
                )}
              </div>
              <a className="guide-link" href="guide.html" target="_blank" rel="noreferrer">
                {t('guide')}
              </a>
              <a className="guide-link" href="privacy.html" target="_blank" rel="noreferrer">
                {t('privacy')}
              </a>
            </form>
          )}
        </div>
      </main>
    </div>
  )
}
function Shell({ page, payload, logout }) {
  const { state, go, t, num } = useApp()
  const [menu, show] = useState(false)
  const { user, cfg } = state
  const unread = state.catalog.unread
  return (
    <div className="shell">
      {menu && <button className="shade" aria-label={t('close')} onClick={() => show(false)} />}
      <aside className={'sidebar ' + (menu ? 'opened' : '')}>
        <Brand />
        <nav>
          {groups.map(([label, ...items]) => (
            <div key={label}>
              <div className="nav-group">{t(label)}</div>
              {items.map(([k, Icon]) => (
                <button
                  data-page={k}
                  key={k}
                  className={'nav-link ' + (page === k ? 'current' : '')}
                  onClick={() => {
                    go(k)
                    show(false)
                  }}
                >
                  <Icon size={19} />
                  <span>{t(k)}</span>
                  {k === 'insights' && !!state.insightBadge?.count && (
                    <b>{num(state.insightBadge.count)}</b>
                  )}
                  {k === 'advisor' && !!state.aiBadge?.count && <b>{num(state.aiBadge.count)}</b>}
                  {k === 'hot' && !!unread && <b>{num(unread)}</b>}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="profile">
          <span className="avatar">{user.email[0].toUpperCase()}</span>
          <button
            onClick={() => {
              go('settings')
              show(false)
            }}
          >
            <bdi>{user.local && user.prefs.lang === 'ar' ? 'مساحة محلية' : user.email.split('@')[0]}</bdi>
            <small>
              {user.local ? (user.prefs.lang === 'ar' ? 'على هذا الجهاز' : '仅此电脑') : t(user.role)}
            </small>
          </button>
          {!user.local && <IconBtn label={t('logout')} icon={LogOut} onClick={logout} />}
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <IconBtn className="menu-btn" label={t('expand')} icon={Menu} onClick={() => show(true)} />
          <div className="context">
            {cfg.sandbox
              ? t('lab')
              : hosted
                ? t('cloudLabel') + ' · ' + new URL(serviceUrl).host
                : t('tag')}
          </div>
          <div className="grow" />
          {user.local && <NoonSession mini />}
          <button className="environment" title={t('online')} onClick={() => go('settings')}>
            <i />
            {!cfg.sandbox && t('warehouse') + ' · '}
            {t(cfg.sandbox ? 'lab' : cfg.warehouse ? 'remote' : 'local')}
          </button>
          <span className="divider" />
          <SwitchLang />
        </header>
        <div
          className="workspace"
          key={page + ':' + state.user.id + ':' + (page === 'team' ? state.team?.id || 'new' : '')}
        >
          {(needsProducts(page) && !state.pickerReady) ||
          (page === 'logs' && !state.hasLogs) ||
          (taskView(page) && taskView(page) !== state.taskView) ? (
            <LoaderCircle className="spin" />
          ) : page === 'insights' ? (
            <Insights />
          ) : page === 'advisor' ? (
            <Advisor product={payload} />
          ) : ['hot', 'supply', 'library'].includes(page) ? (
            <Catalog page={page} />
          ) : page === 'cost' ? (
            <CalculatorView product={payload} />
          ) : page === 'shipping' ? (
            <Shipping />
          ) : page === 'studio' ? (
            <Studio product={payload} />
          ) : page === 'team' ? (
            <Team />
          ) : page === 'stores' ? (
            <Stores />
          ) : page === 'noon' ? (
            <Noon product={payload} />
          ) : page === 'fulfillment' ? (
            <Fulfillment />
          ) : page === 'finance' ? (
            <Finance />
          ) : page === 'logs' ? (
            <Logs />
          ) : (
            <Account />
          )}
        </div>
      </main>
      {page !== 'advisor' && page !== 'insights' && (
        <button
          type="button"
          className="a-launch"
          aria-label={t('advisor') + ' · MARSA'}
          title={t('advisor')}
          onClick={() => go('advisor')}
        >
          <Sparkles size={21} />
        </button>
      )}
    </div>
  )
}
const taskView = (p) => (['studio', 'shipping'].includes(p) ? p : '')
const needsProducts = (p) => !popup && ['cost', 'team', 'stores', 'noon', 'advisor'].includes(p)
function App() {
  const [state, setState] = useState(null)
  const [loading, setLoading] = useState(true),
    [offline, setOffline] = useState('')
  const [lang, choose] = useState('zh')
  const [toast, notify] = useState(null)
  const [page, setPage] = useState(hashPage),
    [payload, pass] = useState(null)
  const latest = useRef(0),
    productsRef = useRef(null),
    inFlight = useRef(0),
    taskRevision = useRef(null)
  const loc = locale(lang, hosted, state?.user.local)
  const noonSession = useNoonSession(
    !!state?.user.local || (isExtension && !hosted && (!!offline || personal)),
  )
  const { t } = loc
  function clear() {
    setState(null)
    productsRef.current = null
    taskRevision.current = null
    setOffline('')
    pass(null)
    latest.current++
  }
  const reload = useCallback(async () => {
    const seq = ++latest.current
    const current = hashPage(),
      picker = needsProducts(current),
      logs = current === 'logs'
    const cached = productsRef.current
    inFlight.current++
    try {
      const data = await api('state', {
        mode: 'workbench',
        popup,
        picker,
        logs,
        view: taskView(current),
        revision: cached?.revision,
      })
      if (seq === latest.current) {
        if (!data.catalog) throw Object.assign(Error('offline'), { code: 'offline' })
        if (personal && data.cfg?.version !== __MARSA_VERSION__)
          throw Object.assign(Error('versionMismatch'), { code: 'versionMismatch' })
        if (cached?.owner === data.user.id && cached.revision === data.catalog.revision)
          data.products = cached.items
        else productsRef.current = null
        if (picker)
          productsRef.current = {
            owner: data.user.id,
            revision: data.catalog.revision,
            items: data.products,
          }
        data.pickerReady = picker
        data.taskView = taskView(current)
        data.hasLogs = logs
        taskRevision.current = null
        setState(data)
        setOffline('')
        choose(data.user.prefs.lang)
        language(data.user.prefs.lang)
        if (isExtension) {
          const ai = data.aiBadge,
            market = data.insightBadge
          chrome.runtime
            .sendMessage({
              type: 'marsa-badge',
              snapshot: {
                count: data.catalog.unread + (ai.count || 0) + (market.count || 0),
                lang: data.user.prefs.lang,
                ai: ai.count ? ai : undefined,
                market: market.count ? market : undefined,
              },
            })
            .catch(() => {})
        }
      }
      return data
    } finally {
      inFlight.current--
    }
  }, [])
  useEffect(() => {
    if (
      state &&
      ((needsProducts(page) && !state.pickerReady) ||
        (page === 'logs' && !state.hasLogs) ||
        (taskView(page) && taskView(page) !== state.taskView))
    )
      reload().catch((e) => {
        if (e.code !== 'unauthorized') setOffline(e.code || 'offline')
      })
  }, [page, state?.user.id, state?.pickerReady, state?.hasLogs, state?.taskView])
  useEffect(() => {
    if (popup) document.documentElement.classList.add('in-popup')
    const update = () => {
      setPage(hashPage())
      pass(null)
      window.scrollTo(0, 0)
    }
    const expired = () => {
      clear()
      notify({ msg: t('unauthorized'), error: true })
    }
    const sync = (changes, area) => {
      if (area === 'session' && (changes[tokenKey]?.oldValue || changes[localKey]?.oldValue))
        location.reload()
    }
    window.addEventListener('popstate', update)
    window.addEventListener('expired', expired)
    if (isExtension) chrome.storage.onChanged.addListener(sync)
    ;(async () => {
      const chosen = (await language()) || 'zh'
      choose(chosen)
      if (await enterWorkspace(chosen)) await reload()
    })()
      .catch((e) => {
        if (e.code !== 'unauthorized') setOffline(e.code || 'offline')
      })
      .finally(() => setLoading(false))
    return () => {
      window.removeEventListener('popstate', update)
      window.removeEventListener('expired', expired)
      if (isExtension) chrome.storage.onChanged.removeListener(sync)
    }
  }, [])
  useEffect(() => {
    notify(null)
    document.documentElement.lang = lang === 'ar' ? 'ar-SA' : 'zh-CN'
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'
    document.title = t('brand') + ' · ' + t(state ? page : 'tag')
  }, [lang, page, !!state])
  const working =
    state?.jobs.some((j) => ['queued', 'working'].includes(j.status)) ||
    state?.shipments.some((s) => s.status === 'syncing')
  useEffect(() => {
    if (!state) return
    let timer,
      closed = false,
      polling = false,
      delay = 1200,
      failures = 0,
      full = Date.now()
    const interval = page === 'team' ? 12000 : 45000
    function schedule() {
      clearTimeout(timer)
      if (closed || document.hidden) return
      const wait = failures ? Math.min(60000, 3000 * 2 ** failures) : working ? delay : interval
      timer = setTimeout(() => refresh(false), wait + Math.random() * wait * 0.08)
    }
    async function refresh(force) {
      if (closed || polling || document.hidden) return
      if (inFlight.current) {
        schedule()
        return
      }
      polling = true
      try {
        if (working && !force && Date.now() - full < interval) {
          const seq = latest.current
          const result = await api('activity', { revision: taskRevision.current, view: taskView(page) })
          if (closed || seq !== latest.current) return
          taskRevision.current = result.revision
          delay = result.unchanged ? Math.min(8000, delay * 1.6) : 1200
          if (!result.unchanged) {
            const running =
              result.jobs.some((j) => ['working', 'queued'].includes(j.status)) ||
              result.shipments.some((x) => x.status === 'syncing')
            if (!running) {
              await reload()
              full = Date.now()
            } else setState((v) => v && { ...v, jobs: result.jobs, shipments: result.shipments })
          }
        } else {
          await reload()
          full = Date.now()
        }
        failures = 0
      } catch (e) {
        failures++
        if (!closed && e.code !== 'unauthorized') {
          if (e.code === 'changedKey') setOffline(e.code)
          else if (failures === 1) notify({ msg: t(e.code || 'offline'), error: true })
        }
      } finally {
        polling = false
        schedule()
      }
    }
    const visible = () => {
      if (document.hidden) clearTimeout(timer)
      else refresh(true)
    }
    schedule()
    document.addEventListener('visibilitychange', visible)
    return () => {
      closed = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [working, state?.user.id, page])
  useEffect(() => {
    if (!toast) return
    const timeout = setTimeout(() => notify(null), 4200)
    return () => clearTimeout(timeout)
  }, [toast])
  async function run(fn, msg) {
    try {
      const result = await fn()
      if (msg) notify({ msg })
      return result
    } catch (e) {
      notify({ msg: t(e.code || 'internal', e.detail), error: true })
    }
  }
  async function mutate(action, data) {
    const result = await api(action, data)
    await reload()
    return result
  }
  function go(next, product = null) {
    setPage(next)
    pass(product)
    history.pushState(null, '', '#' + next)
    window.scrollTo(0, 0)
  }
  function setLang(next) {
    if (state) run(() => mutate('prefs', { lang: next }))
    else {
      choose(next)
      language(next)
    }
  }
  async function logout() {
    try {
      await api('logout')
    } catch {}
    await token(null)
    clear()
  }
  return (
    <Context.Provider value={{ state, run, lang, setLang, go, mutate, reload, noonSession, ...loc }}>
      {loading ? (
        <div className="splash">
          <LoaderCircle className="spin" />
        </div>
      ) : offline && isExtension && !hosted && ['offline', 'timeout', 'forbidden'].includes(offline) ? (
        <Popup standalone reason={offline} />
      ) : offline ? (
        <div className="splash stack">
          <Notice error>{t(offline)}</Notice>
          {offline !== 'versionMismatch' && <p>{t('networkHelp')}</p>}
          {offline === 'changedKey' && (
            <Button
              onClick={async () => {
                await pin(null)
                await token(null)
                location.reload()
              }}
            >
              {t('resetPin')}
            </Button>
          )}
          <Button icon={RefreshCw} onClick={() => location.reload()}>
            {t('retry')}
          </Button>
          {(hosted || (state && !state.user.local)) && (
            <Button variant="link" onClick={logout}>
              {t('logout')}
            </Button>
          )}
        </div>
      ) : !state ? (
        typeof __MARSA_PERSONAL__ !== 'undefined' && __MARSA_PERSONAL__ ? (
          isExtension ? (
            <Popup standalone reason="offline" />
          ) : (
            <div className="splash stack">
              <Notice error>
                {lang === 'ar'
                  ? 'شغّل خدمة مساحة العمل المحلية من مجلد الإضافة نفسه.'
                  : '请启动与本机插件同一目录的泊岸服务。此版本无需账号。'}
              </Notice>
              <Button icon={RefreshCw} onClick={() => location.reload()}>
                {t('retry')}
              </Button>
            </div>
          )
        ) : (
          <Login reload={reload} />
        )
      ) : popup ? (
        <Popup />
      ) : (
        <Shell {...{ page, payload, logout }} />
      )}
      {toast && (
        <div role="status" className={'toast ' + (toast.error ? 'error' : '')}>
          {toast.error ? <AlertCircle size={17} /> : <CheckCircle2 size={17} />}
          <span>{toast.msg}</span>
          <IconBtn label={t('close')} icon={X} onClick={() => notify(null)} />
        </div>
      )}
    </Context.Provider>
  )
}
createRoot(document.getElementById('root')).render(<App />)

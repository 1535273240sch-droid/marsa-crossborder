import { readNoonPage } from './noon-page.mjs'
import { dashboardProof } from './noon-routes.mjs'
import { fromDashboard, pauseKey, storePath } from './noon-observation.mjs'

// A static isolated-world script. No cookie, login form, request or web-storage access.
if (window.top === window && !chrome.extension.inIncognitoContext) {
  let last = '',
    timer,
    paused = true,
    stop = false,
    started = 0
  const active = () => document.visibilityState === 'visible'
  const visible = (el) =>
    el.getClientRects().length &&
    !el.closest('[inert],[hidden],[aria-hidden="true"]') &&
    (el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? true)
  const snapshot = () => {
    const path = storePath(location.href)
    if (
      paused ||
      !path ||
      [...document.querySelectorAll('input[type=password],input[autocomplete=one-time-code]')].some(visible)
    )
      return null
    const rows = readNoonPage()
    const links =
      path.view === 'welcome'
        ? [...document.querySelectorAll('a[href]')].filter(visible).map((el) => el.href)
        : []
    const projects =
      path.view === 'store'
        ? [
            ...document.querySelectorAll(
              'button,[role=button],[role=combobox],header [aria-label],header strong,[data-testid*="project" i]',
            ),
          ]
            .filter(visible)
            .map((el) => [el.innerText, el.getAttribute('aria-label'), el.title].join(' '))
            .filter((s) => s.length < 350)
        : []
    if (path.view === 'store' && !projects.some((x) => /\bPRJ\d+\b/i.test(x))) {
      // Some versions render the selected project as plain text next to the switcher.
      const lines = (document.body?.innerText || '').slice(0, 65000).split(/[\n\t]+/)
      projects.push(...lines.filter((x) => x.length < 160 && /(?:^\s*PRJ\d+\s*$|\(PRJ\d+\))/i.test(x)))
    }
    return fromDashboard(location.href, rows, links, projects)
  }
  const hasLists = (v) =>
    v?.view === 'store' &&
    storePath(location.href)?.page === 'home' &&
    dashboardProof(
      [...document.links].map((el) => el.href),
      v,
      location.href,
    )
  const send = (value, force = false, leaving = false) => {
    if (stop || paused) return
    const key = JSON.stringify([value, hasLists(value)])
    if (!force && last === key) return
    last = key
    try {
      chrome.runtime.sendMessage({ type: 'noon-observe', value, leaving }).catch(() => {
        last = ''
      })
    } catch {
      close()
    }
  }
  const read = (force = false) => {
    if (paused || stop || !active()) return
    try {
      send(snapshot(), force)
    } catch {
      send(null, force)
    }
  }
  const schedule = () => {
    if (!active() || paused || stop) return
    if (!timer) started = Date.now()
    clearTimeout(timer)
    timer = setTimeout(
      () => {
        timer = null
        read()
      },
      Date.now() - started > 1100 ? 0 : 240,
    )
  }
  const observer = new MutationObserver(schedule)
  function close() {
    stop = true
    clearTimeout(timer)
    observer.disconnect()
  }
  function configure(value) {
    paused = !!value
    observer.disconnect()
    if (paused) return
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['aria-label', 'aria-busy', 'aria-hidden', 'href', 'hidden', 'title', 'disabled'],
    })
    read(true)
  }
  chrome.runtime.onMessage.addListener((msg, sender, respond) => {
    if (sender.id !== chrome.runtime.id) return
    if (msg?.type === 'noon-focus') {
      read(true)
      respond(true)
      return
    }
    if (msg?.type !== 'noon-probe') return
    try {
      const path = storePath(location.href)
      const value = paused ? null : snapshot()
      respond({
        value,
        lists: hasLists(value),
        path: path?.view === 'store' ? '/' + path.store + '/' + path.page : '/',
      })
    } catch {
      respond({ value: null })
    }
  })
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[pauseKey]) configure(changes[pauseKey].newValue)
  })
  document.addEventListener('visibilitychange', () => read(true))
  window.addEventListener('focus', () => read(true))
  window.addEventListener('pageshow', () => read(true))
  window.addEventListener('pagehide', () => send(null, true, true))
  const navigate = () => {
    last = ''
    schedule()
  }
  window.addEventListener('popstate', navigate)
  if (window.navigation) window.navigation.addEventListener('navigatesuccess', navigate)
  chrome.storage.local
    .get(pauseKey)
    .then((v) => configure(v[pauseKey]))
    .catch(close)
}

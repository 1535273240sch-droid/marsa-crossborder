import { readModule } from './noon-module-reader.mjs'
import { noWarehouseNotice, pageScope, verifiedRoute } from './noon-routes.mjs'
import { cleanModules } from './noon-modules.mjs'
import { region } from './noon-observation.mjs'

// Inert on ordinary seller tabs. Only the extension worker probes a hidden tab that it just created.
if (window.top === window && !chrome.extension.inIncognitoContext) {
  chrome.runtime.onMessage.addListener((msg, sender, respond) => {
    if (sender.id !== chrome.runtime.id || sender.tab || msg?.type !== 'noon-list-probe') return
    const { kind, store, project } = msg
    const fail = (status) => respond({ status, rows: [], at: Date.now() })
    if (!verifiedRoute(location.href, kind, store, project)) return fail('scope')
    if (document.readyState !== 'complete') return fail('loading')
    try {
      if (kind === 'warehouse') {
        if (
          document.querySelector('input[type=password],input[autocomplete=one-time-code],[aria-busy=true]')
        )
          return fail('loading')
        const unavailable = noWarehouseNotice((document.body?.innerText || '').slice(0, 3500), project)
        return fail(unavailable ? 'noWarehouse' : 'unknown')
      }
      const selected = [
        ...document.querySelectorAll(
          'button,[role=button],[role=combobox],[aria-selected=true],header img[alt],main h1 + img[alt]',
        ),
      ]
        .filter(
          (el) =>
            el.getClientRects().length &&
            !el.closest('[inert],[hidden],[aria-hidden=true],table,[role=grid]'),
        )
        .map((el) => [el.innerText, el.getAttribute('aria-label'), el.getAttribute('alt')].join(' '))
        .filter((s) => s.length < 180)
        .join('\n')
      const data = readModule(kind)
      if (data.status === 'login') return fail('login')
      const noBusinessRows =
        data.status === 'unknown' &&
        ![...document.querySelectorAll('tbody tr, [role=row]')].some(
          (row) =>
            !row.querySelector('[role=columnheader]') &&
            row.getClientRects().length &&
            row.querySelectorAll('td,[role=cell],[role=gridcell]').length > 1 &&
            row.innerText.trim().length > 0,
        )
      const scoped = pageScope(
        kind,
        store,
        project,
        (document.body?.innerText || '').slice(0, 120000),
        selected,
        data,
        noBusinessRows,
      )
      const clean = cleanModules({ [kind]: { ...scoped, at: Date.now() } }, region(store).country)
      if (!clean) return fail('scope')
      respond(clean[kind])
    } catch {
      return fail('failed')
    }
  })
}

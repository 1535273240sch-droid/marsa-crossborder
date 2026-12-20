import { moduleURL } from './noon-routes.mjs'
import { moduleKinds, cleanModules } from './noon-modules.mjs'
import { region } from './noon-observation.mjs'

export const scanInterval = 15 * 60 * 1000
export const marker = (status) => ({ status, rows: [], at: Date.now() })
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
export const blankModules = (status) => Object.fromEntries(moduleKinds.map((k) => [k, marker(status)]))

// One bounded batch per verified dashboard. Never query arbitrary Chrome tabs, URLs or browsing history.
export function createBatch({ store, project, windowId, commit, valid, tabs = chrome.tabs }) {
  let cancelled = false,
    warehouseCheck
  const owned = new Set()
  const tasks = [...moduleKinds]
  const keep = ({ tabId }) => owned.delete(tabId)
  const release = (id) => owned.delete(id)
  const close = async (id) => {
    if (!owned.has(id)) return
    const t = await tabs.get(id).catch(() => null)
    if (owned.delete(id) && t && !t.active && !t.pinned && t.windowId === windowId)
      await tabs.remove(id).catch(() => {})
  }
  function cancel() {
    cancelled = true
    for (const id of owned) void close(id)
  }
  async function read(kind) {
    const url = moduleURL(kind, store, project)
    if (!url) return marker('missing')
    const tab = await tabs.create({ url, active: false, windowId })
    if (!Number.isInteger(tab?.id) || tab.active) return marker('closed')
    const id = tab.id
    owned.add(id)
    try {
      let last,
        firstAt,
        seen = false,
        final = 'timeout'
      // Require a settled result across probes. NOON may render an empty table before filling its rows.
      for (let i = 0; i < (kind === 'warehouse' ? 18 : 31); i++) {
        if (cancelled || !owned.has(id)) return marker('closed')
        const t = await tabs.get(id).catch(() => null)
        if (!t || t.active || t.pinned || t.windowId !== windowId || t.discarded) {
          owned.delete(id)
          return marker('closed')
        }
        const value =
          t.status === 'complete'
            ? await tabs
                .sendMessage(id, { type: 'noon-list-probe', kind, store, project }, { frameId: 0 })
                .catch(() => null)
            : null
        if (!owned.has(id) || cancelled) return marker('closed')
        const v =
          value &&
          (kind === 'warehouse'
            ? ['noWarehouse', 'unknown', 'loading', 'scope'].includes(value.status)
              ? marker(value.status)
              : null
            : cleanModules({ [kind]: value }, region(store).country)?.[kind])
        if (value && !v) return marker('failed')
        if (v) seen = true
        if (v && !['unknown', 'loading', 'pending'].includes(v.status)) {
          const key = JSON.stringify([v.status, v.rows, v.total, v.summary])
          if (last !== key) {
            last = key
            firstAt = Date.now()
          }
          if (
            Date.now() - firstAt >=
            (v.status === 'summary' ? 6700 : v.status === 'empty' ? 2300 : 1100)
          ) {
            if (v.status === 'ready' && (v.rows.length === 100 || v.total > v.rows.length))
              v.status = 'limited'
            return v
          }
        } else {
          last = null
          final = v?.status === 'unknown' ? 'unknown' : 'timeout'
        }
        await wait(700)
      }
      return marker(seen ? final : 'timeout')
    } finally {
      await close(id)
    }
  }
  async function lane() {
    while (!cancelled && tasks.length) {
      const kind = tasks.shift()
      if (!valid() || !(await commit(kind, marker('loading'))) || cancelled) return
      let result = await read(kind).catch(() => marker('failed'))
      if (result.status === 'warehouse' && valid() && !cancelled) {
        // Re-check the source dashboard, then share one optional read across
        // both DirectShip cards. An inconclusive check stays "choose warehouse".
        if (!warehouseCheck) {
          if (!(await commit(kind, marker('loading'))) || cancelled) return
          warehouseCheck ??= read('warehouse').catch(() => marker('failed'))
        }
        if ((await warehouseCheck).status === 'noWarehouse') result = marker('noWarehouse')
      }
      if (cancelled || !valid() || !(await commit(kind, result))) return
    }
  }
  async function run() {
    tabs.onActivated.addListener(keep)
    tabs.onRemoved.addListener(release)
    try {
      await Promise.all([lane(), lane()])
    } finally {
      cancel()
      tabs.onActivated.removeListener(keep)
      tabs.onRemoved.removeListener(release)
    }
  }
  return { cancel, run }
}

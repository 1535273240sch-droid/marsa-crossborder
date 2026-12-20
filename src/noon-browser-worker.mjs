import { api, enterWorkspace, hosted, language } from './client.mjs'
import { createBatch, blankModules, scanInterval } from './noon-collect.mjs'
import {
  cleanObservation,
  observationFrom,
  observationKey,
  pauseKey,
  maxObservationAge,
} from './noon-observation.mjs'

export function watchStores() {
  if (hosted) return
  const session = chrome.storage.session
  const current = async () => (await session.get(observationKey))[observationKey]
  const paused = async () => !!(await chrome.storage.local.get(pauseKey))[pauseKey]
  let queue = Promise.resolve(),
    publishing = false,
    latest,
    batch
  const enqueue = (job) => {
    queue = queue.then(job).catch(() => false)
    return queue
  }
  // The popup stays usable while the Windows service is absent, slow or starting up.
  async function mirror(change) {
    latest = change
    if (publishing) return
    publishing = true
    try {
      while (latest) {
        const data = latest
        latest = null
        try {
          if (await enterWorkspace((await language()) || 'zh', true)) {
            if (!latest && Date.now() - data.at < maxObservationAge) await api('noonBrowser', data)
          }
        } catch {
          /* retry on the next observation, never persist a payload */
        }
      }
    } finally {
      publishing = false
    }
  }
  function stopLists() {
    batch?.cancel()
    batch = null
  }
  async function save(tabId, documentId, value, started) {
    if (!value?.modules) stopLists()
    const at = Date.now()
    if (value)
      await session.set({
        [observationKey]: { tabId, documentId, value, at, ...(started ? { started } : {}) },
      })
    else await session.remove(observationKey)
    mirror({ value, at })
    const title =
      value?.view === 'store'
        ? 'NOON · ' + value.store.slice(-2) + ' · 泊岸 MARSA'
        : value
          ? 'NOON · 泊岸 MARSA'
          : '泊岸 · MARSA'
    await chrome.action.setTitle({ title })
  }
  async function clear(tabId, doc) {
    const row = await current()
    if (row?.tabId === tabId && (!doc || row.documentId === doc)) await save(null, null, null)
  }
  const same = (row, tabId, documentId, value) =>
    row?.tabId === tabId &&
    row.documentId === documentId &&
    row.value.view === value?.view &&
    row.value.store === value?.store &&
    row.value.project === value?.project
  const probe = (tabId, documentId) =>
    chrome.tabs.sendMessage(tabId, { type: 'noon-probe' }, { documentId }).catch(() => null)
  async function observe(tabId, documentId, value, lists) {
    const old = await current()
    if (value.view !== 'store' || lists !== true) return save(tabId, documentId, value)
    const compatible = same(old, tabId, documentId, value)
    const modules = compatible && old.value.modules
    const interrupted =
      modules && !batch && Object.values(modules).some((x) => ['loading', 'pending'].includes(x.status))
    if (modules && !interrupted && Date.now() - old.started < scanInterval) {
      return save(tabId, documentId, { ...value, modules }, old.started)
    }
    stopLists()
    const t = await chrome.tabs.get(tabId).catch(() => null)
    if (!t || t.incognito || (await paused())) return save(null, null, null)
    const started = Date.now()
    await save(tabId, documentId, { ...value, modules: blankModules('pending') }, started)
    const valid = () => batch === next
    const commit = (key, item) =>
      enqueue(async () => {
        if (!valid()) return false
        const row = await current()
        if (!same(row, tabId, documentId, value) || row.started !== started) return false
        // The source tab must still represent the same live shop before every navigation and publication.
        const check = await probe(tabId, documentId)
        const v = cleanObservation(check?.value)
        if ((await paused()) || !check?.lists || v?.modules || !same(row, tabId, documentId, v)) {
          await clear(tabId, documentId)
          return false
        }
        const merged = cleanObservation({ ...v, modules: { ...row.value.modules, [key]: item } })
        if (!merged) {
          await clear(tabId, documentId)
          return false
        }
        await save(tabId, documentId, merged, started)
        return true
      })
    const next = createBatch({
      store: value.store,
      project: value.project,
      windowId: t.windowId,
      commit,
      valid,
    })
    batch = next
    void next
      .run()
      .catch(() => {})
      .finally(() => {
        if (valid()) batch = null
      })
  }
  async function refresh() {
    const row = await current()
    if (!row) return
    if ((await paused()) || Date.now() - row.at > maxObservationAge * 2) return save(null, null, null)
    try {
      const answer = await chrome.tabs.sendMessage(
        row.tabId,
        { type: 'noon-probe' },
        { documentId: row.documentId },
      )
      const v = cleanObservation(answer?.value)
      if (
        !v ||
        v.modules ||
        v.view !== row.value.view ||
        (v.view === 'store' && (v.store !== row.value.store || v.project !== row.value.project))
      )
        return save(null, null, null)
      await observe(row.tabId, row.documentId, v, answer?.lists)
    } catch {
      await clear(row.tabId, row.documentId)
    }
  }
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (sender.id !== chrome.runtime.id) return
    if (msg?.type === 'noon-observe') {
      const tab = sender.tab
      if (
        !tab ||
        tab.incognito ||
        sender.frameId !== 0 ||
        !sender.documentId ||
        !/^https:\/\/(?:welcome|noon-store)\.noon\.partners\//.test(sender.url || '')
      )
        return
      enqueue(async () => {
        if (msg.leaving) return clear(tab.id, sender.documentId)
        if (await paused()) return
        const t = await chrome.tabs.get(tab.id).catch(() => null)
        if (!t?.active) return
        const value = cleanObservation(msg.value)
        if (!value) {
          const old = await current()
          if (old && (old.tabId === tab.id || !msg.value)) await save(null, null, null)
          return
        }
        // Verify this document is still alive. A delayed callback from a previous tab must not win.
        const check = await chrome.tabs
          .sendMessage(tab.id, { type: 'noon-probe' }, { documentId: sender.documentId })
          .catch(() => null)
        // The sender URL may refer to a document's first route after history.pushState.
        // Keep the verified sender origin, use only the isolated script's current canonical path.
        const next = observationFrom(new URL(sender.url).origin + (check?.path || ''), check?.value)
        if (next && (await chrome.tabs.get(tab.id).catch(() => null))?.active)
          await observe(tab.id, sender.documentId, next, check?.lists)
        else await clear(tab.id)
      })
      return
    }
    if (!sender.url?.startsWith(chrome.runtime.getURL(''))) return
    if (msg?.type === 'noon-peek') {
      enqueue(async () => {
        await refresh()
        reply((await current())?.value ?? null)
      })
      return true
    }
  })
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[pauseKey]?.newValue) enqueue(() => save(null, null, null))
  })
  chrome.tabs.onRemoved.addListener((id) => enqueue(() => clear(id)))
  chrome.tabs.onActivated.addListener(({ tabId }) => {
    // Only our own top-frame content script can answer. Never query the tab URL or its title.
    chrome.tabs.sendMessage(tabId, { type: 'noon-focus' }, { frameId: 0 }).catch(() => {})
  })
  chrome.tabs.onUpdated.addListener((id, c) => {
    if (c.status === 'loading' || c.discarded === true) enqueue(() => clear(id))
  })
  chrome.alarms.onAlarm.addListener((a) => {
    if (a.name === 'marsa-feed') enqueue(refresh)
  })
}

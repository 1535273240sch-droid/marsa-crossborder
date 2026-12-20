import { transport } from './transport.mjs'
export const isExtension = !!globalThis.chrome?.runtime?.id
export const popup = isExtension && location.pathname.endsWith('/popup.html')
export const serviceUrl = isExtension ? __MARSA_ORIGIN__ || 'http://127.0.0.1:47821' : location.origin
export const hosted = serviceUrl.startsWith('https://')
export const personal = typeof __MARSA_PERSONAL__ !== 'undefined' && __MARSA_PERSONAL__
async function store(key, value, persistent = false) {
  if (isExtension) {
    const area = persistent ? chrome.storage.local : chrome.storage.session
    if (value === undefined) return (await area.get(key))[key]
    if (value === null) return area.remove(key)
    return area.set({ [key]: value })
  }
  const area = persistent ? localStorage : sessionStorage
  if (value === undefined) return area.getItem(key)
  if (value === null) area.removeItem(key)
  else area.setItem(key, value)
}
export const tokenKey = hosted ? 'marsa:' + serviceUrl : 'marsa'
export const localKey = 'marsa-device:' + serviceUrl
export const token = async (v) =>
  personal || (!hosted && (await store(localKey))) ? store(localKey, v) : store(tokenKey, v)
export const pin = (v) => store(hosted ? 'publicKey:' + serviceUrl : 'publicKey', v, true)
export const language = (v) => store('language', v, true)
const rpc = transport(serviceUrl, { pin })
// Only the local service can opt in. Never take an old user's identity for the
// shared device workspace. The short-lived session is separate from account mode.
export async function enterWorkspace(lang, deviceOnly = false) {
  if (!hosted && /^http:\/\/127\.0\.0\.1:\d+$/.test(serviceUrl)) {
    const previous = await store(localKey)
    const result = await rpc('localWorkspace', { lang }, previous)
    if (result?.local && typeof result.token === 'string') {
      if (previous !== result.token) await store(localKey, result.token)
      return true
    }
    if (previous) await store(localKey, null)
  }
  return !personal && !deviceOnly && !!(await store(tokenKey))
}
export async function api(action, data) {
  const key = await token()
  try {
    return await rpc(action, data, key)
  } catch (e) {
    if (e.code === 'unauthorized' && key && key === (await token())) {
      if (!hosted && (await store(localKey)) === key) {
        await store(localKey, null)
        if (typeof window !== 'undefined' && !isExtension) window.location.reload()
      } else {
        await store(tokenKey, null)
        if (typeof window !== 'undefined') window.dispatchEvent(new Event('expired'))
      }
    }
    throw e
  }
}
export async function openApp(page) {
  if (isExtension) return chrome.tabs.create({ url: chrome.runtime.getURL('index.html#' + page) })
  location.hash = page
}

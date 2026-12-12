import { transport } from './transport.mjs'
export const isExtension = !!globalThis.chrome?.runtime?.id
export const popup = isExtension && location.pathname.endsWith('/popup.html')
export const serviceUrl = isExtension ? __MARSA_ORIGIN__ || 'http://127.0.0.1:47821' : location.origin
export const hosted = serviceUrl.startsWith('https://')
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
export const token = (v) => store(tokenKey, v)
export const pin = (v) => store(hosted ? 'publicKey:' + serviceUrl : 'publicKey', v, true)
export const language = (v) => store('language', v, true)
const rpc = transport(serviceUrl, { pin })
export async function api(action, data) {
  const key = await token()
  try {
    return await rpc(action, data, key)
  } catch (e) {
    if (e.code === 'unauthorized' && key && key === (await token())) {
      await token(null)
      if (typeof window !== 'undefined') window.dispatchEvent(new Event('expired'))
    }
    throw e
  }
}
export async function openApp(page) {
  if (isExtension) return chrome.tabs.create({ url: chrome.runtime.getURL('index.html#' + page) })
  location.hash = page
}

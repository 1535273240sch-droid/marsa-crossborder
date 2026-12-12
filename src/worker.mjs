import { api, token } from './client.mjs'
async function badge() {
  let text = ''
  try {
    if (await token()) {
      const { count } = await api('badge')
      if (count) text = count > 99 ? '99+' : String(count)
    }
  } catch {}
  await chrome.action.setBadgeBackgroundColor({ color: '#00685c' })
  await chrome.action.setBadgeText({ text })
}
async function start() {
  await chrome.alarms.create('marsa-feed', { periodInMinutes: 1 })
  await badge()
}
chrome.runtime.onInstalled.addListener(start)
chrome.runtime.onStartup.addListener(start)
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === 'marsa-feed') badge()
})
chrome.runtime.onMessage.addListener((msg) => {
  if (msg === 'badge') badge()
})
chrome.storage.onChanged.addListener((changes) => {
  if (changes.marsa) badge()
})

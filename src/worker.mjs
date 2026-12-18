import { api, token } from './client.mjs'
async function badge() {
  let text = ''
  try {
    if (await token()) {
      const { count, ai, lang } = await api('badge')
      if (count) text = count > 99 ? '99+' : String(count)
      if (ai?.latest && (await chrome.permissions.contains({ permissions: ['notifications'] }))) {
        const old = await chrome.storage.local.get('aiNotice')
        if (old.aiNotice !== ai.latest && chrome.notifications) {
          await chrome.notifications.create('marsa-picks', {
            type: 'basic',
            iconUrl: 'icon128.png',
            title: lang === 'ar' ? 'MARSA · فرص المنتجات' : '泊岸 · 选品日报',
            message: lang === 'ar' ? 'لديك توصيات منتجات جديدة' : '新的选品建议已到达，打开 AI 管家查看。',
          })
          await chrome.storage.local.set({ aiNotice: ai.latest })
        }
      }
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
function listenForPicks() {
  if (chrome.notifications && !chrome.notifications.onClicked.hasListener(openPicks))
    chrome.notifications.onClicked.addListener(openPicks)
}
function openPicks(id) {
  if (id === 'marsa-picks') chrome.tabs.create({ url: chrome.runtime.getURL('index.html#advisor') })
}
listenForPicks()
chrome.permissions.onAdded.addListener(listenForPicks)

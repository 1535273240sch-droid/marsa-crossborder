import { api, token } from './client.mjs'
import { watchStores } from './noon-browser-worker.mjs'
watchStores()
async function badge(snapshot) {
  let text = ''
  try {
    if (await token()) {
      const { count, ai, market, lang } = snapshot || (await api('badge'))
      if (count) text = count > 99 ? '99+' : String(count)
      if (
        market?.latest &&
        chrome.notifications &&
        (await chrome.permissions.contains({ permissions: ['notifications'] }))
      ) {
        const { insightNotice } = await chrome.storage.local.get('insightNotice')
        if (insightNotice !== market.latest) {
          await chrome.notifications.create(
            'marsa-insights-' + market.country + '-' + (market.demo ? 'demo' : 'real'),
            {
              type: 'basic',
              iconUrl: 'icon128.png',
              title: lang === 'ar' ? 'MARSA · طلب السوق' : '泊岸 · 市场需求',
              message:
                (market.demo ? (lang === 'ar' ? '[تدريب] ' : '[练习] ') : '') +
                (lang === 'ar'
                  ? 'وصل تقرير جديد. افتح صندوق الوارد.'
                  : '新的市场日报已送达，打开收件箱查看。'),
            },
          )
          await chrome.storage.local.set({ insightNotice: market.latest })
        }
      }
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
  if (msg?.type === 'marsa-badge') badge(msg.snapshot)
})
chrome.storage.onChanged.addListener((changes) => {
  if (changes.marsa) badge()
})
function listenForPicks() {
  if (chrome.notifications && !chrome.notifications.onClicked.hasListener(openPicks))
    chrome.notifications.onClicked.addListener(openPicks)
}
function openPicks(id) {
  const market = /^marsa-insights-(SA|AE)-(demo|real)$/.exec(id)
  if (market)
    chrome.tabs.create({
      url: chrome.runtime.getURL(
        'index.html?market=' + market[1] + '&mode=' + market[2] + '&inbox=1#insights',
      ),
    })
  if (id === 'marsa-picks') chrome.tabs.create({ url: chrome.runtime.getURL('index.html#advisor') })
}
listenForPicks()
chrome.permissions.onAdded.addListener(listenForPicks)

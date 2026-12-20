import { readConfig } from '../server/config.mjs'

// Offline diagnostics only. Do not print configuration, destinations or identities.
console.log('泊岸 · 社媒讨论接入预检（离线，无网络请求）')
console.log('支持 SA 和 AE 国家标签。服务器地区不能证明样本来自迪拜。')
try {
  const config = readConfig()
  console.log(
    config.market.publicSources && !config.sandbox
      ? '公开话题及目录可按需读取，尚未测试网络。'
      : '公开话题和目录读取已关闭。',
  )
  if (!config.market.socialFeed || config.sandbox) {
    console.log('授权讨论网关自动读取未启用。可在练习区体验，或在正式区导入有权分析的脱敏 CSV。')
    process.exitCode = 2
  } else {
    console.log(
      '网关配置格式及环境变量检查通过。授权范围内的泊岸账号数 ' +
        new Set(config.market.socialFeed.owners).size +
        '。',
    )
    console.log('尚未验证可达性、上游授权、内容或市场归属。请由获准人员在界面执行读取和抽查。')
  }
} catch {
  console.log('配置校验失败。请管理员检查服务配置、HTTPS 地址、账号范围及所在进程的环境变量。')
  process.exitCode = 1
}

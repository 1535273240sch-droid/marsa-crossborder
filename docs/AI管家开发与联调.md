# AI 管家开发与联调 · V2.4.0

[运营手册](AI管家使用手册.md) · [验收记录](AI管家验收记录.md) · [通用网关](接口与配置.md) · [托管部署](V2部署与联调.md) · [原始依据](../reference/README.md)

原开发计划中的商品推荐、白牌判断、成本计算与推送是基础。本版根据经营方提出的 AI 管家、获客和一键选品需求，将既有商品库、NOON 刊登、V2.2 履约和 V2.3 账本接到统一工作台。实际使用的权重与筛选阈值是本项目的初始方案，需要用商家历史记录回测。

开发分支新增独立 [Facebook 接入页与联调步骤](Meta接入.md)。页面调用加密的 `meta` 操作，绑定按账号生效。下文的 `aiLead` 和获客页仍使用原有流程。Facebook 数据不混入原有咨询记录和模型请求。

## 代码入口

| 文件 | 职责 |
| --- | --- |
| [Advisor.jsx](../src/ui/Advisor.jsx)、[双语词表](../src/advisor-i18n.mjs) | 六个页面、筛选、草稿、活动和客户状态。商品库与扩展弹窗也可进入 |
| [纯计算模块](../src/advisor.mjs)、[商品连接器](../server/connectors.mjs) | 识别常见问法、校验条件、市场指标、排序、更新和下架 |
| [管家服务](../server/advisor.mjs) | 身份和范围校验、经营摘要、生成任务、会话、日报和调度 |
| [模型接口](../server/ai-model.mjs)、[本机进程](../server/ai-local.mjs)、[安装器](../scripts/ai-install.mjs) | 服务端模型目录、限额和错误处理、权重校验、启动与空闲回收 |
| [咨询页和线索](../server/ai-leads.mjs)、[HTTP 路由](../server/http.mjs) | 访客表单、同意、重复与退订控制、渠道指标 |
| [扩展后台](../src/worker.mjs)、[NOON 编辑器](../src/ui/Noon.jsx) | 角标和系统提醒、带入六个草稿字段 |

### 调用约定

登录后使用现有加密客户端调用 `api('advisor', data)`。服务端从会话推导 owner。禁止将用户 ID 当作登录凭证。只读团队成员无权调用管家。示例中的 shop 与 rev 取当前有权操作的店铺和绑定版本。独立选品可省略两项，显式给 country。

```js
const context = { shop: shop.id, rev: shop.noon.rev, country: 'SA', demo: false, lang: 'zh' }
const r = await api('advisor', {
  ...context, op: 'pick', provider: 'rules', refresh: true, push: true,
  rules: { white: true, maxCost: 30, minMargin: 35, limit: 10, days: 30 }
})
console.log(r.result.engine, r.result.items.length, r.result.pushed, r.result.refreshError)
```

| op | 输入与结果 |
| --- | --- |
| read / check | 读取当前分区会话、日报、模型用量、活动和线索。check 使用一次模型请求 |
| import / pick | import 传 csv、confirm。pick 可指定 refresh、push 和 rules。预览和推送分开 |
| ask | question 最长取 700 字符。识别 rank、finance、ops、leads、chat。识别常见中英阿关键词，复杂条件应使用表单 |
| copy / promote / follow | product、language、channel、instructions。follow 还需 lead。文案用固定键，跟进话术为文本，均需模型 |
| schedule / ack / clear | schedule 传 enabled、hour、rules、confirm。ack 标记日报已读。clear 需 confirm，只清当前对话 |
| publish / campaign / lead | 需 confirm。publish 传 form，campaign 更新 paused、spend，lead 更新 form。后两项用记录 id 和 rev 防止并发覆盖 |

数据存放在原 records 表的 advisor、aiCampaign、aiLead、aiUsage 类别。会话、日报、活动和线索按账号、店铺或独立范围、绑定版本、站点、正式或练习分开。商品库仍按账号共享，已有市场国家的商品按站点进一步过滤。同一个来源和编号只维护一份商品快照。旧会话保留 20 条，日报保留 30 份。普通对话最多附带同模型的上一组简短问答。敏感资料不得放进提问或商品描述。

## 模型接入

**本机**　在 Windows x64 解压目录执行「安装本地AI.cmd」。安装器使用系统 curl.exe 与 tar.exe。首次安装下载约 1.1 GB 的 Qwen3-1.7B Q4_K_M 与 llama.cpp b7350，固定来源、版本和摘要见[资源定义](../server/ai-local.mjs)。离线设备可将同一版本的两份文件命名为 qwen3.gguf、llama.zip，使用 `runtime\node.exe scripts\ai-install.mjs D:\MarsaCache` 从自备目录安装，同样校验摘要。权重与引擎位于当前用户的 `%LOCALAPPDATA%\Marsa\ai\qwen3-17-b7350`，不进入 Git 和发布附件。

重启普通服务后自动识别。首次请求校验模型和引擎，启动仅监听 127.0.0.1 的临时端口，使用随机令牌、单并发、4096 上下文、3 个 CPU 线程，约 4 分钟空闲后退出。每账号每日最多 500 次内置调用。设置 localAI 为 false 可禁用自动识别。托管环境不自动启用。安装、校验或内存不足时先检查文件与可用资源。手工替换权重不会通过校验。

**外部服务**　将以下片段按需合并到 config.local.json，保留其他现有配置。示例地址不可用，替换为供应商的完整端点、实际模型 ID 和对应账号 UUID。用服务进程的环境变量提供真实密钥。无需把密钥放入插件、公开仓库或浏览器。

```json
{
  "localAI": true,
  "ai": [{
    "id": "merchant",
    "model": "MODEL_ID",
    "url": "https://provider.example/v1/chat/completions",
    "tokenEnv": "MARSA_CHAT_TOKEN",
    "owners": ["00000000-0000-4000-8000-000000000001"],
    "maxCalls": 40,
    "maxOutput": 650,
    "outputKey": "max_tokens",
    "timeout": 65000
  }]
}
```

- 最多 12 个自定义提供方。id 不能重复或使用 local、rules。owners 在本机留空代表该服务上的所有账号，在托管环境留空则无人可用。账号 UUID 取当前登录用户的 user.id。外部请求要求用户勾选同意，切换模型清除选择。服务端验证 consent。每个账号和模型按 UTC 日计数，已发起的失败调用也占次数。供应商返回 total_tokens 才会累计，费用以供应商账单为准。
- 发起非流式 Chat Completions 请求，读取 choices[0].message.content。地址仅允许 HTTPS 或 127.0.0.1 回环 HTTP，禁用查询串、内嵌账号和重定向。外部接口要求 Bearer 密钥。部分模型要求将 outputKey 改为 max_completion_tokens。此适配不处理只支持其他协议的端点。接口依据见 [Chat Completions](https://platform.openai.com/docs/api-reference/chat/create)、[通义兼容接口](https://www.alibabacloud.com/help/en/model-studio/compatibility-of-openai-with-dashscope)、[DeepSeek](https://api-docs.deepseek.com/) 和 [Gemini 兼容接口](https://ai.google.dev/gemini-api/docs/openai)。各厂商具体账号、区域、配额、计费及模型尚未分别实测。
- 模型只接收当前任务所需的问题、商品摘要、经营汇总或跟进阶段。选品最多取前 5 名摘要。模型请求不拼入联系信息字段、客户备注、订单明细、平台令牌或账单原件。自由文本有基础遮盖，不能识别全部个人信息。经营数字由原计算库返回，模型无权调用店铺写操作。
- 超时、非 JSON、限流、未授权和错误语言分别处理。排序和财务等工具可保留计算结果并显示警告。自由问答与文案生成失败时直接报错。约定的标题、正文和卖点需返回非空字符串，通过基础语种及促销承诺检查后才能填入草稿。人工仍需复核文案。

## 榜单和选品

手动导入使用 UTF-8 CSV。表头见[字段定义](../src/advisor.mjs)，表格中 market 的子字段直接作为列名。每批最多 200 行，大小约 2 MB 以内。请使用有依据的 score 或连续两个七天窗口销量。上一期为零时增幅不可算，需有其他热度依据。缺少品牌资料时移除 brand 列，避免将未知误作无品牌。两站同一商品使用站点化 sourceId，例如 SA-001 和 AE-001。

配置 hot.url 和 hot.tokenEnv 后沿用[通用网关协议](接口与配置.md)。POST 请求头含 X-Marsa-User，正文为 limit 及上次成功时间 after，网关应按账号授权过滤。下面是合成响应，联调时替换为实际采集时间。接口返回的 market 是嵌套对象。

```json
{
  "items": [{
    "source": "AUTHORIZED-TEST", "sourceId": "SA-001", "name": "Travel Cup",
    "category": "home", "price": 12, "currency": "CNY", "oem": true,
    "score": 90, "reason": "7 day comparison", "sourceTime": "2026-12-18T08:00:00Z",
    "market": {
      "country": "SA", "sales7": 120, "prior7": 60, "competition": 30,
      "weightG": 210, "buyCNY": 12, "sell": 50, "fx": 0.5,
      "shipping": 6, "feePct": 10, "extra": 2
    }
  }]
}
```

每次更新发送完整市场快照，避免复用旧运费。较早的采集记录会跳过。默认网关有效期 24 小时，筛选默认看近 30 天，先到期的限制优先。下架透传 takenDown。score 和 competition 的范围均为 0 至 100。采购价 buyCNY 与商品展示价 price 分开维护。fx 为每人民币兑换的站点币，sell、shipping、extra 使用站点币。示例单件预计利润为 50 − 12 × 0.5 − 6 − 5 − 2 = 31 SAR，预计利润率 62%。六项成本和售价输入任一缺失时显示未知，设置最低利润率便不入选。

| 指标 | 权重 | 进入评分的值 |
| --- | --- | --- |
| 来源热度 | 40% | score |
| 七日销量增幅 | 25% | 50 加增幅百分数的一半，限制到 0 至 100 |
| 竞争程度 | 15% | 100 减 competition |
| 预计利润率 | 20% | 利润率百分数乘 2，限制到 0 至 100 |

加权和四舍五入。缺项不加分，不重新分配权重。覆盖率等于有值项权重之和。按分数、覆盖率、采集时间和内部编号排序，最多 50 件。运营可额外按关键词、品类、白牌、重量、采购价及竞争过滤。白牌判断仅用于筛选，品牌与销售权另行核实。

**日报**　手动预览和推送均可先刷新已配置榜单。刷新失败只展示已有数据，阻止该次推送。定时扫描在常规目录轮询后执行，沿用当前商品库及最近刷新状态。按站点本地日保存执行状态。只有内置本机模型能自动生成解释，其他模型的计划使用计算模式。最新日报与新名单的主要指标摘要相同则跳过。插件约每分钟读取角标，桌面提醒需单独开启。推送只进入当前账号，不会替商家发广告。

## 咨询页上线

1. 先用隔离测试服务验证本地活动。选非练习记录，复核文案、渠道费用和隐私说明。活动有效期 1 至 90 天，按范围、商品、渠道和标题防重复。只发布必要文案和表单。
2. 按[自托管说明](V2部署与联调.md)设置 MARSA_PUBLIC_ORIGIN 为无尾斜杠的 HTTPS 源、MARSA_SIGNUP_CODE 至少 20 个字符。使用相同服务地址构建扩展。反向代理覆盖 X-Real-IP 并保留正确 Host。不要直接公开本机后台端口。按商家权限控制管理入口，公开咨询页仅需转发 /interest/ 下的 GET 和 POST。
3. 活动链接带 24 个随机字节生成的十六进制代码。POST 只接受同源表单、最多 4096 字节，验证姓名、邮箱或电话、反垃圾字段和明确同意。每个 IP 每分钟最多 12 次尝试。暂停、过期或商品失效时返回 404。链接是公开活动地址，请避免记录表单正文和完整链接。
4. 同一活动按规范化联系方式去重。拒绝联系会在同一账号内跨活动清除对应资料，保留摘要用于拦截。摘要仍按敏感资料保护。没有自动到期删除客户库的任务，须由商家制定并落实留存、删除和备份处理流程。原始资料仅保存在对应服务数据库，运营导出使用剔除联系方式的列。
5. 成交额仅合计 won 阶段，线索成本按已花费除以活动内线索数，获客成本按已花费除以成交条数，转化率按成交条数除以线索数。退订记录仍计入线索分母。多活动的同一访客可能被分别计数，结果未与平台订单自动归因。

## 合作开发与正式验收

先在 GitHub 用一个 Issue 约定一条可验证的业务结果，例如「授权榜单第二次刷新后，运费上调导致商品移出候选」。接口同事维护字段、配置和单元测试，运营界面同事维护文案、页面及浏览器复现。分别提交小分支，交叉审查后再合并。所有样例使用合成数据。

正式启用前，先用商家授权样本核对站点、币种和近两期销量，再对比手算利润、来源变动和推送去重。外部模型先使用低额度测试账号确认响应与费用。用外网测试设备走完同意、重复提交、暂停、退订与恢复。最后由商家审核阿语内容、渠道权限和联系说明。当前实测边界见[验收记录](AI管家验收记录.md)。

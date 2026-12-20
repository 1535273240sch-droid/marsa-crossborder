# Facebook 主页接入与联调

**状态为开发分支，已完成隔离模拟，尚未取得真实授权。** 本次改动基于 V2.5.0 候选版。旧版 GitHub 附件不包含此功能。请同时更新服务和扩展。没有配置时仍可使用原功能。

[甲方资料清单](甲方授权清单.md) · [接口矩阵](接口联调矩阵.md) · [配置模板](../config.example.json) · [隐私与删除](隐私政策.md) · [备份与恢复](备份与回滚.md)

## 给使用者

1. 进入「AI 管家」，选择正式数据，点 **Facebook**。一个泊岸账号绑定一个主页，跨 SA、AE 和店铺视图共用。需要隔离的商家应使用不同泊岸账号。练习区没有连接入口。
2. 未配置或没有接入权限时，向管理员提供**内部**的泊岸账号标识和要启用的功能。不得发送 Facebook 密码、验证码、Cookie、令牌或应用密钥。
3. 配置就绪后选择「使用 Facebook 登录并授权」。允许本站弹出窗口，浏览器会经管理员配置的 HTTPS 入口跳转至 `www.facebook.com`。只在官方站点登录，核实应用、主体、权限和主页。随时可以取消。
4. 关闭完成页，回到泊岸，检查候选列表并绑定正确的主页。未完成授权时点「刷新状态」。上一次授权仍有效时，取消重新授权不会替换原绑定。换主页须先处理旧主页的订阅、数据和断开。
5. 「刷新状态」读取本服务状态，「核验权限」向 Meta 重新检查令牌、主页任务和已启用的订阅。**已绑定只代表授权信息保存成功。** 权限提示还不能证明审核、广告账户访问、实际投递或帖子可见性。需按下面的验收表逐项核验。

| 业务入口 | 如何操作 | 边界 |
| --- | --- | --- |
| 主页发帖 | 手写正文，或在「获客与文案」将推广草稿带入。检查页面身份、正文和发布许可，点击发布并在弹窗再次确认 | 仅主页文字帖，最多 5,000 字符。开关默认关闭。保存平台回执，需在主页核对可见性 |
| 主页消息 | 勾选消息并确认更新订阅。收到新文字消息后可选中该条，输入回复并再次确认 | 仅接收订阅后的普通入站文字。回复对象由签名事件决定。按入站时间限制在 24 小时内，最多 2,000 字符。不读历史聊天、不主动私信、不群发、不处理附件或窗口外消息 |
| 表单线索 | 勾选表单并更新订阅。新线索通知先入队，随后读取姓名、邮箱和电话。拉取失败可按提示处理后重试 | 只接 Lead Ads 即时表单，不建广告、不改预算。只保留支持的字段，表单无对应字段时为空。与原咨询表单、AI 对话及订单分开。收到表单不产生 Messenger 回复资格 |

两个事件字段属于同一份应用级主页订阅。**更新订阅时请同时勾选所有希望保留的字段。** 全部取消并确认会请求移除该应用的主页订阅。使用专用应用，检测到其他订阅字段时会拦截修改。消息与线索按时间倒序展示，单页各 50 条。CSV 仅包含当前页已拉取的线索，含个人信息。导出前应确认处理依据和保存期限，禁止提交到公开仓库或用于未经同意的营销。

## 管理员准备清单

| 负责人 | 当前缺少的条件 | 完成检查 |
| --- | --- | --- |
| 应用负责人 | 已有 Meta 应用、应用 ID、对应登录产品和应用密钥。如采用 Facebook Login for Business，需用户访问令牌模式的配置 ID | 核对受支持的 Graph 版本、应用域名、Web OAuth 登录、精确重定向白名单和所申请权限。此实现不接系统用户令牌配置 |
| 主页及广告管理员 | 有对应任务的授权人、经批准的测试主页、Messenger 接收能力、测试广告表单、关联广告账号及 Leads Access Manager 中的人员和 CRM 权限 | 在开发模式先使用获准的应用角色和资产。面向其他企业前按照应用控制台完成相应权限的高级访问、应用审核、业务验证和数据处理要求 |
| 托管管理员 | 有效 HTTPS 域名和证书、反向代理、稳定运行的同一泊岸服务、服务端秘密管理、准确的系统时钟 | Webhook 可接收外网 GET/POST，路径、Host、查询串、原始请求体和签名头不变。反向代理、网关、APM 和调试工具都不得记录认证查询参数、请求正文、头部或响应内容 |
| 业务与隐私负责人 | 用途、联系方式、留存、处理地区、隐私政策和删除请求渠道，允许联调的动作和时间窗 | 先验证只读数据。订阅、发帖、回复、导出、撤权分别确认。真实动作由经批准的操作人自行执行 |

本项目未创建 Meta 应用或任何生产凭证。由管理员把已有凭据配置到服务进程环境或受控密钥库，不要求开发者取得明文。请勿在聊天、仓库、Issue、日志或截图中提交敏感资料。

### 配置和回调

将 [config.example.json](../config.example.json) 的 `meta` 段合入本机 `config.local.json` 或 `MARSA_CONFIG` 指定的受控文件。勿覆盖现有配置。以下模板保持关闭。请替换占位内容，准备好全部依赖再启用。

```json
{
  "meta": {
    "enabled": false,
    "origin": "https://callbacks.example.invalid",
    "appId": "",
    "configId": "",
    "version": "v27.0",
    "owners": [],
    "features": ["posts", "messages", "leads"],
    "allowPublish": false,
    "allowReply": false,
    "retentionDays": 30,
    "appSecretEnv": "MARSA_META_APP_SECRET",
    "verifyTokenEnv": "MARSA_META_VERIFY_TOKEN",
    "vaultKeyEnv": "MARSA_META_VAULT_KEY"
  }
}
```

- `origin` 为实际 HTTPS 源，不含路径、尾部斜线、用户名、查询串或片段。托管版省略该字段时取 `MARSA_PUBLIC_ORIGIN`。不使用请求头拼接回调地址。示例域名不可联调。编号使用十进制字符串。当前固定版本见 [Graph 版本说明](https://developers.facebook.com/docs/graph-api/guides/versioning)，切换版本前复查字段和权限。
- `owners` 为允许接入的本服务用户 UUID 列表，不是 Facebook ID。只读团队成员拒绝接入。每个应用范围内同一用户身份及同一主页各只能绑定到一个泊岸账号。移交前先在原账号断开。
- `features` 只填已审批的功能，至少一项。普通 Facebook Login 按选择的功能合并申请权限。Business 登录填写 `configId` 后以 Meta 控制台模板为准，请将模板裁剪为同一范围。重新授权后还要重新确认订阅。两个写入开关只控制发帖与回复，均为 false 时仍然可以由本人确认更新订阅、撤权和删除数据。
- 三个 `Env` 字段**只填环境变量名**。变量值依次是应用密钥、与 Meta 验证配置一致的独立验证串、独立的 32 字节随机加密密钥的标准 Base64 表示。各值不可复用，应用密钥和验证串须至少 20 个非空白字符。不要把真实值写进示例、脚本、浏览器或命令行。更换加密密钥前先断开并安排重新授权，否则旧密文不可读。
- 原 Windows 本机应用仍只监听 `127.0.0.1:47821`。使用已有的合规 HTTPS 入口仅代理 `/meta/*`。参考[独立代理示例](../deploy/Caddyfile.meta.example)，`MARSA_META_HOST` 为域名。不要把本机工作台、`/action`、`/key` 或数据目录直接对外开放。已使用团队 HTTPS 部署时可复用[团队部署](V2部署与联调.md)。如没有可用的 HTTPS 基础设施，此项为阻塞，不要通过关闭 TLS 校验来绕过。
- 配置生效需要重启服务。严格校验失败会拒绝启动，此时检查字段、域名、密钥来源和账号清单。暂时回退可恢复 `enabled: false`。停用前先取消订阅和撤权。关闭模块后本服务不会继续执行其回调、清理或调度。

以下路径均拼在同一个 `origin` 后面，不要配置为浏览器扩展网址或带参数的临时链接。

| Meta 控制台项目 | 路径 | 说明 |
| --- | --- | --- |
| Valid OAuth Redirect URIs | `/meta/callback` | GET，完整地址须与登录、换码时完全一致 |
| Webhooks 回调 URL | `/meta/webhook` | Page 对象，GET 验证串和 challenge，POST 原始请求体 HMAC-SHA256。按业务订阅 `messages` 和 `leadgen`，另在泊岸更新主页订阅 |
| Deauthorize Callback | `/meta/deauthorize` | POST 表单 `signed_request`，撤销对应授权主体的本地绑定 |
| Data Deletion Request Callback | `/meta/delete` | POST 表单 `signed_request`，执行删除并返回确认码和 `/meta/deleted` 查询地址 |

同域需放行 `/meta/login`、`/meta/bridge.js`、`/meta/connect`、`/meta/complete`、`/meta/failed` 和 `/meta/deleted`。不启用弹窗跨源隔离或阻断 `window.opener` 的策略。不要在回调前增加登录墙、单点登录跳转或改写 JSON。多实例部署暂未支持，发起授权、回调和后续选页需命中同一 Node 进程。

### 权限与调用

| 操作 | 申请及核查要点 | 官方接口 |
| --- | --- | --- |
| 登录和列主页 | `pages_show_list`，核对应用 ID、用户身份、有效期、数据访问期和资产范围 | [Facebook Login](https://developers.facebook.com/docs/facebook-login/guides/advanced/manual-flow/)、[调试令牌](https://developers.facebook.com/docs/graph-api/reference/debug_token)、[获取主页与任务](https://www.postman.com/meta/facebook/documentation/r56bjfd/facebook-api) |
| 文字帖 | 另需 `pages_read_engagement`、`pages_manage_posts` 和 CREATE_CONTENT | [POST /{page-id}/feed](https://developers.facebook.com/docs/graph-api/reference/page/feed/) |
| 订阅读写 | `pages_manage_metadata` 及 MANAGE 或 MODERATE。Dashboard 对象订阅与主页安装都需完成 | [主页订阅](https://developers.facebook.com/docs/graph-api/reference/page/subscribed_apps/) 和 [Webhook 验签](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/) |
| Messenger | 除主页订阅外需 `pages_messaging` 和 MESSAGE 或 MESSAGING。仅普通回复，使用 PSID 和 `messaging_type=RESPONSE` | [Meta Messenger Platform](https://www.postman.com/meta/messenger-platform-api/documentation/iyp204x/messenger-platform-api) 及 [POST /{page-id}/messages](https://www.postman.com/meta/messenger-platform-api/request/0mu35la/text-message) |
| Lead Ads | 本实现按完整线索接入要求核验 `leads_retrieval`、`pages_read_engagement`、`ads_management`、`pages_manage_ads`、主页订阅权限及 ADVERTISE 任务。另核实广告账号和具体表单访问。授权范围含管理能力，代码不创建或更改广告 | [Lead Webhooks](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/webhooks-for-leadgen/) 及 [GET /{leadgen-id}](https://developers.facebook.com/docs/marketing-api/guides/lead-ads/retrieving/) |
| 撤权与数据删除 | 本地断开和远端撤权分别处理。撤权影响此 Facebook 用户对该应用的所有授权，可能涉及其他主页 | [DELETE /me/permissions](https://developers.facebook.com/docs/graph-api/reference/user/permissions)、[签名请求格式](https://developers.facebook.com/docs/reference/login/signed-request/)、[个人数据删除](https://developers.facebook.com/docs/facebook-login/changelog) |

## 开发与故障排查

- [界面](../src/ui/Meta.jsx) 以现有加密 RPC 调用 `api('meta', {op, demo: false, ...})`。当前用户来自本地会话。登录窗口只与发起窗口交换单次交接票据，票据不放 URL。服务端在 [HTTP 处理器](../server/meta-http.mjs) 生成 10 分钟内有效的 state 和 Secure、HttpOnly、SameSite=Lax Cookie，绑定当前账号与会话，回调只消费一次。换码后 5 分钟内选择主页，重启会取消未完成流程。
- [Graph 客户端](../server/meta-graph.mjs) 仅访问固定官方主机，拒绝重定向，不请求分页返回的外部 URL。服务端 POST 换取用户令牌并尝试长期交换，检查 `debug_token` 和 `me/accounts`，只保存选中主页和对应用户令牌。请求使用 Bearer 和服务端 `appsecret_proof`。调试接口必须传 `input_token`，故禁止记录外呼 URL。只传可控错误码，不返回上游正文。
- [业务服务](../server/meta.mjs) 的操作包括 `status / begin / cancel / select / check / subscribe / post / reply / retry / forget / disconnect / revoke`。操作需绑定版本，变更需显式确认。帖子和回复在发送前持久化请求编号并限制 60 秒内重复内容。网络中断、超时或回执异常时先核对 Meta 后台，不自动重发。远端撤权失败时可先从 Facebook 的应用设置撤权，再清除本地绑定。
- [专用存储](../server/meta-store.mjs) 使用 AES-256-GCM、随机 IV 和绑定账号及记录的附加认证数据。普通备份和恢复排除 Meta 表。消息、线索和回执按事件时间保留 1 至 90 天。主动删除单条后，仅保留去重标记至过期。签名撤权及删除请求保留约一天的无身份摘要防重放。完整断开会删除该绑定和事件。已经发出的内容、人工导出的 CSV 和外部平台资料应另行处理。提交表单或发送消息的人提出删除请求时，请商家核实身份后使用单条删除，另处理导出副本。
- 事件按签名原文核验，匹配主页后按消息 mid 或 leadgen_id 去重。线索先在 SQLite 持久入队，再由服务抓取，核对线索编号和表单编号。网络中断和限流按约 1、2、4、8 分钟退避。最多 5 次自动尝试，权限不足时人工处理。未订阅期间不补历史记录。
- 正常调度每分钟扫描，每 12 小时尝试重查授权。用户可主动核验。访问令牌和数据访问期限取较早者。到期或无效令牌会清除令牌密文、禁用发送和拉取，需要重新授权。重新绑定同一主体和主页可访问仍在保留期内的数据。仅本地断开不会取消 Meta 端的授权或订阅。
- 登录页不跳转时核查弹窗、HTTPS 证书、域名、代理 Host、同一进程和 Cookie。订阅成功但收不到消息时核对 Page 对象、Messenger 路由、应用模式及角色。线索失败时核对表单归属、Leads Access Manager、CRM 访问和回传字段。切勿为排障打印凭据或原始请求。

### 离线验证

在项目根目录使用已有的 Node.js 24、依赖和 Chrome for Testing。浏览器测试需要本机端口 47821 空闲。以下步骤不安装软件，不连接真实 Meta 账号，不注入生产配置。

```powershell
node scripts/build.mjs
node --no-warnings --test tests/meta.test.mjs
node --no-warnings tests/meta-browser.mjs
node --no-warnings --test --test-concurrency=1 tests/*.test.mjs
```

[服务测试](../tests/meta.test.mjs)覆盖模拟授权、作用域、签名、重放、到期、撤权、消息窗口、失败重试、删除、加密和备份。[浏览器测试](../tests/meta-browser.mjs)在隔离的 Chrome 配置中加载 MV3，拦截官方站点导航，使用本机回调处理和[合成 Graph 响应](../tests/meta-fixture.mjs)。两项分别可用 `npm run test:meta` 和 `npm run e2e:meta`。这不验证真实 Meta 服务器接受请求、生产网络、真实账号或平台审核。

#### 本次离线回归记录

2026-12-19 在 Windows、Node.js 24.24.0 和 Chrome for Testing 158.0.8127.109 上完成以下验证。

| 检查 | 结果 | 验证范围 |
| --- | --- | --- |
| 全量自动化测试 | 124 项通过，0 失败，0 跳过 | 包括 13 项 Meta 专项。覆盖关闭与沙盒隔离、权限增减、授权失效、签名校验、重复通知、断开及删除等 |
| 扩展构建与浏览器回归 | 构建成功，8 组脚本通过 | 原工作流、AI 管家未配置状态、模拟登录及选页、手动订阅、取消与确认模拟发帖、模拟回复、线索回传与 CSV、断开、阿语及 3 种宽度 |
| 浏览器构建产物抽查 | 通过 | 包含登录交接逻辑。未检出 Meta 服务端密钥环境变量名和测试用令牌标记 |

测试模拟官方页面跳转和 Graph 响应，使用合成消息与表单，未授予任何真实账号权限。以上结果不能替代下面的联调记录。

### 真实联调验收表

所有项目初始为待验证。先取得明确授权，使用独立测试资产，不使用生产订单或真实客户作演示。只在受控记录中填写日期、版本、环境、动作、预期、实际结果和复核人，公开记录不得包含原始数据。

- [ ] 管理员核实测试角色、权限审批、回调地址、Webhook 握手与删除请求渠道。先保持两项发送开关关闭。
- [ ] 本人登录后取消一次，再授权并选择测试主页。检查缺权限提示、跨账号不可见、重启后仍有效、撤销单项权限后核验结果。
- [ ] 获批后操作人确认消息与表单订阅并核对 Meta 端。用获准测试工具触发合成表单，核对字段、重复通知、删除、重试、来源及 CSV。
- [ ] 测试者主动给主页发一条文字。经另行批准，操作人临时开启回复开关，核对窗口内单条回复及回执，再关闭。禁止窗口外发送。
- [ ] 另经批准，测试主页负责人开启发帖开关并手工确认一条测试文案，核对主页实际内容和回执，按约定处理测试帖，再关闭写入。
- [ ] 取消订阅，验证远端撤权、授权失效、数据删除回调及查询链接。确认数据库、导出、日志与备份符合约定。完成必要的应用审核与隐私审核后再评估上线。

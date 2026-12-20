# NOON 官方授权、自动匹配与同步 · V2.7.0

**当前为本地联调候选。** 仓库不含可登录的应用或卖家凭据。管理员完成一次配置后，卖家从「店铺管理」点击「前往 NOON 登录授权」，在官方页面登录并确认。返回时若仅有一家符合登记范围的店铺，系统自动匹配或新建本地档案。多项匹配需要本人点选。详见[验收要求](NOON验收2.7.md)。

## 1　给甲方和集成商的准备清单

| 谁来做 | 需要确认的内容 | 如何交付 |
|---|---|---|
| 甲方店铺管理员 | 有权限代表卖家同意授权的 NOON Partner 账号，卖家 project code、字符串 Partner ID、商户码、SA 或 AE、仓库编码、FBPI 或 DirectShip | 业务标识通过公司内部受控渠道核对。本人在官方页面登录，不转发登录凭据 |
| 甲方运营 | 仓库启用状态、FBPI 接入状态、最近 7 天可核对的订单、几个已上架的 Partner SKU 与同期数量 | 安排共同核对后台，选择包含零库存的样本，不收集买家资料 |
| 甲方财务 | 可用的 Impex 类别代号、参数名、报表时区、费用符号、CSV 脱敏表头及一行样例、下载主机名、已结算期间的行数和合计 | 内部核验。无需提供签名下载地址、真实银行信息或完整原始账单 |
| 集成商管理员 | 已注册 Partner Integrator，集成商项目的服务账号具有 OAuth Admin 和 User Admin，Integration Access 应用已审批并 Active | 在 NOON Partners Access App 与公司服务器完成。私钥、客户端密钥与加密密钥仅进入受控密钥库 |
| 部署管理员 | 机构自有域名、HTTPS 证书、准确回调地址、泊岸用户 ID 与允许接入的店铺对应关系 | 配置回调、反向代理、服务进程环境与授权范围。验证前先关闭请求日志及监控采样中的查询串和正文 |

可直接发给甲方的文字如下。

> 请安排有权管理 NOON 店铺的同事本人完成官方授权，并协助核对卖家项目、Partner ID、商户码、站点、仓库及履约模式。我们需要核对最近一周的订单、几个商品的库存和已结算期间的一份脱敏财务报表结构。请先确认能开放哪些只读接口和报表类别。密码、验证码、Cookie、令牌、私钥、签名下载链接和买家个人信息都请保留在贵方受控环境中。

## 2　管理员配置

1. 用本地 Windows 整包启动服务，注册或登录泊岸。在「店铺管理 → NOON 官方授权 → 查看接入所需资料」获取本人的工作台账号 ID。该 ID 是泊岸 UUID，和平台 Partner ID 分开填写。若是云端服务，请先按[部署说明](V2部署与联调.md)配置 HTTPS、注册限制和专用扩展。扩展与工作台必须指向同一服务。
2. 在 NOON 为集成商配置用途为 Integration Access 的应用，使用组织自有域名注册完整回调，如 `https://noon-connect.example.invalid/noon-auth/callback`。示例域名不能使用。域名、协议和路径要与配置一致。不得使用本机地址、裸 IP、临时隧道、公共托管子域或主页。修改回调后按平台要求重新等待审批。应用配置通过本地校验仍需在平台核对 Active。
3. 服务默认监听本机 47821。外部的 HTTPS 回调要转发回**同一个进程**，保留 Host。不需要对外暴露本机工作台或数据库。[独立回调域代理示例](../deploy/Caddyfile.noon.example)只放行六个路径。托管版可在同一 HTTPS 站点使用回调专用路径。不得缓存、记录或转发查询串到监控。代理超时要覆盖两次身份交换与仓库发现。多进程尚不共享授权流程状态。
4. 新建或修改服务读取的 `config.local.json`，合并[配置示例](NOON授权配置示例.json)的 `noonOAuth` 段。保留原有其他配置，避免用示例整文件覆盖。默认值为 null，沙箱与隔离环境不开放授权。仅在真实服务环境设置以下变量，配置文件只引用变量名。重新启动服务生效。
5. 在服务端运行「检查NOON接入.cmd」，或用 Node 24 执行 `node --no-warnings scripts/check-noon-setup.mjs`。请使用与服务相同的进程环境。只核对本地配置格式、密钥来源和账号匹配数量。退出码 0 表示本机配置通过，2 表示尚未准备好，1 表示配置或文件有误。它不进行联网测试。
6. 用测试商户完成授权，查验范围和数据，再安排生产商户。不要把测试传输代码或测试数据库带入正式服务。配置错误会阻止服务启动，此时恢复上一份配置。未配置不会创建模拟授权。

| 配置项 | 要求 |
|---|---|
| origin / clientId | HTTPS 源，不含尾斜杠、路径与查询串。客户端 ID 由已获批的应用提供 |
| MARSA_NOON_OAUTH_SECRET | 服务器进程读取的应用密钥。禁止在命令历史、前端、GitHub 或聊天中粘贴 |
| MARSA_NOON_INTEGRATOR_FILE | 服务器上的绝对路径，指向集成商服务账号 JSON，包含 key_id、project_code、RSA private_key。仅服务用户可读，存放在代码和静态文件目录外 |
| MARSA_NOON_VAULT_KEY | 独立 32 字节高熵密钥的标准 Base64，保留末尾填充。由公司的密钥管理系统配置并托管。换钥前先规划数据迁移或重新授权，丢失会导致原授权不可读 |
| stores | 逐条指定 owner、project、partner、store、country、warehouse、model 与 system。保留字符串前导零。model 固定 noon，SA 对应 SAR，AE 对应 AED。一个项目只允许归属一个泊岸账号。一个泊岸账号同一时间保留一个 OAuth 店铺连接，切换前须先断开 |
| intervalMinutes | 5 至 1440 分钟，默认 15。在「NOON 履约 → 连接」明确开启定时读取才会运行 |
| financeReports | 未确认时设为空数组。获得批准的代码及参数后再填。只允许 detail、statement、ads、traffic。params 必须含 $from 与 $to 值，键名及其他固定参数按商户类别配置。hosts 为精确下载域名列表，无协议、路径和通配符 |

## 3　操作与数据边界

- 通过官方授权后服务端用卖家项目码限定候选项，再调用仓库列表。官方仓库响应包含编码、显示名、履约系统和启用状态，未提供完整商户映射。商户码、Partner ID 与站点使用管理员核对的对应表。仓库必须启用且系统匹配。若未匹配，修正后点「重新匹配仓库」，无需反复签发凭据。已存在的同范围档案直接复用，有范围冲突或超出店铺额度则停止。
- 「同步订单、库存并检查报表」分别读取近 7 天 FBPI 订单、已知 Partner SKU 和报表目录。订单按创建时间过滤并分页，每页复用初始时间条件，校验商户、仓库、站点、货币与市场。单次最多 100 页，超出后报错。老订单可通过履约页扩大时间窗口或按号核查。零条结果即零条，不代表已经核准某笔真实订单。
- 库存按仓库和 Partner SKU 查询，默认使用非演练商品映射、已查库存和订单明细中的 SKU，也可输入最多 1,000 个 SKU，分批每次至多 100 个。未提供可查 SKU 会提示补充。单项失败保留旧值及错误，只有核验成功的项目计入成功数。已启用定时同步时复查既有库存列表。此接口不枚举全店商品。
- DirectShip 仓可查库存，订单走独立文件通道，不会调用 FBPI。FBN、其他市场和 OAuth 发货、库存写入、付款、退款均未开放。历史静态服务账号 `noonAccounts` 与 ERP 网关仍沿用独立配置，不能替同一店重复绑定。点击手工添加店铺只建立本地记录。
- 目录可见只证明能查目录。财务需另选类别、起止日并点击「申请报表并自动入账」。最大跨度 92 个自然日。服务提交导出任务，默认按分钟检查，可手动核对或在官方账本暂停。校验项目、类别、导出号及下载来源后从服务端下载，不把授权 Cookie 带到文件主机。拒绝重定向、超限文件、不支持的格式、跨店明细、重复键金额冲突及越界日期。失败整批回滚，成功按唯一键去重，重复导入会报告跳过行数。
- 自动入账仅支持首行为表头的 UTF-8 逗号 CSV，最多 4 MiB、5,000 行、180 列。需要 id_partner、store、country_code、currency_code 和 [对应种类必需字段](../src/finance.mjs)。费用按带符号金额处理，导出字段与金额口径须先由甲方确认。无法核验时改用独立文件账本人工复核。报表缺失、延迟、导出未完成、未提供成本或银行流水时不能据此认定结算及利润已经全部核对。
- 「NOON 履约」的官方、DirectShip 文件和本机练习隔离。财务的官方、文件和练习账本分别存储。连接时 AI 的财务读取使用官方账本。官方账本不允许手工插入和修改。历史数据不代表当前授权有效。业务日志中的 noonOAuth、noonSync、fulfillment、finance 仅作本地追踪，平台侧应在开发者门户按时间核对请求。
- 「断开本地连接」删除本服务的加密凭据、暂停自动任务并保留业务记录。还需管理员在 NOON 处理平台侧撤权。服务账号登录被拒绝或会话刷新后仍返回 401 时停止使用并要求重授权。单接口 403 单独报错，避免误关其他能力。遇到交换阶段超时、断电或页面关闭，先由管理员在官方后台核对签发情况再操作，避免重复签发。

## 4　开发与排障

入口为 `src/ui/NoonConnect.jsx`，经现有加密 RPC `noonConnect` 调用 status、begin、cancel、discover、sync、disconnect。一次性票据经窗口消息交给 HTTPS 桥，再由同源 POST 建立 10 分钟流程。HTTP 处理在 `server/noon-auth-http.mjs`，检查会话、单次 state、Secure / HttpOnly / SameSite=Lax Cookie、可选 iss 与 PKCE S256。重启后需要重开尚未完成的授权窗口。

`server/noon-connect.mjs` 和 `server/noon-api.mjs` 用集成商会话调用 token/create、token/exchange。短时 access token 仅用于授权交换。卖家凭据使用 AES-256-GCM 加密并关联应用和用户，保存在 SQLite 的 noon_grants 表。普通备份和恢复排除此表。回调结果重定向到不带查询串的页面。服务端对外只返回允许展示的状态字段。履约和财务写入前复核连接和数据版本。可用 [版本说明](releases/v2.7.0.md)中的命令复现隔离测试。

## 官方依据

- [OAuth 集成、准入、回调与 PKCE](https://noon-docs.noonpartners.dev/docs/authorization/getting-credentials-oauth) · [服务账号认证](https://noon-docs.noonpartners.dev/docs/authentication/authenticating-requests)
- [仓库列表](https://noon-docs.noonpartners.dev/docs/api-reference/warehouse_platform/warehouse-platform-service-list-warehouses) · [FBPI 接入](https://noon-docs.noonpartners.dev/docs/fbpi/integrator-onboarding) · [订单列表](https://noon-docs.noonpartners.dev/docs/api-reference/fbpi/fbpi-service-list-fbpi-orders) · [库存查询](https://noon-docs.noonpartners.dev/docs/api-reference/stock/stock-service-get-stock)
- [报表目录](https://noon-docs.noonpartners.dev/docs/api-reference/impex/impex-service-get-export-category-list) · [申请导出](https://noon-docs.noonpartners.dev/docs/api-reference/impex/impex-service-create-export) · [导出状态](https://noon-docs.noonpartners.dev/docs/api-reference/impex/impex-service-get-export-status) · [请求日志](https://noon-docs.noonpartners.dev/docs/developer-portal/request-logs/overview)

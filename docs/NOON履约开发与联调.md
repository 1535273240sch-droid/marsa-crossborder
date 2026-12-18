# V2.2.0 · NOON 订单、库存、发货与退货开发交接

[使用手册](NOON履约使用手册.md) · [验收记录](NOON履约验收记录.md) · [V2.1 刊登](NOON开发与联调.md) · [部署](V2部署与联调.md) · [协作约定](../CONTRIBUTING.md)

## 设计依据

沿用现有本地服务、浏览器扩展、SQLite、团队角色及[原开发计划](../reference/开发计划.md)。V2.1 的只读后台评估显示同名店铺跨站、订单和实际发货、仓库库存和活跃净库存等需要独立建模。本版实现该评估中 V2.2 的履约优先项，并按公开 Partners API 增加可授权的写入。对标产品仅作工作流程参考，运行时不依赖第三方扩展。原始商家报告和商家后台数据不公开。

**验证等级**　已核对公开文档，连接器代码按文档实现，使用模拟传输验证协议，浏览器测试运行真实 MV3 扩展。本次没有甲方服务账号、FBPI 集成仓、受控 HTTPS 回调和授权测试订单。尚未完成官方沙箱和真实店铺验证。请按以下步骤逐层验收。

## 1　把授权范围绑定到唯一档案

1. 先向商家确认 [FBPI 集成条件](https://noon-docs.noonpartners.dev/docs/fbpi/integrator-onboarding)和实际履约模式。商家在 Developer Portal 创建最小权限服务账号，保管 JSON 密钥文件。参考[服务账号认证说明](https://noon-docs.noonpartners.dev/docs/authentication/authenticating-requests)。只登录 Seller Lab 不提供 API 授权。
2. 本地建立独立账号与 Noon 店铺，完成 V2.1 绑定。进入「NOON 履约 → 连接与日志」，展开绑定标识。以显示值为准。owner 是本服务用户 UUID，shop 是本服务店铺 UUID，store 填商家 merchant_code，project 对应密钥中的 project_code，partner 保持字符串。model 当前为 noon。每个本地档案绑定一个 FBP 仓库。
3. 在程序根目录复制 config.example.json 为 config.local.json，保留其他已有网关配置。填入 noonAccounts 数组。V2.1 的 noon.url 用于自有只读网关，官方 API 使用独立配置。以下编号均为样例。

```json
{
  "noonAccounts": [{
    "owner": "b1000000-0000-4000-8000-000000000001",
    "shop": "b2000000-0000-4000-8000-000000000002",
    "project": "DEMO",
    "partner": "00123",
    "store": "STR-TEST",
    "country": "SA",
    "warehouse": "TEST-W",
    "model": "noon",
    "system": "FBPI",
    "keyFileEnv": "MARSA_NOON_KEY_FILE",
    "intervalMinutes": 15,
    "writes": []
  }]
}
```

4. 密钥文件放在代码库、安装目录和共享目录之外。文件仅允许服务进程与授权管理员读取。PowerShell 示例在同一窗口启动程序，路径换成本机受控目录。密钥、回调令牌不进入扩展、截图或日志。

```powershell
$env:MARSA_NOON_KEY_FILE = 'D:\Private\noon-merchant.json'
& '.\启动泊岸.cmd'
```

5. 选「NOON 官方接口 → 连接与日志 → 核对授权仓库」，检查名称、代码、实际系统与 Seller Lab 一致。首次使用保持 writes 为空，逐个核对库存、报价、订单。DirectShip 设 system 为 DirectShip，仅支持仓库、库存、报价和退货反查等适用的 API，订单以文件方式维护。FBN 不开放本工作台的卖家仓动作。

## 2　接口及业务约束

入口 [server/noon-api.mjs](../server/noon-api.mjs) 固定官方 HTTPS 主机，读取本地服务账号 JSON 的 private_key、key_id 和 project_code，签发含 sub、iat、jti 的 RS256 JWT 并换取会话。缓存只放服务进程内存，拒绝重定向。读请求遇 401 可重新认证一次。写请求不自动重放。请求超时沿用 timeout，默认 12000 毫秒。接口未返回成功时不推断平台状态。

| 能力 | 官方依据 | 适配和限制 |
| --- | --- | --- |
| 仓库 | [ListWarehouses](https://noon-docs.noonpartners.dev/docs/api-reference/warehouse_platform/warehouse-platform-service-list-warehouses) | 遍历分页，按绑定代码匹配唯一启用仓。写入前重新核对。仍需运营确认真实仓库的履约系统代码 |
| 订单 | [ListFbpiOrders](https://noon-docs.noonpartners.dev/docs/api-reference/fbpi/fbpi-service-list-fbpi-orders) · [GetFbpiOrder](https://noon-docs.noonpartners.dev/docs/api-reference/fbpi/fbpi-service-get-fbpi-order) | POST 按仓和 UTC 窗口查询，next_token 走 query。GET 核对单笔，检查市场、商家、币种、国家和仓库。每次最多 100 页，循环游标或范围冲突拒绝整次合并 |
| 库存 | [GetStock](https://noon-docs.noonpartners.dev/docs/api-reference/stock/stock-service-get-stock) · [UpdateStock](https://noon-docs.noonpartners.dev/docs/api-reference/stock/stock-service-update-stock) · [状态码](https://noon-docs.noonpartners.dev/docs/stock/stock-quickstart) | 以仓库和卖家 SKU 配对，按行判断成功，qty 是目标数量。提交前核对数量和可用时间戳。成功后保留原核实量及待回读目标。平台不提供本地事务锁，预读和提交之间的并发变化仍有风险 |
| 报价 | [GetProductOffers](https://noon-docs.noonpartners.dev/docs/api-reference/offer/offer-service-get-product-offers) | 选出唯一的国家与业务模式，提取未上线原因并写入 V2.1 在售诊断。该操作不改平台售价 |
| 缺货处理 | [UpdateOrder](https://noon-docs.noonpartners.dev/docs/api-reference/fbpi/fbpi-service-update-order) | 只对确认为可发货的单件标记缺货，此操作会取消对应商品 |
| 运单和包裹 | [申请 AWB](https://noon-docs.noonpartners.dev/docs/api-reference/fbpi/fbpi-service-get-noon-logistics-aw-bs) · [创建包裹](https://noon-docs.noonpartners.dev/docs/api-reference/fbpi/fbpi-service-create-shipment) · [查询](https://noon-docs.noonpartners.dev/docs/api-reference/fbpi/fbpi-service-get-shipment) | 一次申请一个单号。创建使用 integration_shipment_nr、订单、仓库、承运商、运单和商品行。HTTP 200 可为空体。可按原编号查证或补关联已发包裹 |
| 发货补正 | [追加 AWB](https://noon-docs.noonpartners.dev/docs/api-reference/fbpi/fbpi-service-add-shipment-courier-awbs) · [取消包裹](https://noon-docs.noonpartners.dev/docs/api-reference/fbpi/fbpi-service-cancel-shipment) | 追加保留旧单号。取消将同时取消商品。已入清单或有退回记录的包裹锁定 |
| 清单与交接 | [FBPI 术语](https://noon-docs.noonpartners.dev/docs/fbpi/terminology) · [订单处理流程](https://noon-docs.noonpartners.dev/docs/fbpi/setup/order-flow) | 在 Seller Lab 手工完成平台动作，在本地记录包裹集合、清单号和交接时间 |
| 退回 | [ListReturnReferences](https://noon-docs.noonpartners.dev/docs/api-reference/returns/return-reference-service-list-return-references) | 按条码和商家查询，最多 200 个返回项。只展示能定位到本店订单的结果。需另核对 purchase_item_nr 和 mp_item_nr。退回登记、质检和结案在本地完成，无退款和自动回补库存 |

## 3　通知与调度

- 参考[订单通知](https://noon-docs.noonpartners.dev/docs/fbpi/guides/webhook-order-data)和[事件目标](https://noon-docs.noonpartners.dev/docs/event-notifications/event-notifications)。若启用回调，配置公网 HTTPS 反向代理，转发 POST /hooks/noon/fbpi 到 MARSA 服务，保留请求头。默认回环地址不能接收公网事件。部署参考 [Caddy 示例](../deploy/Caddyfile)。不要直接暴露本机数据库或服务端口。
- 在对应 noonAccounts 项增加 destination 和 secretEnv，前者为唯一通知目标 ID，后者是存放独立回调密钥的环境变量名。目标配置自定义凭据请求头 X-Marsa-Hook，随机值至少 24 个字符。若现有目标无法发送此头，在受控网关校验上游身份后由网关注入，拒绝外部直接传入的伪造头。无法验证时不要启用回调。
- 仅接受至多 64 KiB 的 JSON，校验目标、项目、消息 ID、event_schema_version=1、event_type=FBPI::ORDER_SYNC 和 payload.order_nr。先持久化订单号再回 HTTP 200，后台读取订单明细。相同消息 ID 和订单只排队一次。无效凭据或格式异常不确认。平台可能重复投递，启用前请核实重试与接单时限。
- 通知读取失败按分钟指数退避，最多尝试七次。错站直接标记失败。查看「连接与日志」并按单号人工补查。定时同步默认关闭，开启后每 5–1440 分钟读取近七天 FBPI 订单和已有库存列表，按 100 个 SKU 分组。更早订单可按编号补查。暂停轮询不暂停通知。真实接单需要持续可达的 HTTPS 服务，必须先验证断电、重启和超时场景。

## 4　写入和验收顺序

1. 确认商家授予实际权限，再配置服务端 writes 白名单。ship 创建包裹，awb 申请单号，addAwb 追加单号，cancel 取消整包，oos 缺货取消行，stock 更新库存。UI 会核对所选行、仓库及店铺代码，清零与取消另外确认。只读角色无写权限。没有自动接管网页会话的操作。
2. 先在专用测试档案使用 [CreateSandboxOrder](https://noon-docs.noonpartners.dev/docs/api-reference/fbpi/fbpi-service-create-sandbox-order)。示例白名单为 ["sandboxOrder","awb","ship"]。包含 sandboxOrder 时禁止 stock，发货等订单写入仅操作本档案记录的沙箱订单。该配置仍连接官方服务，读请求和申请 AWB 可能访问真实业务范围。务必使用商家批准的测试仓、服务账号、SKU 和通知目标。
3. 以沙箱返回的订单号查询，确认收到通知和 ACKNOWLEDGED 状态。核对分包、创建、GetShipment 回查和 Seller Lab 交接。正式库存写入另用获准的独立档案，小范围核对旧值、提交和回读，保留人工复核记录。
4. 本地请求使用 action=fulfillment、shop、scope、channel、op、rev 和 confirm。正式写入还需要 operation 和 approve。服务端会对绑定、角色和版本再次检查，先持久化 pending 再提交。超时、连接中断、HTTP 408/409 或未知结果会暂停写入。通过查询核实后在日志页记录依据。原订单号、包裹号与运单号用于追溯，不能靠更换编号重试。禁止多人同时在平台与本地修改同一库存。
5. 业务记录按用户、店铺、绑定版本、来源和履约模式隔离。使用 SQLite records 中的 fulfillment 和 noonEvent，留存最新 150 条工作台操作摘要。当前架构面向单服务实例，整店快照随订单增大。无分布式队列和自动归档，规模化使用前应按真实日单量压测，并制定事件及业务记录保留策略。

## 5　DirectShip 文件与后续分工

UTF-8 CSV 的字段为 country_code、id_partner、store、warehouse_code、order_nr、mp_order_nr、order_created_at、mp_item_nr、partner_sku、status、estimated_shipping_date、shipment_nr、courier、awb_nr。使用工作台下载的标准表头，4 MiB、2000 行以内。时间须带 Z 或时区偏移。状态允许 waiting、ready、sent、cancelled。sent 要填包裹号、承运商和运单，其他状态清空这三列。必须包含订单所有行，保持原始编号和时间。此格式是 MARSA 的标准导入表，平台导出需要先映射列名。每次只导入一个站点与仓库。

- 前端同事负责[工作台](../src/ui/Fulfillment.jsx)、[中阿词条](../src/fulfillment-i18n.mjs)、[时限与汇总](../src/fulfillment.mjs)和[浏览器测试](../tests/fulfillment-browser.mjs)。
- 服务同事负责[接口客户端](../server/noon-api.mjs)、[状态和通知](../server/fulfillment.mjs)、[数据校验](../server/fulfillment-data.mjs)、[HTTP 入口](../server/http.mjs)和[服务测试](../tests/fulfillment.test.mjs)。
- 升级前备份。运行 npm ci、npm run build、npm test、npm run test:cloud、npm run e2e、npm run pack 和 node --no-warnings scripts/check-package.mjs。测试仅使用临时密钥和合成记录，不需商家登录。使用独立分支和 PR 互相审核写操作变更。

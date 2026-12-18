# V2.3.0 · NOON 财务开发与联调

[操作手册与七表样例](NOON财务使用手册.md) · [验收记录](NOON财务验收记录.md) · [履约接入](NOON履约开发与联调.md) · [协作流程](../CONTRIBUTING.md)

## 1　依据与边界

按[原始开发计划](../reference/开发计划.md)的成本、隔离及双语需求，结合既有 Seller Lab 只读评估里关于销售结算、费用追溯、广告表现、利润偏差和店铺健康的事项开发。对标插件用于流程比较。运行时由本项目独立提供。仓库保留合成样例，商家原报告、截图、服务账号和财务数据不随交付公开。

- [Statement Detail Report](https://helpcenter.noon.partners/en/category/finance-and-payments/new-statement-detail-report)提供单件、费用、费用参考号及结算字段。报表有市场范围和税额口径限制，明细导入按 noon 市场处理。对原表核对其他业务和费用税，不能直接拿其他子市场的流水合并。
- [账单视图](https://helpcenter.noon.partners/en/category/finance-and-payments/understanding-the-new-statements-view)与[账户对账单](https://helpcenter.noon.partners/en/category/finance-and-payments/statement-of-account)用于区分结算、税、打款、预计打款和划转。银行净到账、采购和退货回收金额由商家提供。
- [广告跟踪](https://helpcenter.noon.partners/en/category/advertising-and-marketing/understanding-the-external-ads-tracker)和[经营分析](https://helpcenter.noon.partners/en/category/reports-and-analytics/noon-vantage-your-ultimate-brand-analytics-hub)用于核对来源及统计维度。本版给出标准化的活动日表和店铺日报，需先确认渠道、归因窗口、扣费来源和报表粒度。无内置统一费率、广告归因重算或实时流量采集。
- [类别查询](https://noon-docs.noonpartners.dev/docs/api-reference/impex/impex-service-get-export-category-list)、[申请导出](https://noon-docs.noonpartners.dev/docs/api-reference/impex/impex-service-create-export)、[查询进度](https://noon-docs.noonpartners.dev/docs/api-reference/impex/impex-service-get-export-status)为可选连接器的依据。每个项目能导出的类别、参数、返回域名及真实文件版式需要实际授权确认。未与甲方生产账单或官方沙箱联调。

## 2　项目分工与代码入口

| 入口 | 责任 |
| --- | --- |
| [共享计算](../src/finance.mjs) | templates、required、mapField、normalizeFinancial、entries、calculateFinance 是报表协议和计算的唯一实现。扩展与服务共享 |
| [文件处理](../src/finance-files.mjs)及[工作簿解析](../src/noon-files.mjs) | 文件大小、工作表、表头、映射、未选列剔除、CSV 导出。财务模式拒绝公式、错误单元格、1904 日期系统等不支持的结构 |
| [账本服务](../server/finance.mjs) | 作用域、重复及冲突、预检回执、批次、备注、重分类、任务及轮询 |
| [NOON 客户端](../server/noon-api.mjs) | 跟 V2.2 复用密钥读取、服务账号登录、固定 API 网关、受限请求和响应校验 |
| [前端](../src/ui/Finance.jsx) · [文案](../src/finance-i18n.mjs) · [布局](../src/finance.css) | 店铺及账本选择、期间、七个视图、批次复核、导出和中阿排版 |
| [服务测试](../tests/finance.test.mjs) · [扩展测试](../tests/finance-browser.mjs) · [整包检查](../scripts/check-package.mjs) | 手算断言、隔离、导出任务、异常用例、截图及 Windows 闭环 |

客户端通过已有加密 RPC 调用 action 字段为 finance 的请求，沿用本地会话。服务使用当前用户作为 owner，禁止 viewer 查看或变更。财务记录不发布到团队共享看板。每个用户、店铺 UUID、绑定版本和练习标志对应一条 SQLite records 记录，kind 为 finance。账本保存版本、批次、备注、分类、同步状态和任务。已有财务记录时不允许删除店铺或更换绑定。服务返回时拼接当前刊登和履约摘要，练习账本不取正式数据。

### 写入过程

每次请求都传 shop、scope（绑定版本）、demo（布尔）和 op。读取后带回 rev，更新动作要求 confirm 为 true。服务端在保存前复核店铺、权限和版本。多个窗口或进度轮询发生冲突时刷新重试。

| op | 关键参数与效果 |
| --- | --- |
| read / seed | 读取当前账本。仅空练习账本支持一次 seed |
| preview | kind、rows、sign、source。返回 count、duplicate、errors、issues、sample、receipt，不持久化。样本最多 8 条，错误列表最多 50 条 |
| commit | 原样重传参数和 receipt。服务器重算规范化数据并比对，任一错误或全量重复均不写入。成功后创建唯一批次 |
| void | batch、note。仅正式账本，原因最少 3 字符。保留原始条目和作废时间，汇总排除作废条目 |
| note / label | batch、line、note。label 需额外提供 category，仅处理原始 other 部分，最后一次覆盖生效。保留备注、理由及时间线 |
| catalog / request | 获取类别代码。request 传 code、from、to，按配置模板生成参数，再核对平台实时类别 |
| status / pause | status 传本地 job 标识。pause 传 paused。定时器每 60 秒最多为每个绑定查一个待完成任务。关闭轮询后仍可手工刷新 |

预检摘要采用 SHA-256，输入包括报表类型、符号模式、账本版本、文件名、规范化的新增行、重复数量与错误列表。它不是原始字节文件的哈希。批次保存规范化行、行号、来源文件名、摘要、导入时间和重复数量。CSV 用解析后的记录序号，带引号的多行字段不会展开为多个记录。XLSX 取表中行号。原始凭证另存。日志不写签名下载地址。

### 关联与去重

- 明细优先使用 transaction_nr。缺失时由账单、商品行、订单、运单、参考号、费用名与状态组成联合键。同一键同一规范化内容重复时跳过，内容不一致时报告冲突。相同费用重复发生需有不同凭据号。
- 账单号唯一，相同账单的明细日期必须一致。银行流水以账单号和银行参考号组合去重。连续期初按上张已导入账单的期末检查，需保证同一合同和顺序，不能据此判断从未导入的完整账期。
- 采购以 cost_ref 去重，同一 item_nr 只允许一笔有效 purchase。商品行和卖家 SKU 必须同时命中。退货凭证不能使累计回收成本超过原成本。expense 在实际日期计入，数量只乘单价。
- 广告按日期、活动编号、卖家 SKU 去重，同一活动同日不允许混合汇总行和 SKU 行或不同付款方式。费率以生效日、SKU 和履约模式为键，经营日报按自然日去重。
- 每批最多 5,000 行，适合本地分批复核。账本整体读写，数据规模大时优先拆分行表、索引和分页查询，保留 rev 和回执语义。不要把预检上限当作长期容量承诺。

## 3　金额、日期与利润口径

金额入账前由 decimal.js 处理，按四舍五入取整数分。常规金额最多 4 位小数，汇率最多 8 位，计算后对分值和合计进行安全整数检查。金额原币与账本币种分开。除成本换算外，SA 仅接受 SAR、AE 仅接受 AED。日期用来源报表自然日，筛选包含起止日。快捷日期按 SA 或 AE 当地日计算。跨境来源应先转换到同一报表时区。

| 项目 | 本版计算 |
| --- | --- |
| 明细差额 | total_payment − net_proceeds − 各有符号费用及补贴之和 |
| 账单差额 | 同一账单明细的 total_payment 合计 − statement_amount |
| 余额差额 | opening_balance + statement_amount + statement_vat + adjustments + balance_transfer − payout − closing_balance |
| 回款差额 | 该账单所有银行净入账 + 手续费 − 实际打款。跨期匹配使用全部历史 |
| 净销售额 | 正销售合计 + 有符号退款。订单数按正销售的非空订单号去重，件数按正销售行 |
| 成本 | （单价 × 数量 + 物流 + 其他成本）× 凭据汇率。采购按销售账单日，成本回收按冲回日，银行手续费按到账日 |
| 当前收支差额 | 结算明细净额 + 明细外税款及损益调整 − 净成本 − 外付广告 − 银行手续费 |
| 已核算利润 | 有有效明细且本期无阻断差异时取收支差额。利润率用销售净额作分母，非正分母留空 |
| 预计佣金与履约费 | 按下单日，缺失时按账单日，找 SKU 与履约模式最近生效的版本。正销售 × 佣金率 + 固定履约费。预计费用税单列 |
| 实际费用偏差 | 账单佣金和履约扣款转为正值，减预计金额。只供对照，不重复入账 |
| 广告核对 | statement 日报支出 + 账单广告的有符号金额。非零提示核对。计入利润的广告成本为账单广告净扣款 + external 支出 |
| ROAS / ACOS / TACOS | 归因销售额 ÷ 全部日报花费，全部日报花费 ÷ 归因销售额，全部日报花费 ÷ 正向账单销售额 |
| CTR / CPC / CVR | 点击 ÷ 曝光，花费 ÷ 点击，归因订单 ÷ 点击。店铺转化率另用店铺订单 ÷ 访问量 |

使用汇总后的分子和分母，指标缺失或分母非正显示空值。账单与明细重复出现费用税时提示复核，暂不二次计入汇总税。费率偏差不会篡改结算金额。金额差异、未分类、缺少成本、无对应销售的退款、超额成本回收、账单链断开、回款不符等保留异常。只录备注不消除异常。看板和分月表的收支差额用于查账。SKU 表展示各项贡献及未分摊金额，缺采购时隐藏该行利润。刊登预估留存导入时草稿版本及单件预估金额，后续改价不回写历史。

利润为导入资料覆盖范围内的经营结果。系统无法核实账外开支是否齐全，也不判断税额可抵扣性、汇兑损益或应纳税额。

## 4　可选 Reports API

### 第一步　限定项目及查询权限

按[服务账号认证](https://noon-docs.noonpartners.dev/docs/authentication/authenticating-requests)由商家创建最小权限服务账号。在「财务与经营 → 店铺账本 → 报表同步」展开「查看服务端绑定标识」。按真实值在 config.local.json 的 noonAccounts 数组内设置唯一对应项。已接入 V2.2 的店铺请合并到原条目，保留原有配置和授权范围。下面给出虚构的 FBP 示例。system 为既有履约连接器模式，由商家实际仓库确定。FBN 账本可走文件导入，不用为导入文件伪造 FBP 配置。

```json
{
  "noonAccounts": [{
    "owner": "b1000000-0000-4000-8000-000000000001",
    "shop": "b2000000-0000-4000-8000-000000000002",
    "project": "PRJ-1",
    "partner": "80123",
    "store": "SAMPLE",
    "country": "SA",
    "warehouse": "TEST-W",
    "model": "noon",
    "system": "FBPI",
    "keyFileEnv": "MARSA_NOON_KEY_FILE",
    "writes": [],
    "financeCatalog": true,
    "financeReports": []
  }]
}
```

在启动服务的用户环境里，把 MARSA_NOON_KEY_FILE 指向授权 RSA 密钥 JSON 的绝对路径。该文件放在仓库、dist 和分发目录之外。服务会核对 key_id、project_code、private_key。重启后点「查询可用报表」。设置 financeCatalog 为 true 可先单独列出可用类别。financeReports 为空时禁止创建任务。只拿到 Seller Lab 的浏览器登录态时走手工导入，无需提取 cookie 或分享密码。

### 第二步　确认参数后允许特定报表

以下为配置片段，代码、参数名和域名均为演示占位值，不能直接用于真实平台。向项目管理员核对类别、日期格式、站点和商家筛选参数、下载域名和授权范围。对每项授权建立一条固定模板，缺少授权时保持为空。

```json
{
  "financeReports": [{
    "kind": "detail",
    "code": "EXAMPLE_ONLY",
    "params": { "date_from": "$from", "date_to": "$to", "partner": "80123" },
    "hosts": ["reports.example.invalid"]
  }]
}
```

kind 可选 detail、statement、ads、traffic。最多 30 项，类别代码需唯一。params 支持标量和整值占位符 $from、$to，替换为 YYYY-MM-DD。没有占位符的参数保持原值。需要嵌套结构、其他日期协议或非标准模板时，先用文件模式，再单独增加带用例的参数适配。hosts 填经核验的精确小写主机名，不含协议、路径和通配符。履约 writes 与报表允许清单独立，申请报表不要求开库存或发货权限。

### 第三步　验证任务与入账

1. 服务向固定源 https://noon-api-gateway.noon.partners 发起请求。GET /impex/v1/export/category/list 列出类别，服务在申请前再次核验。POST /impex/v1/export/create 传 export_category_code 和 params，只记录返回的 export_code 及相关元数据。相同代码及时间范围的未完成任务禁止重复发起。
2. POST /impex/v1/export/status 按 export_code 回查。返回的项目、类别、导出编号必须一致。下载 URL 只接受 HTTPS、无用户信息、无非默认端口、精确匹配允许域名。手工刷新成功时向当前页面返回临时链接，后台轮询只保存任务状态。过期时重新核对任务，勿把链接转发到群聊、工单或日志。
3. 遇到网络错误或权限变化，先核对平台任务，避免结果不明时重复申请。暂停后台同步不影响手工刷新。集成沙箱禁用真实报表访问。下载的文件需确认内容和归属，再经预检和显式提交入账。
4. 首次用同一份已结算小账单人工双算，逐行核对负数、补贴、费用税、回款分拆和成本凭据。用第二个账期检查期初及退款。经营流量与广告报告明确时区、币种、窗口和归因口径后再比对趋势。记录实际适用模板版本和不支持字段，先处理任何非零差额。验收文档按店铺留在受控环境。

## 5　开发、回归与合作

本地建议使用 Node.js 24 和独立测试浏览器。先 npm ci，再运行以下命令。完整环境要求见[开发交接](开发交接.md)。

```powershell
npm.cmd run build
node --no-warnings --test tests/finance.test.mjs
node --no-warnings tests/finance-browser.mjs
npm.cmd test
npm.cmd run test:cloud
npm.cmd run e2e
npm.cmd run pack
node --no-warnings scripts/check-package.mjs
```

建议一人维护报表、授权和公式，一人维护字段映射、图表与双语体验。每个问题单写明来源报表版式、金额符号、最小合成输入、手算结果和实际输出。分别建分支并开草稿 PR，另一人复算后合并。财务映射变更同步更新七表样例和独立手算断言，避免 UI 与服务共享错误口径。正式标签由维护者在审核通过后发布。不要往公开仓库上传商家原文件或私有配置。

适合下一轮优先联调的项目有商家实际类别及模板、FBN 多档费率、按合同分账、银行合并打款分摊、跨渠道归因冲突和大账本分页。

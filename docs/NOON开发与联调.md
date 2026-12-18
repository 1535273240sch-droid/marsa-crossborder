# MARSA 2.1.0 · NOON 开发交接

[运营手册](NOON使用手册.md) · [回归记录](NOON验收记录.md) · [通用服务配置](接口与配置.md) · [双人协作](../CONTRIBUTING.md)

## 需求边界与代码

依据[原计划](../reference/开发计划.md)、对标功能分析、授权后台只读核查和官方帮助整理。仓库不包含商家原始表格、登录资料、真实店铺标识、客户记录或后台截图。此版优先完成刊登准备和结果核对，真实平台写入由运营在 Seller Lab 中完成。

| 文件 | 责任 |
| --- | --- |
| [工作台](../src/ui/Noon.jsx) · [样式](../src/noon.css) · [词条](../src/noon-i18n.mjs) | 店铺绑定、三种建品状态、报价、文件、回执、诊断与 RTL |
| [规则](../src/noon.mjs) | 浏览器及服务端共用的字段、别名、校验、诊断和成本公式。修改须同步更新测试 |
| [文件适配](../src/noon-files.mjs) | 本地 CSV、TSV 和 XLSX。浏览器内识别工作表和生成副本，服务端收到所需表头、选择集和确认，原文件不送到网关 |
| [卖家页面](../src/noon-page.mjs) · [弹窗](../src/ui/Popup.jsx) | activeTab 点击后识别主页面。仅持有当前标签权限，按列名识别中英混排，不使用 Cookie 或后台私有网络请求 |
| [服务](../server/noon.mjs) · [入口](../server/service.mjs) | 会话、店铺作用域、表格二次校验、回执、并发控制。复用 SQLite records 表和加密请求 |
| [采集与物流](../server/connectors.mjs) · [团队](../server/team.mjs) | 九图、报价快照、团队快照字段与承运商去重。旧同步任务保留原重试键 |
| [专项服务测试](../tests/noon.test.mjs) · [扩展测试](../tests/noon-browser.mjs) | 合成商品、双站、内存数据库、临时浏览器、Excel 和本地网关 |

## 对象与约束

- 本地店铺代码、平台项目、店铺、合作伙伴、国家、业务模式、履约方式、仓库分别记录。商品来源编号不等于卖家 SKU，卖家 SKU 不等于 noon SKU。订单、发货和交接标识不混用。
- 旧 Noon 店铺初始未绑定。每份店铺档案只对应一个履约配置。SA 使用 SAR，AE 使用 AED。已有档案锁定后不能重新指向其他项目。
- 使用 action=noon，通用参数为 shop 和 scope。read 返回当前店铺 items、offers、batches、gateway，bind 接收 profile 及旧 rev。其余写请求带绑定版本 scope。服务端自行解析账号。viewer 禁止写和生成业务文件。
- checklist 操作以当前 shop、scope 和清单 rev 保存 entity、catalog、fulfillment 三个枚举状态。重新绑定会清空进度。权限为人工核对结果，不能当作授权凭证。
- noonItem 以本地店铺和大小写规范化的 Partner SKU 去重，保存草稿要求正确版本。跨站复用同一目录身份时必须关联同一货源。改稿后须重新复核。未出表草稿可删除，已出表保留历史。
- noonOffer 记录最新观测和时间。未知数量留空，较早时间或错站点拒绝整批导入。seller active、live、QC 和净库存独立。没有平台反馈时不推断成功或缺货。
- noonBatch 保存模板表头、摘要和行版本。出表时服务端按已存草稿重新构造单元格，浏览器比对预览一致才触发下载。pending 代表已生成待核对。ok 代表文件处理成功。failed 可重试，void 必须整批从未上传。没有回执的行不自动重做。重试绑定最近一次失败行。价格和库存成功后须新修订才可再出表。
- 一次最多出 1000 行，文件上限 8 MiB，回读上限 10000 行，原通用商品导入另限 200 行。大目录按站点和类目拆分。禁止混合练习和真实行。

## 模板适配策略

[官方建品](https://helpcenter.noon.partners/en/category/product-listing/seller-sku-bulk-creation)涉及类目与语言差异。手工页可放 1–9 张图，文件按实际图列数校验。当前实现适配单品或独立 SKU 行，不推断复杂父子尺码关系。模板栏目以本次下载的文件为准，类目和品牌许可需人工复核。

| 类型 | 最低识别列 | 其他行为 |
| --- | --- | --- |
| NIS | partner_sku, brand, product_title_en, image_url_1 | 稿内要求大类、类型、子类型。额外属性按模板键填写。表头有 product_title_ar 时要求阿语标题 |
| 调价 | country_code, id_partner, partner_sku, price | 兼容 sale_start 和 sale_start_date 两类命名。活动价需配对的起止日期。is_active 留空避免误操作 |
| FBP | country_code, id_partner, partner_sku, noon_warehouse_code, stock_gross | 兼容 stock_gross_value。禁止误用 FBN 仓库、净库存替代或空值清零 |
| 回执 | partner_sku, status | 推荐保留 batch_id、country_code、id_partner、reason。缺少身份列时只在用户明确确认的批次补齐，冲突拒绝 |
| 报价 | country_code, id_partner, partner_sku, is_active, live_status | 可带 sku、价格、币种、条码、品牌、业务模式、净库存、QC、异常原因、时间。按模板整理，保留编号前导零 |

[价格帮助](https://helpcenter.noon.partners/en/category/product-listing/partner-sku-price-update-import)和[库存说明](https://helpcenter.noon.partners/en/category/price-and-inventory/how-do-i-manage-my-stock-and-prices)与部分后台版本的列名存在差异。文件适配层从前 40 行查找唯一匹配的表头。支持 UTF-8 CSV、TSV 和普通 XLSX。拒绝非空模板、重复别名、不支持的受保护数据页、表格对象、数据区合并、公式或宏。保留其他工作表、说明和原列序。数据以文本写入，保留前导零。颜色规则、下拉词表、真实图链访问及平台接收均须独立验证。模板升级时先构造脱敏夹具，再加别名和回归用例。

## 可选只读网关

默认关闭。应用服务端向自有适配器 POST JSON，配置项为 config.local.json 的 noon.url 和 noon.tokenEnv。仅本地回环允许 HTTP，其他地址使用 HTTPS。配置模板已给出环境变量名。不得把官方私钥、浏览器会话或商家密码放在扩展或仓库中。此配置接收 MARSA 协议，不能直接填平台端点。

请求头沿用 X-Marsa-User 和可选 Bearer。适配器必须校验令牌、本地用户、项目和店铺的授权关系。单次最多 500 个卖家 SKU，正式网关剔除样例。示例为合成数据。

```json
{
  "operation": "offers",
  "profile": {"project":"DEMO","store":"SA-TEST","country":"SA","partner":"00123","model":"noon","fulfillment":"FBP","warehouse":"TEST-W","rev":1},
  "partner_skus": ["0007"]
}
```

返回的业务值使用字符串。多国报价在适配器端按国家、业务模式过滤，只返回已请求 SKU。将原因列表合并为可读的 offer_issues。observed_at 为 ISO 8601 时间，可省略，此时用读取时间。

```json
{"ok":true,"rows":[{"country_code":"SA","id_partner":"00123","partner_sku":"0007","business_model":"noon","sku":"DEMO-SKU","currency":"SAR","price":"59","is_active":"true","live_status":"false","active_net_stock":"0","offer_issues":"Out of stock"}]}
```

正式适配器参考 [GetProductOffers](https://noon-docs.noonpartners.dev/docs/api-reference/offer/offer-service-get-product-offers)、[GetStock](https://noon-docs.noonpartners.dev/docs/api-reference/stock/stock-service-get-stock)、[BatchGetPricing](https://noon-docs.noonpartners.dev/docs/api-reference/pricing/pricing-service-batch-get-pricing) 和 [ListWarehouses](https://noon-docs.noonpartners.dev/docs/api-reference/warehouse_platform/warehouse-platform-service-list-warehouses)。生产授权和接口联调未包含在本次测试中。运行 scripts/sandbox.mjs 可在本机模拟报价接口。先绑定测试店铺、保存两条草稿，在「在售诊断」点击查询。沙箱会交替返回在售和缺货数据。

## 双人开发与升级

一人维护工作台、模板和中阿界面，另一人维护服务、网关与回归。提交前执行 npm run build、npm test、npm run test:cloud、npm run e2e、npm run pack 及 node --no-warnings scripts/check-package.mjs。构建环境及 Node 24 安装见[开发交接](开发交接.md)。CI 的 Chrome 测试不依赖网站账号。

从 2.0.0 升级前备份。新服务首次启动会把中转单去重索引升级为承运商加单号，已提交的旧记录沿用原重试键。回退时使用原版本与升级前快照，勿让两个版本共用同一个数据目录。下阶段按实际履约模式确认 DirectShip 或 FBPI，授权后先用官方测试环境覆盖接单、拆包、交接和退回，再决定正式写入范围。

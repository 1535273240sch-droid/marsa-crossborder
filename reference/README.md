# 开发依据与对标差异

[回到泊岸首页](../README.md) · [需求原文](开发计划.md) · [本地验收记录](../docs/验收记录.md) · [后续开发](../docs/开发交接.md)

## 两份原始材料

| 材料 | 保存位置 | 使用方式 |
| --- | --- | --- |
| 《跨境电商插件开发计划》 | [原始 Word](跨境电商插件开发计划.docx) · [Markdown 转录](开发计划.md) | 第 3 节定义 F1–F7 的功能与验收要点，第 5、6 节定义通用要求和交付物，第 7 节列出待确认事项。转录用于在线查阅，原版排版以 Word 为准 |
| 晋溢电商采集插件 v2.9.63 | [Reference-Jinyi-2.9.63.zip](https://github.com/1535273240sch-droid/marsa-crossborder/releases/download/v1.0.0/Reference-Jinyi-2.9.63.zip) | 项目方确认可共享的第三方原包，单独存放在公开仓库的 v1.0.0 发布附件中。下载文件名已改成英文，压缩包内容保留原样。仅供团队对标，安装泊岸时无需下载或执行 |

**本期选择**　先在单台 Windows x64 上运行本地服务和浏览器扩展。项目方尚未提供中转仓、1688 授权或真实爆款数据源，先以可配置网关协议、测试仓、模拟接口、CSV 和合成样例验收。正式接入需以业务方的接口文档、样例与授权范围为准。

## V2 的对标进展

在原版采集流程上增加 SKU、阶梯报价、多图、批量白底与场景处理。10 个页面模板分别验证两种数字写法。新建多店铺档案和草稿后，可导出或走用户自有的 ERP 网关。已验证模拟回执，未使用晋溢的内部接口，未对实网各站点作覆盖率承诺。[V2 证据](../docs/验收记录.md)

## 如何对标

对原包的 Manifest V3 清单、站点匹配范围、脚本名称与可见功能文案做静态检查。清单和脚本涉及 1688、淘宝/天猫、京东、拼多多、Alibaba、AliExpress、Amazon、eBay、Mercado Libre、Ozon、Wildberries、Yandex 和 ERP 等。**脚本存在只能说明原包有相应适配线索**，未登录其后台、调用其服务或做两款产品的实网性能对测。

| 对标线索（原包内相对路径） | 泊岸 v1.0.0 的对应体验 | 仍有的差距和建议 |
| --- | --- | --- |
| `js/popup.js` 中的采集日志、单位换算、利润计算 | [扩展弹窗](../src/ui/Popup.jsx)提供快捷工具，完整核算支持计费重、关税和利润，方案可保存重开 | 下一步用已结算账单核实各物流渠道规则 |
| `js/content1688.js`、`js/contenttaobao.js` 的商品、规格、图片和采集入口 | [读取当前页](../src/capture.mjs)，用户确认后保存到本地商品库，支持多条、去重、补录和 CSV | 通用结构化读取无法覆盖所有动态 SKU 选择器、阶梯价与变体图，需用授权页面逐站回归 |
| `js/contentozon.js`、`js/mercadolibre.js` 的筛选、导出、店铺与批量任务入口 | [选品和商品库](../src/ui/Catalog.jsx)支持筛选、收藏、导出，授权网关可轮询增量数据 | 尚无卖家后台分析、整店采集、跨站任务队列或自动发布 |
| `js/contentamazon.js` 的商品和品牌信息 | [白牌规则](../src/domain.mjs)区分明确无品牌、品牌缺失与支持贴牌，允许人工改判 | 当前用于 1688 供货复核，不能据此推断商标或转售许可 |
| `js/contenterp.js` 和店铺发布入口 | 通过[自定义网关协议](../docs/接口与配置.md)同步运单、获取货源和报价 | 未对接晋溢 ERP 或任意指定店铺后台，需另行取得授权并确认业务范围 |

泊岸另按开发计划交付了沙特阿拉伯语界面、本地账号隔离、离线商品图和备份恢复。代码、图标、模型与素材的来源见[来源与许可](../docs/来源与许可.md)。第三方插件独立存放，泊岸构建和运行均不依赖它。

## 从原文定位到实现与证据

| 编号 | 复核重点 | 关键实现 | 建议先看的证据 |
| --- | --- | --- | --- |
| F1 | 错一条不阻塞整批、重复同步不重复入仓 | [运单界面](../src/ui/Shipping.jsx) · [业务服务](../server/service.mjs) · [网关](../server/connectors.mjs) | [模拟超时与限流](../tests/business.test.mjs) · [混合结果](../docs/验收附件/shipping-mixed.png) |
| F2 | 实重和体积重取值、汇率修改、空值边界 | [计算器](../src/ui/Calculator.jsx) · [计算规则](../src/domain.mjs) | [手算基准](../tests/domain.test.mjs) · [试算结果](../docs/验收附件/calculator.png) |
| F3 | 双账号交叉验证、未登录拒绝访问 | [请求处理](../server/http.mjs) · [数据层](../server/store.mjs) | [独立隔离用例](../tests/isolation.test.mjs) |
| F4 | 主体、文字、规格对应和失败反馈 | [渲染](../server/render.mjs) · [修边](../src/ui/Retouch.jsx) | [图像测试](../tests/images.test.mjs) · [人工修整](../docs/验收附件/retouch.png) |
| F5 | 来源、时间、分类订阅、去重及下架 | [选品](../src/ui/Catalog.jsx) · [后台提醒](../src/worker.mjs) | [浏览器实测](../tests/browser.mjs) · [样例](../docs/验收附件/catalog.png) |
| F6 | 白牌判定、人工核对、异常回退 | [筛选规则](../src/domain.mjs) · [服务](../server/service.mjs) | [白牌页](../docs/验收附件/supply-zh.png) · [网关测试](../tests/business.test.mjs) |
| F7 | 方向、金额、文字宽度与切换后的数据 | [语言包](../src/i18n.mjs) · [界面](../src/app.jsx) | [布局测量](../docs/验收附件/layout.json) · [阿语物流](../docs/验收附件/shipping-ar.png) |

## 原件校验

- Word 文件共 44,139 字节，SHA-256 为 `89ae821b639596dc6acb6a57aff9e2c2fe34fe3f41c60452df0f74c306a19d77`。
- 晋溢 ZIP 共 4,315,373 字节，SHA-256 为 `65aaee0374f685ed64e465c78d5e30caed25293ddf1131e87fb144047653efbc`。

[v1.0.0 五个发布压缩包的 SHA-256 清单](SHA256SUMS.txt)可用于下载后核对。原包随项目方授权提供给接手人员，后续对外分发前应单独核实授权范围。

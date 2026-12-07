# 灵犀导购

基于商品目录的对话式导购：问“想给喜欢原神的朋友送生日礼物，预算 30 以内”，它从**当前接入店铺的在售目录**里检索、比对，按店宠口吻给出建议，并支持多轮条件收窄。

两种运行形态共用同一个引擎：

| | 离线（offline） | 在线（online） |
| --- | --- | --- |
| 运行位置 | 浏览器内 `web/helpers/` | 云函数 `functions/` + SSE |
| 依赖 | 无后端、无密钥 | 平台注入的租户密钥与数据库客户端 |
| 回答方式 | 规则化意图判定 + 目录检索 | 同上，叠加模型生成，逐字流式返回 |
| 适用 | clone 即跑、作品演示 | 部署环境 |

## 引擎分层

`functions/` 与 `web/helpers/engine/` 是同一套逻辑的两份实现，四层职责一致：

- **intent** — 判定这一轮是选品、追问、改条件还是闲聊
- **retrieval** — 在商品目录上做过滤与排序（品类、IP、价格区间、现货/预售、库存）
- **refine** — 多轮条件的增量合并、冲突消解、下一步建议
- **persona** — 店宠口吻、兜底话术、副手插话

`handler.mjs` 把四层串成同源 SSE handler，传输与持久化都是注入的（retriever / answer generator / store），换掉具体实现不影响主流程。

## 传输与容错

- 服务端 `sse.mjs` 负责分帧，客户端 `conversation-stream.mjs` 增量解析，支持中途停止与断流重连。
- 错误码统一成中文可读文案：`400` 格式有误、`413` 消息过长、`429` 问得太快、`503` 未接入或暂不可用。**它们都是对外投影，不携带上游原始异常、凭据或云环境标识。**
- 未配置生成器时不会假装在思考，直接说明“AI 导购尚未接入实时服务”并走兜底回复。

## 目录数据与店铺解耦

引擎不认识“某一家店”，只认识一份商品目录，所以换一份目录就换了一家店。仓库内：

- `catalog-sample.json` — 24 条**虚构**商品，字段与真实目录完全一致（商品ID / 商品名称 / IP / 品类 / 售卖类型 / SKU名称 / 单价 / 库存 / 在售）。
- `catalog.json` — 真实在售目录，属经营数据，**不随仓库发布**（见 `.gitignore`）。

代码在 `catalog.json` 缺失时自动回落到示例目录，并把数据来源标注为“样例数据（真实目录未随仓库发布）”，不会把样例当成真实在售。想看真实目录的效果，把导出的目录文件放回 `web/data/catalog.json` 与 `functions/catalog.json` 即可。

## 快速开始

```sh
node dev-static.mjs
# 打开 http://127.0.0.1:4325
```

不需要安装依赖，不需要任何密钥——浏览器内跑的就是完整引擎。

## 在线模式

走 Qoder Sites 平台函数：`functions/index.ts` 是 Deno 入口，平台注入 `./_qoder/backend.mjs` 与租户密钥（`QODER_PAT` / `QODER_DATABASE`），仓库里刻意不含 `_qoder/`。部署时 Function 包也不应包含它。

## 已知限制

- 检索是目录字段匹配，**不做向量语义召回**；同义改写的覆盖取决于规则表，不是理解力。
- 单价与库存取自目录快照，不保证和真实库存实时一致；库存变动以店主后台为准。
- 品类规则与口吻是针对二次元周边 / 盲盒调的，换品类需要重写 `retrieval` 与 `persona` 的规则。
- 离线模式的会话存在 `localStorage`，换设备不同步。
- 在线模式的生成质量取决于所接生成器，仓库不提供任何模型凭据。

## 目录结构

```
web/            前端与离线引擎
  app.js          界面装配
  helpers/
    engine/       四层引擎（intent / retrieval / refine / persona）
    offline.mjs   离线模式装配
    sse.mjs       客户端流式解析
  data/           示例目录
functions/      云函数与在线引擎
  handler.mjs     同源 SSE handler
  app.mjs         部署装配
  store-*.mjs     持久化（记忆 / 数据库）
  coordinator-db.mjs  同日去重与调度
schema.sql      存储结构
```

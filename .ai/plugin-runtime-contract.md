# Ibase 业务插件运行期统一规范（Spec v3.1）

> 更新：2026-12-14。适用于所有基于 **Ibase Spec v3.1**（向下兼容 Spec v2.2–v2.5）开发的业务插件与套件。  
> **权威状态**：本文档是所有 L1 业务插件在 **事件/轻信号总线、动作出入参契约、10 类统一错误码、四态写台账、结构化日志与调用链追踪、模块化组织、统一待办/AI 入口、16 个通用 Meta-MCP 单通道收敛与外部 MCP 联邦接入、模型供应商契约、通用数据集原语指引及 `PluginServiceHost` 护栏** 上的统一实施规范。  
> **SDK 与契约参考**：`@ibase/plugin-sdk`（`runtime` / `testing` / `schema/plugin.schema.json` / `types/ibase-plugin.d.ts` / `contracts/manifest-conformance-fixtures.json`）。

---

## 1. 事件与轻信号总线分层规范

Ibase 运行期存在三层职责清晰、禁止混用的事件通道：

| 层级 | 通道 / 原语 | 方向与归属 | 核心约束 |
| --- | --- | --- | --- |
| **L1 宿主系统事件** | `api.onHostEvent(fn)`（`service.lifecycle === 'daemon'`） | 宿主 → 常驻服务进程 | 仅推送系统运行事件（会话完成、待审批/待问答、调度完成等）；须在 `plugin.json` 声明 `service.remote.events` 或按需监听，严禁阻塞回调 |
| **L2 跨插件业务轻信号** | `ctx.runtime.signals.emit(...)` → 订阅方 `trigger.mode: 'signal'` | 插件 A → 宿主路由 → 插件 B | **必须显式声明** `automation.signals.emits` / `consumes`；单包 ≤ `4 KiB`；最大跳数 `hop <= 2`；须经用户授权订阅；**只传标识、状态与摘要，禁止塞大列表/原文/凭据** |
| **L3 插件内局部联动** | `ctx.invalidateWidgets(ids?)` / `ctx.notify(...)` / `ctx.reportProgress(...)` / `window.ibasePlugin.ui` | 服务进程 ↔ 本插件隔离 UI / 宿主工作台 | 仅限插件自身 UI 刷新与进度/通知回报；严禁通过 `localStorage` 或未授权 IPC 跨插件通信 |

### 1.1 轻信号主题与跨插件能力命名规则（强制）

- **轻信号主题（Signal Topic）**：`<domain>.<entity>.<event>`，全小写点分，正则 `/^[a-z0-9][a-z0-9._:-]{1,95}$/`，表达**已发生的事实**（如 `inventory.stock.low`、`records.item.created`、`ops.alert.raised`）。
- **跨插件能力（Capability Name）**：`<domain>.<resource>.<verb>`，全小写点分，动词清晰区分只读（`read`/`list`/`query`）与写入（`write`/`adjust`/`sync`）。
- **契约演进原则**：遵循「只增不破（Additive-Only）」与「消费方宽容忽略未知字段」。
- **跨插件写能力红线**：跨插件调用 `access: 'write'` 能力时，宿主**强制校验**是否命中有效的 `PreauthorizedWriteGrant`（TTL/配额/参数红线）；未命中时自动回退至人工审批卡，严禁绕过。

---

## 2. 动作请求入参与响应信封规范

### 2.1 `service.actions[]` 声明与运行期入参强制校验

每个对外暴露的业务动作在 `plugin.json` 中必须完整声明 `name`、`title`、`sideEffect`、`exposure`、`description`、`timeoutMs` 与 `inputSchema`，并支持 Spec v2.3+ 检索元数据（仅声明 `contributes.mcpServers[]` 且未配置 `credentialsAction` 的**零动作纯 MCP 插件**可省略 `service` 与 `service.actions`）：

- **数量上限与检索元数据（Spec v2.3+）**：单插件 `service.actions[]` 上限为 **500**；每个动作可声明 `domain`（≤ 48 字符，模块/业务域分组）与 `tags[]`（≤ 16 项，每项 ≤ 40 字符，检索关键词与同义词），配合插件级 `summary`（≤ 200 字符）与 `domains[]`（≤ 32 项，每项 ≤ 48 字符）供通用 MCP 精准召回。
- **跨仓清单校验一致性基准**：宿主与 SDK CLI 统一以 `@ibase/plugin-sdk/contracts/manifest-conformance-fixtures.json` 作为跨仓库清单校验的唯一真值来源（Single Source of Truth）。
- **`exposure` 最小暴露原则**：
  - `'agent'`（默认）：允许 UI、Agent、自动化作业与远程通道调用；**必须提供 `inputSchema`**。
  - `'ui-only'`：仅限本插件隔离 UI 页调用；宿主在 `invokeAction` 入口硬拦截非 UI 来源。
- **宿主运行期入参校验**：凡声明了 `inputSchema` 的动作，宿主在拉起子进程与弹出写审批之前执行 JSON Schema 子集校验，不合规直接抛出 `IBASE_PLUGIN_INVALID_PARAMS`。
- **列表动作分页统一约定**：优先使用 `page`（从 1 开始）、`pageSize`（上限 ≤ 100）或 `cursor`；推荐复用 `@ibase/plugin-sdk/runtime` 的 `normalizePagination(params)`。

### 2.2 标准返回信封 `PluginControlResult<T>`（强制）

所有 `exposure !== 'ui-only'` 及所有工作台 Widget / 自动化 / 跨插件动作，**必须返回标准控制面信封**（推荐直接使用 `@ibase/plugin-sdk/runtime` 的 `okEnvelope` / `errEnvelope`）：

```ts
export interface PluginControlResult<T = unknown> {
  ok: boolean;
  data?: T;
  meta?: {
    fetchedAt: string;        // 必填 ISO-8601 时间戳
    ttlSeconds?: number;      // 建议缓存/鲜度窗口秒数（0 表示实时写结果）
    caliber?: string;         // 业务口径标识
    partial?: boolean;        // 多账号/多接口聚合是否部分缺失
    partialHint?: string;     // 缺失说明
    traceId?: string;         // 宿主自动回填或由 ctx.traceId 透传
    requestId?: string;       // 宿主自动回填或由 ctx.requestId 透传
  };
  error?: {
    code: PluginControlErrorCode;          // 10 类标准主错误码之一
    message: string;                       // 面向用户/Agent 的清晰脱敏中文说明（≤ 280 字）
    retryable: boolean;                    // 硬熔断错误码恒为 false
    subCode?: string;                      // 可选业务/上游细分子码
    details?: Record<string, unknown>;     // 可选结构化排障上下文（严禁含凭据或个人隐私正文）
  };
}
```

- **严禁伪造成功**：上游失败、登录失效、风控滑块、超时或配置缺失时，必须返回 `{ ok: false, error: { ... } }`，**严禁返回 `ok: true` 搭配空数组 `[]` 或 `0`**。

---

## 3. 10 类统一异常编码与硬熔断规范

主错误码 `error.code` 严格收敛为以下 **10 类**，禁止自造顶层主码；细分原因统一放入 `error.subCode`：

| 主错误码 (`code`) | 语义 | 默认 `retryable` | 宿主 / Agent 强制联动行为 |
| --- | --- | :---: | --- |
| `AUTH_EXPIRED` | 登录态/Cookie/Token 失效 | **`false`（硬熔断）** | 标记对应业务连接 `expired`、暂停关联自动化作业，禁止自动重试 |
| `CAPTCHA_REQUIRED` | 触发风控滑块/验证码/人机校验 | **`false`（硬熔断）** | 立即硬熔断并通知人工处理，禁止自动重试或绕过 |
| `RATE_LIMITED` | 上游限流（HTTP 429 / QPS 超限） | `true` | 进入退避冷却，禁止短时间高频重试 |
| `PERMISSION_DENIED` | 账号无权限、工作区 `strict` 拦截或未获跨插件授权 | `false` | 不重试；引导用户检查授权/范围策略 |
| `INVALID_PARAMS` | 入参校验失败或业务参数不合法 | `false` | 不重试；修正参数后再调 |
| `NOT_FOUND` | 目标业务对象/记录/连接不存在（HTTP 404） | `false` | 不重试；明确告知对象缺失 |
| `CONFLICT` | 状态冲突、幂等重复提交、并发写冲突（HTTP 409） | `false` | 不重试；先读取最新状态或核对写台账 |
| `NOT_CONFIGURED` | 插件必填配置、连接或凭证尚未完成初始化 | `false` | 不重试；引导跳转插件设置页完成配置 |
| `TIMEOUT` | 上游接口超时或服务动作执行超时 | `true` | 读动作可退避重试；**写动作必须标记台账为 `uncertain` 并先回查对账，禁止盲目重发** |
| `UPSTREAM_ERROR` | 上游 5xx、网络抖动或未归类外部接口异常 | `true` | 保留 `subCode` 与脱敏 `message`，按退避策略处理 |

---

## 4. 不可逆外部写操作四态台账规范（`LEDGER_STATUS`）

凡触发外部系统真实资金、状态变更或不可逆提交的 `sideEffect: 'write'` 动作，须在自身 `plugin.sqlite` 中维护幂等写台账（常量导出自 `@ibase/plugin-sdk/runtime` 的 `LEDGER_STATUS`）：

| 状态值 | 含义 | 允许的后续操作 |
| --- | --- | --- |
| `not_sent` | 已在本地落账并锁定幂等键，尚未向外部上游发出请求 | 可安全发起外部请求 |
| `uncertain` | 外部请求已发出但遭遇超时/断网/进程中断，上游结果未知 | **严禁自动重发**；必须先调用只读回查接口确认上游实际状态，或升级人工/Agent 对账 |
| `succeeded` | 上游明确返回成功或经回查证实已生效 | 幂等命中直接返回已成功结果，防止重复写入 |
| `rejected` | 参数校验未过、审批被拒或上游明确业务拒绝（无副作用） | 允许在修正参数/条件后以新幂等键重新提交 |

---

## 5. 结构化日志与端到端追踪规范（`ctx.log` / `traceId`）

- 必须使用宿主自动注入的 `ctx.log.{debug,info,warn,error}(message, fields)`，替代裸 `console.log`。
- 严禁主动将 Cookie、Authorization、API Key、密码或个人隐私正文写入日志；客户端会按插件物理隔离落盘（`<安装目录>/log/plugins/<pluginId>/service-YYYY-MM-DD.jsonl`），按天滚动、自动脱敏并保留 7 天。
- 每次动作调用自动注入并透传 `ctx.traceId`、`ctx.parentTraceId`（存在上游调用链时）与 `ctx.requestId`，贯通通用 MCP 遥测库（见第 8.4 节）、轻信号、跨插件能力调用、JSONL 日志与返回信封 `meta`。

---

## 6. 业务插件源码模块化组织规范

`dist/service.mjs`（或 `dist/service/index.mjs`）仅是交付运行入口，严禁把全部业务逻辑、SQL 与协议适配堆在单一巨石文件中：

- **模式 A（零构建多文件 ESM）**：直接按 `dist/service/{index.mjs,shared/,repositories/,adapters/,modules/}` 拆分，`plugin.json` 设置 `service.entry = "dist/service/index.mjs"`。
- **模式 B（源码分层 + 标准构建器）**：在 `src/` 按层维护并用 `esbuild` / `tsup` / `vite` 编译到 `dist/`，严禁手改 `dist/`。
- 单个模块文件建议控制在 200~400 行以内，职责单一、可独立用 `@ibase/plugin-sdk/testing` 单元测试。

---

## 7. 统一待办提案协议、去 Pi 化 Agent 契约与跨套件 Skill 约束

1. **统一待办与可执行提案（`ctx.inbox` / `window.ibasePlugin.inbox`）**：
   - 宿主提供 100% 行业无关的 `PluginInboxItem` + `ActionProposal` 契约，由全局工作台顶部专属「统一待办与 AI 提案」交互区承接展示与批处理执行。
   - 插件规则巡检、定时任务或「AI 助手」发现需人工拍板的事项时，优先调用 `ctx.inbox.upsert(...)` 投递带证据与勾选动作的结构化提案，严禁静默写业务数据。
   - 提案中的每条写动作须显式绑定 `pluginId`、`action` 与可选 `connectionId`（支持跨套件联合提案）；用户勾选确认后由宿主路由至各目标插件执行，完整继承入参校验、范围隔离与四态台账。
2. **插件契约去 Pi 化与双轨 AI 入口（`ctx.ai.complete` + `ctx.runtime.agent.runTask`）**：
   - **快轨道轻量直调（`ctx.ai.complete` / `window.ibasePlugin.ai.complete` · `[Dev / Experimental]`）**：当前标记为开发期实验能力，交互模式待进一步打磨（面向正式场景优先使用侧边栏网页/业务套件页面「引用内容直接调度唯一『AI 助手』」链路；桌面窗口 `display-capture` 亦默认隐藏在 `dev` 实验开关下）。底层 API 保持可用：无会话、无工具循环、复用用户已配模型凭据（凭据不出主进程）、内置插件级限流，支持 `system`、`context`（上限 24 KiB）、`images`（最多 4 张、单张 ≤ 6 MiB 的 png/jpeg/webp/gif base64 dataUrl）、`responseFormat: 'json'` 与 `outputSchema` 严格校验。
   - **慢轨道 Agent 协作（`ctx.runtime.agent.runTask` / `window.ibasePlugin.runtime.agent.runTask`）**：需要多轮推理、跨插件查数或生成写操作提案时统一走此入口，不直接依赖底层引擎 RPC 细节。
3. **跨套件数据共享与双层 Skill 分工红线**：
   - 高频确定性只读聚合必须走 `ctx.runtime.capabilities.listAvailable()` / `query()` / `invoke()` 与 `ctx.runtime.signals.emit()` 在代码内 0 Token 完成；跨套件写操作统一经提案审批或 `PreauthorizedWriteGrant`。
   - Skill 分两层：单套件内聚 Skill（约定套件内工具顺序与口径）与跨套件协同 Skill（约定多套件编排、共享 `PluginObjectRef` 及下游缺失时的降级策略）。
4. **业务套件跨 Harness 内置角色声明（`plugin.json` `agents[]`）**：
   - 业务套件可在 `plugin.json` 中通过可选字段 `agents[]`（单插件上限 8 个）声明纯配置化专家角色：`id`、`name`（≤ 48 字符）、`description`（≤ 180 字符）、`promptFile`（插件目录内相对 `.md` 文件，≤ 32 KiB，防路径穿越），以及可选 `icon`、`recommendedSkills[]`、`preferredHarnessId`、`preferredModelId`。
   - 宿主将其注册为 `plugin:<pluginId>:<agentId>`，支持通过通用 MCP 工具 `ibase_agent_list` / `ibase_agent_describe` 发现，并在内置引擎及全部外部 Harness 中通用复用；插件禁用或卸载时自动清理。
5. **统一消息中心可执行动作强契约（`ctx.messages.publish` / `window.ibasePlugin.messages.publish`，Spec v3.2.4）**：
   - **硬性规定**：所有走统一消息中心发布需要用户感知并处理的告警、待办、审批提醒或异常恢复消息的插件，**必须**使用 `kind: 'actionable'` 并附带至少 **1 个**（最多 4 个）可执行动作按钮（`actions[]` 或 `action`）；**严禁**只发纯文本 `ui.notify` / `ctx.notify` 或无动作 `kind: 'notice'` 让用户无处落脚。
   - **6 类合法动作原语**：
     - 跳转类：`openPage`（本插件页）、`openDockTab`（本插件 Dock 页）、`openHostView`（宿主白名单视图 `tasks`/`settings`/`conversation`）、`askAi`（带受限脱敏 `aiPayload` 唤起全局唯一 AI 助手）；
     - 直接处理类：`invokeAction`（触发本插件已声明 `service.actions[]`，支持 `actionPayload: { connectionId?, params? }` 与 `autoResolve?: true`）、`openConnectionLogin`（一键拉起本插件托管业务连接登录恢复页，可选 `target: connectionId`）。
   - **权限与写风控红线**：
     - 宿主仅依据鉴权来源 `source.pluginId` 执行直接处理动作，校验动作声明与 `connectionId` 归属，杜绝跨插件越权；
     - `invokeAction` 指向 `sideEffect: 'write'` 动作时，完整服从 `readonly` 只读拦截、`trusted-risk-tiered` 分层策略（`high` 强制弹窗确认）、`supportsDryRunPreview` 预演审批与 `inputSchema` 校验，**绝不绕过宿主确认护栏**；
     - 仅当 `invokeAction` 确认执行成功（未抛错且返回值非 `ok: false`）且声明 `autoResolve: true` 时自动将消息置为 `resolved`。
   - **正反例速查**：
     - ✅ **正例（异常恢复 + 直接重试 + 下钻页面）**：
       ```ts
       await ctx.messages.publish({
         topic: 'records.sync_failed',
         kind: 'actionable',
         level: 'warning',
         title: '数据同步中断',
         description: '最近一次增量同步超时，可直接重试或打开同步记录页查看详情。',
         dedupeKey: 'sync-failed:conn-main',
         actions: [
           {
             id: 'retry-sync',
             label: '立即重试同步',
             kind: 'invokeAction',
             target: 'records.retrySync',
             actionPayload: { connectionId: 'conn-main', params: { batchId: 'b-1024' } },
             autoResolve: true,
             primary: true,
           },
           {
             id: 'open-logs',
             label: '查看同步记录',
             kind: 'openPage',
             target: 'sync-history',
             params: { status: 'failed' },
           },
         ],
       });
       ```
     - ✅ **正例（连接过期恢复）**：`kind: 'actionable'` + `actions: [{ label: '重新登录连接', kind: 'openConnectionLogin', target: connectionId, primary: true }]`。
     - ❌ **反例（禁止）**：遇到同步失败、连接失效或待确认事项时调用 `window.ibasePlugin.ui.notify({ level: 'error', title: '同步失败' })` 或 `ctx.messages.publish({ kind: 'notice', level: 'warning', title: '有 3 条异常待处理' })` 而不附带任何跳转或直接处理按钮；或传入 `kind: 'actionable'` 但 `actions` 为空（将被宿主与 SDK 单测直接拒绝）。
   - **上线前自检清单**：
     1. 每一条需要用户介入的消息均设置了 `kind: 'actionable'` 且包含 1–4 个动词清晰的业务人话按钮（≤ 24 字，无技术黑话）；
     2. 涉及 `invokeAction` 的目标动作名已在 `plugin.json` `service.actions[]` 声明且入参符合 `inputSchema`，写动作已正确声明 `sideEffect: 'write'`、`riskLevel` 及按需 `supportsDryRunPreview: true`；
     3. 已使用 `@ibase/plugin-sdk/testing` 断言 `ctx.messages.publish` 参数与动作载荷通过契约校验。

---

## 8. 通用 Meta-MCP 单通道总线、外部 MCP 联邦接入、模型供应商与运行护栏契约

### 8.1 16 个固定通用元工具与单通道收敛协议

为确保安装大量业务套件、大动作集插件（单插件最多 500 个动作）或外部联邦 MCP（单 Server 最多 200 个工具）时，Agent 主上下文窗口占用始终保持固定常数级，宿主经唯一总线 `local-mcp-bridge.ts` 统一暴露 **16 个固定通用元工具**——默认内置引擎 `builtin-pi`（经 `src/worker/local-mcp-proxy.ts` 代理）与全部外部 Harness **单通道收敛**，通过 `X-Ibase-Workspace` 与 `X-Ibase-Session` 请求头强制限定工作区与会话隔离作用域：

| 分组 | 固定元工具（共 16 个） | 核心职责 |
| --- | --- | --- |
| **插件发现与执行（5）** | `ibase_plugin_list`、`ibase_plugin_search`、`ibase_plugin_describe`、`ibase_plugin_connections`、`ibase_plugin_invoke` | 概览地图、统一 `CapabilitySearch` 检索（含外部联邦 MCP 虚拟动作 `mcp.<serverId>.<toolName>`）、按需拉取完整 `inputSchema`、查询可用业务连接、触发受控执行；其中 `ibase_plugin_invoke` 内置读穿缓存、`bypassCache` 穿透与 **> 16 KiB 响应自动落盘（auto-spill）** 返回 `dataRef` |
| **数据集读取与二次聚合（2）** | `ibase_data_read`、`ibase_data_query` | 分片读取大结果/数据集原文或记录；本地 0 Token 显式二次聚合（`groupBy` + `ratio` 分子/分母重算与 `derive` 派生） |
| **跨 Harness 专家角色与 Skill（4）** | `ibase_agent_list`、`ibase_agent_describe`、`ibase_skill_list`、`ibase_skill_read` | 发现与读取 `agents[]` 注册角色（`plugin:<pluginId>:<agentId>`）及本地/套件 Skill 文档 |
| **待办与引擎能力（2）** | `ibase_inbox_upsert`、`ibase_harness_capabilities` | 投递结构化统一待办与可执行提案；探测当前 Harness 支持的宿主能力集 |
| **子代理协同（3）** | `ibase_subagent_run`、`ibase_subagent_status`、`ibase_subagent_send` | 委派后台子代理、查询执行状态与发送后续消息 |

- **元信息编写准则**：
  - 插件级：`summary`（≤ 200 字符，简明描述边界与核心场景）、`domains[]`（≤ 32 项，每项 ≤ 48 字符，覆盖业务领域标签）。
  - 动作级：`domain`（≤ 48 字符，按模块/子域归组）、`tags[]`（≤ 16 项，每项 ≤ 40 字符，补充高频同义词与典型意图词）；所有 `exposure: 'agent'` 动作须提供准确 `description` 与完整 `inputSchema`。
- **数据集缓存与规则中心关联规范**：
  - 插件侧通过 `ctx.dataset.{save, find, read, query, invalidate}` 读写与失效宿主统一数据集，策略字段（`cacheTtlMs`、`cacheScope`、`cacheTags` ↔ `invalidatesTags`）、缓存键与二次聚合细节统一见 [dataset-cache-and-aggregation-spec.md](dataset-cache-and-aggregation-spec.md)；
  - 规则中心 L1/L2/L3 接入、4 积木元数据与多端协同契约统一见 [rule-center-spec-v3.md](rule-center-spec-v3.md)。

### 8.2 外部原生 MCP 联邦接入契约（`contributes.mcpServers[]`，Spec v2.4）

插件可在 `plugin.json` 的 `contributes.mcpServers[]`（单插件上限 **8** 个）声明外部原生 MCP Server：

- **声明字段**：`id`、`name`、`transport: 'http' | 'stdio'`、可选 `exposure?: 'federated' | 'passthrough'`（默认 `'federated'`）、`url?`/`headers?`（HTTP）或 `command?`/`args?`/`env?`（stdio）、可选 `credentialsAction?`（动态获取端点与刷新短期凭据，须在 `service.actions` 声明）、可选 `domains[]`/`tags[]`、`defaultSideEffect?: 'read' | 'write'`（默认 `'write'`）、`timeoutMs?: 5000..300000`。
- **零动作纯 MCP 插件**：声明 `contributes.mcpServers[]` 时**不要求**提供 `service` 或 `service.actions`（除非使用了 `credentialsAction`）。
- **默认 `'federated'` 模式（零上下文膨胀）**：宿主 `PluginMcpFederationManager` 作为唯一 MCP Client 连接外部 Server，缓存 `tools/list`（单 Server 上限 **200** 个工具）为虚拟动作 `mcp.<serverId>.<toolName>` 注入统一 `CapabilitySearch`，仅通过固定三步通用元工具（`ibase_plugin_search` → `ibase_plugin_describe` → `ibase_plugin_invoke`）按需召回与执行，**严禁将外部 MCP 工具列表平铺展开进 Agent 上下文**。
- **写审批与遥测对齐**：工具副作用按注解优先判定——`destructiveHint: true` → `'write'`；`readOnlyHint: true` → `'read'`；其余回退至 `defaultSideEffect ?? 'write'`。写操作强制经过宿主写审批与 `PreauthorizedWriteGrant` 护栏，所有调用均将 `traceId`/`parentTraceId` 记录至 `ToolTraceStore`（`<dataDir>/telemetry/tool-traces.sqlite`）。
- **可选 `'passthrough'` 模式**：面向需要原生 MCP 协议特性（Sampling / Resources / Codemode）的纯工具型 MCP；其连接与暴露生命周期严格绑定插件启用、禁用与卸载。

### 8.3 模型供应商运行时动作契约（`contributes.modelProviders[]`）

插件可在 `plugin.json` 的 `contributes.modelProviders[]`（单插件上限 8 个）声明 OpenAI 兼容模型供应商（`id`、`name`、`protocol: 'openai-compatible'`、可选 `description` ≤ 200 字符、`modelsAction`、`credentialsAction`、可选 `usageAction`），所有引用的动作名必须在 `service.actions` 中声明。三个动作均应返回标准 `PluginControlResult<T>` 信封，其 `data` 契约如下：

| 动作引用 | `data` 返回结构 | 宿主运行期行为与安全边界 |
| --- | --- | --- |
| `modelsAction` | `{ providerId, available, reason?, models[], defaultModelId? }` | 向模型选择器同步可用模型列表；未登录或不可用时返回 `available: false` 与脱敏 `reason` |
| `credentialsAction` | `{ providerId, protocol, baseUrl, apiKey, expiresAt, headers?, refreshBeforeSeconds? }` | 宿主**仅在主进程内存中**持有短期凭据，依据 `expiresAt` 与 `refreshBeforeSeconds` 自动刷新；**绝不落盘、绝不注入 Agent 上下文、绝不写入日志**；插件禁用、登出或卸载时自动注销供应商并立即清除内存凭据 |
| `usageAction`（可选） | `{ providerId, available, currency?, unit?, balance?, remaining?, used?, quota?, limit?, resetAt?, planName?, statusText?, updatedAt }` | 供宿主模型层统一展示余额、已用/配额、套餐名与重置时间 |

> **网络与凭据边界同步**：`service.platformAccess` 与 `ctx.platform.*` 已在 Spec v2.3 彻底移除；插件可直接通过 HTTP/WebSocket 访问自有后端或第三方 API 并自行管理业务凭据，`ctx.connections.fetch(...)` 作为复用托管浏览器会话的可选便利能力保留。硬性底线：任何凭据/Cookie/Token 严禁写入日志或泄露至 Agent 上下文与 `error.details`，登出或卸载时须主动清理本地敏感状态。

### 8.4 端到端 `traceId` / `parentTraceId` 关联与 MCP SQLite 可观测性

- **全链路关联**：通用 MCP 的 `ibase_plugin_search` / `ibase_plugin_describe` / `ibase_plugin_invoke`（含外部联邦 MCP `mcp.<serverId>.<toolName>` 调用）与插件服务动作执行通过 `traceId` 与 `parentTraceId` 端到端串联，并透传至 `ctx.log` JSONL 日志（`<安装目录>/log/plugins/<pluginId>/service-YYYY-MM-DD.jsonl`）与返回信封 `meta`。
- **本地遥测 SQLite（`ToolTraceStore`）**：宿主在 `<dataDir>/telemetry/tool-traces.sqlite` 记录 MCP 检索与动作/联邦工具调用追踪记录，支持与插件 JSONL 日志按同一 `traceId` 联合排障。
- **元数据零泄露红线**：`tool-traces.sqlite` **仅持久化元数据**（`traceId`、`parentTraceId`、时间戳、插件/动作标识、工具名、耗时、状态、标准错误码与检索命中统计等），**严禁持久化请求入参正文、响应正文或任何凭据/Token**。
- **保留与轮转上限**：自动执行 **30 天 / 50,000 行 / 50 MiB** 三重保留上限清理，防止本地磁盘膨胀。

### 8.5 常驻通道插件 `ctx.remote` 扩展原语

面向 `service.lifecycle === 'daemon'` 的远程消息通道与桥接插件，规范以下受控 `ctx.remote` 扩展原语：

- **`ctx.remote.audits`**：记录与查询远程指令、通道动作的宿主审计条目。
- **`ctx.remote.channelSecrets.{save, createConnection}`**：将通道接入凭据安全保存至宿主凭据存储并创建受控连接，避免插件自行明文落盘密钥。
- **`ctx.remote.session.{listSessions, listWorkspaces, listRoles, listModels, setModel}`**：受控查询当前会话列表、工作区列表、可用专家角色与可用模型列表，并在授权范围内为指定会话切换推理模型。

### 8.6 `PluginServiceHost` 运行期护栏与跨仓一致性基准（Spec v2.4）

- **V8 堆内存硬上限**：宿主拉起插件服务子进程时默认施加 `--max-old-space-size=512`（默认 **512 MiB**），隔离单插件内存异常。
- **`on-demand` 崩溃循环熔断**：按需拉起的服务进程短时间内连续崩溃时触发熔断，直接返回错误码 `IBASE_PLUGIN_CRASH_LOOP`，阻止无效高频重启。
- **`daemon` 指数退避恢复**：常驻服务进程意外退出后自动执行指数退避（exponential backoff）拉起，避免崩溃风暴。
- **进程健康诊断导出**：宿主持续采集各插件服务进程的存活状态、内存使用、重启次数与熔断状态，支持在运行诊断面板查看并随脱敏诊断包导出。
- **跨仓清单一致性基线**：客户端与 SDK CLI 统一依据 `@ibase/plugin-sdk/contracts/manifest-conformance-fixtures.json` 执行跨仓库清单校验一致性测试。

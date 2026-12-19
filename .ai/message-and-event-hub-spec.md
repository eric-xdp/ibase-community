# Ibase 统一消息中心、轻量业务事件总线与宿主规则守护规范

> 更新：2026-12-13。状态：已拍板权威规范（Baseline v1.0，100% 行业与外部通道平台中立，向下兼容 Spec v2.2–v2.5 及规则中心 Spec v3）。  
> 相关规范：[客户端开发规范](client-development.md) · [产品交互边界规范](product-ux-contract.md) · [插件运行期统一规范](plugin-runtime-contract.md) · [规则中心规范 v3](rule-center-spec-v3.md)。

---

## 1. 定位与三条反套娃红线

本文档固化 Ibase 桌面智能工作台的三大正交基础设施边界，消除消息收件箱、工作台待办、定时任务、规则中心、业务事件与外部通道插件（如 IM 远程通道套件）之间的割裂：

1. **事件面向机器，消息面向人**：
   - **业务事件总线（Signals）** 只承载插件产出的客观业务事实，供规则中心和跨插件自动化做 0 Token 确定性编排；
   - **统一消息中心（MessageHub）** 是客户端**唯一的消息出入口与推送配置中心**，只承载面向用户阅读、决策或外部触达的高信噪比消息。
2. **系统守护内置不可删，绝不“规则管规则”**：
   - 插件升级导致的规则契约漂移、动态业务元数据变更失效、规则连续异常熔断、定时任务失败/中断、连接凭据过期，一律由**宿主内置守护机制（Host Guardrail）**直接处理并写入消息中心；**严禁**把系统守护暴露为用户规则列表中的规则，或要求用户手配规则监听系统错误。
3. **0 后台静默 Token（按需懒修复）**：
   - 规则失效或任务异常时，宿主仅执行确定性保护（安全暂停 + 写入消息中心待办卡），**默认不触发后台 AI 调用**；待办卡提供标准 `askAi` 按钮，由用户按需一键唤起全局唯一「AI 助手」现场修复并 Dry-Run 试跑。

```mermaid
flowchart LR
  subgraph Guardrails["1. 宿主内置守护 (不可删 · 0 Token)"]
    G1["规则完整性守护\n插件升级 / 动态 revision 变更 / 接口与动作 Diff / 连续失败≥3"]
    G2["后台定时任务生命周期\n完成汇报 / 失败告警 / 启动中断"]
    G3["系统健康守护\n连接过期 / 强制更新 / 进程熔断"]
  end

  subgraph EventBus["2. 轻量业务事件总线 + 规则中心 v3.1"]
    SIG["插件业务事件 (signals)\n带 label / objectType / fields"]
    RULE["规则中心 V3\n定点扫触发对象 + 直读事件字段\nwindowKey=eventId + hop+1 防环"]
    SIG --> RULE
  end

  subgraph MessageHub["3. 统一消息中心 (唯一出入口 & 配置中心)"]
    HUB["MessageHub (host-runtime.sqlite)\n统一模型 + 折叠去重 + 待办/审批状态同源"]
    UI["顶栏轻弹窗 + 完整消息中心\nopenPage / openSession / openRuleRun / askAi"]
    ROUTE["统一外接路由与免打扰引擎\n(简洁勾选 / 专业规则表)"]
    CH["外部通道插件 SPI (contributes.messageChannels)\n纯连接 / 白名单 / 卡片渲染 / 状态回写"]
    HUB --> UI
    HUB --> ROUTE --> CH
  end

  G1 & G2 & G3 --> HUB
  RULE -- "命中: notify / create_inbox" --> HUB
  PLUG["业务插件\nctx.messages.publish / 兼容 ctx.notify"] --> HUB
  UI -. "点击「让 AI 助手帮我修复/排查」" .-> AI["全局唯一 AI 助手 (现场诊断 + 试跑)"]
```

---

## 2. 统一消息中心规范（MessageHub）

### 2.1 统一消息模型（`HostMessage`）

在 `src/shared/notifications.ts` 基础上演进为统一消息模型（100% 向下兼容旧 `ctx.notify` 与 `HostNotificationEvent`）：

| 字段 | 类型 / 枚举 | 职责与约束 |
| --- | --- | --- |
| `id` | `string` | 宿主生成的全局唯一消息 ID |
| `category` | `'plugin' \| 'rule' \| 'schedule' \| 'action_required' \| 'system'` | 一级分类，决定消息中心 Tab 与外接路由大类 |
| `topic` | `string?` | 业务或系统子主题（如 `rule.guardrail.drift`、`schedule.completed` 或插件声明的 `messageTopics[].id`） |
| `kind` | `'notice' \| 'actionable'` | `notice` 为知会型；`actionable` 为待处理/待拍板型 |
| `level` | `'info' \| 'success' \| 'warning' \| 'error'` | 严重级别 |
| `status` | `'unread' \| 'read' \| 'archived' \| 'pending' \| 'resolved' \| 'dismissed' \| 'expired'` | 知会型走 `unread → read → archived`；待处理型走 `pending → resolved \| dismissed \| expired` |
| `title` / `summary` | `string`（title ≤ 120，summary ≤ 300） | 列表摘要与桌面通知正文（过滤控制符与 BiDi 欺骗符） |
| `bodyMarkdown` | `string?`（≤ 16 KiB，脱敏） | 详情展开区完整内容（定时任务 AI 汇报、规则命中明细、漂移差异列表） |
| `evidence` | `string[]?`（≤ 12 条） | 结构化关键证据要点 |
| `source` | `{ origin: 'plugin' \| 'rule' \| 'scheduler' \| 'system', module?: string, businessPluginId?: string, businessPluginName?: string }` | **双层来源归属**：规则或调度产生的消息必须保留 `businessPluginId`，确保按插件维度的筛选与外接路由不漏匹配 |
| `objectRefs` | `PluginObjectRef[]?`（≤ 16） | 关联业务对象引用 |
| `actions` | `MessageSafeAction[]?`（≤ 4） | 支持多安全动作（见 2.2） |
| `dedupeKey` & `collapseCount` | `string?` / `number` | 同 `(sourceScope, dedupeKey)` 在活动期自动更新内容并递增 `collapseCount`，防止高频刷屏 |
| `linkedEntity` | `{ kind: 'inbox' \| 'approval' \| 'question' \| 'rule' \| 'schedule_run', id: string }?` | 与工作台待办、审批/提问、规则或定时运行的双向状态关联键 |
| `traceId` | `string?` | 串联 `ToolTraceStore` 与插件 JSONL 日志 |

### 2.2 标准安全动作（`MessageSafeAction`，Spec v3.2.4 扩展）

| `kind` | 分类 | 语义 | 关键字段与典型场景 |
| --- | --- | --- | --- |
| `openPage` / `openDockTab` | 跳转类（插件可用） | 打开本插件专页或宿主 Dock 页签 | `target`: 本插件声明的 `pageId`；`params?`: `Record<string, string>`（业务详情下钻） |
| `openHostView` | 跳转类（插件可用） | 跳转至受白名单保护的宿主视图 | `target`: `'tasks' \| 'settings' \| 'conversation'`；`params?`: `{ tab?, subView?, pluginId?, sopInstanceId?, ruleId? }`（与 `ui.openHostView` 共用同一白名单） |
| **`askAi`** | 跳转类（插件可用） | 携带受限脱敏诊断载荷唤起全局唯一「AI 助手」（须用户点击触发，0 后台静默 Token） | `aiPayload`: `{ prompt, contextTitle?, contextBody? }`（异常排查、规则修复） |
| **`invokeAction`**（Spec v3.2.4 新增） | 直接处理类（插件可用） | 在消息轻弹窗或消息中心内一键执行本插件已声明的 `service.actions[]` | `target`: 本插件已声明动作名；`actionPayload?`: `{ connectionId?, params? }`（≤ 8 KiB）；`autoResolve?`: 确认执行成功后自动将消息标为 `resolved` |
| **`openConnectionLogin`**（Spec v3.2.4 新增） | 直接处理类（插件可用） | 一键打开本插件托管业务连接的登录恢复窗口 | `target?`: 可选 `connectionId`（省略时由宿主自动解析当前插件活跃或已过期连接） |
| `openSession` | 宿主内部 | 打开指定 AI 会话文件 | 定时任务完成汇报一键查看完整对话 |
| `openRuleRun` | 宿主内部 | 打开规则中心并定位到指定规则及 `runId` 执行历史抽屉 | 规则命中通知 / 连续失败排查 |
| `openInboxItem` | 宿主内部 | 定位到工作台待办提案卡 | 需多选勾选执行的跨套件提案 |
| `navigate` / `openDiagnostics` | 宿主内部 | 跳转到宿主指定视图/设置分类或运行诊断 | 强制更新引导、系统诊断 |

> **安全边界与强制可执行规范（Spec v3.2.4）**：
> 1. **动作白名单与归属强绑定**：业务插件（无论服务端 `ctx.messages.publish` 还是页面侧 `window.ibasePlugin.messages.publish`）仅允许声明 `openPage`、`openDockTab`、`openHostView`、`askAi`、`invokeAction`、`openConnectionLogin`；`openSession`、`openRuleRun`、`navigate`、`openDiagnostics`、`openInboxItem` 仅由宿主内部签发。宿主始终以鉴权后的消息来源 `source.pluginId` 绑定目标插件，严格校验 `invokeAction.target` 为本插件已声明动作且 `connectionId` 归属本插件，彻底阻断跨插件伪造。
> 2. **需用户处理的消息强制带可执行动作（硬约束）**：凡需要用户感知并处理的告警、待办或异常恢复消息，**必须**通过 `ctx.messages.publish` 或 `window.ibasePlugin.messages.publish` 发布为 `kind: 'actionable'`，并附带至少 **1 个**（最多 4 个）可执行的跳转或直接处理动作按钮（`actions[]` / `action`）；宿主运行期校验器与 `@ibase/plugin-sdk/testing` 均会硬拦截无动作的 `actionable` 消息。**禁止**仅发纯文本 `ui.notify` 或无动作 `notice` 代替待处理告警。
> 3. **写风控护栏零绕过**：消息按钮触发的 `invokeAction` 统一经由宿主 `executeMessageAction` → `invokeAction(source: 'slot')` 执行，完整继承 `inputSchema` 前置校验、只读模式（`readonly`）硬阻断、企业分层信任（`trusted-risk-tiered` 下 `low`/`medium` 放行、`high` 强制弹窗确认）、`supportsDryRunPreview: true` 写前预演审批弹窗与普通模式写审批卡，**严禁绕过宿主确认护栏**。
> 4. **按需自动消警（`autoResolve`）**：`invokeAction` 可选声明 `autoResolve: true`；仅当动作确认执行成功（未抛错且返回值非 `ok: false`）时，宿主自动将该消息标为 `resolved` 并同步回刷外部通道卡片；若执行失败、只读拦截或用户取消审批，消息保持 `pending` 以便重试或转跳页面处理。

### 2.3 四大消息源收口与状态双向联动

1. **业务插件**：
   - `plugin.json` 可选声明 `contributes.messageTopics[]`（`id`、`title`、`description?`、`defaultLevel?`，单插件上限 32 项），用于人话分类与外接订阅；
   - 保留 `ctx.notify(...)` / `window.ibasePlugin.ui.notify(...)`（仅用于短暂纯知会提示），结构化消息与待处理告警统一走 `ctx.messages.publish(...)`（服务端）或 `window.ibasePlugin.messages.publish(...)`（隔离插件 UI 页，IPC `ibase-plugin:messages:publish`），支持 `topic`、`kind: 'actionable'`、`bodyMarkdown`、`evidence` 与 `actions[]`（跳转 + 直接处理）。
2. **后台定时任务（`ipc-scheduler.ts`）**：
   - `onTaskCompleted`：提取本次运行会话最后一条助手回复为 `summary` + `bodyMarkdown`，写入 `category: 'schedule'` 消息并附带 `openSession` 动作；
   - `onTaskFailed` / 启动恢复 `IBASE_SCHEDULE_INTERRUPTED`：写入 `level: 'error'` 消息并附带 `openSession` + `askAi` 排查按钮；
   - 定时任务配置支持通知档位：`default`（跟随全局）\| `always`（每次回报）\| `failure_only`（仅失败提醒）\| `silent`（静默）。
3. **规则中心（`host-rules.ts`）**：
   - `notify` 动作完整透传 `ruleId`、`runId`、`sourcePluginId`、`matchedCount`、`refs[]`，保留 `source.businessPluginId` 并附带 `openRuleRun` 动作；
   - 宿主完整性守护触发的漂移/熔断待办直接写入 `category: 'rule', kind: 'actionable'`，附带 `askAi`（修复）与 `openRuleRun`（查看历史）动作。
4. **工作台待办（`PluginInbox`）与审批/提问状态联动**：
   - `PluginInboxStore` 保留批量勾选执行与四态写台账护栏，每次 `upsert` 自动在 `MessageHub` 同步/更新对应 `linkedEntity: { kind: 'inbox', id }` 的 `action_required` 消息；
   - 任意一端（工作台、消息中心、或外部 IM 通道）完成 `execute / resolve / dismiss` 或 `approval_resolved / question_resolved`，双向同步为 `resolved` + 消未读红点，并在存在外接投递记录时触发通道 `updateDeliveryAction` 原地更新卡片状态。

### 2.4 持久化存储模型（`host-runtime.sqlite` 增量迁移）

沿用 [host-runtime-db.ts](../src/main/storage/host-runtime-db.ts)（Node 24 内置 SQLite WAL 模式），升级 `HOST_RUNTIME_SCHEMA_VERSION` 幂等迁移：

| 表名 | 职责 | 留存与索引策略 |
| --- | --- | --- |
| `messages`（由原 `notifications` 演进迁移） | 统一持久化消息正文、状态、折叠计数与关联键 | 自动裁剪：**30 天 / 5,000 条**（优先保留未处理 `pending`）；索引 `(category, created_at DESC)`、`(business_plugin_id, created_at DESC)`、`(status, created_at DESC)`、`(source_scope, dedupe_key)`、`(linked_kind, linked_id)` |
| `message_delivery_routes` | 宿主统一外接路由规则与全局免打扰配置 | 低频配置表，按优先级排序 |
| `message_deliveries` | 外接通道投递记录、回执与短期失败退避队列 | 自动裁剪：**7 天 / 5,000 条**；索引 `(message_id)`、`(status, next_attempt_at)` |

### 2.5 双态 UI 交互边界

严格遵循 [product-ux-contract.md](product-ux-contract.md)（全端人话、简洁模式固定主区 ≤ 2 栏）：

- **顶栏铃铛轻弹窗（`NotificationInboxPopover`）**：保留为轻量速览（置顶待处理 + 最新未读 + 一键已读），底部固定 **「打开消息中心 →」** 入口；
- **完整「消息中心」视图**：提供分类 Tab（全部 / 待处理 / 业务插件 / 自动化规则 / 定时任务 / 系统）、按来源插件/级别/关键词筛选、右侧或展开详情（Markdown 正文、证据、安全动作按钮、外接投递回执）以及右上角 **「推送设置」** 入口；
- **简洁模式推送设置**：呈现为「同步提醒到外部渠道」开关 + 已连接端点快捷勾选卡（如勾选「审批与提问」「定时任务汇报」「业务与规则告警」）+ 免打扰时段；
- **专业模式推送设置**：额外开放多条精细化路由规则表（按插件/业务主题/具体规则/定时任务路由到指定端点）与投递失败手动重试。

---

## 3. 统一外接路由引擎与外部通道插件 SPI（`contributes.messageChannels[]`）

### 3.1 职责切分红线（保持客户端 100% 平台中立）

| 归属 | 唯一职责 | 严禁越界 |
| --- | --- | --- |
| **宿主消息中心（MessageHub）** | 统一外接路由规则匹配、全局免打扰与紧急穿透、同 `dedupeKey` 外发频控、投递回执与退避重试、配置 UI | 严禁内置任何特定 IM/邮件平台协议、域名或凭据逻辑 |
| **外部通道插件（如手机互联等）** | 通道接入与长连接保活、凭据加密存储、接收方白名单/配对、协议卡片渲染与交互回调（审批/对话） | 升级接入 SPI 后，不再在插件内维护独立的推送级别过滤、忽略插件名单与免打扰时段，改为一键跳转宿主「消息中心 → 推送设置」 |

### 3.2 通道插件契约（Spec v2.5 增量扩展）

插件可在 `plugin.json` 的 `contributes.messageChannels[]`（单插件上限 4 个）声明外部消息投递通道：

```ts
export interface PluginMessageChannelContribution {
  id: string;
  name: string;
  description?: string;
  /** 动态返回当前已配置且可用的投递端点列表（sideEffect: 'read'） */
  listEndpointsAction: string;
  /** 接收宿主路由后的消息投递请求（sideEffect: 'write' 或受控通道动作） */
  deliverAction: string;
  /** 可选：桌面端或他端处理完待办/审批后，原地刷新已发出的外部卡片 */
  updateDeliveryAction?: string;
}
```

- **`listEndpointsAction` 返回**：`{ endpoints: Array<{ endpointId, label, channelTag?, online, boundTargetsCount?, capabilities: Array<'notify' | 'approval' | 'question'> }> }`
- **`deliverAction` 入参 / 返回**：入参 `{ deliveryId, endpointId, message: HostMessageDeliveryView }` → 返回 `{ ok, externalMessageId?, retryable?, errorCode?, errorMessage? }`
- **平滑向下兼容**：
  - 未声明 `contributes.messageChannels[]` 的存量 `daemon` 通道插件，继续走现有 `RemoteChannelBridge.broadcastHostEvent`；
  - 声明了 `contributes.messageChannels[]` 的通道插件由宿主统一路由调用 `deliverAction`，不再重复广播裸 `notification` 事件，避免消息双发；
  - 首次切换时提供一次性迁移钩子，将旧插件内配置（推送级别、免打扰、忽略插件、机器人订阅列表）无损转为宿主 `message_delivery_routes` 记录。

---

## 4. 轻量业务事件总线与规则中心 Spec v3.1 事件触发补齐

保持事件总线**极简、聚焦业务事实、不造重型 MQ**，重点补齐当前规则中心 v3 的 4 处真实缺口：

### 4.1 结构化事件元数据（向下兼容 `string[]`）

`plugin.json` 的 `automation.signals.emits` 保持兼容 `string[]`，同时允许声明结构化事件描述（或在 `automation.ruleCenter.events[]` 声明，单插件上限 32 个）：

```ts
export interface RuleCenterEventDecl {
  topic: string;                     // <domain>.<entity>.<event>
  label: string;                     // 中文人话显示名（供简洁模式与 AI 编译器）
  description?: string;
  objectType?: string;               // 关联的本插件对象类型（与 4 积木插槽对齐）
  linkKeys?: string[];               // 可选跨插件标准连接键
  fields?: RuleCenterMetricDecl[];   // 事件载荷强类型字段定义（上限 24）
}
```

### 4.2 Spec v3 事件触发执行管线修复

1. **透传事件载荷与触发对象进 `executeRuleV3`**：
   - `HostRuleEngine.handleSignal(envelope)` 必须将完整 `signalEnvelope`（含 `id`、`topic`、`sourcePluginId`、`ref`、`payload`、`hop`、`traceId`）传入 `executeRuleV3`。
2. **事件目标对象绑定策略（`eventTargetMode`）**：
   - **`from_event`（默认）**：事件携带 `envelope.ref` 时，仅对该 **1 个触发对象**执行取数、条件求值、对象级冷却与动作（不再误扫全量 `rule_targets`）；若规则显式绑定了对象白名单，可通过 `matchBoundTargetsOnly` 开关限定仅处理白名单内对象；
   - **`rule_targets`**：无单对象上下文的全局事件，触发后按规则应用对象批量扫描。
3. **条件求值支持直读事件字段（0 次额外取数）**：
   - `RuleFactOperand` 支持轻量事件来源（如 `sourceKind: 'event', fieldId`），直接读取 `envelope.payload` 中声明的字段，并允许与插件 `fetchRuleFacts` 事实源混排在同一个条件组内做联合判断。
4. **事件级防撞车、防死循环与轻量试跑**：
   - **唯一 `windowKey`**：事件触发固定使用 `windowKey = 'event:' + envelope.id`（不再按分钟截断，杜绝同分钟多事件在 L3 云端 CAS 误判 `SKIP_ALREADY_RUN`）；
   - **跨规则 `hop + 1` 防环**：事件触发规则执行 `Then` 中的 `plugin_action` 时，强制在调用上下文透传 `hop = envelope.hop + 1` 与 `parentTraceId = envelope.traceId`；达到 `AUTOMATION_MAX_SIGNAL_HOPS (2)` 时宿主直接阻断新信号发射并记录审计；
   - **冷却复用 & 轻量试跑样本**：高频同对象事件复用现有对象级 `cooldownSec` 控频；宿主仅在进程内存中保留每个插件最近 20 条脱敏事件样本（不额外建重型事件大表），供规则配置页「先试跑看看效果」一键回放或按 `fields` 自动生成示例。

---

## 5. 宿主规则完整性守护机制（Host Rule Integrity Guardrail）

> **性质定义**：这是宿主规则引擎生命周期内置的**核心安全底线（不可删除、不进入用户规则列表）**，用于保护用户自定义规则在插件版本升级、动态业务模型变更、接口/动作契约变动或运行期口径漂移时**绝不静默误触发**。

### 5.1 四类更新触发源与精准影响面判定

守护检查采用 **「事件触发 + 精准引用交集判定」**：每次检查仅扫描**实际引用了变更插件**（`target.pluginId` / `lhs|rhs.pluginId` / `fetch.pluginId` / `then[].pluginId` / `when.sourcePluginId`）的启用中规则，**无关规则 0 打扰**。

| 触发类型 | 触发时机 | 宿主检查动作 |
| --- | --- | --- |
| **T1 · 插件生命周期更新** | `PluginPlatform.syncRegistry` 检测到插件 `version` 升级、本地开发 `generation` 热重载、禁用/卸载，或 `service.actions` / 联邦 MCP 工具清单指纹变化 | 立即淘汰该插件内存元数据缓存，并执行 `hostRules.applyPluginSchemaDrift(pluginId)` |
| **T2 · 插件动态业务元数据更新**（无需发新版插件） | ① 插件在云端策略/动态业务模型/口径更新后主动调用 `ctx.runtime.rules.invalidateMetadata(reason?)`；<br>② `RuleCenterMetadataRegistry` 按 `metadataTtlSec` 刷新动态元数据时，检测到 `metadata.revision` 较上次已校验修订号发生变化 | 仅在 `revision` 变化或主动失效时，执行 1ms 级 `applyPluginSchemaDrift(pluginId)`（防抖去重） |
| **T3 · 规则依赖契约 Diff 校验**（升级 `diffRuleAgainstPluginMetadata`） | 由 T1 / T2 触发的静态全量契约核对 | 覆盖 **5 大维度**：<br>1. 对象类型 / 事实源 / 时间窗口 / 指标移除（已有）；<br>2. 指标 `valueType` 变更或规则配置值不在新 `enumValues` 内（新增）；<br>3. 取数接口（`fetchAction` / L1 `fetch.action`）或执行动作（`actionId` / `then[].action` / 联邦 MCP 工具）移除、读写属性变化、或 `paramsSchema`/`inputSchema` 破坏性变更（新增必填项、移除已配字段、类型不兼容）（新增）；<br>4. 事件触发规则引用的 `when.topic` 或条件引用的 `event.fields` 移除/类型变更（新增）；<br>5. 插件被禁用/卸载导致规则依赖缺失（新增） |
| **T4 · 运行期异常兜底熔断** | 静态契约未报错，但运行期因上游口径变化或接口异常导致失败 | 同一规则连续失败 **`consecutiveFailures >= 3`**（或命中不可自动恢复的硬错误 `INVALID_PARAMS` / `NOT_FOUND` / `AUTH_EXPIRED`）时立即自动暂停 |

### 5.2 守护触发后的标准处置闭环（0 后台 Token）

只要某条规则命中 T3 静态漂移或 T4 运行期熔断，宿主在**同一事务/同步链路**中执行 4 步固定处置：

1. **安全暂停保护**：置 `enabled = false`、`syncStatus = 'needs_review'`、写入人话 `syncMessage`（列明具体失效的指标/动作/参数或报错原因）、解除本地定时器；
2. **落盘去重消息与待办**：向 `MessageHub.publish()` 写入一条 `category: 'rule', kind: 'actionable', level: 'warning'` 消息（`dedupeKey: 'rule-guardrail:' + rule.id`），并按统一外接路由规则决定是否同步推送手机；
3. **挂载标准恢复动作**：
   - 主按钮 **`askAi`（「让 AI 助手帮我修复」）**：点击后唤起全局唯一「AI 助手」，自动附带「旧规则定义 + 失效差异/最近报错 + 插件最新 4 积木元数据」→ AI 当场生成修复草案并执行真实 Dry-Run → 用户确认「保存并恢复」；
   - 次按钮 **`openRuleRun`（「查看规则与历史」）**：直达规则配置与执行历史抽屉供手动调整；
4. **自动消警闭环**：当用户保存修复并重新启用该规则（`syncStatus` 恢复 `'ok'`），宿主自动将 `dedupeKey: 'rule-guardrail:' + rule.id` 对应消息置为 `resolved` 并消除未读红点。

---

## 6. 分期落地与验收标准（DoD）

| 阶段 | 核心交付物 | 验收门禁 |
| --- | --- | --- |
| **Phase 1 · 统一消息内核 & 守护/四源收口** | 1. 升级 `host-runtime.sqlite` 为 `messages` 表与 `MessageHub`；<br>2. 打通定时任务完成/失败/中断消息上报、规则 `onNotify` 保留 `businessPluginId + runId`、与 `PluginInbox` / 审批状态双向联动；<br>3. 落地宿主规则完整性守护（接入 `syncRegistry`、`invalidateMetadata`、`revision` 变化检测、扩展契约 Diff、`consecutiveFailures >= 3` 自动暂停 + 发 `askAi` 修复卡）。 | `npm run typecheck` / `npm test` / `npm run build` 全绿；覆盖 SQLite 迁移、折叠去重、守护精准影响面与自动消警单测。 |
| **Phase 2 · 完整「消息中心」UI & `askAi` 闭环** | 1. 保留顶栏铃铛轻弹窗并新增完整消息中心（分类 Tab、筛选、Markdown 详情、多动作按钮）；<br>2. 打通 `openSession` / `openRuleRun` / `askAi`（点击直唤唯一「AI 助手」预填诊断修复上下文）。 | 符合简洁模式 ≤ 2 栏与 3 秒常识红线；全量使用 `--ib-*` Token；工作台待办处理后消息中心实时同步消红点。 |
| **Phase 3 · 轻量事件总线 & 规则 v3.1 事件触发** | 1. `plugin.json` 支持结构化事件元数据（兼容 `string[]`）；<br>2. `executeRuleV3` 接入 `signalEnvelope`、`from_event` 定点对象、事件字段条件、`windowKey = event:<id>`、`hop + 1` 防环与内存 20 条试跑样本。 | 单测覆盖事件定点扫 1 对象不误扫全量、事件字段 0 RPC 求值、同分钟多事件不撞车、`hop > 2` 阻断死循环。 |
| **Phase 4 · 统一外接路由引擎 + 通道 SPI + 手机互联收口** | 1. 落地 `message_delivery_routes` / `message_deliveries`、免打扰引擎与简洁/专业双态「推送设置」UI；<br>2. 宿主支持 `contributes.messageChannels[]` SPI（兼容存量 `broadcastHostEvent`）；<br>3. 外部远程消息通道插件适配 SPI、迁移旧推送配置并精简插件设置页。 | 外部通道端到端路由、免打扰穿透、投递回执与桌面处理后回刷 IM 卡片验证通过；客户端源码 0 特定 IM 平台硬编码。 |

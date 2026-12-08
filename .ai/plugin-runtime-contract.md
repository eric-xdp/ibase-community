# Ibase 业务插件运行期统一规范（Spec v2.2+）

> **权威状态**：本文档是所有 L1 业务插件在 **事件/轻信号总线、动作出入参契约、10 类统一错误码、四态写台账、结构化日志与调用链追踪、模块化组织与两阶段调试** 上的统一实施规范。  
> **SDK 与契约参考**：`@ibase/plugin-sdk`（`runtime` / `testing` / `schema/plugin.schema.json` / `types/ibase-plugin.d.ts`）。

---

## 1. 事件与轻信号总线分层规范

Ibase 运行期存在三层职责清晰、禁止混用的事件通道：

| 层级 | 通道 / 原语 | 方向与归属 | 核心约束 |
| --- | --- | --- | --- |
| **L1 宿主系统事件** | `api.onHostEvent(fn)`（`service.lifecycle === 'daemon'`） | 宿主 → 常驻服务进程 | 仅推送系统运行事件（会话完成、待审批/待问答、调度完成等）；须在 `plugin.json` 声明 `service.remote.events` 或按需监听，严禁阻塞回调 |
| **L2 跨插件业务轻信号** | `ctx.runtime.signals.emit(...)` → 订阅方 `trigger.mode: 'signal'` | 插件 A → 宿主路由 → 插件 B | **必须显式声明** `automation.signals.emits` / `consumes`；单包 ≤ `4 KiB`；最大跳数 `hop <= 2`；须经用户授权订阅；**只传标识、状态与摘要，禁止塞大列表/原文/凭据** |
| **L3 插件内局部联动** | `ctx.invalidateWidgets(ids?)` / `ctx.notify(...)` / `ctx.reportProgress(...)` / `window.ibasePlugin.ui` | 服务进程 ↔ 本插件隔离 UI / 宿主工作台 | 仅限插件自身 UI 刷新与进度/通知回报；严禁通过 `localStorage` 或未授权 IPC 跨插件通信 |

### 1.1 轻信号主题与跨插件能力命名规则（强制）

- **轻信号主题（Signal Topic）**：`<domain>.<entity>.<event>`，全小写点分，正则 `/^[a-z0-9][a-z0-9._:-]{1,95}$/`，表达**已发生的事实**（如 `ecom.inventory.low`、`ecom.item.listed`、`ecom.alert.raised`）。
- **跨插件能力（Capability Name）**：`<domain>.<resource>.<verb>`，全小写点分，动词清晰区分只读（`read`/`list`/`query`）与写入（`write`/`adjust`/`sync`）。
- **契约演进原则**：遵循「只增不破（Additive-Only）」与「消费方宽容忽略未知字段」。
- **跨插件写能力红线**：跨插件调用 `access: 'write'` 能力时，宿主**强制校验**是否命中有效的 `PreauthorizedWriteGrant`（TTL/配额/参数红线）；未命中时自动回退至人工审批卡，严禁绕过。

---

## 2. 动作请求入参与响应信封规范

### 2.1 `service.actions[]` 声明与运行期入参强制校验

每个对外暴露的业务动作在 `plugin.json` 中必须完整声明 `name`、`title`、`sideEffect`、`exposure`、`description`、`timeoutMs` 与 `inputSchema`：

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

凡触发外部平台真实资金、改价、上下架、发单、退单等 `sideEffect: 'write'` 动作，须在自身 `plugin.sqlite` 中维护幂等写台账（常量导出自 `@ibase/plugin-sdk/runtime` 的 `LEDGER_STATUS`）：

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
- 每次动作调用自动注入并透传 `ctx.traceId` 与 `ctx.requestId`，贯通信号、跨插件能力调用、日志与返回信封 `meta`。

---

## 6. 业务插件源码模块化组织规范

`dist/service.mjs`（或 `dist/service/index.mjs`）仅是交付运行入口，严禁把全部业务逻辑、SQL 与协议适配堆在单一巨石文件中：

- **模式 A（零构建多文件 ESM）**：直接按 `dist/service/{index.mjs,shared/,repositories/,adapters/,modules/}` 拆分，`plugin.json` 设置 `service.entry = "dist/service/index.mjs"`。
- **模式 B（源码分层 + 标准构建器）**：在 `src/` 按层维护并用 `esbuild` / `tsup` / `vite` 编译到 `dist/`，严禁手改 `dist/`。
- 单个模块文件建议控制在 200~400 行以内，职责单一、可独立用 `@ibase/plugin-sdk/testing` 单元测试。

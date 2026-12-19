# Ibase 业务套件开发规范（Spec v3.1）

> 更新：2026-12-14。适用于所有基于 **Ibase Spec v3.1**（向下兼容 Spec v2.2–v2.5）开发的业务插件与套件，配套 `@ibase/plugin-sdk@3.1.0`。
> 专项协议按需深入阅读：[运行期统一契约](plugin-runtime-contract.md) · [规则中心规范 v3.1](rule-center-spec-v3.md) · [统一消息中心与外部通道 SPI](message-and-event-hub-spec.md) · [通用数据集缓存与二次聚合](dataset-cache-and-aggregation-spec.md)。

---

## 1. 技术栈与工程化红线（严禁裸写 `.mjs` 与巨石产物）

1. **统一标准技术栈（全量 TypeScript 工程化）**：
   - **服务端源码（`src/<plugin-id>/`）**：**100% TypeScript（`.ts`）**，通过 Rolldown（`preserveModules: true`）或同等模块化构建器编译为结构化多文件 ESM 目录 **`plugins/<plugin-id>/dist/service/index.mjs`** + `dist/service/{domains,shared,_sdk}/**/*.mjs`。
   - **前端工作台（`src/<plugin-id>/ui/`）**：**React 19 + TypeScript（`.tsx`/`.ts`）+ Vite**，按域 `React.lazy` 拆包编译至 `plugins/<plugin-id>/dist/ui/`。
   - **工程脚本与测试（`scripts/`）**：推荐 **100% TypeScript（`.ts`）**（Node 24 原生直跑 `.ts`，纳入 `tsc --noEmit` 类型检查），**禁止在中大型插件仓中裸写无类型约束的 `.mjs` 业务源码或脚本**。
   - **严禁单文件巨石产物**：中大型业务套件严禁把整个服务端打成单个 `plugins/<id>/dist/service.mjs` 巨型文件；交付包服务入口应为 `dist/service/index.mjs`，模块目录与源码分层一一对应且内联 SDK 路径重映射至 `_sdk/`（零 `node_modules/` 路径段）。
2. **文件规模分级预算与分层红线（Anti-God-File）**：
   - 服务端按 **入口装配（`index.ts`）→ 共享底座（`shared/`）→ 业务域分层（`domains/<domain>/<feature>/{actions,service,repository,types}.ts`）** 组织，禁止跨层循环依赖。
   - **单文件行数分级预算**：推荐所有 `.ts` / `.tsx` / `.css` 文件达到 **1000 行**触发软预警（WARN，不阻断，提醒按职责评估拆分），新增源码严禁超过 **1500 行**硬红线（ERROR，阻断）；存量历史超长文件锁定在仓库基线清单中，**只允许拆小、严禁继续膨胀**。
3. **代码规范 Lint 与打包/热重载自动契约门禁**：
   - **代码静态检查**：插件工作区应配置统一 Linter（推荐 **Biome** `biome.json`）执行 `npm run lint:code`。
   - **打包与热重载自动契约守卫**：`npm run lint:contracts`、`npm run build`（打包阶段）与 `npm run dev`（热重载阶段）均应自动校验契约一致性并在不一致时立即报错提示：
     - 运行时导出 `actions` 与 `plugin.json` `service.actions` 100% 一致；
     - `compatibility.minHostVersion`、读写 `cacheTtlMs` / `cacheTags` / `invalidatesTags` 合法性；
     - 源码 `ctx.messages.publish` 主题与 `contributes.messageTopics[]` 一致、`ruleCenter.events[].topic` 列入 `automation.signals.emits`；
     - `agents[]` 引用的 `promptFile`（≤ 32 KiB）与 `recommendedSkills` 完整存在；
     - 禁止宿主耦合（`ctx.platform.*`）、UI 严格 CSP/零硬编码色、零 `.map`、零 CRLF、文件规模预算以及官方 `ibase-plugin validate` 全量通过。
4. **客户端源码解耦与两阶段研发闭环**：
   - **无需客户端源码或 Electron 环境**：仅需 **Node.js >= 24.0.0**（内置 `node:sqlite` / `node:test`）、预编译桌面客户端安装包（如 `Ibase.exe`）与 `@ibase/plugin-sdk`。
   - **数据与账号隔离**：本地联调必须通过 `IBASE_USER_DATA` 指定隔离目录（如 `.dev-data/`），**严禁污染本机日常使用的客户端数据目录**。
   - **Phase 1（纯 Node 24 离线开发与单测）**：用 `@ibase/plugin-sdk/testing`（内存 SQLite + 路由 Mock Fetch + `ctx.dataset`/`ctx.messages`/`ctx.runtime.rules` 离线模拟 + Kleene 三值规则评估 + `assertRuleCenterContract` / `assertMessageChannelContract` / `assertModelProviderContract` / `assertMcpServerManifestContract` 与 Mock MCP Server）跑通全部逻辑与边界测试。
   - **Phase 2（客户端原地热重载联调）**：源码 watch 编译输出到 `plugins/<id>/dist/` 并同步触发契约守卫，客户端以 `--dev-plugin "<plugins/<id>绝对路径>"` 启动；保存文件后宿主在约 350ms~800ms 内自动热刷新。

---

## 2. 标准目录结构与产物边界

每个业务套件严格区分「开发源码（`src/<id>/`）」与「可发布插件包（`plugins/<id>/`）」：

```text
<workspace>/
├── biome.json                    # 统一代码 Lint 规范（推荐 Biome）
├── src/<plugin-id>/              # 100% TypeScript + React 19 源码，绝不直接作为安装包分发
│   ├── index.ts                  # 服务端动作薄入口（activate / dispose / actions 聚合）
│   ├── shared/                   # 常量、统一信封、SQLite Schema、数据集辅助、风控熔断、HTTP 适配
│   ├── domains/                  # 按业务子域与职责分层（actions / service / repository / types）
│   └── ui/                       # React 19 + TypeScript + Vite 前端工作台源码
├── plugins/<plugin-id>/          # 可直接安装、挂载与 ZIP 打包的纯净 Spec v3.1 产物
│   ├── package.json              # 插件名称、精确 SemVer 版本号、pi.skills / pi.prompts
│   ├── plugin.json               # Spec v3.1 清单（service.entry = "dist/service/index.mjs"）
│   ├── README.md
│   ├── LICENSE
│   ├── dist/
│   │   ├── service/              # 模块化零外部依赖 ESM 服务端目录（零 node_modules；零动作纯 MCP / 纯角色包可省略）
│   │   │   ├── index.mjs         # 服务端入口模块
│   │   │   ├── domains/**/*.mjs  # 与源码一一对应的业务域模块
│   │   │   ├── shared/**/*.mjs   # 共享底座模块
│   │   │   └── _sdk/**/*.mjs     # 内联的 @ibase/plugin-sdk/runtime 零依赖模块
│   │   └── ui/                   # Vite 编译的纯静态 HTML/JS/CSS 产物（无 UI 插件可省略）
│   ├── prompts/*.md              # 角色提示词 / 快捷指令模板（promptFile 相对路径，单文件 ≤ 32 KiB）
│   └── skills/<skill>/SKILL.md   # Agent 可按需加载的领域方法论技能
├── scripts/                      # TypeScript 工程脚本（build / dev / check-contracts / test / doctor / sync）
└── feed-policies.json            # 私有插件源更新策略与最低支持版本配置
```

### 产物纯净度强校验红线
- `plugins/<id>/` 内**严禁包含**：`node_modules/`、`*.map`、`package-lock.json`、`pnpm-lock.yaml`、`yarn.lock`、凭据文件（`auth.json`、`cookies.json`、`credentials.json`、私钥）、明文 Token/Key/Cookie。
- `plugins/<id>/package.json` **严禁声明** `scripts`、`dependencies`、`optionalDependencies`、`bundledDependencies`、`workspaces`。
- 全包所有文本文件（`.mjs`/`.js`/`.json`/`.html`/`.css`/`.md`/`.svg`）**必须使用 LF（`\n`）换行**，确保 ZIP 与 SHA-256 跨平台确定性一致。
- 所有产物必须通过 `ibase-plugin validate plugins/<id>` 校验；跨仓库清单校验规则以 `@ibase/plugin-sdk/contracts/manifest-conformance-fixtures.json` 为唯一真值来源（Single Source of Truth）。

---

## 3. 插件形态选型与 5 类业务插件接入规范

新建插件统一使用 `@ibase/plugin-sdk` 提供的 5 种官方脚手架模板，按业务形态选型（避免强塞冗余 Service 或 UI）：

```bash
ibase-plugin create --template <template> [--with-rule-center] --id <plugin-id> --name "<插件显示名>" --out plugins/<plugin-id>
```

| 形态模板 (`--template`) | 需要 `service` | 需要 `ui` | 核心清单字段 | 典型适用场景 |
| --- | :---: | :---: | --- | --- |
| **`action-suite`** | 是（`on-demand`） | 推荐 | `service.actions[]` + `storage` + `ui` + 可选 `automation.ruleCenter`（加 `--with-rule-center` 一键生成 L2 骨架） | 含本地 SQLite 账本、工作台页面、读写动作与规则中心接入的完整业务套件 |
| **`pure-mcp`** | 可选（仅 `credentialsAction` 需） | 否 | `contributes.mcpServers[]` | 零动作或轻鉴权接入外部 HTTP / `stdio` 原生 MCP 服务 |
| **`model-provider`** | 是（`on-demand`） | 可选 | `contributes.modelProviders[]` + `service.actions[]` | 接入 OpenAI 兼容模型网关、短期令牌签发与额度查询 |
| **`daemon-remote`** | 是（`daemon`） | 可选 | `service.lifecycle: "daemon"` + **`contributes.messageChannels[]` SPI** + `service.remote` + `connectors` | 常驻长连接网关、IM/外部消息通道推送与远程协同审批 |
| **`agent-profile`** | 否 | 否 | `agents[]` + `prompts/*.md` + `skills/*/SKILL.md` | 纯声明式专家角色提示词、领域方法论技能包与路由配置 |

### 3.1 标准 Action 业务套件（`action-suite`）

面向包含本地持久化、业务页面与受控读写动作的完整套件，核心为 `service.actions[]` + React/Vite UI + `ctx.db`（`plugin.sqlite`）。

#### 业务数据同步选型边界（强制）

| 数据场景 | 推荐同步方案 | 严禁红线 |
| --- | --- | --- |
| **低频字典、类目树、账号/连接健康态、小型配置快照** | 轻量 SWR（可选复用 `@ibase/plugin-sdk/swr`，配合合理 TTL 与指纹 Diff） | 严禁用于写前强校验或短期凭据精确过期续期 |
| **订单、流水、任务、商品等大明细表** | 游标/时间窗口增量同步 + `ctx.db` SQLite 复合主键 `UPSERT` | 严禁全量拉取做内存指纹比对，避免 OOM 与上游限流 |
| **不可逆外部写前校验（余额/状态/锁版本）** | **实时强查** + 四态写台账（`not_sent` / `uncertain` / `succeeded` / `rejected`）+ 写后回读 | 严禁读取旧缓存放行写操作；严禁对 `uncertain` 自动重放 |

### 3.2 纯外部原生 MCP 插件（`pure-mcp`）

声明 `contributes.mcpServers[]`（单插件上限 **8** 个）即可**零 `service` / 零 Action** 接入外部原生 MCP Server；仅当需要动态签发端点、请求头或环境变量凭据（配置 `credentialsAction`）时，才需声明最小 `service` 并在 `service.actions` 中注册该动作。

#### `federated` vs `passthrough` 选型表

| `exposure` 模式 | 默认值 | Agent 上下文占用 | 宿主治理能力 | 适用场景 |
| --- | :---: | --- | --- | --- |
| **`federated`** | **默认** | **零上下文膨胀**（经 `ibase_plugin_search` → `describe` → `invoke` 按需发现，单 Server 上限 200 工具） | 统一副作用判定、写审批/预授权护栏、`ToolTraceStore` `traceId` 追踪 | 绝大多数外部业务/查询/写操作 MCP（首选） |
| **`passthrough`** | 否 | 直接透传给外部 Harness 原生挂载 | 生命周期严格绑定插件启用/禁用/卸载（受宿主策略控制） | 强依赖原生 MCP 协议特性（Sampling / Resources / Codemode）的纯工具型 MCP |

#### 三种接入最小示例（静态 HTTP / 动态 `credentialsAction` / `stdio`）

```json
{
  "contributes": {
    "mcpServers": [
      {
        "id": "docs-static",
        "name": "静态 HTTP MCP",
        "transport": "http",
        "exposure": "federated",
        "url": "https://mcp.example.com/v1/mcp",
        "headers": { "X-Client-Source": "ibase" },
        "defaultSideEffect": "read",
        "timeoutMs": 30000
      },
      {
        "id": "biz-dynamic",
        "name": "动态短期凭据 HTTP MCP",
        "transport": "http",
        "exposure": "federated",
        "credentialsAction": "mcp.resolve_credentials",
        "defaultSideEffect": "write",
        "timeoutMs": 30000
      },
      {
        "id": "local-cli",
        "name": "本地 stdio MCP",
        "transport": "stdio",
        "exposure": "federated",
        "command": "node",
        "args": ["./dist/mcp-server.mjs"],
        "env": { "LOG_LEVEL": "warn" },
        "defaultSideEffect": "read"
      }
    ]
  }
}
```

> 使用 `credentialsAction` 时，动作须在 `service.actions` 中声明为 `exposure: "ui-only"`（或按需受控），返回动态 `url` / `headers`（或 `stdio` 的 `env`）与 `expiresAt`，严禁将凭据写入日志。

### 3.3 模型供应商插件（`model-provider`）

通过 `contributes.modelProviders[]`（单插件上限 **8** 个）向基座模型层与统一 `ModelPicker` 贡献 OpenAI 兼容模型供应商，所有引用动作必须在 `service.actions` 中声明：

```json
{
  "contributes": {
    "modelProviders": [
      {
        "id": "gateway-main",
        "name": "统一模型网关",
        "protocol": "openai-compatible",
        "description": "提供 OpenAI 兼容对话推理与实时额度查询",
        "modelsAction": "provider.list_models",
        "credentialsAction": "provider.get_credentials",
        "usageAction": "provider.get_usage"
      }
    ]
  }
}
```

- **短期凭据与内存隔离**：`credentialsAction` 返回 `{ available: true, baseUrl, apiKey, expiresAt, refreshBeforeSeconds? }`，由宿主仅在内存中按 `expiresAt` 自动续期，**绝不落盘，绝不暴露给 Agent 或日志**。
- **优雅降级**：未登录、欠费、停服或无权限时返回 `{ available: false, reason }`，客户端自动将其标记为不可用而不阻断其他供应商；插件禁用或卸载时自动注销供应商并清空内存凭据。

### 3.4 常驻长连接 / 远程协同插件（`daemon-remote`）

面向需维持 WebSocket / 长轮询连接、远程转发宿主事件并回传会话与审批指令的协同插件：

```json
{
  "connectors": [
    {
      "id": "remote-channel",
      "name": "远程协同通道",
      "allowedOrigins": ["https://gateway.example.com"]
    }
  ],
  "service": {
    "entry": "dist/service/index.mjs",
    "lifecycle": "daemon",
    "remote": {
      "events": ["task_progress", "approval_request", "approval_resolved", "question_request", "question_resolved"],
      "controls": ["session", "interaction", "channel_secrets"]
    },
    "actions": [
      { "name": "channel.status", "title": "查看通道连接状态", "sideEffect": "read", "exposure": "ui-only" }
    ]
  }
}
```

- **统一消息通道 SPI（Spec v3.1 首选）**：外部 IM / 邮件 / Webhook 通道插件须通过 `contributes.messageChannels[]`（`listEndpointsAction` / `deliverAction` / `updateDeliveryAction?`）对接宿主统一消息中心路由与免打扰引擎，**严禁在插件内再重复维护推送级别过滤与免打扰时段**（旧 `onHostEvent('notification')` 广播仅保留存量兼容）。
- **安全前提**：凡在 `service.remote.controls` 中声明 `channel_secrets`，**必须**在 `connectors[].allowedOrigins` 显式声明合法 `http://` / `https://` 源白名单（与 `plugin.schema.json` 的 `^https?://` 约束一致）。
- **断线重连与端到端幂等**：内置指数退避重连 + 心跳超时检测；入站消息、远程审批确认与出站投递回执须基于 `deliveryId` / 外部消息 ID 持久化去重。

### 3.5 专家角色 & 技能包插件（`agent-profile`）

纯声明式知识与角色分发包，**可完全省略 `service` 与 `ui`**，通过 `agents[]` + `prompts/<id>.md` + `skills/<id>/SKILL.md` 向所有 Harness 贡献跨引擎专家角色（宿主自动注册为 `plugin:<pluginId>:<agentId>`）：

```json
{
  "agents": [
    {
      "id": "ops-analyst",
      "name": "经营诊断专家",
      "description": "负责多维指标归因、异常巡检与只读复盘建议",
      "promptFile": "prompts/ops-analyst.md",
      "icon": "sparkles",
      "recommendedSkills": ["ops-diagnosis"],
      "preferredHarnessId": "builtin-pi",
      "preferredModelId": "gpt-5.4"
    }
  ]
}
```

- **文件约束**：`promptFile` 须为插件目录内合法相对 `.md` 路径（严禁路径穿越，单文件 ≤ 32 KiB）；配套方法论存放于 `skills/<skill-id>/SKILL.md` 并在 `package.json` 的 `pi.skills` 声明。
- **`preferredModelId` 路由边界**：仅作为推荐偏好模型；若目标模型未配置或不可用，宿主必须平滑回退至用户当前会话/全局默认模型，严禁硬失败阻塞会话。
- **`allowedPlugins` 权限边界**：宿主在角色运行期路由中以 `allowedPlugins` 限定该角色关联调用的业务插件能力范围，严禁静默越权调用未授权插件动作；高风险写动作仍须服从宿主写审批与预授权护栏。

---

## 4. Spec v3.1 核心工程红线

### 4.1 清单、规则中心、数据集缓存与消息契约
- **动作清单与 500 上限**：`service.actions` 声明与导出键名 100% 匹配（零动作纯 MCP / 纯角色包可省略 `service`）；单插件上限 **500** 动作，配合 `summary` / `domains[]` / `domain` / `tags[]` 走宿主 16 个 Meta-MCP 按需发现；`exposure` 明确区分 `'agent'`（必填 `inputSchema`）与 `'ui-only'`。
- **规则中心三档渐进接入（Spec v3.1 权威入口，详见 [rule-center-spec-v3.md](rule-center-spec-v3.md)）**：
  - **L1（零改造）**：已有公开只读动作即可由配置期 AI 探测编排；
  - **L2（推荐）**：通过 `automation.ruleCenter` 声明 `specVersion: 3` 与 4 积木元数据（静态 `staticMetadata` 或动态 `metadataAction` + `ctx.runtime.rules.invalidateMetadata()`），配合 `selectRuleObjects` / `fetchRuleFacts`（4 态 `factStatus`）/ `executeRuleAction` 以及可选 `events[]` 结构化事件；
  - **L3（多端云协同）**：可选注册 `coordination.{verifyRunAction, reportRunAction, syncRuleAction, transferOwnerAction}`；
  - **废弃说明**：Spec v2.5 过渡字段 `automation.monitors[]` 与 `automation.templates[]` 已标记为 **`@deprecated`**（宿主运行期保持向下兼容，**新插件一律改用 `automation.ruleCenter`**）。
- **通用数据集缓存与 3 字段策略（Spec v3.1，详见 [dataset-cache-and-aggregation-spec.md](dataset-cache-and-aggregation-spec.md)）**：
  - 读动作与 `factSources[]` 可按需声明 `cacheTtlMs`、`cacheScope`（`'session' | 'connection'`）、`cacheTags[]`，写动作声明 `invalidatesTags[]` 实现连接级精准 Tag-Epoch 写失效；大结果走 `ctx.dataset.save(...)` 返回轻量 `dataRef`，供本地 0 Token `groupBy` + `ratio` 二次聚合复用。
- **统一消息发布（Spec v3.1 / v3.2.4，详见 [message-and-event-hub-spec.md](message-and-event-hub-spec.md)）**：
  - 服务端通过 `ctx.messages.publish(...)`、隔离插件 UI 通过 `window.ibasePlugin.messages.publish(...)` 向宿主统一消息中心发布消息，并在 `contributes.messageTopics[]` 声明业务主题；`ctx.notify(...)` / `window.ibasePlugin.ui.notify(...)` 仅用于短暂纯知会提示。
  - **强制可执行闭环红线**：凡需要用户感知并处理的告警、待办或异常恢复消息，**必须**声明 `kind: 'actionable'` 并附带至少 1 个（最多 4 个）可执行动作按钮——支持跳转类（`openPage`、`openDockTab`、`openHostView`、`askAi`）与直接处理类（`invokeAction` + 可选 `actionPayload`/`autoResolve: true`、`openConnectionLogin`），**严禁**只发纯文本 `ui.notify` 或无动作 `notice`。直接处理写动作完整受宿主写风控分层（`trusted-risk-tiered`）、`supportsDryRunPreview` 预演确认与只读模式保护，绝不绕过宿主确认护栏。
- **外部原生 MCP、模型供应商与跨引擎角色**：`contributes.mcpServers[]`（上限 8，默认 `federated`）、`contributes.modelProviders[]`（上限 8，内存短期凭据）与 `agents[]`（上限 8，`promptFile` ≤ 32 KiB）详细约束见 [plugin-runtime-contract.md](plugin-runtime-contract.md)。
- **操作指南文档基座契约（`contributes.docs[]`）**：
  - 插件可在 `plugin.json` 中通过 `contributes.docs[]` 声明最多 **24** 篇 Markdown 使用指南，每篇字段：`id`（`^[a-z0-9][a-z0-9._-]{1,47}$`，插件内唯一）、`title`（1..64 字符）、`path`（插件根目录内合法相对 `.md` 路径，禁止 `..` 越界，单文件 ≤ 256 KiB），可选 `summary`（≤ 180）、`group`（≤ 40）、`order`（0..999）、`audience`（`'user' | 'admin' | 'developer'`，默认 `'user'`）、`keywords`（最多 12 项，每项 ≤ 32）。
  - 文档内支持标准 GFM Markdown 与相对路径静态配图（`.png`/`.jpg`/`.jpeg`/`.webp`/`.gif`/`.svg`，须位于插件根目录内），宿主操作指南基座自动渲染并支持侧边栏浏览器与系统浏览器打开；未显式声明 `docs[]` 的插件由宿主自动按清单合成「功能概览」并探测 `docs/guide.md` / `README.md` 兜底。
  - `ibase-plugin validate` 会强校验 `contributes.docs[]` 路径合法性、文件存在性与 256 KiB 体积上限。

### 4.2 插件 UI 技术栈分层、视觉与安全红线（严格 CSP + 宿主主题一致）

- **源码技术栈分层**：
  - 轻量设置/扫码页（Tier 1）：原生 HTML+JS 或 React 19 + Vite；
  - 多 Tab 业务工作台 / 下钻页（Tier 2）：统一采用 **React 19 + TypeScript + Vite**，并配置 `base: './'`、`build.assetsInlineLimit: 0`、`build.modulePreload: false`、`build.cssMinify: false`、`build.sourcemap: false`、`build.emptyOutDir: true`，JSX 禁止 `style={{ ... }}`。
- **宿主样式与标准控件接入**：每个 HTML 入口必须加载同源 `/_host/kit.css` 与 `/_host/i18n.js`；涉及定时/周期配置时须加载 `/_host/controls.js` 并复用宿主零依赖 Web Component **`<ibase-schedule-picker>`**（自动同步主题与简洁/专业双态，禁止在插件内自写 Cron 表单）。
- **禁止硬编码颜色**：CSS 中严禁出现 `#xxx`、`rgb(...)`、`rgba(...)`、`hsl(...)`、`hsla(...)`，一律使用宿主提供的 `--ib-*` 语义 Token，确保明/暗主题与窗口材质自动一致。
- **透明容器**：页面根容器保持透明背景，服从宿主窗口材质。
- **宽屏自适应布局**：宿主宽屏下「AI 助手」默认右侧停靠分栏（`<webview>` 宽度随停靠面板动态伸缩）；数据表格/多栏工作台型插件页面禁止写死较窄的 `max-width` 居中（推荐 `width: 100%` 流式铺满或 `max-width >= 1680px`），仅单栏表单/设置/阅读类页面限制 `960px–1120px` 阅读宽度。
- **严格 CSP**：HTML 中严禁内联 `<script>...</script>`、严禁 `<style>...</style>`、严禁 `on*=` 内联事件处理器、严禁 `style="..."` 内联样式属性。
- **远程/私有图片渲染规范**（`img-src 'self' ibase-plugin: data:`）：禁止直接 `<img src="http(s)://...">`；公网无鉴权 HTTPS 图片走宿主防 SSRF 代理 `ibase-plugin://<pluginId>/_proxy/img?url=<encodeURIComponent(httpsUrl)>`，私有内网或需鉴权图片由插件 `exposure: 'ui-only'` 只读动作校验同源与 `image/*` MIME 后返回 `data:image/...;base64,...`。
- **动作合法性**：前端 `invokeAction('<name>', ...)` 调用的动作名必须全部在 `plugin.json` 中声明；只读查询严禁误调写动作（防止加载页面弹出写审批）。
- **页面体验原则**：面向业务用户展示真实业务指标与一键 AI 辅助入口，禁止暴露原始内部字段或技术术语。
- **全局输入框工具栏槽位边界（`composer.toolbar`）**：
  - `composer.toolbar` 属于全局会话输入区，**仅限跨工作区通用输入增强插件使用**（如语音输入、提示词润色/翻译、OCR 截图、隐私/检索开关等）；宿主强制限制单插件在全局工具栏最多外露 **1** 个一级图标，并支持插件声明 `defaultVisible: false` 及用户在「设置 → 菜单管理 → 输入框工具栏插件」独立开关显隐。
  - **垂直业务套件（ERP / 电商 / 财税 / CRM 等）严禁占用 `composer.toolbar`**：高频业务快捷指令须声明为 `prompts/*.md`（通过 `/` 斜杠命令在任意工作区按需呼出），并在插件专属页面或「AI 助手」中提供上下文快捷入口。

### 4.3 服务端运行、持久化、进程护栏与网络边界（Spec v3.1）
- **自主联网与自管凭据边界**：
  - **放开插件自主联网与自管凭据（v2.3 已彻底移除 `service.platformAccess` 与 `ctx.platform.*`）**：插件可在自身服务进程中直接连接自有云服务或第三方业务 API（HTTP/WebSocket）并自行维护业务凭据与会话；模型供应商接入统一走 `contributes.modelProviders[]`。
  - **`ctx.connections.fetch(...)` 作为可选便利能力**：适用于需要复用宿主嵌入式浏览器托管会话 Cookie（受 `connectors[].allowedOrigins` 域名白名单与可选 `cookieAccess` 约束）的场景，不再作为所有带登录态请求的唯一出口。
  - **凭据自律底线（强制）**：严禁将任何 Cookie / Token / Secret / API Key 明文写入日志（含 `ctx.log` 与 `console`）或泄露至 Agent 上下文、响应正文与 `error.details`；插件登出或卸载时须主动清理本地敏感状态。
- **`PluginServiceHost` 运行期护栏（Spec v2.4）**：
  - **V8 堆内存上限**：服务子进程强制施加 `--max-old-space-size`（默认 **512 MiB**），防止单插件内存泄漏影响宿主稳定性；
  - **`on-demand` 崩溃循环熔断**：短时间连续异常退出自动触发熔断并返回 `IBASE_PLUGIN_CRASH_LOOP`；
  - **`daemon` 指数退避恢复**：常驻服务异常退出后按指数退避策略重启；
  - **进程健康诊断导出**：宿主记录各插件服务进程健康指标与熔断状态，支持统一纳入脱敏诊断包导出。
- **持久化**：结构化业务数据一律使用 `ctx.db`（宿主隔离的 `plugin.sqlite`）并显式维护 `schemaVersion` 迁移；轻量配置使用 `ctx.kv`（`ctx.storage`）。严禁直接读写宿主目录或其他插件数据库。
- **写操作四态台账**：所有外部不可逆写操作必须支持 `idempotencyKey`，落库标准四态台账（`@ibase/plugin-sdk/runtime` 导出的 `LEDGER_STATUS`：`not_sent` / `uncertain` / `succeeded` / `rejected`）并执行写后回读校验；结果未知或超时标记为 `uncertain` 留人工/回查复核，**严禁自动重放 `uncertain`**。
- **风控硬熔断**：命中验证码/登录失效时立即返回 `CAPTCHA_REQUIRED` / `AUTH_EXPIRED` 且 `retryable: false`，进入连接冷却熔断，严禁循环重试。
- **指标数据 Fail-Closed**：多源指标缺失或过期时显式标记 `decisionSafe: false` 与缺失项，**严禁静默补 0**。

### 4.4 跨插件协作边界
- 业务套件之间**禁止源码级耦合或直接互读数据库**，仅通过宿主 **`ctx.runtime.capabilities.listAvailable()` / `query()` / `invoke()`** 动态探测与受控调用，并通过 **`ctx.runtime.signals.emit()`** 发布轻量事实信号；未安装协作插件时必须**优雅降级**并明确提示当前口径范围。

---

## 5. 版本号与私有插件源发布规范

### 5.1 语义化版本号（SemVer）
- 严格遵守 SemVer（`PATCH` 缺陷修复 / `MINOR` 向下兼容新能力 / `MAJOR` 破坏性变更）；同一 `pluginId + version` 发布后**禁止原地覆盖**。
- 如依赖客户端新增宿主能力，必须在 `plugin.json` 中声明 `compatibility.minHostVersion`。

### 5.2 私有源更新策略（`feed-policies.json`）

| `updatePolicy` | 客户端行为 | 适用场景 |
| --- | --- | --- |
| `optional` | 扩展中心静默展示“有新版可更新”，不打扰工作流 | 小优化、非关键 UI 调整 |
| `recommended` | 顶部展示柔和升级提示横幅 + 导航角标，可一键更新或稍后提醒 | 常规功能迭代、体验改进 |
| `required` | 顶部常驻高可见红色强更横幅，新触发动作会被宿主拦截（`IBASE_PLUGIN_UPDATE_REQUIRED`），在途任务安全结束 | 接口破坏性变化、高危缺陷、合规/风控修复 |

- **`minSupportedVersion` 底线机制**：当本地版本 `< minSupportedVersion` 时，无论 `updatePolicy` 为何值，客户端均自动升级为强制更新（`required`）。

---

## 6. 上线与提交前必检清单（DoD）

1. `npm run typecheck`：业务源码、UI 与工程脚本全量 TypeScript 类型检查 0 错误；
2. `npm run lint`：代码规范 Lint（如 Biome）与 Spec v3.1 契约/文件规模预算（1000 行软预警 / 1500 行硬红线）检查 0 错误；
3. `npm run build`：完整重新编译模块化服务目录 `dist/service/`（严禁巨型单文件 `dist/service.mjs`）与 UI 产物 `dist/ui/`，并自动通过契约一致性校验，无手改 `dist/` 漂移；
4. `npm test`：全部离线单测通过（含 UI CSP / Token / LF 检查与 Spec v3.1 官方契约断言：`assertRuleCenterContract` / `assertMessageChannelContract` / `assertModelProviderContract` / `assertMcpServerManifestContract`）；
5. `ibase-plugin validate plugins/<id>` 返回 `VALID`；
6. `plugins/<id>/package.json` 版本号已递增且 `plugin.json` 已更新 `changelog` 与 `compatibility.minHostVersion`；
7. 若发布私有源，已更新 `feed-policies.json` 并验证 `ibase-plugin build-feed` 产出合法 `catalog.json` 与 SHA-256 ZIP。

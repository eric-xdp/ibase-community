---
name: ibase-plugin-dev
description: Ibase Spec v3.2（含 v3.2.4，兼容 v2.2–v3.1）业务套件研发与打包规范：5 类插件形态脚手架（action-suite[--with-rule-center]/pure-mcp/model-provider/daemon-remote/agent-profile）、规则中心 L1–L3 四积木元数据与 SOP 内核（sopTemplates/sopProvider/delta_since_last_action）、人话写审批（approvalFields/previewDiff/supportsDryRunPreview）、6 类 ibase-card 业务卡片与 Creator Mode、通用数据集 3 字段缓存策略（cacheTtlMs/cacheScope/cacheTags↔invalidatesTags）与 ctx.dataset 二次聚合、统一消息中心 kind:'actionable' 可执行动作（invokeAction/openConnectionLogin/openHostView/askAi）与 contributes.messageChannels[] 外部通道 SPI、contributes.docs[] 操作指南契约、`<ibase-schedule-picker>` 调度组件、500 动作与 20 个 Meta-MCP 发现/外部 MCP 联邦/模型供应商/跨引擎角色、React/Vite UI 严格 CSP 与 --ib-* Token、四态写台账与 PluginServiceHost 护栏、--dev-plugin 350ms 热重载联调与 @ibase/plugin-sdk@3.2.4 离线契约单测；开发、修改、调试或校验任何 Ibase 业务插件时使用。
---

# Ibase 业务套件开发规范（Spec v3.2 / v3.2.4）

## 适用范围与前置

- 适用于所有 **Ibase Spec v3.2**（含 **v3.2.4** 增量契约，向下兼容 Spec v2.2–v3.1）业务插件与套件，配套 **`@ibase/plugin-sdk@3.2.4`**。
- **无需客户端源码或 Electron 环境**：仅需 **Node.js >= 24.0.0**、预编译桌面客户端（如 `Ibase.exe`）与 `@ibase/plugin-sdk`。
- 开工前按需读取当前仓库的 `.ai/business-suite-development.md`、`.ai/plugin-runtime-contract.md`、`.ai/rule-center-spec-v3.md`、`.ai/sop-and-rule-engine-v32-spec.md`、`.ai/message-and-event-hub-spec.md`、`.ai/dataset-cache-and-aggregation-spec.md`、`.ai/creator-mode-spec.md`，以及目标插件的 `plugins/<id>/plugin.json` 与 `package.json`。

## 1. 插件形态选型与 5 类 `--template` 脚手架

按业务形态选择最轻量的 Spec v3.2 模板，避免硬塞无用的 Service 或 UI：

```bash
ibase-plugin create --template <template> [--with-rule-center] --id <plugin-id> --name "<插件显示名>" --out plugins/<plugin-id>
```

| `--template` | 需要 `service` | 需要 `ui` | 核心清单与接入要点 |
| --- | :---: | :---: | --- |
| **`action-suite`**（默认） | 是（`on-demand`） | 推荐 | `service.actions[]`（含 `approvalFields` / 3 字段缓存）+ UI + SQLite（`ctx.db`）；加 **`--with-rule-center`** 一键生成 Spec v3.2 规则中心 L2 骨架（4 积木 + `rules.selectObjects` / `rules.fetchFacts` + 可选 `sopTemplates` / `sopProvider`） |
| **`pure-mcp`** | 仅 `credentialsAction` 需 | 否 | 零 `service` / 零 Action 通过 `contributes.mcpServers[]` 接入外部 HTTP / `stdio` MCP；默认 `exposure: "federated"`（零上下文膨胀），高级原生特性场景可选 `passthrough` |
| **`model-provider`** | 是（`on-demand`） | 可选 | `contributes.modelProviders[]` 声明 `modelsAction` / `credentialsAction` / `usageAction?`；短期凭据仅存宿主内存按 `expiresAt` 续期，未授权返回 `available: false` 优雅降级 |
| **`daemon-remote`** | 是（`daemon`） | 可选 | `service.lifecycle: "daemon"` + **`contributes.messageChannels[]` SPI**（`listEndpointsAction` / `deliverAction` / `updateDeliveryAction?`）+ `service.remote` + `connectors[].allowedOrigins` + 指数退避重连与幂等去重 |
| **`agent-profile`** | 否 | 否 | `agents[]` + `prompts/<id>.md` + `skills/<id>/SKILL.md`（无 Service/UI）；`preferredModelId` 不可用平滑回退，`allowedPlugins` 限定路由边界 |

## 2. 源码与产物边界（严禁混放）

- `src/<id>/`：模块化服务端源码（`index.mjs`、`shared/`、`modules/`）+ React/TypeScript/Vite UI 源码（`ui/`）。
- `plugins/<id>/`：纯净可发布的 Spec v3.2 插件包（`package.json`、`plugin.json`、`dist/service.mjs` 或 `dist/service/index.mjs`、`dist/ui/*`、可选 `prompts/*.md`、`skills/*/SKILL.md`）。
- **严禁手改 `plugins/<id>/dist/`**；`plugins/<id>/` 内严禁出现 `node_modules/`、`*.map`、锁文件、凭据/Cookie/私钥；`plugins/<id>/package.json` 严禁含 `scripts`、`dependencies`、`optionalDependencies`、`bundledDependencies`、`workspaces`；所有文本文件必须 **LF (`\n`)** 换行。
- 跨仓库清单校验规则以 `@ibase/plugin-sdk/contracts/manifest-conformance-fixtures.json` 为唯一真值来源。

## 3. Spec v3.2 九条核心红线

1. **Manifest、500 动作与 20 元工具 Meta-MCP 总线**
   - `service.actions`（上限 **500**）声明与导出键名 100% 一致；每个动作显式声明 `exposure: 'agent' | 'ui-only'` 与 `inputSchema`，补充 `summary` / `domains[]` / `domain` / `tags[]` 供 `ibase_plugin_search → describe → connections → invoke` 精准召回（20 个固定元工具涵盖插件发现与执行 5、数据集读写聚合 2、角色与技能 4、待办与引擎能力 2、子代理协同 3、规则与 SOP 2、Creator Studio 2）。
   - `contributes.mcpServers[]`（上限 8，默认 `federated`）、`contributes.modelProviders[]`（上限 8）、`contributes.docs[]`（上限 24 篇相对 `.md` 使用指南，单文件 ≤ 256 KiB，禁止 `..` 越界）、`agents[]`（上限 8，`promptFile` ≤ 32 KiB）均须符合 Schema 与 `ibase-plugin validate` 边界。
2. **规则中心 L1–L3 与自动化方案（SOP）内核（`automation.ruleCenter`）**
   - **新插件一律用 `automation.ruleCenter`**（`specVersion: 3`），**严禁再为新插件编写 `@deprecated` 的 `monitors[]`/`templates[]`**。
   - **L2 核心**：静态 `staticMetadata` 或动态 `metadataAction`（模型/口径变化时调 `ctx.runtime.rules.invalidateMetadata(reason?)` 触发宿主完整性守护）+ 4 积木（`objectTypes` + 标准 `linkKeys` / `factSources` + `bounds` / `actions` / 可选 `presets`）+ `selectRuleObjects` / `fetchRuleFacts`（4 态 `factStatus` 严格 Fail-Closed）/ `executeRuleAction`；事件触发声明 `events[]`（`topic`/`objectType`/`fields`）；支持动作锚点模式 `delta_since_last_action` 与对象级防失控台账。
   - **SOP 资产与团队模板库（v3.2）**：轻量插件可在 `staticMetadata.sopTemplates[]`（上限 16 个）内置开箱 SOP 模板；具备企业后台的插件可声明 `sopProvider`（`listAction` / `getAction` / `publishAction?` / `checkUpdatesAction?`），支持四态非对称生命周期（`active` / `draining` / `paused` / `archived`）、三层分离 3-Way Merge 热升级与蓝绿切流。
   - **L3 多端协同（可选）**：声明 `coordination.{verifyRunAction, reportRunAction, syncRuleAction, transferOwnerAction}`，分页/聚合内聚插件，调度/三态/恒达标/Outbox 补传全部由宿主托管。
3. **人话写审批（`approvalFields` / `previewDiff` / `supportsDryRunPreview` · SDK 3.2.4）与四态写台账（`LEDGER_STATUS`）**
   - 写动作（`sideEffect: 'write'`）声明 `riskLevel?: 'low' | 'medium' | 'high'`，并通过 **`service.actions[].approvalFields[]`**（上限 8 项，`{ field, label, valueLabels?, unit? }`，值映射上限 32 项，禁声明敏感字段）提供静态人话映射；支持声明 **`supportsDryRunPreview: true`** 启用宿主托管写前预演（弹窗前先以 `dryRun: true` 拉取结构化 `previewDiff`），`previewDiff` 支持 `title` / `summary`、`changes[]`（`beforeLabel`/`afterLabel` 与 `{ value, label }`）与 `displayFields[]`（上限 8 项），让审批主视图只讲清晰业务人话、技术字段自动折叠至「查看技术详情 ▾」。
   - 不可逆写操作须支持 `idempotencyKey` + `plugin.sqlite` 四态台账（`not_sent` / `uncertain` / `succeeded` / `rejected`）+ 写后回读，**严禁自动重放 `uncertain`**。
   - 命中登录失效/验证码立即返回 `AUTH_EXPIRED` / `CAPTCHA_REQUIRED`（`retryable: false`）硬熔断；缺数返回 `DATA_UNAVAILABLE` / `decisionSafe: false`，严禁静默补 0。
4. **通用数据集复用与 3 字段缓存策略（`ctx.dataset` + Tag-Epoch）**
   - 读动作或 `factSources[]` 按数据性质声明最多 3 个可选字段：`cacheTtlMs`（`0` 禁复用，或 `10_000..604_800_000`）、`cacheScope`（`'session' | 'connection'`）、`cacheTags[]`（≤ 8 个）；对应写动作声明 `invalidatesTags[]` 实现连接级精准写失效（历史报表不配 `cacheTags` 天然免疫写操作）。
   - 大结果落盘走 `ctx.dataset.save(...)` 返回轻量 `dataRef`（绕开 256 KiB RPC 上限），由宿主 `ibase_data_query` / `ctx.dataset.query` 做 0 Token `groupBy` + `ratio` 二次聚合与四重自动清理；**比率指标禁止对率值做 `avg`，必须保留分子/分母列用 `op: 'ratio'` 重算**。
   - `@ibase/plugin-sdk/swr` 仅限低频字典/健康态/小快照，严禁用于大明细表、写前强校验、短期凭据精确过期或实时 Push 流。
5. **对话内富交互卡片（`ibase-card`）与 Creator Mode 纪律**
   - 支持 6 类声明式业务卡片（`kpi` / `table` / `form` / `playbook` / `detail` / `list`），其中 `table`/`list` 支持绑定 `datasetRef` 零幻觉直读，按钮与批量动作支持 `directAction` 零模型往返直调（写动作仍由宿主独占审批把关）。
   - Creator Mode 遵循 `ibase_studio_inspect` → `ibase_studio_apply`（强 `confirm: true` 门控）→ 暂存区双门禁预检 → 350ms 热挂载实测闭环，首个交付物必须是直接热挂载的最小可运行真实插件，严禁产出脱离宿主的假预览壳子。
6. **统一消息中心（`ctx.messages.publish` / `window.ibasePlugin.messages.publish`）与外部通道 SPI（`contributes.messageChannels[]`）**
   - 凡需用户感知并处理的告警、待办或异常恢复消息，**必须**使用 `kind: 'actionable'` 并附带 **1–4 个**可执行动作按钮（`PLUGIN_MESSAGE_ACTION_KINDS`：跳转类 `openPage` / `openDockTab` / `openHostView` / `askAi`，直接处理类 `invokeAction` + 可选 `actionPayload`/`autoResolve: true`、`openConnectionLogin`）；**严禁**只发纯文本 `ui.notify` 或无动作 `notice`（无动作 `actionable` 会被宿主与 SDK 单测直接拦截）；`invokeAction` 写动作完整受 `readonly`、`trusted-risk-tiered` 与 `supportsDryRunPreview` 护栏保护。
   - 外部 IM/推送通道插件统一实现 `contributes.messageChannels[]` SPI（`listEndpointsAction` / `deliverAction` / `updateDeliveryAction?`），**严禁在通道插件内再重复实现推送级别过滤与免打扰时段**（统一收口宿主「消息中心 → 通知与推送」）。
7. **UI 技术栈、`<ibase-schedule-picker>`、视觉与严格 CSP**
   - Tier 1 极简设置页可用轻量 HTML+JS；Tier 2 业务工作台/多 Tab/表格统一用 **React 19 + TypeScript + Vite**（`base: './'`、`assetsInlineLimit: 0`、`modulePreload: false`、`sourcemap: false`、`cssMinify: false`、`emptyOutDir: true`；JSX 禁 `style={{...}}`）。
   - 加载 `/_host/kit.css` 与 `/_host/i18n.js`；**涉及定时/周期配置必须加载 `/_host/controls.js` 并复用 `<ibase-schedule-picker>`**（严禁手写 Cron 表单）；UI 侧跳转宿主白名单视图优先用 `window.ibasePlugin.ui.openHostView(...)`。
   - CSS 严禁硬编码 `#xxx` / `rgb()` / `rgba()` / `hsl()`，一律使用 `--ib-*` Token；HTML 严禁内联 `<script>` / `<style>` / `on*=` / `style="..."`；远程公网 HTTPS 图片走 `/_proxy/img?url=...`，内网/鉴权图片走只读 `ui-only` 动作转 `data:` URI；UI 文案统一称 **「AI 助手」** 与 **「经营看板」**（严禁使用分裂旧称）。
8. **自主联网、凭据自律与 `PluginServiceHost` 护栏**
   - 插件在服务端进程内可自主联网与自管凭据（`service.platformAccess` 与 `ctx.platform.*` 已彻底移除）；`ctx.connections.fetch` 为可选的托管浏览器 Cookie 便利能力；严禁任何凭据进日志、Agent 上下文或 `error.details`。
   - 服务子进程受 V8 堆内存硬上限（默认 512 MiB）、`on-demand` 崩溃熔断（`IBASE_PLUGIN_CRASH_LOOP`）与 `daemon` 指数退避恢复保护。
9. **跨插件松耦合协作**
   - 仅通过 `ctx.runtime.capabilities.*`、`ctx.runtime.signals.emit()` 与标准 `linkKeys`（参考 `@ibase/plugin-sdk/contracts/cross-plugin.v1.json`）松耦合协作，未安装协作插件时优雅降级。

## 4. 标准两阶段研发工作流

### Phase 1：离线开发与全量自测（Node 24）
```powershell
# 按形态新建脚手架（加 --with-rule-center 自动生成 Spec v3.2 L2 规则中心骨架）
npx ibase-plugin create --template action-suite --with-rule-center --id <plugin-id> --name "<插件名>" --out plugins/<plugin-id>

npm run typecheck
npm run build
npm test
npx ibase-plugin validate plugins/<plugin-id>
```
- 单元测试统一使用 **`@ibase/plugin-sdk/testing`**（100% 脱离客户端源码）：
  - 基础与 v3.2 运行态模拟：`createMemorySqliteDb`、`createRouteFetchMock`、`evaluateTriStateStandalone`、`invokeActionWithContract`、`createPluginServiceContext`（自带 `ctx.dataset` 标签失效与 `ratio` 聚合模拟、`ctx.messages.publish` spy、`ctx.runtime.rules.invalidateMetadata` spy）
  - 离线契约断言助手：**`assertRuleCenterContract`**、**`assertSopProviderContract`**、**`assertMessageChannelContract`**、**`assertModelProviderContract`**、**`assertMcpServerManifestContract`**、**`createMockMcpHttpServer`**

### Phase 2：本地客户端 350ms 热重载联调
```powershell
# 终端 A：源码 watch 编译并原子同步到 plugins/<id>/dist/
npm run dev

# 终端 B：隔离用户目录启动客户端并原地挂载插件
$env:IBASE_USER_DATA = (Resolve-Path .\.dev-data).Path
Ibase.exe --dev-plugin (Resolve-Path .\plugins\<plugin-id>).Path
```

## 5. 版本升级与私有源打包检查（DoD）

1. 按 SemVer 递增 `plugins/<id>/package.json` 版本号（禁止原地覆盖已发版本），并在 `plugin.json` 更新 `changelog`（依赖新客户端特性时设置 `compatibility.minHostVersion`）。
2. `npm run typecheck`、`npm run build`、`npm test`、`ibase-plugin validate plugins/<id>` 全部通过。
3. 如发布私有插件源，更新 `feed-policies.json`（`optional` / `recommended` / `required` 及 `minSupportedVersion`）后执行 `ibase-plugin build-feed`，验证 `catalog.json` 与产物 SHA-256。

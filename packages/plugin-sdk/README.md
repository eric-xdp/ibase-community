# `@ibase/plugin-sdk` — Ibase 业务插件官方契约与开发工具包（Spec v3.1）

> **设计原则（对标 Magpie / VS Code / Obsidian）**：
> - **零客户端源码依赖**：外部开发者无需拉取或接触 `ibase-client` 源码；
> - **绝不维护“假宿主模拟器”**：发行版 Ibase 客户端二进制本身就是唯一真运行时，通过 `Ibase.exe --dev-plugin <目录>` 原地热重载联调；
> - **清晰的两阶段开发流**：阶段一纯 Node 24 离线编码 + 单测 + 静态门禁；阶段二安装版客户端实机热重载验收。

---

## 1. 快速开始（两阶段标准流程）

### 阶段一：零客户端离线开发、单测与门禁（仅需 Node 24）

```bash
# 0. 团队 / 第三方开发者一键初始化完整插件工作区（含 dev.ps1/dev.sh、feed 策略模板与首个示例插件）
ibase-plugin init-workspace ./my-plugin-workspace --name "我的插件工作区" --first-plugin my-biz-suite --first-name "我的业务套件"

# 1. 按插件形态一键生成合规骨架（支持 5 种 --template 模式，默认 action-suite；加 --with-rule-center 自动生成 Spec v3.1 L2 规则中心骨架）
ibase-plugin create --template action-suite --with-rule-center --id my-biz-suite --name "我的业务套件" --domain general --out ./my-biz-suite

# 其他 4 类官方形态模板：
# ibase-plugin create --template pure-mcp       --id my-mcp-bridge   --name "外部 MCP 接入" --out ./my-mcp-bridge
# ibase-plugin create --template model-provider --id my-model-gw     --name "模型供应商"     --out ./my-model-gw
# ibase-plugin create --template daemon-remote  --id my-remote-gw    --name "远程协同与消息通道" --out ./my-remote-gw
# ibase-plugin create --template agent-profile  --id my-role-pack    --name "专家角色技能包" --out ./my-role-pack

# 2. 编写分模块业务服务与单元测试（使用 @ibase/plugin-sdk/runtime 与 @ibase/plugin-sdk/testing）
node --test ./tests/*.test.mjs

# 3. 执行交付前全量硬门禁校验（与宿主/官方仓校验对齐：connectors、slots、remote、inputSchema、LF、秘钥扫描）
ibase-plugin validate ./my-biz-suite

# 4. 打包确定性发布 ZIP（零依赖纯 Node 24 ZIP_STORED，校验不通过自动阻断）
ibase-plugin pack ./my-biz-suite --out ./my-biz-suite-0.1.0.zip

# 5. 构建私有插件源 catalog.json 与 ZIP 制品（支持 optional / recommended / required 强制更新策略）
ibase-plugin build-feed --dir ./plugins --base-url https://api.example.com/v1/plugins/artifacts --out ./dist-feed/catalog.json --policy-file ./feed-policies.example.json
```

### 阶段二：安装版客户端真机热重载联调（无需客户端源码）

```bash
# 方式 A：通过 CLI 自动拉起已安装的 Ibase 客户端并挂载本地目录
ibase-plugin dev ./my-biz-suite

# 方式 B：直接向已安装的 Ibase 客户端传参（支持同时挂载多个本地插件，已运行时自动热挂载）
Ibase.exe --dev-plugin "D:\work\my-biz-suite"
```

启动后客户端会自动开启本会话开发者模式与 **350ms 防抖热重载**：
- 改完代码保存（React 套件配合 `vite build --watch` 输出到 `dist/`），客户端自动重载服务进程与页面代次；
- 实时查看日志：进入 **系统设置 → 通用 → 诊断与日志 → 运行诊断与日志**，按插件过滤查看 `ctx.log`（含 `action` 与 `traceId`）；
- 查看落盘日志：进入 **系统设置 → 通用 → 存储位置** 一键打开 `<安装目录>/log/plugins/<pluginId>/service-YYYY-MM-DD.jsonl`（与客户端自身 `log/client/` 完全物理隔离）。

---

## 2. 5 类插件脚手架模板（`ibase-plugin create --template`）

| `--template` | 需要 `service` | 需要 `ui` | 生成骨架重点 |
| --- | :---: | :---: | --- |
| **`action-suite`**（默认） | 是（`on-demand`） | 推荐 | 模块化 `dist/service/`、`service.actions[]`（含 3 字段缓存示例）、SQLite Schema、10 类错误码与四态写台账；支持 `--with-rule-center` 一键生成 Spec v3.1 规则中心 L2 骨架 |
| **`pure-mcp`** | 仅 `credentialsAction` 需 | 否 | 零动作纯外部原生 MCP 骨架（`contributes.mcpServers[]`，默认 `exposure: "federated"`） |
| **`model-provider`** | 是（`on-demand`） | 可选 | `contributes.modelProviders[]` + `modelsAction` / `credentialsAction` / `usageAction` 与 `available: false` 降级 |
| **`daemon-remote`** | 是（`daemon`） | 可选 | `service.lifecycle: "daemon"` + **`contributes.messageChannels[]` SPI** + `service.remote` + `connectors[].allowedOrigins` + 断线指数退避重连骨架 |
| **`agent-profile`** | 否 | 否 | 纯声明式角色与技能包（`agents[]` + `prompts/<id>.md` + `skills/<id>/SKILL.md`，零 Service/UI） |

---

## 3. 包导出清单

| 导入路径 | 用途 |
| --- | --- |
| `@ibase/plugin-sdk/runtime` | 零依赖运行期 Helper（可安全打包进 `dist/service.mjs`）：`CONTROL_ERROR_CODES`（10 类）、`LEDGER_STATUS`（四态写台账）、`RULE_FACT_STATUS`、`PLUGIN_MESSAGE_ACTION_KINDS`（6 类消息可执行动作）、`STANDARD_RULE_LINK_KEYS`、`okEnvelope`、`errEnvelope`、`okRuleObjects`、`okRuleFacts`、`okRuleVerifyProceed/Skip/Stale`、`classifyError`、`normalizePagination`、`getPluginLogger`、`validateActionParamsAgainstSchema` |
| `@ibase/plugin-sdk/swr` | 零依赖可选轻量 SWR 后台同步协调器（`inFlight` 去重、分级 TTL、结构指纹 Diff、失败退避），**仅限低频字典、类目树、账号/连接健康态与小型只读快照** |
| `@ibase/plugin-sdk/testing` | 100% 脱离 `clientRoot` 的 Node 24 测试底座：`createMemorySqliteDb`、`createRouteFetchMock`、`evaluateTriStateStandalone`、`invokeActionWithContract`、`createPluginServiceContext`（含 `ctx.dataset` / `ctx.messages.publish` / `ctx.runtime.rules.invalidateMetadata` 离线模拟），以及契约助手 **`assertRuleCenterContract`**、**`assertMessageChannelContract`**、**`assertModelProviderContract`**、**`assertMcpServerManifestContract`**、**`createMockMcpHttpServer`** |
| `@ibase/plugin-sdk/i18n` | 零依赖中英双语运行期桥接（与宿主 `/_host/i18n.js` 实时联动） |
| `@ibase/plugin-sdk/schema/plugin.schema.json` | `plugin.json` 标准 JSON Schema（Draft 2020-12，Spec v3.1，兼容 v2.2–v2.5），为 VS Code / JetBrains 提供实时补全与红线校验 |
| `@ibase/plugin-sdk/contracts/cross-plugin.v1.json` | 100% 行业中立的跨插件轻信号主题、标准 `linkKeys` 与能力桥契约示例（保留 `ecommerce.v1.json` 向下兼容别名） |
| `@ibase/plugin-sdk/contracts/manifest-conformance-fixtures.json` | 跨仓库（Node CLI / Python 校验器 / `ibase-client` 宿主）共享的规范一致性测试夹具集（Spec v3.1） |

### `@ibase/plugin-sdk/swr` 严格使用边界

- **允许**：低频字典、类目/分组目录、账号与连接健康态、小型只读配置快照。
- **严禁**：
  1. **写前强一致校验**（外部不可逆写操作前必须实时强查 + 四态台账）；
  2. **OAuth 令牌 / 短期凭据精确过期续期**（必须严格按 `expiresAt` / `refreshBeforeSeconds` 精准刷新）；
  3. **大明细表全量指纹比对**（订单/流水/任务等大表必须走游标/时间窗口增量同步 + `ctx.db` SQLite 复合主键 `UPSERT`）；
  4. **实时 Push 事件流**（WebSocket / SSE / 常驻长连接推送严禁退化为轮询 SWR）。

### v2.4 新增测试助手速览（`@ibase/plugin-sdk/testing`）

- `assertModelProviderContract(manifest, actions, ctx)`：端到端校验 `contributes.modelProviders[]` 声明、`modelsAction` / `credentialsAction` / `usageAction` 响应信封、`expiresAt` 短期凭据及 `available: false` 降级语义。
- `assertMcpServerManifestContract(manifest)`：校验 `contributes.mcpServers[]` 的 `transport`（`http` / `stdio` 互斥）、`exposure`（`federated` / `passthrough`）、`url` / `command` / `credentialsAction` 与零动作插件合法性。
- `createMockMcpHttpServer({ tools, onCall })`：启动零依赖本地 Node HTTP Mock MCP Server，离线验证外部原生 MCP `tools/list`、`tools/call` 与联邦调度链路。

---

## 4. 强制运行期规范摘要

1. **10 类统一错误码（严禁自造顶层码）**：
   - `AUTH_EXPIRED`、`CAPTCHA_REQUIRED`（**硬熔断，恒为 `retryable: false`**）
   - `RATE_LIMITED`、`TIMEOUT`、`UPSTREAM_ERROR`（默认可退避重试）
   - `PERMISSION_DENIED`、`INVALID_PARAMS`、`NOT_FOUND`、`CONFLICT`、`NOT_CONFIGURED`（不可重试）
   - 细分上游原因一律放入 `error.subCode`，禁止失败伪造空成功 `ok: true`。
2. **动作最小暴露、检索元数据与入参 Schema（Spec v2.3+）**：
   - `service.actions` 上限为 **500**（配合通用 MCP `search / describe / invoke` 懒加载，不再靠限制数量保护上下文）；
   - 插件级可选 `summary`（≤ 200 字符）与 `domains[]`（≤ 32 项、每项 ≤ 48 字符），动作级可选 `domain`（≤ 48 字符）与 `tags[]`（≤ 16 项、每项 ≤ 40 字符），用于多插件精准召回；
   - 仅限插件 UI 内部调用的动作必须标注 `"exposure": "ui-only"`；面向 Agent/自动化的动作必须声明 `inputSchema`（宿主在进入子进程与写审批前即执行前置校验）。
3. **模型供应商、声明式 MCP 服务贡献与跨引擎角色清单（Spec v2.3 / v2.4）**：
   - **模型供应商（`contributes.modelProviders[]`）**：支持插件声明最多 8 个 OpenAI 兼容模型供应商（`id` / `name` / `protocol: 'openai-compatible'` / `description?` / `modelsAction` / `credentialsAction` / `usageAction?`），将模型列表、短期凭据刷新与用量余额摘要接入基座模型层；
   - **声明式 MCP 服务（`contributes.mcpServers[]`，Spec v2.4）**：
     - 最多声明 **8** 个 MCP 服务，支持 `transport: 'http'`（远程 `https://` 端点，必须声明 `url` 或 `credentialsAction` 至少其一，可选静态 `headers`）与 `transport: 'stdio'`（本地子进程，必填无 Shell 元字符的 `command`，可选 `args` / `env`）；
     - 暴露模式 `exposure` 默认 **`'federated'`**（严禁扁平铺开塞入 Agent 上下文，统一索引进 `CapabilitySearch`，通过 `ibase_plugin_search / describe / invoke` 按需检索与调用）；仅在宿主策略允许时可选 `'passthrough'` 直通模式；
     - `defaultSideEffect` 默认 `'write'`（可选 `'read'` / `'write'`），`timeoutMs` 范围 `5000..300000`；如需动态签发端点/请求头/环境变量凭据，可声明 `credentialsAction`（须同时存在 `service` 且该动作已在 `service.actions` 中声明）；
     - **零动作纯 MCP 插件**：`contractVersion === 2` 的插件声明 `contributes.mcpServers[]` 时可完全省略 `service`（0 动作），同时合法支持 `category: 'business'` 与 `category: 'mcp'`（使用 `credentialsAction` 时仍需声明 `service`）；
   - **跨 Harness 通用角色清单（`agents[]`）**：支持插件声明顶层 `agents[]`（最多 8 项，须 `contractVersion: 2`，含 `id` / `name` / `description` / `promptFile` / `icon?` / `recommendedSkills?` / `preferredHarnessId?` / `preferredModelId?`；`promptFile` 须为插件目录内相对 `.md` 文件且 ≤ 32 KiB）。
4. **网络、凭据边界与四态写台账（`LEDGER_STATUS`）**：
   - **v2.3 起彻底移除 `service.platformAccess` 与 `ctx.platform.*`**：插件在服务端进程内部自行管理业务登录、凭据与后端网络请求（`ctx.connections.fetch` 作为可选的宿主浏览器会话便利能力），模型接入统一改用 `contributes.modelProviders[]`；严禁将凭据写入日志或塞进返回给 Agent 的上下文，卸载/登出时须清理本地敏感状态；
   - 外部不可逆写动作在 `plugin.sqlite` 中严格记录 `not_sent` → `uncertain` → `succeeded` | `rejected`；超时必标 `uncertain` 并回查对账，严禁盲目重发。
5. **结构化日志与追踪**：
   - 统一使用 `ctx.log.{debug,info,warn,error}(message, fields)`，严禁输出 Cookie/Token/API Key/个人隐私原文；
   - 宿主自动注入 `ctx.traceId` / `ctx.requestId` 并沿轻信号、跨插件能力桥和落盘日志全链路透传。
6. **全量 TypeScript 工程化、模块化产物与 Lint / 契约守卫红线**：
   - **禁止将所有业务逻辑堆砌在单个 `dist/service.mjs` 巨石文件中**：
     - 业务套件源码与工程脚本统一推荐使用 **TypeScript（`.ts`/`.tsx`）**（Node 24 原生直跑 `.ts` 脚本，避免无类型约束的裸写 `.mjs`）；
     - 编译型插件通过 Rolldown（`preserveModules: true`）或同等构建器输出宿主原生支持的 **多文件模块化 ESM 目录** `dist/service/index.mjs` + `dist/service/{shared,domains,_sdk}/**/*.mjs`（内联 SDK 需重映射至 `_sdk/`，严禁产物中出现 `node_modules/` 路径段；严禁手改 `dist/`）；
   - **代码规范 Lint 与文件规模预算**：插件工作区推荐接入 Biome（`biome.json`）静态检查与单文件行数预算（推荐 **1000 行软预警 / 1500 行硬红线**，存量超长文件只减不增）；
   - **打包与热重载自动契约拦截**：在 `build` 与 `dev` 热重载流程中自动运行契约守卫与 `ibase-plugin validate`，发现动作漏声明、未登记 `messageTopics`、缓存标签违规或 CSP/硬编码色违规时立即报错阻断；
   - 交付包 `package.json` 严禁包含 `scripts`、`dependencies`、`optionalDependencies`、`bundledDependencies`、`workspaces`，全部文本文件使用 LF 换行。
7. **版本兼容性与升级保障**：
   - 纯 Spec v2 业务插件（`pi.extensions = []`）不受宿主嵌入式 Pi 小版本升级阻断；如需最低客户端版本，声明可选 `compatibility.minHostVersion`（精确 SemVer）。

# Ibase Creator Studio Mode 工程规范（Spec v3.1）

本文档定义 **Ibase Creator Studio Mode** 的架构边界、生命周期契约、原子校验门禁与持续迭代流程。本规范保持 100% 行业中立，不耦合任何特定企业系统或商业插件实现。

## 1. 设计目标与定位

Ibase Creator Studio 将「在线探索—即时定义—语法/清单预检—热激活—运行期自检—不可变回滚」工程纪律与 **Ibase Spec v3.1 持久化插件体系** 融合：

- **即刻可用且持久化**：所有创作产物均为标准 Spec v3.1 插件，落盘至 `<userData>/studio-plugins/<pluginId>/`，直接接入侧边栏导航、工作台页面与 16 个 Meta-MCP 总线，重启客户端后自动保持激活，且可直接打包为标准 `.zip` 交付件。
- **双门禁零破坏更新**：任何创建、增量编辑或回滚均在独立临时暂存目录完成 `node --check` 语法校验与 `checkOfficialPluginRelease` 清单校验；校验失败立即中止并抛出明确错误，绝不污染正在运行的线上插件目录。
- **不可变修订快照**：每次生效变更都会生成不可变快照（`rev-1`、`rev-2`…，单插件保留最近 20 个修订版），支持一键回滚与基于运行期诊断日志的 AI 连续迭代。

## 2. 持久化存储布局

```text
<userData>/studio-plugins/
├── <pluginId>/                    # 实时挂载目录（由 PluginPlatform.mountLocalDevPlugins + 350ms dev-watcher 监听）
│   ├── package.json               # 零 scripts / 零 dependencies，纯 ESM 元数据
│   ├── plugin.json                # Spec v3.1 清单（contractVersion: 2）
│   ├── README.md
│   ├── LICENSE
│   └── dist/
│       ├── service.mjs            # 独立 Node 24 服务入口（export const actions & export default）
│       └── ui/
│           ├── index.html         # 严格 CSP（仅外链 /_host/kit.css、/_host/i18n.js、./styles.css、./app.js）
│           ├── styles.css         # 100% --ib-* Design Token，零硬编码色值
│           └── app.js             # 外部 ESM，经 window.ibasePlugin.operations.invoke 调用动作
├── .revisions/
│   └── <pluginId>/
│       ├── history.json           # 修订索引（schemaVersion, nextSeq, currentRevision, revisions[]）
│       ├── rev-1/                 # 不可变快照目录
│       └── rev-2/
└── .staging/                      # 原子校验暂存区（校验后在 finally 中自动清理）
```

## 3. 五动词闭环与核心契约

```mermaid
flowchart LR
  A["1. Inspect Runtime & Probe<br/>inspectRuntime / Discovery Probe"] --> B["2. Define & Generate<br/>createFromPortrait"]
  B --> C["3. Staged Verify Gate<br/>node --check + checkOfficialPluginRelease"]
  C -->|Pass| D["4. Immutable Snapshot & Hot-Activate<br/>rev-N + mountLocalDevPlugins (350ms)"]
  C -->|Fail| E["Abort (Live Dir Untouched)"]
  D --> F["5. Inspect Self & Iterate / Rollback<br/>inspectPlugin + ToolTrace/Logs -> updateFiles / rollback"]
  F --> C
```

| 阶段 | 方法 / IPC 通道 | 核心职责 |
|---|---|---|
| 运行期契约自省 | `inspectRuntime` (`studio:inspectRuntime`) | 返回 Spec v3.1 `ctx.*` API 列表、标准 `--ib-*` Token、`ibase-card` 6 类业务卡片及当前活跃插件 |
| 画像生成与即刻挂载 | `createFromPortrait` (`studio:createFromPortrait`) | 确定性生成零依赖 Spec v3.1 插件（含 `getStudioOverview` + 最多 12 个去重只读 `GET` 动作），校验通过后保存 `rev-1` 并实时热挂载 |
| 原子增量更新 | `updateFiles` (`studio:updateFiles`) | 复制实时目录至暂存区并应用补丁（`string` 写入 / `null` 删除），双门禁通过后落盘 `rev-(N+1)` 并触发热重载 |
| 不可变回滚 | `rollback` (`studio:rollback`) | 从 `.revisions/<pluginId>/<revisionId>/` 还原并复检，记录 `source: 'rollback'` 新修订号并触发热重载 |
| 运行期自检与诊断 | `inspectPlugin` (`studio:inspectPlugin`) | 聚合文件清单、修订历史、当前校验结果与 `PluginServiceHost` / `ToolTraceStore` 运行期错误诊断 |
| AI 持续迭代提示词 | `buildIteratePrompt` (`studio:buildIteratePrompt`) | 注入本地目录、当前修订号、文件树、近期错误诊断与 Spec v3.1 工程红线，直接送入对话输入框 |

额外生命周期管理通道：`studio:listPlugins`、`studio:activatePlugin`、`studio:stopPlugin`、`studio:deletePlugin`（均经 `window.api.studio.*` 受控暴露，并由主进程严格校验来源窗口与插件 ID）。

## 3.1 Agent 侧 MCP 双工具闭环与安全边界

为向内置与外部 Agent 引擎闭合「实时契约自省 → 原子变更落盘 → 实测验收」循环，`LocalMcpBridge` 在主进程按需注入 `deps.studioInspect` / `deps.studioApply` 时，向 `tools/list` 暴露 2 个可选通用元工具（未注入时不暴露，100% 兼容原有工具清单）：

| MCP 工具 | 安全级别 | 参数契约 | 行为与门控 |
|---|---|---|---|
| `ibase_studio_inspect` | **只读免审批**（`readOnlyHint: true`） | `{ mode: 'runtime' \| 'list' \| 'plugin', pluginId?: string, includeContent?: boolean }` | 路由至 `deps.studioInspect`，返回紧凑结构化 JSON：实时 Spec v3.1 `ctx.*` API、`--ib-*` Token、6 类 `ibase-card`、活跃插件列表、全部 Studio 持久化插件摘要，或单个插件的文件树/不可变修订历史/运行期诊断 |
| `ibase_studio_apply` | **受控变更**（强制 `confirm: true` 门控） | `{ operation: 'create_from_portrait' \| 'update_files' \| 'rollback' \| 'activate' \| 'stop', pluginId?: string, name?: string, description?: string, webContentsId?: number, files?: Record<string, string \| null>, summary?: string, revisionId?: string, confirm?: boolean }` | 缺省或 `confirm !== true` 时直接返回非破坏性错误 `IBASE_STUDIO_CONFIRM_REQUIRED`（绝不触碰磁盘）；确认用户意图并传入 `confirm: true` 后路由至 `deps.studioApply`，由 `PluginStudioManager` 在暂存区预检 `node --check` + `checkOfficialPluginRelease` 后原子落盘，并全程写入遥测 `ToolTraceStore` |

## 3.2 DSH v0.3 Creator Mode 硬性工程纪律

所有 AI Agent（含内置 Pi、外部 MCP Harness 与委派子代理）在 Creator Mode 中必须严格遵守以下四条硬性纪律：

1. **规范渐进加载**：开始编写或迭代任何插件前，必须先经 `ibase_skill_read` 渐进读取 `ibase-doc` Skill，核对 Spec v3.1 最新契约，禁止凭记忆盲写。
2. **契约自省先行，严禁猜测 API**：始终先调用只读工具 `ibase_studio_inspect`（`mode: "runtime"` / `"list"` / `"plugin"`）确认真实运行期 `ctx.*` API、`--ib-*` Token、`ibase-card` 类型及插件现况；绝不凭空臆造宿主方法或字段。
3. **优先交付最小可运行真实插件，严禁 Mock 预览壳**：首个交付预览必须是直接热挂载进 Ibase 客户端的**最小可运行真实 Spec v3.1 插件**（可真实响应 `getStudioOverview` 及核心只读动作并渲染合法 CSP UI）；**严禁搭建脱离宿主的 Mock 预览 HTML 壳子或假静态独立页面**。
4. **激活即实测与原地闭环修复**：通过 `ibase_studio_apply` 热挂载/热重载后，必须立即调用 `ibase_plugin_invoke`（至少验证 `getStudioOverview` 与一个只读业务动作）并结合实时 UI 与 `ibase_studio_inspect`（`mode: "plugin"`）运行期诊断完成验收；发现缺陷时一律在**同一插件目录内**使用 `ibase_studio_apply`（`update_files` / `rollback`，带 `confirm: true`）原地修复并复测。

## 4. 安全与 Spec v3.1 不可妥协红线

1. **零凭据与零 PII**：Discovery Probe 仅记录脱敏后的 Header 名称与紧凑 Schema；生成的代码严禁硬编码 Cookie、Bearer Token、API Key 或真实业务域名私钥，优先复用宿主受控分区 `ctx.connections.fetch`。
2. **路径防穿越守卫**：所有文件补丁路径强制经过 `assertSafeStudioRelPath`，拒绝 `..`、`.`、绝对路径、Windows 反斜杠、控制字符、隐藏路径（如 `.git/`）与 `node_modules/`。
3. **严格 CSP 与 Design Token**：生成的及迭代后的 UI 必须零内联 `<script>` / `<style>` / `on*=` / `style="..."`，且 CSS 仅使用 `--ib-*` / `--*` 变量，禁止任何原始 hex/rgb/hsl 色值。
4. **写操作护栏**：凡后续迭代新增 `sideEffect: "write"` 动作，必须声明 `invalidatesTags`、返回结构化 `previewDiff` 并遵守宿主审批与四态写台账（`not_sent` / `uncertain` / `succeeded` / `rejected`）。
5. **Electron 内置 Node 兼容**：主进程调用语法预检（`--check`）时必须透传 `ELECTRON_RUN_AS_NODE=1`，确保安装版客户端复用内置 Node 24 运行时而不会误拉起 GUI 进程。

## 5. 多入口解耦与 FDE Creator Studio 工作流

为避免创作能力被深埋在内置浏览器内，Creator Studio 提供**三处解耦直达入口**，并共享同一套 `<userData>/studio-plugins/` 运行态：

1. **主入口 · 扩展插件中心「创作工坊」Tab（脱离浏览器限制）**：
   - 左侧「扩展插件」顶栏提供「插件市场 / 已安装 / **创作工坊**」三切与 `+ 创作插件` 按钮；
   - 提供双路径创作起点：**① 探索现有网页系统**（可选填目标 URL，1 键切至对话页并自动打开内置浏览器与 Probe 面板）；**② 用 AI 助手直接创造**（免浏览器，面向 API / 本地表格 / 纯 MCP 工具，按 DSH v0.3 五步纪律预填对话）；
   - 独立展示所有已持久化创作插件，支持 **实测连通（Smoke Test）**、**AI 继续迭代**、**回滚上一版**、**启用/停用**、**导出 ZIP** 与 **删除**。
2. **快捷入口 · 内置浏览器工具栏双标签面板**：
   - 工具栏雷达按钮（专业模式附 `探索 / 创作` 文案，更多菜单亦提供入口）取消空白页禁用限制：空白页点开默认进入「创作插件（Studio）」Tab，打开真实业务网页后可在「系统探索（Probe）」Tab 录制脱敏 API 画像、扫描 DOM 并一键生成热挂载插件。
3. **内置 Agent 角色「创造模式（`creator`）」**：
   - 在对话底部角色选择器、设置页「专家角色」与定时任务角色选择中与「个人助理」「企业工作台」并列提供内置 **「创造模式」**；选中后自动为内置 Pi 与外部 MCP Harness 装配完整 DSH v0.3 Creator Mode 五步工程协议提示词并推荐读取 `ibase-doc` 技能。
4. **全局命令面板（`Ctrl+K`）**：
   - 注册 **「打开插件创作工坊（FDE Creator Studio）」** 与 **「打开浏览器探索探针（FDE Probe）」** 两条直达指令。

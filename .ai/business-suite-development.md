# Ibase 业务套件开发规范

> 更新：2026-12-08。适用于所有基于 **Ibase Spec v2.2+** 开发的业务插件与套件。
> 运行期通信协议（轻信号/事件分层、`inputSchema`、10 类错误码、四态写台账与 `traceId` 追踪）见 [plugin-runtime-contract.md](plugin-runtime-contract.md)。

---

## 1. 开发模式与环境红线

1. **客户端源码解耦**：业务套件研发人员**无需拉取客户端源码或配置 Electron 构建环境**，仅需：
   - **Node.js >= 24.0.0**（使用内置 `node:sqlite` 与 `node:test`）
   - 预编译桌面客户端安装包（如 `Ibase.exe`）
   - `@ibase/plugin-sdk`（离线测试底座、契约校验与打包 CLI）
2. **数据与账号隔离**：本地联调必须通过 `IBASE_USER_DATA` 指定隔离目录（如 `.dev-data/`），**严禁污染本机日常使用的客户端数据目录**。
3. **两阶段研发闭环**：
   - **Phase 1（纯 Node 24 离线开发与单测）**：用 `@ibase/plugin-sdk/testing`（内存 SQLite + 路由 Mock Fetch + Kleene 三值规则评估 + 契约守卫）跑通全部服务逻辑与边界测试。
   - **Phase 2（客户端原地热重载联调）**：源码 watch 编译输出到 `plugins/<id>/dist/`，客户端以 `--dev-plugin "<plugins/<id>绝对路径>"` 启动；保存文件后宿主在约 350ms~800ms 内自动热刷新。

---

## 2. 标准目录结构与产物边界

每个业务套件严格区分「开发源码（`src/<id>/`）」与「可发布插件包（`plugins/<id>/`）」：

```text
<workspace>/
├── src/<plugin-id>/              # 仅源码，绝不直接作为安装包分发
│   ├── index.mjs                 # 服务端动作总入口（activate / dispose / actions）
│   ├── shared/                   # 常量、统一信封、SQLite Schema、风控熔断、HTTP 客户端
│   ├── modules/                  # 按业务子域拆分的功能模块
│   └── ui/                       # React + TypeScript + Vite 前端页面源码
├── plugins/<plugin-id>/          # 可直接安装、挂载与 ZIP 打包的纯净 Spec v2.2 产物
│   ├── package.json              # 插件名称、精确 SemVer 版本号、pi.skills / pi.prompts
│   ├── plugin.json               # Spec v2.2 清单（connectors / storage / automation / service / ui）
│   ├── README.md
│   ├── LICENSE
│   ├── dist/
│   │   ├── service.mjs           # 单文件零外部依赖 ESM 服务端产物（或 dist/service/）
│   │   └── ui/                   # Vite 编译的纯静态 HTML/JS/CSS 产物
│   ├── skills/<skill>/SKILL.md   # Agent 可按需加载的领域方法论技能
│   └── prompts/*.md              # 快捷指令模板
├── scripts/                      # 打包、watch 热编译、测试、本地演示数据脚本
└── feed-policies.json            # 私有插件源更新策略与最低支持版本配置
```

### 产物纯净度强校验红线
- `plugins/<id>/` 内**严禁包含**：`node_modules/`、`*.map`、`package-lock.json`、`pnpm-lock.yaml`、`yarn.lock`、凭据文件（`auth.json`、`cookies.json`、`credentials.json`、私钥）、明文 Token/Key/Cookie。
- `plugins/<id>/package.json` **严禁声明** `scripts`、`dependencies`、`optionalDependencies`、`bundledDependencies`、`workspaces`。
- 全包所有文本文件（`.mjs`/`.js`/`.json`/`.html`/`.css`/`.md`/`.svg`）**必须使用 LF（`\n`）换行**，确保 ZIP 与 SHA-256 跨平台确定性一致。
- 所有产物必须通过 `ibase-plugin validate plugins/<id>` 校验。

---

## 3. Spec v2.2 核心工程红线

### 3.1 清单与动作契约（Manifest & Actions）
- `plugin.json` 中 `service.actions` 声明的每一个动作，必须与 `dist/service.mjs` 导出的 `actions` 键名 **100% 一一对应**。
- 每个动作必须显式声明 `exposure`：`'agent'`（须提供完整 `inputSchema`）或 `'ui-only'`（仅限插件自身 UI 调用）。
- 写动作必须标注 `sideEffect: 'write'` 与幂等设计；危险操作须支持 `dryRun: true` 预览并在 UI 中经确认弹窗触发。

### 3.2 插件 UI 视觉与安全红线（严格 CSP + 宿主主题一致）
- **宿主样式接入**：每个 HTML 入口必须加载同源 `/_host/kit.css` 与 `/_host/i18n.js`。
- **禁止硬编码颜色**：CSS 中严禁出现 `#xxx`、`rgb(...)`、`rgba(...)`、`hsl(...)`、`hsla(...)`，一律使用宿主提供的 `--ib-*` 语义 Token。
- **透明容器**：页面根容器保持透明背景，服从宿主窗口材质。
- **严格 CSP**：HTML 中严禁内联 `<script>...</script>`、严禁 `on*=` 内联事件处理器、严禁 `style="..."` 内联样式属性。
- **动作合法性**：前端 `invokeAction('<name>', ...)` 调用的动作名必须全部在 `plugin.json` 中声明；只读查询严禁误调写动作。

### 3.3 服务端运行、持久化与网络边界
- **网络请求**：带登录态的业务请求**必须**通过宿主托管的 `ctx.connections.fetch(...)` 发起，域名严格受限于 `connectors[].allowedOrigins`；严禁私存或打印 Cookie / Token / Secret。
- **持久化**：结构化业务数据一律使用 `ctx.db`（宿主隔离的 `plugin.sqlite`）并显式维护 `schemaVersion` 迁移；轻量配置使用 `ctx.kv`。
- **写操作四态台账**：所有外部写操作必须支持 `idempotencyKey`，落库四态台账并写后回读校验；结果未知标记为未确认状态留人工复核，**严禁自动重放**。
- **风控硬熔断**：命中验证码/登录失效时立即返回 `CAPTCHA_REQUIRED` / `AUTH_EXPIRED` 且 `retryable: false`，严禁循环重试。
- **经营数据 Fail-Closed**：多源指标缺失或过期时显式标记 `decisionSafe: false` 与缺失项，**严禁静默补 0**。

### 3.4 跨插件协作边界
- 业务套件之间**禁止源码级耦合或直接互读数据库**，仅通过宿主 `runtime.plugins.listCapabilities()` 动态探测与受控调用；未安装协作插件时必须**优雅降级**。

---

## 4. 版本号与私有插件源发布规范

- 严格遵守 SemVer（`PATCH` / `MINOR` / `MAJOR`）；同一 `pluginId + version` 发布后**禁止原地覆盖**。
- 如依赖客户端新增宿主能力，必须在 `plugin.json` 中声明 `compatibility.minHostVersion`。
- 私有插件源通过 `feed-policies.json` 配置更新策略：
  - `optional`：扩展中心静默可更新；
  - `recommended`：顶部推荐更新横幅 + 导航角标；
  - `required`：高可见红色强制更新横幅，拦截新触发动作（在途任务安全结束）；
  - `minSupportedVersion`：本地版本低于该底线时自动升级为强制更新。

---

## 5. 上线与提交前必检清单（DoD）

1. `npm run typecheck` / 类型检查 0 错误；
2. `npm run build` 完整重新编译服务与 UI 产物，动作 100% 匹配；
3. `npm test` 全部离线单测通过（含 UI CSP / Token / LF 检查）；
4. `ibase-plugin validate plugins/<id>` 返回 `VALID`；
5. `plugins/<id>/package.json` 版本号已递增且 `plugin.json` 已更新 `changelog`；
6. 若发布私有源，验证 `ibase-plugin build-feed` 产出合法 `catalog.json` 与 SHA-256 ZIP。

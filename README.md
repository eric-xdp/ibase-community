# Ibase Community Ecosystem

**Ibase** 是一款 Windows 优先、本地执行的通用 Agent 桌面工作台客户端，提供基于 **Spec v2.2+** 的业务插件扩展平台（独立 Node 24 服务进程、隔离 `plugin.sqlite`、托管多账号业务连接槽位、严格 CSP 沙盒 UI 页面与工作台小组件、三值/JDM 规则引擎与私有插件源分级更新）。

本仓库是 **Ibase 开源生态仓库**，面向所有业务插件与生态扩展开发者提供：
- **`@ibase/plugin-sdk`**：零外部依赖的 Node 24 插件开发工具链（脚手架、契约 Schema、离线测试底座、打包器与私有源生成器）；
- **社区发现索引**：`registry/community-index.json`（覆盖业务插件、专家助手、Skill 与 MCP 工具）；
- **权威插件开发规范与内置 Agent Skill**：`.ai/` 目录与 `.agents/skills/ibase-plugin-dev/`。

> 开发者**无需客户端源码或 Electron 环境**，仅需 **Node.js >= 24.0.0** 与预编译的 Ibase 桌面客户端，即可完成业务套件的开发、离线单测、校验、350ms 热重载联调与打包发布。

## 插件开发规范（`.ai/`）

- [规范总索引](.ai/README.md)
- [业务套件开发规范](.ai/business-suite-development.md)（Spec v2.2 目录边界、UI/CSP/Token 红线、四态账本、风控熔断、两阶段开发与版本管理）
- [业务插件运行期统一规范](.ai/plugin-runtime-contract.md)（轻信号/事件分层、`inputSchema` 校验、10 类标准错误码、`LEDGER_STATUS` 四态台账、结构化日志与 `traceId`）
- 内置开发 Skill：[.agents/skills/ibase-plugin-dev/SKILL.md](.agents/skills/ibase-plugin-dev/SKILL.md)

## 目录结构

```text
ibase-community/
├── .ai/                              # Ibase Spec v2.2+ 插件开发规范与运行期统一契约
├── .agents/skills/ibase-plugin-dev/  # 插件研发规范 Agent Skill
├── AGENTS.md                         # AI 与开发者统一入口
├── packages/plugin-sdk/              # @ibase/plugin-sdk（CLI / runtime / testing / schema / types）
├── registry/
│   └── community-index.json          # 社区插件 / Skill / MCP 发现索引
├── LICENSE
└── README.md
```

## 快速开始（零客户端源码）

```bash
# 1. 初始化一个新的业务插件工作区（自动生成 package.json、首个插件脚手架与热重载脚本）
node packages/plugin-sdk/bin/ibase-plugin.mjs init-workspace my-ibase-plugins \
  --name "My Ibase Plugins" \
  --first-plugin demo-suite \
  --first-name "Demo Suite" \
  --domain general

# 2. 在已有工作区内新建业务插件脚手架
node packages/plugin-sdk/bin/ibase-plugin.mjs create \
  --id my-suite \
  --name "我的业务套件" \
  --domain ecommerce \
  --out plugins/my-suite

# 3. 校验 Spec v2.2 插件目录（结构、清单、白名单、LF 行尾与密钥扫描）
node packages/plugin-sdk/bin/ibase-plugin.mjs validate plugins/my-suite

# 4. 打包确定性 ZIP 插件制品
node packages/plugin-sdk/bin/ibase-plugin.mjs pack plugins/my-suite

# 5. 生成私有插件源 catalog.json 与带 SHA-256 的 ZIP 制品目录
node packages/plugin-sdk/bin/ibase-plugin.mjs build-feed \
  --dir plugins \
  --base-url https://your-platform.example.com/v1/plugins/artifacts \
  --out dist-feed/catalog.json \
  --artifacts-dir dist-feed/artifacts
```

## 本地客户端 350ms 热重载调试

安装任意 Ibase 桌面客户端后，通过独立数据目录原地挂载开发中的插件包（保存编译产物后约 350ms 自动热刷新，不污染日常数据）：

```powershell
$env:IBASE_USER_DATA = ".\.dev-data"
Ibase.exe --dev-plugin "C:\path\to\plugins\my-suite"
```

## Spec v2.2 核心红线速览

1. **产物纯净**：`plugins/<id>/` 内严禁含 `node_modules`、`*.map`、锁文件或凭据；所有文本文件必须使用 **LF** 行尾。
2. **UI 主题与严格 CSP**：HTML 必须加载 `/_host/kit.css` 与 `/_host/i18n.js`；CSS 严禁硬编码 hex/rgb/hsl 颜色（仅用 `--ib-*` Token）；严禁内联脚本与 `on*=` 事件处理器。
3. **受控网络与凭据隔离**：带登录态请求必须走宿主 `ctx.connections.fetch`，严禁插件私存 Cookie/Token。
4. **写操作护栏与风控熔断**：外部写操作必须幂等并落四态台账，命中验证码/登录失效必须立即返回 `retryable: false` 硬熔断；多源数据缺失严格 Fail-Closed。

## 第三方插件接入社区发现

第三方作者可完全独立维护自己的开源项目，无需 Fork 本仓库：
1. 遵循本仓库 `.ai/` 插件开发规范并通过 `ibase-plugin validate` 校验；
2. 在 GitHub Release 发布确定性 ZIP 制品；
3. 为仓库添加 GitHub Topic `ibase-plugin` 即可被社区发现索引收录。

## License

MIT

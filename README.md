<div align="center">
  <a href="https://eric-xdp.github.io/ibase/docs.html">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="./.github/assets/banner-dark.svg" />
      <source media="(prefers-color-scheme: light)" srcset="./.github/assets/banner-light.svg" />
      <img alt="Ibase Community Ecosystem · 官方插件契约 SDK v3.2.6 · 权威规范 · 社区发现索引" src="./.github/assets/banner-dark.svg" width="100%" />
    </picture>
  </a>

  <br /><br />

  <p>
    <a href="./packages/plugin-sdk">
      <img alt="@ibase/plugin-sdk 3.2.6" src="https://img.shields.io/badge/%40ibase%2Fplugin--sdk-3.2.6-5250ff?style=for-the-badge&labelColor=0d1024" />
    </a>
    <a href="./.ai/README.md">
      <img alt="Spec v3.2" src="https://img.shields.io/badge/Spec-v3.2-6e6bff?style=for-the-badge&labelColor=0d1024" />
    </a>
    <img alt="Node >= 24" src="https://img.shields.io/badge/Node-%3E%3D24-181b30?style=for-the-badge&labelColor=0d1024" />
    <a href="./LICENSE">
      <img alt="MIT License" src="https://img.shields.io/badge/License-MIT-181b30?style=for-the-badge&labelColor=0d1024" />
    </a>
  </p>

  <p>
    <a href="https://eric-xdp.github.io/ibase/">
      <img alt="官网" src="https://img.shields.io/badge/%E5%AE%98%E7%BD%91-eric--xdp.github.io%2Fibase-5250ff?style=flat-square&labelColor=0d1024" />
    </a>
    <a href="https://eric-xdp.github.io/ibase/docs.html">
      <img alt="文档中心" src="https://img.shields.io/badge/%E6%96%87%E6%A1%A3%E4%B8%AD%E5%BF%83-Spec%20v3.2-6e6bff?style=flat-square&labelColor=0d1024" />
    </a>
    <a href="https://github.com/eric-xdp/ibase/releases/latest">
      <img alt="客户端下载 v0.3.0" src="https://img.shields.io/badge/%E5%AE%A2%E6%88%B7%E7%AB%AF%E4%B8%8B%E8%BD%BD-v0.3.0-242842?style=flat-square&labelColor=0d1024" />
    </a>
  </p>

  <p>
    <strong>Ibase 开源生态仓库</strong>：零客户端源码依赖，仅需 <strong>Node.js &gt;= 24</strong> 与发行版桌面客户端，即可开发、离线契约单测、350ms 热重载联调并打包符合 <strong>Spec v3.2</strong> 的业务插件。
  </p>
</div>

---

## 5 分钟快速上手（零客户端源码依赖）

```bash
# 1. 初始化业务插件工作区（自动生成 package.json、首个插件骨架与热重载脚本）
node packages/plugin-sdk/bin/ibase-plugin.mjs init-workspace my-ibase-plugins \
  --name "My Ibase Plugins" \
  --first-plugin demo-suite \
  --first-name "Demo Suite" \
  --domain general

# 2. 按业务形态新建 Spec v3.2 插件脚手架（加 --with-rule-center 生成规则中心 L2 骨架）
node packages/plugin-sdk/bin/ibase-plugin.mjs create \
  --template action-suite --with-rule-center \
  --id my-suite --name "我的业务套件" --domain general --out plugins/my-suite

# 3. 离线契约校验（Manifest、approvalFields、SOP 模板、LF 行尾、白名单与密钥扫描）
node packages/plugin-sdk/bin/ibase-plugin.mjs validate plugins/my-suite

# 4. 打包确定性发布 ZIP（纯 Node 24 零外部依赖）
node packages/plugin-sdk/bin/ibase-plugin.mjs pack plugins/my-suite

# 5. 生成私有插件源 catalog.json 与带 SHA-256 校验的制品目录
node packages/plugin-sdk/bin/ibase-plugin.mjs build-feed \
  --dir plugins \
  --base-url https://your-platform.example.com/v1/plugins/artifacts \
  --out dist-feed/catalog.json \
  --artifacts-dir dist-feed/artifacts
```

### 本地客户端 350ms 真机热重载联调

```powershell
# 隔离用户数据目录启动发行版客户端并原地挂载本地插件
$env:IBASE_USER_DATA = ".\.dev-data"
Ibase.exe --dev-plugin "C:\path\to\plugins\my-suite"

# 或使用 SDK CLI：源码仓中默认拉起当前源码客户端；
# 仅安装客户端时显式传入 --client（或设置 IBASE_CLIENT_BIN）
node packages/plugin-sdk/bin/ibase-plugin.mjs dev plugins/my-suite --client "C:\path\to\Ibase.exe"
```

> SDK 3.2.6 起，`ibase-plugin dev` 不再静默探测已安装客户端：在 `ibase-client` 源码仓中默认使用当前源码客户端，独立插件工作区请显式指定 `--client` / `IBASE_CLIENT_BIN`。

---

## 5 类官方插件形态（`--template`）

按业务场景选择最轻量形态，避免为纯外部 MCP 或纯角色包硬塞 Service/UI：

| `--template` | 需要 `service` | 需要 `ui` | 核心能力与适用场景 |
| --- | :---: | :---: | --- |
| **`action-suite`**（默认） | 是（`on-demand`） | 推荐 | 完整业务套件：`service.actions[]`（上限 500）、隔离 `plugin.sqlite`、3 字段缓存、严格 CSP UI、四态写台账；支持 `--with-rule-center` 生成规则中心 L2 与 SOP 骨架 |
| **`pure-mcp`** | 仅动态鉴权需 | 否 | 零动作声明式外部 MCP 接入（`contributes.mcpServers[]`，支持 `http` / `stdio`），默认 `exposure: "federated"` 零上下文膨胀 |
| **`model-provider`** | 是（`on-demand`） | 可选 | `contributes.modelProviders[]` 接入 OpenAI 兼容模型网关（`modelsAction` / `credentialsAction` / `usageAction?`），短期凭据仅驻内存精准续期 |
| **`daemon-remote`** | 是（`daemon`） | 可选 | 常驻后台连接器与外部消息通道 SPI（`contributes.messageChannels[]` + `service.remote`），内置指数退避重连与幂等去重 |
| **`agent-profile`** | 否 | 否 | 零代码跨引擎专家角色与技能包（`agents[]` + `prompts/<id>.md` + `skills/<id>/SKILL.md`），模型不可用自动平滑回退 |

---

## Spec v3.2 核心亮点

- **20 个固定元工具 Meta-MCP 总线**：无论安装多少插件（每插件上限 500 动作）与外部联邦 MCP，顶层工具始终收敛为常数级 **20 个**（插件发现与执行 5、数据集读写聚合 2、跨引擎角色与技能 4、待办与引擎能力 2、子代理协同 3、规则与 SOP 2、Creator Studio 2），彻底杜绝上下文膨胀。
- **规则中心 v3.2 与自动化方案（SOP）内核**：运行期未命中严格 0 Token；新增动作锚点 `delta_since_last_action` 与对象级防失控台账；支持授权前置去审批、4 态非对称生命周期（`active` / `draining` / `paused` / `archived`）、三层分离 3-Way Merge 热升级与蓝绿切流、静态 `sopTemplates[]` 与团队模板库 `sopProvider` SPI。
- **通用数据集 3 字段缓存与零 Token 二次聚合**：仅需声明 `cacheTtlMs` / `cacheScope` / `cacheTags[]` ↔ `invalidatesTags[]`，即获连接级 Tag-Epoch 精准写失效、超集 Single-Flight 复用、`> 16 KiB` 自动落盘 `dataRef` 及本地 `groupBy` + `ratio` 二次聚合。
- **SDK 3.2.4 人话写审批（`approvalFields` / `previewDiff` / `supportsDryRunPreview`）**：写动作支持清单级 `approvalFields[]`（静态人话字段与枚举标签映射）、`supportsDryRunPreview: true` 宿主托管写前预演审批与运行期 `previewDiff`（`beforeLabel`/`afterLabel`、`{ value, label }`、`displayFields[]`），主视图只讲清晰业务语言，技术参数自动折叠、敏感键自动脱敏，并与四态写台账（`LEDGER_STATUS`）及 10 类标准错误码闭环。
- **统一消息中心可执行闭环与操作指南基座（Spec v3.2.4）**：`ctx.messages.publish` 与 `window.ibasePlugin.messages.publish` 对需处理告警/待办强制要求 `kind: 'actionable'`（1–4 个动作，覆盖 `openPage` / `openDockTab` / `openHostView` / `askAi` / `invokeAction` + `autoResolve` / `openConnectionLogin`），直接处理写动作完整受宿主风控与只读护栏保护；支持 `contributes.docs[]` 声明最多 24 篇插件内 Markdown 操作指南（`ibase-plugin validate` 强校验）。
- **6 类对话内富交互卡片（`ibase-card`）**：支持 `kpi` / `table` / `form` / `playbook` / `detail` / `list`，`table`/`list` 可直绑 `datasetRef` 实现零幻觉渲染，按钮与批量操作支持 `directAction` 零模型往返直调。
- **Creator Mode（创作工坊）**：内置浏览器脱敏探索探针 + `ibase_studio_inspect` / `ibase_studio_apply` 暂存区双门禁预检 + 350ms 原地热挂载实测与一键导出标准 `.zip`。

---

## 仓库目录与 `.ai/` 权威规范索引

```text
ibase-community/
├── .ai/                              # Ibase Spec v3.2 全部中立插件开发与运行期契约规范
├── .agents/skills/ibase-plugin-dev/  # AI 编码助手专用插件研发规范 Skill
├── .github/assets/                   # 深浅自适应 README 矢量 Banner
├── packages/plugin-sdk/              # @ibase/plugin-sdk@3.2.6（CLI / runtime / swr / testing / schema / types / contracts）
├── registry/
│   └── community-index.json          # 社区业务插件 / Skill / MCP 发现索引
├── AGENTS.md                         # AI 与开发者统一入口
├── LICENSE                           # MIT
└── README.md
```

| 规范文档 | 核心内容 |
| --- | --- |
| [.ai/README.md](.ai/README.md) | 公开生态规范总索引 |
| [.ai/business-suite-development.md](.ai/business-suite-development.md) | Spec v3.2 插件开发、5 类脚手架、UI/CSP/Token 与打包发布总规范 |
| [.ai/plugin-runtime-contract.md](.ai/plugin-runtime-contract.md) | 运行期统一契约、10 类错误码、四态台账、20 元工具与外部 MCP 联邦 |
| [.ai/rule-center-spec-v3.md](.ai/rule-center-spec-v3.md) | 规则中心 L1–L3 渐进接入、4 积木对象本体与多端防抢跑 SPI |
| [.ai/sop-and-rule-engine-v32-spec.md](.ai/sop-and-rule-engine-v32-spec.md) | 规则引擎 v3.2、自动化 SOP 4 态容器、热升级与 `sopProvider` SPI |
| [.ai/dataset-cache-and-aggregation-spec.md](.ai/dataset-cache-and-aggregation-spec.md) | 通用数据集 3 字段缓存、Tag-Epoch 写失效与 `groupBy` + `ratio` 二次聚合 |
| [.ai/message-and-event-hub-spec.md](.ai/message-and-event-hub-spec.md) | 统一消息中心 `ctx.messages.publish`、外部通道 SPI 与宿主完整性守护 |
| [.ai/creator-mode-spec.md](.ai/creator-mode-spec.md) | 浏览器探索探针与 Creator Studio 插件生成/实测/修订闭环规范 |
| [.ai/product-ux-contract.md](.ai/product-ux-contract.md) | 同核双态体验、全端人话命名规范与三条产品硬边界 |
| [.ai/roadmap.md](.ai/roadmap.md) | 阶段演进路线与插件生态 L1 / L2 / L3 三级质量认证体系 |
| [.agents/skills/ibase-plugin-dev/SKILL.md](.agents/skills/ibase-plugin-dev/SKILL.md) | 可直接供 AI 编码助手加载的 Ibase Spec v3.2 开发 Skill |

---

## 社区发现索引提交流程

第三方插件、MCP 模板与 Skill 作者可完全独立维护自己的开源仓库，无需 Fork 本仓库：

1. 遵循 `.ai/` 规范完成开发，并确保本地通过 `ibase-plugin validate <pluginDir>` 与 `@ibase/plugin-sdk/testing` 离线契约单测；
2. 在自己的 GitHub 仓库 Release 中发布确定性 `.zip` 插件制品（或提供合规的 `SKILL.md` / MCP 模板说明）；
3. 为仓库添加 GitHub Topic `ibase-plugin`，或向本仓库 `registry/community-index.json` 提交 PR 登记元数据，审核通过后即在客户端扩展中心社区发现页展示。

---

## License

[MIT](./LICENSE)

---
name: ibase-plugin-dev
description: Ibase Spec v2.2+ 业务套件研发与打包规范：新插件脚手架、manifest 与动作契约红线、React/Vite UI 主题与严格 CSP 规则、Service 四态账本与风控熔断、--dev-plugin 350ms 热重载联调、离线单测与 ibase-plugin validate/pack/build-feed；开发、修改、调试或校验任何 Ibase 业务插件时使用。
---

# Ibase 业务套件开发规范（Spec v2.2+）

## 适用范围与前置

- 适用于所有 **Ibase Spec v2.2+** 业务套件（涵盖电商、办公、知识库、研发与通用等业务域）。
- **无需客户端源码或 Electron 环境**：仅需 **Node.js >= 24.0.0**、预编译测试版 `Ibase.exe` 和 `@ibase/plugin-sdk`。
- 开工前先读取当前插件仓的 `.ai/business-suite-development.md`（若存在）以及目标插件的 `plugins/<id>/plugin.json` 与 `plugins/<id>/package.json`。

## 1. 源码与产物边界（严禁混放）

- `src/<id>/`：模块化服务端源码（`index.mjs`、`shared/`、`modules/`）+ React/TypeScript/Vite UI 源码（`ui/`）。
- `plugins/<id>/`：纯净可发布的 Spec v2.2 插件包（`package.json`、`plugin.json`、`dist/service.mjs`、`dist/ui/*`、`skills/`、`prompts/`）。
- **严禁手改 `plugins/<id>/dist/`**：所有改动必须在 `src/<id>/` 完成并经构建脚本重新生成产物。
- **产物禁区**：`plugins/<id>/` 内严禁出现 `node_modules/`、`*.map`、锁文件、凭据/Cookie/私钥；`plugins/<id>/package.json` 严禁含 `scripts`、`dependencies`、`workspaces`；所有文本文件必须 **LF (`\n`)** 换行。

## 2. 六条不可逾越的 Spec v2.2 红线

1. **Manifest 与导出 100% 对齐**
   - `plugin.json` 中 `service.actions` 列表必须与 `dist/service.mjs` 导出键名完全一致，不缺不多。
   - 每个动作显式声明 `exposure: 'agent' | 'ui-only'` 与 `inputSchema`；UI 内部查询或敏感设置标为 `ui-only`。
2. **UI 视觉与严格 CSP**
   - 每个 HTML 必须加载 `/_host/kit.css` 与 `/_host/i18n.js`；根容器保持透明背景。
   - CSS 严禁硬编码 `#xxx`、`rgb()`、`rgba()`、`hsl()`、`hsla()`，一律使用宿主 `--ib-*` Token。
   - HTML 严禁内联 `<script>...</script>`、内联事件 `on*=` 及内联 `style="..."`。
   - 前端 `invokeAction(...)` 只允许调用已声明动作；只读加载严禁误触写动作。
3. **受控网络与凭据安全**
   - 所有带登录态的业务请求必须走 `ctx.connections.fetch(...)`，目标域名受 `connectors[].allowedOrigins` 约束。
   - 严禁插件私存、打印或透传 Cookie / Token / Secret。
4. **写操作幂等与四态账本**
   - 任何外部写操作必须支持 `idempotencyKey` 并记录四态台账（`PENDING` / `COMMITTED` / `FAILED` / `UNKNOWN`）+ 写后回读校验。
   - 回读不一致或超时标 `UNKNOWN` 留人工复核，**严禁自动重放 `UNKNOWN`**。
   - 破坏性写操作必须支持 `dryRun: true` 预览与 UI 确认弹窗。
5. **风控硬熔断与数据 Fail-Closed**
   - 命中验证码/限流/登录失效时立即返回 `CAPTCHA_REQUIRED` / `AUTH_EXPIRED` 且 `retryable: false`，进入连接冷却，严禁循环重试。
   - 多源经营指标缺失或过期必须返回 `decisionSafe: false` 及缺失项列表，**严禁静默补 0**。
6. **跨插件松耦合协作**
   - 仅通过宿主 `runtime.plugins.listCapabilities()` 动态发现其他插件；未安装时必须优雅降级并明确标注当前口径。

## 3. 标准两阶段研发工作流

### Phase 1：离线开发与全量自测（Node 24）
```powershell
# 新建业务套件脚手架
npx ibase-plugin create --id <plugin-id> --name "<插件名>" --domain ecommerce --out plugins/<plugin-id>

# 构建、单测与 Spec v2.2 校验示例
npm run build
npm test
npx ibase-plugin validate plugins/<plugin-id>
```
- 单元测试统一使用 `@ibase/plugin-sdk/testing`（`createPluginServiceContext`、`createRouteFetchMock`、`invokeActionWithContract`、`evaluateTriStateStandalone`），保证 100% 脱离客户端源码独立通过。

### Phase 2：本地客户端 350ms 热重载联调
```powershell
# 终端 A：源码 watch 编译并原子同步到 plugins/<id>/dist/
npm run dev

# 终端 B：隔离 .dev-data 启动测试版客户端并原地挂载
$env:IBASE_USER_DATA = ".\.dev-data"
Ibase.exe --dev-plugin "<plugins/<plugin-id>绝对路径>"
```

## 4. 版本升级与私有源打包检查（DoD）

交付前必须逐项核实并输出实际命令结果：
1. `npm run typecheck:<suite>`：0 错误。
2. `npm run build:<suite>`：服务包与 UI 包均已重新编译且与源码一致。
3. `npm run test:<suite>`：全部通过（含 UI CSP/Token/LF 红线测试）。
4. `npm run plugin:validate -- plugins/<suite>`：输出 `VALID <id>@<version>`。
5. 发布新版时已递增 `plugins/<suite>/package.json` 的 `version`（不可覆盖历史版本）并更新 `plugin.json` 的 `changelog`；如依赖新宿主能力，同步更新 `compatibility.minHostVersion`。
6. 若需生成私有插件源产物，验证 `npm run feed:build` 成功产出 `dist-feed/catalog.json` 与 SHA-256 ZIP。

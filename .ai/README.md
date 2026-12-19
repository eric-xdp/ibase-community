# Ibase 插件生态开发规范索引（Spec v3.2）

本目录统一维护面向业务插件开发者、生态贡献者与 AI 编码助手的全部中立契约规范，配套官方零依赖工具包 `@ibase/plugin-sdk@3.2.4`（100% 向下兼容 Spec v2.2–v3.1）。

| 规范文件 | 单一职责 |
| --- | --- |
| [business-suite-development.md](business-suite-development.md) | Ibase Spec v3.2（含 v3.2.4，兼容 v2.2–v3.1）业务插件开发与打包总入口（5 类形态脚手架、规则中心 L1–L3、数据集 3 字段缓存、统一消息中心与 `contributes.docs[]` 操作指南基座、`<ibase-schedule-picker>`、UI/CSP/Token、凭据与四态台账、私有源更新策略） |
| [plugin-runtime-contract.md](plugin-runtime-contract.md) | 业务插件运行期统一契约（信号/事件分层、`inputSchema`、10 类标准错误码、四态台账、统一消息中心可执行动作强契约、`supportsDryRunPreview` 预演护栏、20 个固定 Meta-MCP 单通道收敛与外部 MCP 联邦接入、模型供应商契约、`ctx.dataset.*` 指引、服务进程护栏与 `traceId`/`parentTraceId` 追踪） |
| [rule-center-spec-v3.md](rule-center-spec-v3.md) | 规则中心契约规范（100% 行业中立并兼容 v2.2–v2.5：L1/L2/L3 渐进接入与云同步/死信/认领闭环、4 积木对象本体元数据与 `linkKeys` 插槽匹配、LHS/RHS 跨源跨口径条件树、SQLite 运行态存储与事务性 Outbox、`runtime_key` 多端防抢跑 SPI、结构化数据集快照统一与 Single-Flight、内置 `create_inbox` 待办与执行历史模型） |
| [sop-and-rule-engine-v32-spec.md](sop-and-rule-engine-v32-spec.md) | 规则引擎 v3.2、自动化 SOP 内核与可插拔 SOP 资产 SPI 规范（授权前置去审批、`delta_since_last_action` 动作锚点基线、SOP 共享对象池与非对称 4 态生命周期、三层分离动态热升级/蓝绿切流/回滚、静态 `sopTemplates[]` 与可插拔 `sopProvider` SPI、`ibase_rule_inspect/apply` 元工具与 SDK 契约同步） |
| [dataset-cache-and-aggregation-spec.md](dataset-cache-and-aggregation-spec.md) | 通用数据集复用、标签失效与二次聚合规范（3 个可选策略字段 `cacheTtlMs`/`cacheScope`/`cacheTags`↔`invalidatesTags`、`queryKey`/`grainKey` 区分与 `preferInlinePlainText`、规则结构化数据集超集复用与 Single-Flight、`__unscoped__` 标签失效与 `derive` 继承、`groupBy`+`ratio` 二次聚合、四重 TTL 清理与存储设置/日志集成） |
| [message-and-event-hub-spec.md](message-and-event-hub-spec.md) | 统一消息中心、轻量业务事件总线与宿主规则守护规范（`HostMessage` 唯一出入口与配置中心、`MessageSafeAction` 6 类安全动作含 `openHostView` / `invokeAction` / `openConnectionLogin` / `askAi`、`contributes.messageChannels[]` 外部通道 SPI、规则中心事件定点触发与防环、宿主完整性守护） |
| [creator-mode-spec.md](creator-mode-spec.md) | Ibase Creator Mode 工程规范（内置浏览器全读写探索探针、Creator Studio 生成/热挂载/冒烟实测/修订回滚/导出 `.zip` 与 `ibase_studio_inspect/apply` 元工具纪律） |
| [product-ux-contract.md](product-ux-contract.md) | 北极星最终目标（渐进自治业务基座与四阶演进）、当前形态与同核双态（简洁/专业模式）、全端统一命名「AI 助手 / 经营看板」与人话替换表、三条产品硬边界、模块边界矩阵与双端调度组件复用红线 |
| [roadmap.md](roadmap.md) | 阶段 A / B / C 业务实施路线、企业权限治理走插件的职责边界、四层插件生态供给、L1 可装 / L2 可用 / L3 可托管三级质量认证与企业刚需连接器优先级 |

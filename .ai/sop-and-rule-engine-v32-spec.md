# 规则引擎 v3.2、自动化 SOP 内核与可插拔 SOP 资产 SPI 架构规范

> **状态**：架构定稿（Spec v3.2，100% 向下兼容 Spec v3.1 / v2.2–v2.5）  
> **适用范围**：`ibase-client` 中立桌面基座、`@ibase/plugin-sdk`（唯一契约源头）及所有接入规则中心与自动化 SOP 的业务插件。  
> **红线约束**：本规范 100% 行业中立，严禁在客户端源码中硬编码任何特定企业云端地址、权限模型或行业业务逻辑；团队资产存储、RBAC 隔离与审核流由外部插件通过 SPI 自主实现。

---

## 1. 设计原则（零过度设计红线）

1. **自动化优先，授权前置去审批**：
   - 对话内的临时写操作继续走宿主写审批 Diff 卡；
   - 自动化规则/SOP 本身是无人值守核心，**授权前置在用户保存/启用规则或 SOP 的那一刻**（一次性签发绑定 `ruleId`/`sopId` 的 `PreauthorizedWriteGrant` 预授权写信封），运行期间在红线内**0 弹窗静默自动执行**；超红线或连续异常则跳过/熔断并推送统一消息中心通知，不把人工审批流硬塞进自动化引擎。
2. **绝不让 Agent 高频空转（0 Token 默认运行）**：
   - Agent 负责**低频编排**（将用户自然语言 SOP 编译为确定性 DSL 与红线配置）、**低频生产**（定时创建业务对象并入池）与**极低频异常研判**；
   - 7×24 高频巡检与常规调整 100% 由宿主确定性规则引擎执行（0 Token、毫秒级、零幻觉）。
3. **复用现有 DSL，拒绝套娃脚本**：
   - 充分复用 [rule-center-spec-v3.md](rule-center-spec-v3.md) 已有的 `RuleConditionProgramV3`（1–3 条件组、8 算子、跨源/跨窗 `FACT × multiplierPct`、`deltaMode`、`rule_watermarks`），**仅新增 1 个动作锚点模式 `delta_since_last_action`**，不引入复杂脚本语言。
4. **微内核职责分离**：
   - `ibase-client` 只负责 **SOP 契约 + 本地运行态 + 非对称状态机 + 对象台账 + 动态热升级/回滚 + 脱敏清洗**；
   - 团队 SOP 资产的云端存储、部门 RBAC 权限隔离、发布审核与检索管理，全部交由业务插件通过 **SOP Provider SPI** 自主实现，独立于插件发版节奏自由迭代。

---

## 2. 规则引擎 v3.2 增量契约

### 2.1 动作锚点增量模式（`delta_since_last_action`）
- 在 `RULE_DELTA_MODES` 增量扩展：
  ```ts
  export const RULE_DELTA_MODES = [
    'current',
    'delta_since_last',        // 距上次巡检水位增量（rule_watermarks）
    'newly_entered',           // 新进入对象
    'delta_since_last_action', // 新增：距该对象上次成功执行动作以来的指标增量（rule_target_ledger.last_action_facts）
  ] as const;
  ```
- **语义**：
  - 在 `rule_target_ledger` 新增列 `last_action_facts_json TEXT`（记录该 `(rule_id, object_key)` 最近一次成功执行动作时刻的脱敏指标快照）；
  - 当条件叶节点使用 `deltaMode: 'delta_since_last_action'` 时：
    - 若该对象此前从未成功执行过动作（`last_action_facts_json IS NULL`），默认以当前值直接判定（或按节点 `initialBaseline: 'allow' | 'wait'` 配置，默认 `'allow'`）；
    - 若存在基线快照，则计算 `currentValue - baselineValue` 后与 `rhs` 比较；仅当动作成功写回后才更新 `last_action_facts_json`，巡检空跑不覆盖基线。
  - **价值**：纯确定性程序即可表达「达标且距上次调整后某指标又新增 Δ 再触发」，0 Token 解决持续达标连调与报表刷新延迟问题。

### 2.2 极简 4 项对象台账（基于已落盘 `rule_target_ledger`）
- 保留轻量 SQLite 持久化表 `rule_target_ledger` 与 `rule_target_ledger_events`：
  1. `last_action_facts_json` + `last_executed_at`（动作锚点基线 + 冷却）；
  2. `today_executions` / `today_delta` / `total_executions`（重启不丢的日次数、总次数、单日累计变动封顶）；
  3. `last_facts_hash`（上游快照未刷新时防重连打）；
  4. `muted` + `muted_reason`（单对象静音与重置）。

### 2.3 Agent 编译规则的强制工程纪律
当用户通过对话由 Agent 生成规则/SOP 配置时，编译器与内置技能（`ibase-doc` / `host-rule-compiler`）必须遵守：
1. **吃满现有 DSL**：先调用 `ibase_rule_inspect` 获取插件 4 积木元数据与 DSL 能力，优先编译为纯确定性 `RuleConditionProgramV3` + 直接调用插件动作（0 Token）；仅非结构化场景才配置 `agent` 动作。
2. **重复命中风险主动预警**：凡包含对可变对象的写动作，编译草案必须检测并提示重复命中风险。
3. **严格尊重用户显式门槛**：用户若给出分档或最终限制（如“目标值上限 1000”、“每日最多调整 3 次”、“每次调整后新增 10 单再调”），直接将其编译为 DSL 条件（如 `AND 当前值 < 1000` / `delta_since_last_action >= 10`）与对象台账红线；用户未给出时仅提供轻量护栏建议由用户确认。

---

## 3. 自动化 SOP 容器（`rule_groups`）与非对称 4 态生命周期

### 3.1 SOP 概念与极简存储模型
产品交互层面向用户呈现为 **「自动化 SOP」**（兼容独立单条规则 `group_id = NULL`），底层采用极简三表协同（零重型 BPMN 引擎）：
- `sop_instances`（或 `rule_groups`）：
  - `id`, `title`, `description`, `plugin_id`
  - **模板溯源**：`template_provider_plugin_id`, `template_id`, `template_version`, `current_revision`
  - **本地覆盖层**：`connection_id`, `param_overrides_json`
  - **生命周期状态**：`status`（`'active' | 'draining' | 'paused' | 'archived'`）
  - **绑定任务**：`bound_tasks_json`（`Array<{ taskId: string; role: 'producer' | 'observer' }>`）
  - `created_at`, `updated_at`
- `rules` 表增量扩展 2 个可空列：`group_id TEXT`、`group_priority INTEGER DEFAULT 100`、`is_guardrail INTEGER DEFAULT 0`（标注核心止损/风控护栏规则）
- `sop_targets`（或复用 `rule_targets` 以 `scope_id = group_id` 共享）：SOP 下所有规则共享同一对象池，支持规则动作标记 `exitSopOnSuccess: true`（如止损关停成功后自动将该对象移出/静音，防止低优先级规则复活该对象）。
- `sop_instance_revisions`：保存每次热升级前的不可变快照（上限 20 版），支持一键回滚。

### 3.2 非对称 4 态生命周期矩阵（油门与刹车分离）

SOP 内的定时 AI 任务按角色分为两类：
- `producer`（生产型：定时创建新对象并入池，如“油门”）
- `observer`（观察型：定时拉台账汇总复盘，只读不新建）

| 触发操作 | `producer` AI 任务（油门） | 监管规则集（刹车/巡航） | SOP 实例状态 | 关键约束 |
| --- | --- | --- | --- | --- |
| **仅暂停 AI 生产任务** | `paused` | **保持 `active`** | `draining`（只守不建） | 已有池内对象继续受止损/控额保护，不裸奔 |
| **监管规则全停 / 核心护栏规则熔断** | **强制联动 `paused`** | `paused` / `tripped` | `paused` | **铁律：无刹车绝不允许踩油门**，推送高优通知 |
| **暂停单条非护栏规则** | 保持运行 | 仅该条 `paused` | `active`（提示部分规则已停） | 允许临时关掉扩张类规则而保留止损规则 |
| **一键暂停整套 SOP** | 同步 `paused` | 同步 `paused` | `paused` | 若池内仍有活跃对象，提示二选一：「仅停止新建（只守不建）」vs「全部暂停」 |
| **重新启动 SOP** | **第 2 步启动** | **第 1 步先启动并做 Drift 校验** | `active` | 先装刹车再踩油门；若存在 Schema Drift 则阻断重启并引导修复 |
| **动态升级 SOP 实例** | 原子更新上下文版本 | 原子切换新规则定义 | 保持原状态 | **100% 保留共享对象池与 `rule_target_ledger` 不断账** |
| **归档 SOP** | 同步 `archived` | 同步 `archived` | `archived` | 永久冻结调度，只读保留历史台账；支持「复制为新 SOP」 |

### 3.3 配置期 `sop:compile` 编排契约（AI 编译 + 确定性降级 + 缺口澄清）

为支撑用户通过自然语言一句话生成自动化方案并在落盘前补齐安全红线，宿主提供配置期只读编排通道 **`ibase-plugin-host:sop:compile`**（渲染层暴露为 `window.ibasePluginHost.sop.compile`）：

- **共享契约（`src/shared/sop.ts`）**：
  - `SopCompileRequest`：`{ sentence, refinement?, previousDraft?, clarificationAnswers?, modelId?, provider? }`
  - `SopCompileClarification`：`{ id, title, description?, kind: 'single_choice' | 'number' | 'boolean', options?, defaultValue? }`
  - `SopCompileResult`：`{ ok, draft?, clarifications?, warnings?, summary?, usedModel?, fallbackLocal? }`
- **编译管线与安全红线**：
  1. **凭据防泄露拦截**：对 `sentence`、`refinement`、`previousDraft`、`clarificationAnswers` 强制执行 `containsSecretLeakPattern` 与密钥模式校验，命中立即拒绝返回 `ok: false`。
  2. **模型编排 + 确定性本地降级**：若已配置模型连接，携带已启用插件规则中心 4 积木摘要与 2.3 节工程纪律 Prompt 进行结构化 JSON 编译并经 `checkSopTemplateSpec` 严格校验；未配置模型或模型输出未通过校验时，自动优雅降级为确定性本地编译器（`fallbackLocal: true`），提取周期、新建/复盘/止损/调整意图与用户显式阈值生成合法 `SopTemplateSpec`。
  3. **智能缺口检测与澄清回填**：检测到草案含写动作但缺少单对象防失控红线（`maxPerDayPerTarget` / `cooldownSec` / `triggerMode: 'edge'` / `dedupeSameFacts` / `delta_since_last_action`）或缺少高优先级兜底止损护栏（`isGuardrail: true`）时，自动产出结构化 `clarifications[]` 与 `warnings[]`；用户回填 `clarificationAnswers` 后直接合入 `draft` 并消除已解决澄清项。

### 3.4 人话蓝图可视化与模板预览确认规范

1. **产品交互命名**：面向用户统一称作 **「自动化方案」**（与「单条规则」并列于「任务 → 自动化规则」分区，专业模式可附轻量 `SOP` 标签），指标与任务角色统一讲人话（`自动新建任务`、`定时复盘任务`、`自动规则`、`托管对象`、`只守不建`、`无损升级`）。
2. **人话蓝图视图（`SopBlueprintView`）**：
   - **三栏流转拓扑**：清晰展示「① 定时自动新建（油门） → ② 托管对象池 + 盯盘/兜底护栏规则（刹车与巡航） → ③ 定时只读复盘」的数据流转关系；
   - **白话 4 行规则卡**：每条规则以人话呈现「何时检查 / 触发条件 / 执行动作 / 防失控红线」，缺失红线的写规则提供一键采纳建议护栏按钮；
   - **写权限集中确认**：凡方案包含 `sideEffect === 'write'` 或 `autoPreauthorizeWrite` 动作，创建前须在蓝图内集中展示涉及的自动修改动作并要求用户勾选确认后方可启用。
3. **零盲盒预览确认**：无论是从内置/团队模板目录选择模板，还是从本地导入 `.ibase-sop.json` 文件，客户端都必须先加载进入 `SopCreatorDialog` 人话蓝图预览确认页（支持就地微调参数与确认写权限），确认后再调用 `sop:upsert` 落盘，严禁不经预览直接实例化。

---

## 4. 三层分离与运行中 SOP 实例动态热升级协议

1. **三层分离**：
   - **Layer 1 模板层（`SopTemplateSpec`）**：骨架、参数槽位（`paramsSchema`）、规则模板、任务模板、SemVer `version`；
   - **Layer 2 本地覆盖层（`SopInstanceOverrides`）**：`connectionId` + 用户手工修改过的参数值；
   - **Layer 3 运行态现场（Runtime State）**：共享对象池 + `rule_target_ledger` + `rule_runs`。
2. **热升级流程（3-Way Merge + 原子切换 + 回滚）**：
   - 对比 `oldTemplate`、`newTemplate` 与 `localOverrides`：仅更新模板变更项与用户未改过的默认值，**保留用户个性化覆盖**；
   - 在当前规则单次执行 tick 完成后原子落库并生成 `sop_instance_revisions`（`rev-N`），对象池与对象台账原地继承；
   - **升级分级**：
     - **Patch / Minor（无新增写动作、未放大红线）**：允许一键原地热升级；
     - **Major（新增写动作或放大红线）**：展示变更 Diff 并要求重签规则级 `PreauthorizedWriteGrant`，同时提供两种切流策略：**「原地升级」** 或 **「蓝绿切流（旧实例切 `draining` 守老对象，新模板启新实例接新对象）」**。
3. **发布/导出前强制脱敏清洗**：
   - 任何本地实例转为 `SopTemplateSpec`（无论是导出 `.ibase-sop.json` 还是通过 SPI 发布到企业云端后台），宿主必须剥离 `connectionId`、清空所有 `targets` 业务对象 ID、清空 `rule_target_ledger` 运行态记录，并通过敏感凭据扫描器（`containsSecretLeakPattern`）阻断泄露。

---

## 5. 可插拔 SOP 资产提供方 SPI（`sopProvider`）

保持 `ibase-client` 100% 行业中立，不绑死任何存储介质（本地 JSON / 插件静态模板 / 企业云端后台 RBAC 均可无缝接入）。

### 5.1 插件 Manifest 声明（Spec v3.2，可选增量）
在 `plugin.json` 的 `automation.ruleCenter` 下新增两个可选字段（均向后兼容）：
```json
{
  "automation": {
    "ruleCenter": {
      "staticMetadata": {
        "sopTemplates": [
          {
            "id": "default-monitor-sop",
            "version": "1.0.0",
            "title": "开箱即用业务监控 SOP",
            "description": "...",
            "paramsSchema": { "...": "..." },
            "rules": [ "..." ],
            "tasks": [ "..." ]
          }
        ]
      },
      "sopProvider": {
        "listAction": "sop.listTemplates",
        "getAction": "sop.getTemplate",
        "publishAction": "sop.publishTemplate",
        "checkUpdatesAction": "sop.checkUpdates"
      }
    }
  }
}
```
- **无云端后台插件**：可仅声明 `staticMetadata.sopTemplates[]`（或什么都不声明，用户纯本地创建并导入/导出 `.ibase-sop.json`）。
- **有企业云端后台与 RBAC 权限体系的插件**：声明 `sopProvider`，4 个动作均在插件独立服务进程内运行（自动携带该员工在企业后台的认证会话与部门权限），实现：
  - 团队打法资产**云端独立迭代，不随插件发版绑定**；
  - 按部门/角色/个人实现严格的**可见性与发布审批隔离**；
  - 客户端侧统一展示「发现团队新版 `v1.2.0` → 预览 Diff → 原地热升级 / 蓝绿切流 / 回滚」。

---

## 6. Agent 侧 2 个通用 Meta-MCP 工具（零上下文爆炸）

在 `LocalMcpBridge` 与 `local-mcp-proxy.ts` 中沿用 `ibase_studio_inspect/apply` 的双工具对称范式，仅新增 2 个规则/SOP 元工具：

1. **`ibase_rule_inspect`（只读）**：
   - `mode: 'catalog'`：返回已启用插件的 `ruleCenter` 4 积木元数据、支持的 DSL 算子/模式（含 `delta_since_last_action`）与可用 SOP 模板列表；
   - `mode: 'list'`：列出当前工作区的 SOP 实例与独立规则（含状态、绑定任务与对象数）；
   - `mode: 'detail'`：查看单个 SOP 或规则的完整定义、对象池、`rule_target_ledger` 台账统计与最近修订版。
2. **`ibase_rule_apply`（受控写入，写操作在只读权限模式阻断，支持 `confirm` 门控）**：
   - `op: 'upsert_sop'`：编译/更新整套 SOP（规则集 + 共享对象池 + 可选绑定定时 AI 任务 + 一次性预授权声明）；
   - `op: 'enroll_targets'` / `'remove_targets'`：**供定时 AI 运营任务在创建完新业务对象后，一键纳入/移出目标 SOP 对象池**；
   - `op: 'set_status'`：执行受非对称状态机约束的 `active / draining / paused / archived` 切换；
   - `op: 'upgrade_sop'` / `'rollback_sop'`：触发 3-Way Merge 热升级或回滚到 `rev-N`；
   - `op: 'mute_target'` / `'reset_target_ledger'`：干预单个对象的静音或台账重置。

---

## 7. SDK 与研发规范同步要求

本规范实施完成后，必须同步更新以下 SSOT 资产并保持 100% 一致：
1. `packages/plugin-sdk/types/ibase-plugin.d.ts`（同步 `delta_since_last_action`、`SopTemplateSpec`、`SopProviderDeclaration`、`RuleTargetLedgerEntry` 与 `HostRuleThrottle` 新字段）
2. `packages/plugin-sdk/schema/plugin.schema.json` & `packages/plugin-sdk/bin/ibase-plugin.mjs`（校验 `sopTemplates[]` 与 `sopProvider` 动作引用存在且类型合法）
3. `packages/plugin-sdk/src/testing.mjs` & `packages/plugin-sdk/test/plugin-sdk.test.mjs`（新增 `assertSopProviderContract` 离线契约单测）
4. `resources/builtin-skills/ibase-doc/references/rule-center-and-dataset.md`（同步客户端内 Agent 编排 SOP 与 DSL 重复命中预警指引）
5. 同步更新外部维护者的 `ibase-plugin-dev` 技能与下游企业私有 NPM 源 `@ibase/plugin-sdk`（发小版本 `3.2.0`）。

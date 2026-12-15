# Ibase 规则中心契约规范（Spec v3）

> 更新：2026-12-14。适用于 Ibase 桌面智能工作台宿主规则中心及所有接入规则中心的业务插件（100% 行业中立，支持 Spec v3.1 并 100% 向下兼容 Spec v2.2–v2.5）。
> 相关规范：[客户端开发规范](client-development.md) · [业务套件开发规范](business-suite-development.md) · [插件运行期统一规范](plugin-runtime-contract.md) · [产品交互规范](product-ux-contract.md)。

---

## 1. 定位、设计原则与三档渐进接入模型

Ibase 规则中心是桌面智能工作台的**通用确定性自动化内核**：让业务用户以“万物皆对象 + 可组合事实源 + 三态安全判断 + 确定性动作”的方式编排跨插件、跨数据源的自动化规则，运行期**未命中严格 0 Token**，命中时优先执行确定性程序动作（含插件动作与内置待办/通知），仅在确需语言理解时唤醒 AI 助手。

### 1.1 核心设计红线

1. **100% 行业中立**：宿主源码、SQLite 表结构、条件 AST、UI 组件严禁出现任何特定行业或企业枚举（如电商平台名、ERP 厂商名、私有域名或商业套件 ID）。
2. **对象一等公民 + 乐高插槽组合**：不照搬垂直客户端的“强场景锁”；插件只描述自己的客观资产（对象类型、批量事实源、可执行动作、可选软推荐模板），宿主通过 `objectType`、`linkKeys` 与 `global` 插槽自动降噪分组并支持跨插件自由组合。
3. **运行态 SQLite 单源真相 & 元数据归属彻底隔离**：所有宿主拥有的可变运行态（规则、绑定对象、对象池、水位线、扫描/执行历史、事务性补传 Outbox）统一持久化于 Node 24 内置 SQLite（`<dataDir>/automation/rule-center.sqlite`，WAL 模式），告别多 JSON 文件撕裂；而**规则元数据 100% 归插件自身维护**（静态 `plugin.json`、插件隔离库 `ctx.db` 或插件云端），宿主仅在内存中短周期只读缓存，**绝不落盘进宿主 SQLite**，彻底杜绝宿主与插件边界混淆或卸载残留。
4. **缺数 Fail-Closed + 恒达标静态阻断**：数据缺失、登录失效、分页不全、扫描期写冲突一律收口为安全非命中或明确失败原因码，绝不补 0 误触发；恒达标条件（含同源同口径自比）在配置、试跑、保存与启用四处硬阻断。
5. **本地错峰调度 + 轻量云端归属核验**：定时器在客户端本地运行（带确定性抖动防整点惊群）；多端同号场景通过 `owner_runtime_key` 本地 0 QPS 快筛 + 归属端轻量云端 CAS 核验防止抢跑，不给云端施加中心化 tick 压力。

### 1.2 L1 / L2 / L3 三档渐进接入模型（向下 100% 兼容）

| 档位 | 适用插件类型 | 插件需实现内容 | 宿主提供的能力 |
| --- | --- | --- | --- |
| **L1（零改造兼容档）** | 仅声明公开只读 `service.actions` 或联邦 MCP 的存量插件 | 无须改造（兼容 Spec v2.2–v2.5 `monitors[]`） | 配置期 AI 懒加载探测 + 底层参数默认折叠隐藏 + 复杂语义需求自动分流定时 AI 任务 |
| **L2（标准规则元数据档）** | 绝大多数本地 / SaaS / ERP / 办公插件 | 静态（`plugin.json`）或动态（`metadataAction`）提供 **4 积木元数据** + 对象选择器 + 标准批量取数器 + 确定性执行动作 | 对象优先三档降噪 UI、跨源 LHS/RHS 对比、独立「应用对象」页、Kleene 三态与恒达标阻断、跨周期水位线/去重、本地 SQLite 扫描与执行历史、内置 `create_inbox` 写待办、AI 零代码块编译 |
| **L3（云端多端协同档）** | 需一号多端防重跑与执行历史上云的重度业务套件 | 在 L2 基础上可选注册 **3 个云端协同 Hook**（归属核验、加密 Outbox 上报、对象/规则云同步） | `owner_runtime_key` 本地快筛 + 轻量云端 CAS 抢锁 + `config_revision` 快照冻结 + 事务性加密 Outbox 断网补传与死信保护 |

---

## 2. 总体架构与职责边界

```mermaid
flowchart LR
  subgraph Host["Ibase 宿主规则中心（行业中立）"]
    UI["三视图 UI：规则配置 / 应用对象 / 执行历史"]
    AI["配置期 AI 编译器（面向元数据，0 代码块）"]
    SCHED["本地错峰调度器 + 信号路由器"]
    OWN["owner_runtime_key 快筛 & L3 云端 CAS 核验"]
    EVAL["Kleene 三态引擎 + 恒达标检测 + 水位线增量机"]
    ACT["动作执行器（插件动作 / 内置写待办 / 通知 / AI）"]
    DB[("rule-center.sqlite (WAL)\n规则 / 对象 / 水位线 / 历史 / Outbox")]
  end

  subgraph Plugin["任意业务插件（L2 / L3）"]
    META["getRuleMetadata（静态或动态）"]
    SEL["selectRuleObjects（分页/筛选/层级）"]
    FETCH["fetchRuleFacts（消化分页与二次聚合）"]
    EXEC["executeRuleAction（四态写台账）"]
    CLOUD["可选 L3 Cloud SPI（verify / report / sync）"]
  end

  UI --> DB
  AI --> META
  SCHED --> OWN
  OWN -. L3 可选 .-> CLOUD
  OWN --> FETCH
  FETCH --> EVAL
  EVAL --> ACT
  ACT --> EXEC
  EVAL --> DB
  ACT --> DB
  DB -. Outbox 异步补传 .-> CLOUD
  UI --> SEL
```

**强边界约定**：
- **分页、多接口拼装、二次聚合、复合入参**一律内聚在插件的 `fetchRuleFacts` 中完成；宿主只消费标准化的「对象 × 指标」事实表。
- **定时调度、错峰抖动、三态求值、恒达标防空转、跨周期水位线、本地执行历史、事务性 Outbox 补传、写审批与内置待办**一律由宿主统一提供，插件禁止重复造轮子。

---

## 3. 4 积木对象本体元数据契约（L2 核心规范）

### 3.1 动静双态声明入口（`plugin.json`）

插件在 `plugin.json` 的 `automation.ruleCenter` 下声明接入方式（与 v2.5 `automation.monitors[]` 共存并向下兼容）：

```ts
export interface PluginRuleCenterDeclaration {
  specVersion: 3;
  /** 方式 A：静态内联元数据（适合结构稳定的轻量插件） */
  staticMetadata?: RuleCenterPluginMetadata;
  /** 方式 B：动态元数据只读动作名（适合云端指标或支持二开模型的企业插件，宿主按 TTL/revision 缓存） */
  metadataAction?: string;
  /** 动态元数据缓存 TTL 秒数（默认 300，范围 30..86400） */
  metadataTtlSec?: number;
  /** 可选 L3 云端多端协同钩子声明（所有动作须在 service.actions 中注册） */
  coordination?: {
    /** 归属端执行前轻量云端 CAS 核验动作（sideEffect: 'read'） */
    verifyRunAction?: string;
    /** 执行完成后批量报告上报动作（sideEffect: 'write'，由宿主 Outbox 异步调用） */
    reportRunAction?: string;
    /** 规则与绑定对象云端双向同步 / 迁移执行端动作（可选） */
    syncRuleAction?: string;
    transferOwnerAction?: string;
  };
}
```

> **元数据归属边界与插件热更新一致性**：
> - **唯一真值归属插件自身**：简单插件静态声明在 `plugin.json`；需本地持久化的动态元数据（如企业二开模型）由插件维护在**插件自己的隔离库 `ctx.db`（`plugin.sqlite`）**中；云端业务套件的权威元数据在**插件云端**。宿主仅在进程内存中按 `metadataTtlSec` 做瞬态只读缓存（类似联邦 MCP 的 `tools/list` 缓存），**绝不写入宿主 SQLite**，插件禁用/卸载/重启即自动清空。
> - **热更新漂移防护**：插件版本变更或原地热重载时，宿主立即清空该插件的内存元数据缓存并重新拉取，对已存规则执行 **Schema Diff 校验**；若某条规则引用的 `factSourceId`、`metricId` 或 `actionId` 已被移除，宿主自动将其标记为 `sync_status = 'needs_review'` 并安全暂停，附上清晰修复提示，绝不静默崩溃。

### 3.2 4 积木数据结构 `RuleCenterPluginMetadata`

```ts
export interface RuleCenterPluginMetadata {
  schemaVersion: 3;
  /** 元数据修订号（用于缓存失效与热更新 Diff，如语义版本或哈希） */
  revision: string;
  /** 积木 1：对象类型定义（上限 32） */
  objectTypes: RuleCenterObjectTypeDecl[];
  /** 积木 2：批量事实数据源与指标包（上限 64） */
  factSources: RuleCenterFactSourceDecl[];
  /** 积木 3：可执行规则动作（上限 64） */
  actions: RuleCenterActionDecl[];
  /** 积木 4（可选）：软推荐预设模板，仅用于 UI 置顶与开箱预填，不限制跨源自由组合（上限 32） */
  presets?: RuleCenterPresetDecl[];
}
```

#### 积木 1：`RuleCenterObjectTypeDecl`（万物皆对象）

```ts
export interface RuleCenterObjectTypeDecl {
  id: string;                      // 如 'sku' / 'warehouse' / 'ticket' / 'campaign' / 'unit'
  label: string;                   // 中文显示名
  description?: string;
  /** 可选父对象类型（支持树形/层级展开，如 unit -> campaign -> shop） */
  parentType?: string;
  /** 可选标准跨插件连接键（供其他插件数据源/动作自动插槽匹配） */
  linkKeys?: string[];             // 推荐复用下方标准键词典，上限 8 个
  /** 列出/搜索对象实例的只读动作名（支持分页、关键词、父对象过滤与动态圈选条件） */
  selectorAction: string;
  /** 可选：该对象类型支持的动态条件圈选筛选 Schema（mode: 'filter' 时渲染） */
  filterSchema?: Record<string, unknown>;
  /** 对象深链模板或插件内页 ID（供执行历史与待办一键直达） */
  detailPageId?: string;
}
```

**推荐跨插件标准语义连接键词典（`linkKeys`，非强制但优先对齐）**：

| 语义域 | 推荐标准键名 | 典型用途 |
| --- | --- | --- |
| 商品 / 物料 | `sku_code`, `spu_code`, `barcode` | 跨电商、ERP、仓储关联同一商品 |
| 单据 / 交易 | `order_no`, `ticket_no`, `contract_no`, `invoice_no` | 跨工单、审批、财务、履约追踪 |
| 组织 / 主体 | `shop_id`, `warehouse_code`, `customer_code`, `supplier_code` | 跨店铺、仓库、客户主数据关联 |
| 人员 / 账号 | `user_email`, `employee_no`, `account_id` | 跨 IM、日历、审批与业务负责人关联 |
| 通用外部键 | `external_id`, `url` | 兜底自定义对象与外部系统主键 |

#### 积木 2：`RuleCenterFactSourceDecl`（可组合批量事实源）

```ts
export interface RuleCenterFactSourceDecl {
  id: string;
  label: string;
  description?: string;
  /** 插槽绑定方式：'global' 不依赖对象（任何规则可直接引用）；'by_object' 绑定监控对象 */
  bindMode: 'global' | 'by_object';
  /** bindMode='by_object' 时直接接受的本插件 objectType 列表 */
  acceptsObjectTypes?: string[];
  /** bindMode='by_object' 时接受的跨插件标准连接键列表（命中即自动跨插件可用） */
  acceptsLinkKeys?: string[];
  /** 批量取数只读动作名（必须在 service.actions 中声明且 sideEffect='read'） */
  fetchAction: string;
  /** 支持的时间口径 / 维度窗口（至少 1 项；无时间窗概念时填 [{ id: 'snapshot', label: '当前实时' }]） */
  windows: Array<{
    id: string;                    // 如 'today_rt' / 'yesterday' / 'last_7d_avg' / 'snapshot'
    label: string;
    supportsCustomDays?: boolean;  // 是否允许用户填 N 天
    supportsDateRange?: boolean;   // 是否允许选自定义起止日期
  }>;
  /** 可选静态附加查询参数 Schema（仅放业务筛选项，不放分页/鉴权字段） */
  paramsSchema?: Record<string, unknown>;
  /** 该数据源可产出的指标列表（1..64） */
  metrics: RuleCenterMetricDecl[];
}

export interface RuleCenterMetricDecl {
  id: string;
  label: string;
  description?: string;
  valueType: 'number' | 'boolean' | 'string' | 'enum';
  unit?: string;                   // 如 '元' / '件' / '%' / '天'
  precision?: number;
  operators?: Array<'GT' | 'GTE' | 'LT' | 'LTE' | 'EQ' | 'NE' | 'IN' | 'NOT_IN'>;
  /** 值域边界（自动合入宿主恒达标防空转检测器） */
  bounds?: {
    min?: number;
    exclusiveMin?: number;
    max?: number;
    exclusiveMax?: number;
    enumValues?: Array<string | number | boolean>;
  };
  /** 是否支持跨周期增量/差值比较（如“较上次扫描新增”） */
  supportsDelta?: boolean;
  defaultOp?: 'GT' | 'GTE' | 'LT' | 'LTE' | 'EQ' | 'NE' | 'IN' | 'NOT_IN';
  defaultValue?: number | boolean | string;
}
```

#### 积木 3：`RuleCenterActionDecl`（确定性可执行动作）

```ts
export interface RuleCenterActionDecl {
  id: string;
  label: string;
  description?: string;
  bindMode: 'global' | 'by_object';
  acceptsObjectTypes?: string[];
  acceptsLinkKeys?: string[];
  /** 执行粒度：逐命中对象单调 / 一次批量传入所有命中对象 / 整轮仅调一次 */
  granularity: 'per_object' | 'batch' | 'per_run';
  /** 对应 service.actions 中的公开动作名 */
  action: string;
  sideEffect: 'read' | 'write';
  /** 动态表单参数 Schema（宿主自动渲染配置面板） */
  paramsSchema?: Record<string, unknown>;
  /** 可选：同一对象上互斥的其他动作 ID（如 pause vs resume），宿主配置期实时拦截 */
  conflictsWith?: string[];
}
```

#### 积木 4：`RuleCenterPresetDecl`（可选软推荐模板，绝不锁死）

```ts
export interface RuleCenterPresetDecl {
  id: string;
  label: string;
  description?: string;
  defaultObjectType?: string;
  /** UI 置顶排序的数据源 ID（可包含其他插件的 `<pluginId>:<sourceId>`） */
  pinnedFactSources?: string[];
  /** UI 置顶排序的动作 ID */
  pinnedActions?: string[];
  /** 可选预填规则草稿片段（周期、条件组、动作默认参数） */
  draftSeed?: Record<string, unknown>;
}
```

---

## 4. 标准运行期取数与执行协议（Plugin SPI）

### 4.1 标准对象选择器 `selectRuleObjects`

- **入参**：`{ objectType, connectionId?, parentRef?, query?, filters?, page?, pageSize? }`
- **出参（包在 `PluginControlResult` 内）**：
  ```ts
  {
    items: Array<{
      ref: PluginObjectRef;                  // 含 pluginId/objectType/objectId/label/summary/connectionId
      linkValues?: Record<string, string>;   // 如 { sku_code: 'SKU-001' }，用于跨插件插槽对接
      parentRef?: PluginObjectRef;
      hasChildren?: boolean;
    }>;
    total: number;
    hasMore: boolean;
  }
  ```

### 4.2 标准批量事实取数 `fetchRuleFacts`

宿主将同一规则内同插件、同 `factSourceId`、同 `window` 的多个指标合并为**一次批量调用**，显著减少上游请求数：

- **入参**：
  ```ts
  export interface RuleFactFetchRequest {
    ruleId: string;
    runId: string;
    factSourceId: string;
    window: { id: string; days?: number; startDate?: string; endDate?: string };
    metricIds: string[];
    params?: Record<string, unknown>;
    /** 目标对象列表（bindMode='by_object' 时传入；跨插件通过 linkValues 或显式 keyMapping 传值） */
    targets?: Array<{
      objectKey: string;
      ref: PluginObjectRef;
      mappedKey?: string;          // 显式参数映射或 linkKey 提取出的主键值
    }>;
    /** 跨周期增量水位线（由宿主 SQLite 持久传入，插件用于只取增量/计算变化） */
    watermark?: { cursor?: string; lastRunAt?: string; seenIdsHash?: string };
  }
  ```
- **出参**：
  ```ts
  export interface RuleFactFetchResponse {
    /** 事实完整性 4 态（借鉴生产级验证，区分“未命中”与“无法安全下结论”） */
    factStatus: 'VALID' | 'DATA_UNAVAILABLE' | 'AUTH_REQUIRED' | 'FACTS_UNSTABLE' | 'WRITE_CONFLICT';
    statusMessage?: string;
    /** bindMode='global' 时的全局指标值 */
    globalMetrics?: Record<string, { value: unknown; status?: 'ok' | 'missing' | 'stale' | 'error' }>;
    /** bindMode='by_object' 时按 objectKey 返回的二维事实表 */
    byObject?: Record<string, {
      ref?: PluginObjectRef;
      metrics: Record<string, { value: unknown; status?: 'ok' | 'missing' | 'stale' | 'error' }>;
      summary?: string;
      deepLink?: { pageId: string; params?: Record<string, string> };
    }>;
    /** 可选：下次运行需持久化的新水位线 */
    nextWatermark?: { cursor?: string; lastRunAt?: string };
  }
  ```

> **Fail-Closed 红线**：只要任意参与求值的取数源返回 `factStatus !== 'VALID'`，宿主必须立即中止该对象的条件触发并记录对应 `failure_reason`，绝不误触发写动作。

---

## 5. 规则本体、条件 AST 与恒达标检测升级

### 5.1 规则本体 vs 应用对象分离

- **规则本体（`rules`）**仅保存规则逻辑：`when`、`targetSpec`（`mode: 'global' | 'all' | 'filter' | 'explicit'`）、`conditionGroups`、`then`、`throttle`、`watermarkPolicy`、`ownerRuntimeKey`、`configRevision`（SHA-256 摘要，配置变更自动递增）。
- **应用对象实例（`rule_targets`）**独立存储在关系表中：当 `targetSpec.mode === 'explicit'` 时，用户可在「应用对象」页或规则列表中随时热添加/热移除对象，**无需编辑规则本体**，且每对象保有独立冷却时间与水位线状态。

### 5.2 条件树与 LHS / RHS 跨源跨口径对比

```ts
export interface RuleFactOperand {
  pluginId: string;
  factSourceId: string;
  window: { id: string; days?: number; startDate?: string; endDate?: string };
  metricId: string;
  /** 可选：仅当目标对象 linkKey 与该数据源入参键名不同时的显式字段映射 */
  keyMapping?: { fromTargetAttr: string; toParam: string };
  /** 可选：静态附加参数 */
  params?: Record<string, unknown>;
}

export interface RuleConditionLeafV3 {
  kind: 'compare_v3';
  id?: string;
  lhs: RuleFactOperand;
  op: 'GT' | 'GTE' | 'LT' | 'LTE' | 'EQ' | 'NE' | 'IN' | 'NOT_IN';
  rhs:
    | { mode: 'FIXED'; value: unknown }
    | { mode: 'FACT'; operand: RuleFactOperand; multiplierPct?: number }; // 默认 100（即 ×100%）
  /** 可选：增量变化断言（如仅在“较上次值发生新增/首次命中”时为真） */
  deltaMode?: 'current' | 'delta_since_last' | 'newly_entered';
}
```

- **条件组结构**：规则顶层支持 `1..3` 个条件组（组间 `AND` / `OR`），每组 `1..5` 条条件（组内支持 `ALL (AND)` / `ANY (OR)` / `NONE (NOT)`），完全兼容并平滑承接 v2 的 `HostRuleConditionNode`。
- **恒达标静态检测升级**：
  - 继承现有 `detectAlwaysTrueCondition` 全部规则；
  - 新增 **LHS/RHS 同源同口径自比检测**：当 `lhs` 与 `rhs.operand` 指向相同 `(pluginId, factSourceId, window.id, metricId)` 且 `multiplierPct === 100`（或非负指标 `min >= 0` 下 `lhs <= lhs × 120%`、`lhs >= lhs × 80%` 等）时，直接判定为恒达标并阻断保存/启用！

---

## 6. 三类一等执行动作与模板渲染规范

| 动作类型 (`kind`) | 消耗 Token | 适用场景 | 核心规范 |
| --- | :---: | --- | --- |
| **`plugin_action`** | **0** | 插件提供了明确业务写/查动作（调预算、停计划、改状态等） | 优先选用；按 `granularity`（`per_object` / `batch` / `per_run`）接收命中对象列表；写动作经四态台账与写审批/预授权护栏 |
| **`create_inbox`**（新增内置） | **0** | 同步到工作台统一待办（`platform.inbox`） | 支持 `granularity: 'per_object' \| 'per_run'`；自动生成稳定 `dedupeKey`（如 `hrule:<ruleId>:<objectKey>`）避免重复生成同条待办；支持附带摘要、证据列表、插件深链与可选一键提案动作 |
| **`notify`**（内置优化） | **0** | 桌面与通知中心提醒 | 模板渲染器同时支持 `{{metricId}}` 与 `{{facts.metricId}}`、`{{target.label}}`、`{{matchedCount}}`；**禁止将大段原始 JSON 直接塞入桌面通知正文**，超长摘要自动格式化为紧凑单行键值预览 |
| **`agent`**（按需） | 仅命中时 | 确实需要语言总结、根因归因、起草复杂方案 | 支持 `draft`（同时落一条可见待办卡 + 附上下文）与 `background`（受自动化预算保护） |

---

## 7. 一号多端竞态控制（`runtime_key`）与事务性 Outbox（L3 SPI）

为彻底消除中心化云端 tick 压力与整点惊群，L3 遵循 **「本地错峰定时 + 归属端轻量核验 + 事务性加密 Outbox」**：

### 7.1 四步执行时序

1. **确定性错峰抖动（Jitter）**：每条定时规则按 `sha256(ruleId) % 15_000` ms 延迟启动，自动打散 `:00` / `:15` / `:30` 整点峰值。
2. **本地 0 QPS 快筛**：
   - 若规则设置了 `owner_runtime_key` 且 `owner_runtime_key !== localRuntimeKey`，本机**直接跳过**（不发任何网络请求，不写失败日志）。
3. **归属端执行前轻量 CAS 核验（`coordination.verifyRunAction`）**：
   - 入参：`{ ruleId, windowKey, runtimeKey, configRevision, scheduledAt }`
   - 云端 O(1) 原子核验后返回：
     - `{ decision: 'PROCEED', runToken, leaseExpiresAt? }` → 获准执行；
     - `{ decision: 'SKIP_NOT_OWNER', latestOwnerRuntimeKey }` → 本地静默更新归属缓存并跳过；
     - `{ decision: 'SKIP_ALREADY_RUN' }` → 本窗口已执行，幂等跳过；
     - `{ decision: 'STALE_CONFIG', latestRuleSnapshot }` → 刷新本地规则后再决定。
4. **本地 ACID 落库 + 加密 Outbox 异步补传（`coordination.reportRunAction`）**：
   - 取数、求值、动作执行完毕后，在**同一个 SQLite 事务**内：
     1. 写入 `rule_runs` + `rule_run_items`（完整扫描与执行历史）；
     2. 更新 `rule_watermarks`（仅成功推进的对象）；
     3. 若插件启用了 `reportRunAction`，生成确定性幂等键 `batchId = sha256(ruleId, windowKey, configRevision, runId)` 并加密写入 `report_outbox`。
   - 后台补传器异步推送 `report_outbox` 至插件云端：
     - 断网/5xx/429 → 指数退避（1min → 30min ±20% 抖动）只重传 HTTP 报告，**绝不重跑业务动作**；
     - 确定性拒绝（400/404/410/422 或 409 终态冲突码）→ 移入 `report_dead_letters` 留存排查，停止无限重放。

---

## 8. 本地 SQLite 统一存储模型（`rule-center.sqlite`）

存放在 `<dataDir>/automation/rule-center.sqlite`，启用 `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;`，通过 `schema_version` 维护幂等迁移，启动时一次性无损导入存量 `host-rules.json`、`automation/watchlist.json`、`automation/probe-sessions.json` 与 `plugin-inbox.json`（保留原文件 `.migrated.bak`），并纳入客户端升级备份清单（`updater-backup.ts`）。

| 表名 | 职责 | 关键字段与索引 |
| --- | --- | --- |
| `rules` | 规则本体定义 | `id (PK)`, `title`, `enabled`, `spec_version`, `when_json`, `target_spec_json`, `conditions_json`, `then_json`, `throttle_json`, `owner_runtime_key`, `config_revision`, `sync_status` (`ok`/`needs_review`), `last_run_at`, `last_outcome`, `updated_at` |
| `rule_targets` | 规则 ↔ 应用对象多对多绑定 | `(rule_id, object_key) PK`, `plugin_id`, `object_type`, `object_id`, `label`, `ref_json`, `link_values_json`, `cooldown_until`, `added_at`；索引 `(object_key)` 支持反查 |
| `rule_target_ledger` | 单对象持久化执行台账与防失控状态 | `(rule_id, object_key) PK`（`ON DELETE CASCADE`），`today_date`, `today_executions`, `today_delta`, `total_executions`, `total_delta`, `last_matched`, `last_facts_hash`, `last_executed_at`, `last_outcome`, `last_action_summary`, `cooldown_until`, `muted`, `muted_reason`, `updated_at` |
| `rule_target_ledger_events` | 单对象执行与护栏拦截审计流水（单对象上限 200） | `id (PK)`, `rule_id (FK CASCADE)`, `object_key`, `run_id`, `outcome`, `decision_mode` (`execute`/`shadow`), `blocked_reason`, `delta_value`, `evidence_hash`, `summary`, `created_at`；索引 `(rule_id, object_key, created_at DESC, id DESC)` |
| `watchlist_objects` | 跨规则全局关注对象池 | `object_key (PK)`, `plugin_id`, `object_type`, `object_id`, `label`, `ref_json`, `link_values_json`, `tags_json`, `note`, `source`, `updated_at` |
| `rule_watermarks` | 跨周期水位线与增量去重状态 | `(rule_id, scope_key) PK`, `cursor`, `last_snapshot_json`, `seen_ids_json`, `updated_at` |
| `rule_runs` | 每次调度的主记录（执行历史） | `run_id (PK)`, `rule_id`, `window_key`, `trigger_source` (`schedule`/`signal`/`manual`/`dry_run`), `runtime_key`, `config_revision`, `outcome`, `failure_reason`, `scanned_count`, `matched_count`, `duration_ms`, `started_at`, `finished_at`；索引 `(rule_id, started_at DESC)` |
| `rule_run_items` | 逐对象扫描依据与动作回执明细 | `id (PK)`, `run_id (FK)`, `object_key`, `target_label`, `outcome`, `facts_json`（脱敏判断依据）, `condition_traces_json`, `actions_json`（动作执行回执） |
| `report_outbox` | L3 事务性待补传云端报告箱 | `batch_id (PK)`, `plugin_id`, `rule_id`, `run_id`, `identity_hash`, `encrypted_payload`（Electron `safeStorage` 加密）, `attempts`, `next_attempt_at`, `created_at` |
| `report_dead_letters` | 确定性拒绝报告死信箱（上限 200） | `batch_id (PK)`, `plugin_id`, `status_code`, `error_code`, `error_message`, `encrypted_payload`, `failed_at` |
| `probe_sessions` | AI 规则探测会话持久化（原 `probe-sessions.json`） | `id (PK)`, `sentence`, `status`, `used_model`, `adopted_rule_id`, `searchable_text`, `payload_json`, `created_at`, `updated_at`；索引 `(adopted_rule_id, updated_at DESC)` |
| `inbox_items` | 宿主工作台统一待办与提案（原 `plugin-inbox.json`） | `id (PK)`, `plugin_id`, `dedupe_key`（按 `(plugin_id, dedupe_key)` 索引去重）, `severity`, `status`, `title`, `summary`, `payload_json`, `created_at`, `updated_at`, `resolved_at` |

> **所有权红线**：宿主 `rule-center.sqlite` **严格仅包含以上 12 张行业中立运行态表，严禁存放任何插件业务元数据表**；插件规则元数据仅在宿主内存中瞬态缓存（禁用/卸载/热更新立即释放），其持久化归属由插件自行决定（`plugin.json` / 插件自身 `ctx.db` / 插件云端）。
> **配置类轻量 JSON 保留边界**：低频小体积配置文件（`settings.json`、`preferences.json`、`mcp.json`、`workspace.json`、`extensions.json`、`agent-profiles.json`、`business-connections.json`）保持人类可读 JSON 文件不变，不作无意义入库。
> **自动清理与隐私红线**：`rule_runs` / `rule_run_items` 默认保留 30 天（上限 20,000 条 run）自动裁剪；所有落库 JSON 经统一凭据脱敏守卫，严禁写入 Token / Cookie / API Key / 私钥。

---

## 9. UI 交互与 AI 编译规范

1. **三视图结构（对齐成熟规则中心心智）**：
   - **「规则配置」**：① 检查对象与范围（先定对象粒度）→ ② 触发条件组（LHS/RHS 跨源跨口径 × 倍率%，数据源按插槽自动三档分组）→ 规则实时白话摘要 & 命中预览 → ③ 什么时候检查（周期/信号/生效时段）→ ④ 满足后做什么（插件确定性动作 / 写待办 / 通知 / AI）；
   - **「应用对象」**：独立管理当前规则绑定的对象实例，支持从插件对象选择器分页搜索勾选、从 Watchlist 导入、或一键移除，立即生效；
   - **「执行历史」**：规则行一键打开抽屉，查看每次调度的触发源、检查数/命中数、逐对象判断依据快照、条件轨迹与动作回执（支持按状态筛选与失败原因码展示）。
2. **配置期 AI 编译器（面向 Spec v3 元数据）**：
   - 接入 L2/L3 的插件：AI 直接读取精炼的 4 积木元数据，**一次性配齐对象、LHS/RHS 条件、水位线模式、确定性动作（优先于 Agent）、待办/通知模板**并完成真实 Dry-Run；
   - 未接入的 L1 插件：保持只读探测兼容，简洁模式下默认隐藏底层技术参数卡片。
3. **视觉与模式红线**：全量使用 `--ib-*` 语义令牌，严禁硬编码色值；所有模型选择器复用统一 `ModelPicker`。

---

## 10. 验收标准（DoD）

1. `npm run typecheck` 0 错误，`npm run build`（main + preload + renderer）干净通过；
2. SQLite 存储层单测覆盖 WAL 并发、事务性 Outbox 原子性、旧 JSON 无损迁移、热更新 Schema Diff 漂移降级；
3. 条件引擎单测覆盖 LHS/RHS 跨源跨口径 × 倍率%、Kleene 三态 Fail-Closed、4 态事实异常收口、同源同口径自比恒达标阻断与跨周期水位线增量去重；
4. L3 协同单测覆盖非归属端 0 QPS 快筛、归属端 CAS 核验、Outbox 断网指数退避重传与 409 死信分流；
5. UI 端到端验证：规则配置 / 应用对象热增删 / 执行历史抽屉 / `create_inbox` 写入真实工作台待办并按对象去重。

---

## 11. 演进与 Spec v3.1 落地补充（2026-12-14）

1. **L3 云端多端协同全链路闭环**：
   - 补齐 `coordination.syncRuleAction` 自动与手动云端同步链路；
   - 主进程暴露 `hostRules:l3Status` 与 `hostRules:flushOutbox` IPC；
   - 规则中心 UI 完整落地 L3 运行状态条、死信报告抽屉（`report_dead_letters` 查看与处理）、本机认领执行端（claim-owner）以及一键手动云同步与 Outbox 冲刷控制。
2. **Spec v3.1 结构化 `dataset` 快照统一与 Single-Flight 合并**：
   - 规则中心 `byObject` 事实快照统一落盘至宿主 `HostDatasetStore` 结构化数据集（详见 [dataset-cache-and-aggregation-spec.md](dataset-cache-and-aggregation-spec.md)），跨规则全量超集复用与 AI 助手 `ibase_data_query` 二次聚合共享同一数据源；
   - 冷缓存并发取数自动触发 Single-Flight 并发合并，避免同窗口多规则并发请求重复穿透上游接口。
3. **单对象执行台账（`rule_target_ledger`）与 7 级防失控护栏**：
   - 针对高频巡检 + 写操作（如调预算、改状态）可能导致的反复触发与重启计数丢失，宿主在 `rule-center.sqlite` 持久维护 `rule_target_ledger` 与 `rule_target_ledger_events`（随 `rules(id)` 级联删除，单对象事件上限 200 条，并预留 `decision_mode` / `evidence_hash` 供后续 Shadow Mode 与证据回放复用）。
   - `HostRuleThrottle` 向下兼容扩展字段：
     - `triggerMode?: 'always' | 'edge'`：`'edge'` 启用滞回边沿触发，仅在 `false → true` 上升沿触发；条件明确返回 `FALSE` 时回写 `lastMatched = false` 重置（缺数 `UNKNOWN` / 报错绝不误重置）。
     - `dedupeSameFacts?: boolean`：对命中对象事实计算规范化 JSON SHA-256 指纹，若与上次成功/不确定执行完全一致（如上游指标尚未刷新），以 `same_facts_deduped` 跳过。
     - `maxPerDayPerTarget?: number` / `maxTotalPerTarget?: number`：持久化跨重启生效的单对象日次与生命周期累计次数上限（前者未设时回退 `maxPerDay`）。
     - `maxDailyDeltaPerTarget?: number` & `deltaParamKey?: string`：从动作参数读取本次数值变更量，按绝对值累加 `today_delta`，若 `todayDelta + Math.abs(currentDelta) > maxDailyDeltaPerTarget` 则以 `daily_delta_limit` 拦截。
   - **7 级强制拦截顺序**（命中目标执行动作前依次校验）：`target_muted` → `edge_still_matched` → `same_facts_deduped` → `cooldown` → `daily_limit` → `total_limit` → `daily_delta_limit`。
   - **执行结果记账语义**：仅 `succeeded` 与 `uncertain` 计入 `todayExecutions` / `totalExecutions` / `todayDelta` / `totalDelta` 并刷新 `lastFactsHash`；`denied` 与 `failed` 落审计事件但不透支次数与变更额度（防止误熔断或错误消耗额度）。支持按单对象或整条规则执行静音（`setTargetLedgerMuted`）与重置（`resetTargetLedger`）。

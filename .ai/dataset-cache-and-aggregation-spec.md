# Ibase 通用数据集复用、标签失效与二次聚合规范（Spec v3.1 · 极简版）

> 更新：2026-12-14。本文档定义 Ibase 客户端全平台通用数据集与大结果文件仓（`HostDatasetStore`）的**极简 3 件套契约**：
> 1. **自然键 + Spec v3 全量超集复用**（零手写 `grainKey`、零差集拼脏数）；
> 2. **3 个可选策略字段 + 标签精准写失效**（`cacheTtlMs`、`cacheScope`、`cacheTags` ↔ `invalidatesTags`）；
> 3. **本地 0 Token 显式二次聚合**（`dataset-query` 的 `groupBy` + `ratio` 分子/分母重算，零黑盒入参猜译）。
>
> **核心边界**：100% 行业中立。插件只声明数据性质（最多 3 个可选字段），客户端宿主执行通用存储、标签失效、超集复用、二次聚合与四重 TTL 到期清理。

---

## 1. 极简 3 字段插件策略契约

支持 **3 级优先级**（由高到低）：**运行期单次返回值 / `ctx.dataset.save` 动态覆盖** > **Manifest `service.actions[]` / `factSources[]` 静态声明** > **宿主安全兜底**。

| 字段 | 声明位置 | 取值约束 | 宿主通用行为 |
| --- | --- | --- | --- |
| **`cacheTtlMs`** / **`expiresAt`** | 读 Action / `factSource` / 返回体 / `ctx.dataset.save` | `0` 或 `10_000..604_800_000`（10秒～7天）；或精确到期时刻 | `0` = 禁跨查询复用（每次直查；仅大结果落盘留 5 分钟短读窗口）；未声明时按宿主默认兜底（规则 5m / 对话 10m / 长任务 2h）。 |
| **`cacheScope`** | 读 Action / `factSource` / 返回体 / `ctx.dataset.save` | `'session'` \| `'connection'` | `'session'`：仅当前会话/单入口内复用；<br>`'connection'`：同插件同连接下**不同规则 + 对话 Agent + 定时任务 + 子代理全端共享**。 |
| **`cacheTags`**（读）↔ **`invalidatesTags`**（写） | 读能力声明 `cacheTags`；写动作声明 `invalidatesTags` | `string[]`（最多 8 个，匹配 `/^[a-z0-9][a-z0-9._:-]{0,47}$/`；写侧支持 `'*'`） | **配了 `cacheTags` 才联动写失效**：仅当同连接写动作的 `invalidatesTags` 与读数据 `cacheTags` 有交集（或含 `'*'`）时才失效；<br>**未配 `cacheTags` 的缓存 = 纯按 TTL 过期**（历史报表/整点报表天然免疫写操作，零额外配置！）。 |

---

## 2. 自动缓存键与跨规则超集复用

### 2.1 普通 Action（AI 对话 / L1 插件）
- **严格区分 `queryKey` 与 `grainKey`**：
  - `queryKey`：按 `(pluginId, connectionId, actionName, 完整规范化 params)` 计算，**保留分页参数**（`page` / `pageSize` / `limit` / `offset` / `cursor`），确保读穿缓存（read-through cache）中 Page 2 绝不会误命中 Page 1；
  - `grainKey`：剥离分页参数后的逻辑业务粒度键，用于标识同一业务口径下的分页族与同源复用关联；
- **小结果零形态漂移与强制穿透**：
  - 对 `<= 16 KiB` 的响应启用 `preferInlinePlainText`，读穿缓存命中时直接返回原样内联文本（与冷查响应形态完全一致，零 shape drift）；超过 `16 KiB` 时自动落盘并返回轻量 `dataRef`；
  - 调用方传入 `bypassCache: true` 时跳过读穿缓存直查上游，并以最新结果刷新缓存。

### 2.2 Spec v3 规则中心（`fetchFacts` 跨规则自动超集复用与 Single-Flight）
Spec v3 的 `fetchFacts` 协议天然标准化了 `(factSourceId, window, params, targets, metricIds)`：
1. **自动口径归口与结构化 `dataset` 统一存储**：
   - 宿主自动计算 `grainKey = sha256(canonical({ factSourceId, window, params }))`（不含 `metricIds` 与 `targets`）；
   - 规则中心 `byObject` 事实快照统一按结构化 `dataset` 落盘，既可供同连接其他规则复用，也可直接由 AI 助手通过 `ibase_data_query` 做本地 0 Token 二次聚合与下钻。
2. **全量快照覆盖子集**：
   - 规则 A 扫描全量对象（`mode = 'all' | 'filter'`）且落盘了完整指标列（如 `['roi', 'spend', 'clicks', 'impressions', 'cvr']`）→ 以 `coverage = 'all'` + `fields` 写入文件仓；
   - 规则 B 在有效期内查询同一口径，即使只要 `metricIds = ['spend', 'cvr']` 或只盯其中 `20` 个指定对象，宿主验证 `requestedMetrics ⊆ cached.fields` 后**直接从全量快照复用，0 次上游 RPC**！
3. **冷缓存 Single-Flight 并发合并**：同一冷缓存键在并发取数时，宿主自动将重复在途请求合并为单次上游调用（Single-Flight coalescing），防止多规则整点或并发查询打穿上游限流。
4. **不做部分子集差集拼接**：未命中全量快照（或子集不完全包含）时干净回源，避免新旧两段时间的数据混拼产生口径漂移；失败/缺数结果（`DATA_UNAVAILABLE` / `AUTH_REQUIRED` / `FACTS_UNSTABLE`）绝不入复用池。

---

## 3. 标签级精准写失效（Tag-Epoch Invalidation）

宿主在 `datasets.sqlite` 中维护 `dataset_tag_epochs(plugin_id, connection_id, tag, epoch, updated_at)`：
- 落盘带 `cacheTags` 的数据时，快照记录当时各 `tag`（以及通配 `'*'`）的 `epoch`；
- **`__unscoped__` 哨兵与连接级精确隔离**：无连接作用域（`connectionId = NULL`）的快照统一绑定 `__unscoped__` 哨兵纪元；当 `conn-A` 上执行写动作并声明 `invalidatesTags`（或运行期 `meta.invalidatesTags`）时，宿主同时递增 `conn-A` 与 `__unscoped__` 的对应 `tag` 纪元——既精准失效 `conn-A` 与未绑定连接的快照，又**绝不误伤 `conn-B`**；
- **血缘派生继承**：`dataset-query` 启用 `derive: true` 派生新 `dataRef` 时，自动继承源数据集的 `cacheTags` 与 `tagEpochs`，确保上游写失效同样覆盖派生结果；
- **效果**：暂停推广计划（`invalidatesTags: ['campaigns']`）立即使对应连接的推广计划缓存及派生结果失效，但其他连接的数据、同连接的商品报表（`cacheTags: ['report.items']`）与昨日历史报表（无 `cacheTags`，纯 TTL）**100% 继续有效，零误杀**。

---

## 4. 本地 0 Token 显式二次聚合（`groupBy` + `ratio`）

不做脆弱的宿主黑盒入参猜译，而是在本地查询引擎 `dataset-query`（供 MCP `ibase_data_query` 与插件 `ctx.dataset.query` 显式调用）提供统一二次聚合流水线：

```text
streamRecords -> where (Kleene 三态) -> groupBy (≤6 维, ≤10,000 桶)
              -> aggregations (count / sum / avg / min / max / ratio)
              -> having (可选 Kleene 三态) -> orderBy TopN (固定堆) -> 可选 derive 血缘派生新 dataRef
```

### 数学安全铁律
1. **比率必须用 `op: 'ratio'` 重算**：传入 `numerator`、`denominator` 与可选 `scale`（如 `100`），按 `SUM(numerator) / SUM(denominator) * scale` 计算；分母为 `0` 或任一列全缺失时返回 `null`（绝不补 `0`，严禁对比率列做简单 `avg`）。
2. **去重/分位等不可加指标禁止二次聚合**：如独立访客数（UV）、中位数等不可由明细行相加还原的指标，调用方应直接请求对应维度的原生接口，不在本地做 `sum`/`avg`。
3. **缺失值透明传播**：数值聚合忽略 `null`/`undefined`/`NaN` 并保留有效计数；全缺失组返回 `null`。
4. **基数护栏**：`groupBy` 最多 6 个维度、最多 `10,000` 个分组桶（超限抛 `IBASE_DATASET_GROUP_CARDINALITY_EXCEEDED` 防 OOM）。

---

## 5. 插件侧极简实现规范（4 条铁律）

1. **读一次落全列**：查询报表/列表时尽量把该接口已返回的标准原子列（含比率的分子与分母）完整写入数据集，方便后续不同规则与 Agent 二次聚合复用。
2. **按数据性质配 3 个字段**：
   - 历史已结 / 定时刷新报表：`cacheScope: 'connection'` + `cacheTtlMs`（或动态 `expiresAt`），**不配 `cacheTags`**（天然免疫写操作）；
   - 实时可变业务实体（如计划/工单/库存）：`cacheScope: 'connection'` + 短 `cacheTtlMs` + `cacheTags: ['campaigns']`，并在对应写动作配 `invalidatesTags: ['campaigns']`；
   - 强实时风控/扣减前核验：`cacheTtlMs: 0`。
3. **大结果走 `ctx.dataset.save` 返回 `dataRef`**：插件分页拉全后落盘返回轻量 `dataRef`，绕开 256 KiB RPC 上限，并可被 `ibase_data_query` / `ctx.dataset.query` 直接二次聚合。
4. **到期清理与可观测性完全由宿主托管**：宿主四重机制（读写惰性拦截 + 启动对账清孤儿/`.staging` + 5 分钟 `.unref()` 后台巡检 + 512 MiB 配额 LRU 驱逐 + 活跃租约防误删）全自动管理磁盘生命周期，插件无需自己写文件清理脚本；所有 `onCleanup` 清理事件实时汇入 `RuntimeLogsPanel`，同时「设置 → 存储」展示数据集缓存实时统计并提供一键清理入口。

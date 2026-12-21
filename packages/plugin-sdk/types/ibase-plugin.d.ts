// Ibase 业务插件零依赖 TypeScript 类型声明（对齐契约 v2、Preload Bridge 与 Node 24 服务进程）。
// 插件作者可直接引用或复制到插件仓库：/// <reference path="./ibase-plugin.d.ts" />

export type IbaseSlotId =
  | 'sidebar.nav.plugins'
  | 'header.actions'
  | 'main.pluginPage'
  | 'home.cards'
  | 'composer.toolbar'
  | 'composer.context'
  | 'conversation.header'
  | 'message.actions'
  | 'dock.tabs'
  | 'workspace.item.actions'
  | 'tasks.actions'
  | 'settings.sections';

export type IbasePluginIconTone = 'neutral' | 'blue' | 'gold' | 'mint' | 'coral';

export type IbasePluginIconName =
  | 'plug' | 'layers' | 'layout-grid' | 'panel-right' | 'sliders-horizontal' | 'wrench' | 'sparkles' | 'compass' | 'bookmark' | 'star'
  | 'store' | 'shopping-bag' | 'shopping-cart' | 'package' | 'truck' | 'receipt' | 'wallet' | 'credit-card' | 'tag' | 'percent'
  | 'chart-bar' | 'chart-line' | 'chart-pie' | 'table' | 'database' | 'activity' | 'gauge' | 'trending-up'
  | 'file-text' | 'file-spreadsheet' | 'folder-open' | 'mail' | 'message-square' | 'clipboard-list'
  | 'globe' | 'link-2' | 'refresh-cw' | 'calendar' | 'clock' | 'shield-check';

export type IbasePluginSlotAction =
  | { type: 'openPage'; pageId: string; params?: Record<string, string> }
  | { type: 'openDockTab'; pageId: string; params?: Record<string, string> }
  | { type: 'openBrowserUrl'; url: string; connectorId?: string; title?: string }
  | { type: 'prefillPrompt'; template: string }
  | { type: 'invokeOperation'; action: string; params?: Record<string, unknown> }
  | { type: 'openSettings'; section?: 'general' | 'provider' | 'sessions' | 'plugins' | string };

export type IbasePluginWidgetKind = 'metric' | 'list' | 'table' | 'chart' | 'actions';
export type IbasePluginWidgetSpan = 'sm' | 'md' | 'lg';
export type IbasePluginBusinessDomain =
  | 'ecommerce'
  | 'office'
  | 'knowledge'
  | 'dev'
  | 'general';

export interface IbasePluginWidgetDeclaration {
  id: string;
  title: string;
  description?: string;
  kind: IbasePluginWidgetKind;
  domain?: IbasePluginBusinessDomain;
  defaultSpan?: IbasePluginWidgetSpan;
  icon?: IbasePluginIconName;
  iconTone?: IbasePluginIconTone;
  action: string;
  params?: Record<string, unknown>;
  refreshTtlSeconds?: number;
  drillPageId?: string;
}

export type PluginControlErrorCode =
  | 'AUTH_EXPIRED'
  | 'CAPTCHA_REQUIRED'
  | 'RATE_LIMITED'
  | 'PERMISSION_DENIED'
  | 'INVALID_PARAMS'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'NOT_CONFIGURED'
  | 'TIMEOUT'
  | 'UPSTREAM_ERROR';

export type PluginWriteLedgerStatus =
  | 'not_sent'
  | 'uncertain'
  | 'succeeded'
  | 'rejected';

export interface PluginControlMeta {
  fetchedAt: string;
  ttlSeconds?: number;
  caliber?: string;
  partial?: boolean;
  partialHint?: string;
  traceId?: string;
  requestId?: string;
}

export interface PluginControlError {
  code: PluginControlErrorCode;
  message: string;
  retryable: boolean;
  subCode?: string;
  details?: Record<string, unknown>;
}

export interface PluginControlResult<T = unknown> {
  ok: boolean;
  data?: T;
  meta?: PluginControlMeta;
  error?: PluginControlError;
}

export interface PluginContextSnapshotInput {
  id?: string;
  label: string;
  summary?: string;
  format?: 'json' | 'markdown';
  content?: string;
  data?: unknown;
}

export interface PluginContextSnapshot {
  id: string;
  pluginId: string;
  label: string;
  summary?: string;
  format: 'json' | 'markdown';
  content: string;
  capturedAt: string;
  bytes: number;
}

export type PluginConnectorCookieAccess = 'none' | 'trusted-service';

export interface PluginNavGroupDeclaration {
  id: string;
  title: string;
  icon?: IbasePluginIconName;
  iconTone?: IbasePluginIconTone;
  order?: number;
  collapsible?: boolean;
}

export interface IbasePluginSlotWhen {
  view?: string[];
  requiresConnection?: boolean;
  hasWorkspace?: boolean;
  hasMessage?: boolean;
}

export interface PluginActionApprovalFieldDeclaration {
  /** 对应写动作入参中的顶层字段名（禁止敏感凭据键）。 */
  field: string;
  /** 审批确认主视图展示的人话字段名（1..48 字符）。 */
  label: string;
  /** 可选：原始枚举值到人类可读展示文案的映射表（最多 32 项）。 */
  valueLabels?: Record<string, string>;
  /** 可选：展示值单位后缀（1..24 字符）。 */
  unit?: string;
}

export interface IbasePluginServiceActionDeclaration {
  name: string;
  title: string;
  sideEffect: 'read' | 'write';
  /** 可选写操作风险等级（默认 'medium'；'high' 在全自动模式下可受高风险护栏保护且不可会话记住）。 */
  riskLevel?: 'low' | 'medium' | 'high';
  /** 可选（Spec v3.2.3+）：写动作主视图显式声明的人话摘要字段（最多 8 项，仅 sideEffect='write' 允许）。 */
  approvalFields?: PluginActionApprovalFieldDeclaration[];
  /** 可选（Spec v3.2）：写动作是否支持宿主托管 Dry-Run 预演预览（触发审批弹窗前自动以 `{ ...params, dryRun: true }` 获取权威变更对比）。 */
  supportsDryRunPreview?: boolean;
  /** 默认 'agent'；'ui-only' 仅允许插件界面内部调用，不向 Agent/远程通道/跨插件能力桥暴露。 */
  exposure?: 'agent' | 'ui-only';
  /** 可选模块/业务域分组（<=48 字符），用于通用 MCP 检索与上下文加权。 */
  domain?: string;
  /** 可选检索同义词标签（最多 16 项，每项 <=40 字符），用于 L1 词法召回。 */
  tags?: string[];
  description?: string;
  inputSchema?: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  timeoutMs?: number;
  /** 可选大结果/数据集缓存有效期（毫秒）；0 禁跨查询复用，10_000..604_800_000 为自定义时长。 */
  cacheTtlMs?: number;
  /** 可选缓存共享范围：'session' 仅会话内；'connection' 同连接下跨规则/对话/子代理共享。 */
  cacheScope?: 'session' | 'connection';
  /** 可选读缓存资源标签（最多 8 个），仅当写动作声明交集 invalidatesTags 时失效；不填则纯按 TTL 过期。 */
  cacheTags?: string[];
  /** 可选写动作失效标签（仅 sideEffect='write' 允许，最多 8 个，支持 '*'）。 */
  invalidatesTags?: string[];
}

export type PluginModelProviderProtocol = 'openai-compatible';

export interface PluginModelProviderContribution {
  id: string;
  name: string;
  protocol: PluginModelProviderProtocol;
  /** 可选模型供应商描述（<=200 字符）。 */
  description?: string;
  modelsAction: string;
  credentialsAction: string;
  usageAction?: string;
}

export type PluginMcpServerTransport = 'http' | 'stdio';

export type PluginMcpServerExposure = 'federated' | 'passthrough';

export interface PluginMcpServerContribution {
  /** Stable MCP server identifier unique (case-insensitive) within this plugin. */
  id: string;
  /** Human-readable display name (1..80 clean chars). */
  name: string;
  /** Optional concise description (1..200 clean chars). */
  description?: string;
  /** Wire transport: remote HTTP/HTTPS streamable HTTP ('http') or local stdio subprocess ('stdio'). */
  transport: PluginMcpServerTransport;
  /**
   * Default 'federated': NEVER flat-injected into Agent context; indexed into unified
   * CapabilitySearch and called via ibase_plugin_search / ibase_plugin_describe / ibase_plugin_invoke.
   * 'passthrough' opts into direct MCP projection where permitted by host policy.
   */
  exposure?: PluginMcpServerExposure;
  /** Remote HTTP/HTTPS endpoint URL (transport === 'http' only; for 'http', either url or credentialsAction MUST be declared). */
  url?: string;
  /** Executable command for local stdio server (required when transport === 'stdio', disallowed for 'http'). */
  command?: string;
  /** Optional command arguments (transport === 'stdio' only, max 32 items, each <= 512 chars). */
  args?: string[];
  /** Optional static environment variables (transport === 'stdio' only, max 32 entries). */
  env?: Record<string, string>;
  /** Optional static HTTP headers (transport === 'http' only, max 32 entries). */
  headers?: Record<string, string>;
  /** Optional declared service action that resolves dynamic endpoint/headers/env credentials at runtime (requires service). */
  credentialsAction?: string;
  /** Optional business domain tags for unified CapabilitySearch routing (max 32 items, each 1..48 clean chars). */
  domains?: string[];
  /** Optional lexical retrieval tags (max 16 items, each 1..40 clean chars). */
  tags?: string[];
  /** Default side-effect classification for tools exposed by this MCP server (default 'write'). */
  defaultSideEffect?: 'read' | 'write';
  /** Optional per-call timeout in milliseconds (integer 5000..300000). */
  timeoutMs?: number;
}

export interface PluginMcpServerCredentialsRequest {
  serverId: string;
  connectionId?: string;
  forceRefresh?: boolean;
}

export interface PluginMcpServerCredentialsResponse {
  serverId: string;
  /** Optional dynamic HTTP/HTTPS endpoint URL (supplies or overrides static url for http transport). */
  url?: string;
  /** Optional dynamic HTTP headers kept in host memory only and never logged. */
  headers?: Record<string, string>;
  /** Optional dynamic environment variables for stdio transport, kept in host memory only. */
  env?: Record<string, string>;
  /** Optional ISO-8601 expiration timestamp for short-lived credentials. */
  expiresAt?: string;
  /** Optional refresh lead time in seconds prior to expiresAt. */
  refreshBeforeSeconds?: number;
}

export type PluginMessageChannelCapability = 'notify' | 'approval' | 'question';

export interface PluginMessageChannelContribution {
  /** Stable message channel identifier unique (case-insensitive) within this plugin. */
  id: string;
  /** Human-readable display name (1..80 clean chars). */
  name: string;
  /** Optional concise description (1..200 clean chars). */
  description?: string;
  /** Declared read service action returning available delivery endpoints. */
  listEndpointsAction: string;
  /** Declared write service action receiving routed messages from host MessageHub. */
  deliverAction: string;
  /** Optional declared write service action updating delivered cards/messages in place. */
  updateDeliveryAction?: string;
}

export interface PluginMessageChannelEndpoint {
  endpointId: string;
  label: string;
  channelTag?: string;
  online: boolean;
  boundTargetsCount?: number;
  capabilities: PluginMessageChannelCapability[];
}

export interface PluginMessageChannelDeliverMessage {
  id: string;
  category?: 'plugin' | 'rule' | 'schedule' | 'action_required' | 'system';
  topic?: string;
  kind?: 'notice' | 'actionable';
  level: PluginNoticeLevel;
  title: string;
  description?: string;
  bodyMarkdown?: string;
  evidence?: string[];
  source?: {
    kind?: 'host' | 'plugin';
    origin?: 'plugin' | 'rule' | 'scheduler' | 'system';
    module?: string;
    pluginId?: string;
    pluginName?: string;
    businessPluginId?: string;
    businessPluginName?: string;
  };
  actions?: Array<{
    id?: string;
    label: string;
    kind: string;
    target?: string;
    params?: Record<string, string>;
    primary?: boolean;
  }>;
  linkedEntity?: {
    kind: 'inbox' | 'approval' | 'question' | 'rule' | 'schedule_run';
    id: string;
  };
}

export interface PluginMessageChannelDeliverRequest {
  deliveryId: string;
  endpointId: string;
  message: PluginMessageChannelDeliverMessage;
}

export interface PluginMessageChannelDeliverResult {
  ok: boolean;
  externalMessageId?: string;
  sentCount?: number;
  retryable?: boolean;
  errorCode?: string;
  errorMessage?: string;
}

export interface PluginMessageChannelUpdateDeliveryRequest {
  endpointId: string;
  externalMessageId: string;
  status: string;
  note?: string;
  title?: string;
  resolvedBy?: string;
}

export interface PluginMessageChannelUpdateDeliveryResult {
  ok: boolean;
  updated: boolean;
  errorMessage?: string;
}

export interface PluginMessageTopicContribution {
  /** Stable topic identifier unique within this plugin. */
  id: string;
  /** Human-readable topic title (1..80 clean chars). */
  title: string;
  /** Optional concise description (1..200 clean chars). */
  description?: string;
  /** Optional default severity level for this topic. */
  defaultLevel?: PluginNoticeLevel;
}

export type PluginDocAudience = 'user' | 'admin' | 'developer';

export interface PluginDocContribution {
  /** Stable document identifier unique within this plugin (^[a-z0-9][a-z0-9._-]{1,47}$). */
  id: string;
  /** Human-readable navigation title (1..64 chars). */
  title: string;
  /** Safe relative Markdown file path inside the plugin root (e.g. docs/guide.md, <= 256 KiB). */
  path: string;
  /** Optional concise summary shown in guide catalog cards (1..180 chars). */
  summary?: string;
  /** Optional group label inside this plugin's guide section (1..40 chars). */
  group?: string;
  /** Optional sort order (0..999, ascending). */
  order?: number;
  /** Target audience for filtering (default 'user'). */
  audience?: PluginDocAudience;
  /** Optional search keywords (up to 12 items, each 1..32 chars). */
  keywords?: string[];
}

export interface PluginContributesDeclaration {
  modelProviders?: PluginModelProviderContribution[];
  mcpServers?: PluginMcpServerContribution[];
  messageChannels?: PluginMessageChannelContribution[];
  messageTopics?: PluginMessageTopicContribution[];
  docs?: PluginDocContribution[];
}

export interface PluginAgentProfileDeclaration {
  /** 角色唯一标识（^[a-z0-9][a-z0-9._-]{1,47}$，插件内不区分大小写唯一）。 */
  id: string;
  /** 角色展示名称（1..48 字符）。 */
  name: string;
  /** 角色职责说明（1..180 字符）。 */
  description: string;
  icon?: IbasePluginIconName;
  /** 插件目录内相对路径（如 prompts/ops-analyst.md，须存在且 <= 32 KiB），由主进程安全读取并投影给所有 Harness。 */
  promptFile: string;
  /** 可选推荐挂载的 Skills 名称（最多 8 项，每项 1..80 字符）。 */
  recommendedSkills?: string[];
  /** 可选推荐的默认执行引擎（1..64 字符，如 builtin-pi / claude-code / agy-cli）。 */
  preferredHarnessId?: string;
  /** 可选推荐模型 ID（1..160 字符）。 */
  preferredModelId?: string;
}

export interface PluginModelProviderModelsRequest {
  providerId: string;
  refresh?: boolean;
}

export interface PluginModelDescriptor {
  id: string;
  name: string;
  contextWindow?: number;
  maxOutputTokens?: number;
  reasoning?: boolean;
  vision?: boolean;
  tools?: boolean;
  inputModalities?: Array<'text' | 'image' | 'audio' | 'file'>;
  cost?: {
    inputPerMillion?: number;
    outputPerMillion?: number;
    currency?: string;
  };
  tags?: string[];
  deprecated?: boolean;
}

export interface PluginModelProviderModelsResponse {
  providerId: string;
  available: boolean;
  reason?: string;
  models: PluginModelDescriptor[];
  defaultModelId?: string;
}

export interface PluginModelProviderCredentialsRequest {
  providerId: string;
  modelId?: string;
  forceRefresh?: boolean;
}

export interface PluginModelProviderCredentialsResponse {
  providerId: string;
  protocol: PluginModelProviderProtocol;
  /** OpenAI-compatible inference base URL (e.g. https://api.example.com/v1). */
  baseUrl: string;
  /** Short-lived credential/API key kept in host memory only and never logged. */
  apiKey: string;
  /** ISO-8601 expiration timestamp for the short-lived credential. */
  expiresAt: string;
  /** Optional extra headers required by the inference gateway. */
  headers?: Record<string, string>;
  /** Optional refresh lead time in seconds prior to expiresAt. */
  refreshBeforeSeconds?: number;
}

export interface PluginModelProviderUsageRequest {
  providerId: string;
  refresh?: boolean;
}

export interface PluginModelProviderUsageResponse {
  providerId: string;
  available: boolean;
  currency?: string;
  unit?: string;
  balance?: number;
  used?: number;
  quota?: number;
  resetAt?: string;
  planName?: string;
  statusText?: string;
  updatedAt: string;
}

export type PluginMonitorMetricValueType = 'number' | 'boolean' | 'string' | 'enum';
export type PluginMonitorCompareOp = 'GT' | 'GTE' | 'LT' | 'LTE' | 'EQ' | 'NE' | 'IN' | 'NOT_IN';

export interface PluginAutomationMonitorParamOptionSource {
  action: string;
  itemsPath?: string;
  valueField?: string;
  labelField?: string;
  summaryField?: string;
  objectType?: string;
}

export interface PluginAutomationMonitorMetric {
  path: string;
  label: string;
  valueType: PluginMonitorMetricValueType;
  unit?: string;
  description?: string;
  defaultOp?: PluginMonitorCompareOp;
  defaultValue?: number | boolean | string;
  minimum?: number;
  exclusiveMinimum?: number;
  maximum?: number;
  exclusiveMaximum?: number;
  enumValues?: Array<string | number | boolean>;
}

export interface PluginAutomationMonitorDeclaration {
  id: string;
  title: string;
  description?: string;
  action: string;
  objectType?: string;
  targetParamKey?: string;
  paramSources?: Record<string, PluginAutomationMonitorParamOptionSource>;
  metrics: PluginAutomationMonitorMetric[];
}

export interface PluginAutomationTemplateCondition {
  metricPath: string;
  op: PluginMonitorCompareOp;
  value: number | boolean | string | Array<string | number | boolean>;
}

export interface PluginAutomationTemplateDeclaration {
  id: string;
  title: string;
  description?: string;
  monitorId: string;
  defaultSchedule?:
    | { mode: 'cron'; expression: string }
    | { mode: 'interval_window'; intervalMinutes: number };
  defaultParams?: Record<string, unknown>;
  defaultCondition?: PluginAutomationTemplateCondition;
  defaultActionSummary?: string;
}

// ---------------- Rule Center Spec v3 Contract Types ----------------

export type StandardRuleLinkKey =
  | 'sku_code'
  | 'spu_code'
  | 'barcode'
  | 'order_no'
  | 'ticket_no'
  | 'contract_no'
  | 'invoice_no'
  | 'shop_id'
  | 'warehouse_code'
  | 'customer_code'
  | 'supplier_code'
  | 'user_email'
  | 'employee_no'
  | 'account_id'
  | 'external_id'
  | 'url';

export type RuleFactStatus =
  | 'VALID'
  | 'DATA_UNAVAILABLE'
  | 'AUTH_REQUIRED'
  | 'FACTS_UNSTABLE'
  | 'WRITE_CONFLICT';

export type RuleMetricValueType = 'number' | 'boolean' | 'string' | 'enum';
export type RuleCompareOpV3 = 'GT' | 'GTE' | 'LT' | 'LTE' | 'EQ' | 'NE' | 'IN' | 'NOT_IN';
export type RuleBindMode = 'global' | 'by_object';
export type RuleActionGranularity = 'per_object' | 'batch' | 'per_run';
export type RuleTargetModeV3 = 'global' | 'all' | 'filter' | 'explicit';
export type RuleGroupLogicOp = 'AND' | 'OR';
export type RuleInnerLogicOp = 'ALL' | 'ANY' | 'NONE';
export type RuleDeltaMode =
  | 'current'
  | 'delta_since_last'
  | 'newly_entered'
  | 'delta_since_last_action';

export type RuleObjectRef = PluginObjectRef;

export interface RuleCenterObjectTypeDecl {
  id: string;
  label: string;
  description?: string;
  parentType?: string;
  linkKeys?: string[];
  selectorAction: string;
  filterSchema?: Record<string, unknown>;
  detailPageId?: string;
}
export type RuleObjectTypeMeta = RuleCenterObjectTypeDecl;

export interface RuleCenterWindowDecl {
  id: string;
  label: string;
  supportsCustomDays?: boolean;
  supportsDateRange?: boolean;
}

export interface RuleCenterMetricBounds {
  min?: number;
  exclusiveMin?: number;
  max?: number;
  exclusiveMax?: number;
  enumValues?: Array<string | number | boolean>;
}

export interface RuleCenterMetricDecl {
  id: string;
  label: string;
  description?: string;
  valueType: RuleMetricValueType;
  unit?: string;
  precision?: number;
  operators?: RuleCompareOpV3[];
  bounds?: RuleCenterMetricBounds;
  supportsDelta?: boolean;
  defaultOp?: RuleCompareOpV3;
  defaultValue?: number | boolean | string;
}
export type RuleMetricMeta = RuleCenterMetricDecl;

export interface RuleCenterFactSourceDecl {
  id: string;
  label: string;
  description?: string;
  bindMode: RuleBindMode;
  acceptsObjectTypes?: string[];
  acceptsLinkKeys?: string[];
  fetchAction: string;
  maxBatchSize?: number;
  cacheTtlMs?: number;
  cacheScope?: 'session' | 'connection';
  cacheTags?: string[];
  windows: RuleCenterWindowDecl[];
  paramsSchema?: Record<string, unknown>;
  metrics: RuleCenterMetricDecl[];
}
export type RuleFactSourceMeta = RuleCenterFactSourceDecl;

export interface RuleCenterActionDecl {
  id: string;
  label: string;
  description?: string;
  bindMode: RuleBindMode;
  acceptsObjectTypes?: string[];
  acceptsLinkKeys?: string[];
  granularity: RuleActionGranularity;
  maxBatchSize?: number;
  invalidatesTags?: string[];
  action: string;
  sideEffect: 'read' | 'write';
  paramsSchema?: Record<string, unknown>;
  conflictsWith?: string[];
}
export type RuleActionMeta = RuleCenterActionDecl;

export interface RuleCenterPresetDecl {
  id: string;
  label: string;
  description?: string;
  defaultObjectType?: string;
  pinnedFactSources?: string[];
  pinnedActions?: string[];
  draftSeed?: Record<string, unknown>;
}
export type RulePresetMeta = RuleCenterPresetDecl;

// ---------------- Spec v3.2 Automated SOP, Pluggable Provider SPI & Anti-Runaway Ledger Types ----------------

export type SopStatus = 'active' | 'draining' | 'paused' | 'archived';
export type SopTaskRole = 'producer' | 'observer';
export type SopPublishScope = 'PERSONAL' | 'DEPARTMENT' | 'TENANT';
export type SopTargetMode = 'dynamic' | 'all' | 'explicit';
export type SopSignalEventTargetMode = 'event_ref' | 'from_event' | 'any' | 'rule_targets';

export interface SopProviderDeclaration {
  /** Declared read-only non-ui-only service action returning available SOP template summaries. */
  listAction: string;
  /** Declared read-only non-ui-only service action returning a full SopTemplateSpec by id/version. */
  getAction: string;
  /** Optional declared non-ui-only service action publishing a sanitized SopTemplateSpec (receives `{ template, scope? }`). */
  publishAction?: string;
  /** Optional declared read-only non-ui-only service action checking newer template versions. */
  checkUpdatesAction?: string;
  /** Optional default publish scope pre-selected in the host publish dialog (defaults to 'DEPARTMENT'). */
  defaultPublishScope?: SopPublishScope;
}

export interface SopTemplateTaskSpec {
  id: string;
  title: string;
  role: SopTaskRole;
  promptTemplate: string;
  schedule?: string;
  enabled?: boolean;
}

export interface HostRuleThrottle {
  cooldownSec?: number;
  maxPerDay?: number;
  /** Trigger mode: 'always' (default) or 'edge' (rising-edge hysteresis). */
  triggerMode?: 'always' | 'edge';
  /** Per-target daily execution cap persisted in SQLite. */
  maxPerDayPerTarget?: number;
  /** Per-target lifetime cumulative execution cap. */
  maxTotalPerTarget?: number;
  /** Deduplicate consecutive ticks whose normalized facts SHA-256 fingerprint is unchanged. */
  dedupeSameFacts?: boolean;
  /** Per-target daily cumulative numeric delta cap (paired with deltaParamKey). */
  maxDailyDeltaPerTarget?: number;
  /** Action param field name carrying the numeric delta value. */
  deltaParamKey?: string;
}

export type RuleTargetLedgerOutcome = 'succeeded' | 'denied' | 'failed' | 'uncertain' | 'skipped';

export interface RuleTargetLedgerEntry {
  ruleId: string;
  objectKey: string;
  label?: string;
  todayDate: string;
  todayExecutions: number;
  todayDelta: number;
  totalExecutions: number;
  totalDelta: number;
  lastMatched: boolean;
  lastFactsHash: string | null;
  /** Sanitized metric facts snapshot captured at the last successful action execution (delta_since_last_action anchor). */
  lastActionFacts?: Record<string, unknown> | null;
  lastExecutedAt: string | null;
  lastOutcome: RuleTargetLedgerOutcome | null;
  lastActionSummary: string | null;
  cooldownUntil: number | null;
  muted: boolean;
  mutedReason: string | null;
  updatedAt: string;
}

export interface SopTemplateRuleSpec {
  id: string;
  title: string;
  description?: string;
  priority?: number;
  isGuardrail?: boolean;
  exitSopOnSuccess?: boolean;
  schedule?: string;
  /** Event target resolution mode when schedule starts with `signal:` (defaults to 'event_ref' when no static targets are bound). */
  eventTargetMode?: SopSignalEventTargetMode;
  /** Target discovery mode ('dynamic' | 'all' auto-scans active targets at runtime; 'explicit' uses bound targets). */
  targetMode?: SopTargetMode;
  /** Optional Spec v3 target scope declaration without concrete instance IDs. */
  targetSpecV3?: Record<string, unknown>;
  conditionProgramV3?: RuleConditionProgramV3;
  actions: Array<Record<string, unknown>>;
  throttle?: HostRuleThrottle | Record<string, unknown>;
  autoPreauthorizeWrite?: boolean;
}

export interface SopTemplateSpec {
  schemaVersion: 1;
  id: string;
  version: string;
  title: string;
  description?: string;
  pluginId?: string;
  providerPluginId?: string;
  paramsSchema?: Record<string, unknown>;
  defaultParams?: Record<string, unknown>;
  rules: SopTemplateRuleSpec[];
  tasks?: SopTemplateTaskSpec[];
  changelog?: string;
}

export interface RuleCenterPluginMetadata {
  schemaVersion: 3;
  revision: string;
  objectTypes: RuleCenterObjectTypeDecl[];
  factSources: RuleCenterFactSourceDecl[];
  actions: RuleCenterActionDecl[];
  presets?: RuleCenterPresetDecl[];
  /** Optional Spec v3.2 static SOP templates shipped by this plugin (up to 16 items). */
  sopTemplates?: SopTemplateSpec[];
}
export type PluginRuleCenterMetadata = RuleCenterPluginMetadata;

export interface PluginRuleCenterCoordinationDecl {
  verifyRunAction?: string;
  reportRunAction?: string;
  syncRuleAction?: string;
  transferOwnerAction?: string;
}
export type PluginRuleCenterCoordination = PluginRuleCenterCoordinationDecl;

export interface RuleCenterEventDecl {
  /** Event topic in `<domain>.<entity>.<event>` format. */
  topic: string;
  /** Human-readable Chinese/English display label (1..80 chars). */
  label: string;
  description?: string;
  /** Optional associated objectType declared in this plugin. */
  objectType?: string;
  /** Optional cross-plugin standard link keys (up to 8). */
  linkKeys?: string[];
  /** Optional strongly-typed event payload fields readable by event-triggered rules (up to 24). */
  fields?: RuleCenterMetricDecl[];
}

export interface PluginRuleCenterDeclaration {
  specVersion: 3;
  staticMetadata?: RuleCenterPluginMetadata;
  metadataAction?: string;
  metadataTtlSec?: number;
  coordination?: PluginRuleCenterCoordinationDecl;
  /** Optional Spec v3.1 structured business event definitions (up to 32 items). */
  events?: RuleCenterEventDecl[];
  /** Optional Spec v3.2 pluggable SOP asset provider SPI hooks. */
  sopProvider?: SopProviderDeclaration;
}

export interface RuleFactValueWrapper {
  value: unknown;
  status?: 'ok' | 'missing' | 'stale' | 'error';
}

export interface RuleWindowSelection {
  id: string;
  days?: number;
  startDate?: string;
  endDate?: string;
}

export interface RuleObjectSelectRequest {
  objectType: string;
  connectionId?: string;
  parentRef?: PluginObjectRef;
  query?: string;
  filters?: Record<string, unknown>;
  page?: number;
  pageSize?: number;
}

export interface RuleObjectSelectItem {
  ref: PluginObjectRef;
  linkValues?: Record<string, string>;
  parentRef?: PluginObjectRef;
  hasChildren?: boolean;
}

export interface RuleObjectSelectResponse {
  items: RuleObjectSelectItem[];
  total: number;
  hasMore: boolean;
  nextCursor?: string;
}

export interface RuleFactFetchRequest {
  ruleId: string;
  runId: string;
  factSourceId: string;
  window: RuleWindowSelection;
  metricIds: string[];
  params?: Record<string, unknown>;
  cursor?: string;
  targets?: Array<{
    objectKey: string;
    ref: PluginObjectRef;
    mappedKey?: string;
  }>;
  watermark?: {
    cursor?: string;
    lastRunAt?: string;
    seenIdsHash?: string;
  };
}

export interface RuleFactFetchResponse {
  factStatus: RuleFactStatus;
  statusMessage?: string;
  globalMetrics?: Record<string, RuleFactValueWrapper>;
  byObject?: Record<string, {
    ref?: PluginObjectRef;
    metrics: Record<string, RuleFactValueWrapper>;
    summary?: string;
    deepLink?: { pageId: string; params?: Record<string, string> };
  }>;
  hasMore?: boolean;
  nextCursor?: string;
  dataRef?: string;
  cacheTtlMs?: number;
  cacheScope?: 'session' | 'connection';
  cacheTags?: string[];
  expiresAt?: string;
  nextWatermark?: { cursor?: string; lastRunAt?: string };
}

export interface RuleFactOperand {
  pluginId: string;
  factSourceId: string;
  window: RuleWindowSelection;
  metricId: string;
  keyMapping?: { fromTargetAttr: string; toParam: string };
  params?: Record<string, unknown>;
}

export type RuleConditionRhsV3 =
  | { mode: 'FIXED'; value: unknown }
  | { mode: 'FACT'; operand: RuleFactOperand; multiplierPct?: number };

export interface RuleConditionLeafV3 {
  kind: 'compare_v3';
  id?: string;
  lhs: RuleFactOperand;
  op: RuleCompareOpV3;
  rhs: RuleConditionRhsV3;
  deltaMode?: RuleDeltaMode;
  /** Baseline policy when deltaMode === 'delta_since_last_action' and no prior action snapshot exists ('allow' | 'wait', default 'allow'). */
  initialBaseline?: 'allow' | 'wait';
}

export interface RuleConditionGroupV3 {
  id?: string;
  logic: RuleInnerLogicOp;
  children: RuleConditionLeafV3[];
}

export interface RuleConditionProgramV3 {
  groupLogic: RuleGroupLogicOp;
  groups: RuleConditionGroupV3[];
}

export interface RuleTargetSpecV3 {
  mode: RuleTargetModeV3;
  pluginId?: string;
  objectType?: string;
  filters?: Record<string, unknown>;
}

export type RuleSchemaDriftKind =
  | 'missing_object_type'
  | 'missing_fact_source'
  | 'missing_window'
  | 'missing_metric'
  | 'missing_action'
  | 'side_effect_changed'
  | 'bind_mode_changed';

export interface RuleSchemaDriftIssue {
  kind: RuleSchemaDriftKind;
  pluginId: string;
  refId: string;
  parentRefId?: string;
  message: string;
}

export type RuleCoordinationVerifyDecisionKind =
  | 'PROCEED'
  | 'SKIP_NOT_OWNER'
  | 'SKIP_ALREADY_RUN'
  | 'STALE_CONFIG';

export interface RuleCoordinationVerifyRequest {
  ruleId: string;
  windowKey: string;
  runtimeKey: string;
  configRevision: string;
  scheduledAt: string;
}

export type RuleCoordinationVerifyResponse =
  | {
      decision: 'PROCEED';
      runToken?: string;
      leaseExpiresAt?: string;
      ownerRuntimeKey?: string;
      serverTime?: string;
      reason?: string;
    }
  | {
      decision: 'SKIP_NOT_OWNER';
      latestOwnerRuntimeKey?: string;
      serverTime?: string;
      reason?: string;
    }
  | {
      decision: 'SKIP_ALREADY_RUN';
      serverTime?: string;
      reason?: string;
    }
  | {
      decision: 'STALE_CONFIG';
      latestRuleSnapshot?: Record<string, unknown>;
      ownerRuntimeKey?: string;
      serverTime?: string;
      reason?: string;
    };

export interface RuleCoordinationReportRequest {
  batchId: string;
  ruleId: string;
  runId: string;
  windowKey: string;
  configRevision: string;
  runtimeKey: string;
  identityHash: string;
  [key: string]: unknown;
}

export interface RuleCoordinationTransferOwnerRequest {
  ruleId: string;
  targetRuntimeKey: string;
  expectedUpdatedAt: string;
  currentRuntimeKey?: string;
}

export interface RuleCoordinationTransferOwnerResponse {
  ok?: boolean;
  ownerRuntimeKey?: string;
  latestOwnerRuntimeKey?: string;
  updatedAt?: string;
  code?: string;
  reason?: string;
}

export interface IbasePluginManifestV2 {
  $schema?: string;
  id: string;
  name: string;
  /** 可选一句话摘要（<=200 字符），供通用 MCP 插件地图与检索路由使用。 */
  summary?: string;
  /** 可选插件业务域标识列表（最多 32 项，每项 <=48 字符），供通用 MCP 路由与上下文加权使用。 */
  domains?: string[];
  category?: 'business' | 'agent' | 'skill' | 'mcp';
  distribution: 'builtin' | 'market';
  required: boolean;
  compatibility: {
    contractVersion: 1 | 2;
    piVersion: string;
    minHostVersion?: string;
    platforms: Array<'win32' | 'darwin' | 'linux'>;
  };
  capabilities: string[];
  changelog?: string;
  storage?: {
    namespace: string;
    schemaVersion: number;
    engine?: 'kv' | 'sqlite' | 'both';
  };
  connectors?: Array<{
    id: string;
    name: string;
    loginUrl: string;
    allowedOrigins?: string[];
    accountField?: string;
    tenantField?: string;
    cookieAccess?: PluginConnectorCookieAccess;
  }>;
  service?: {
    entry: string;
    idleTimeoutMs?: number;
    lifecycle?: 'on-demand' | 'daemon';
    remote?: {
      events?: Array<
        | 'notification'
        | 'task_progress'
        | 'approval_request'
        | 'approval_resolved'
        | 'question_request'
        | 'question_resolved'
        | 'session_snapshot'
      >;
      controls?: Array<'session' | 'interaction' | 'scheduler' | 'plugin' | 'channel_secrets'>;
    };
    actions: IbasePluginServiceActionDeclaration[];
  };
  automation?: {
    signals?: {
      emits?: string[];
      consumes?: string[];
    };
    capabilities?: {
      exports?: Array<{
        name: string;
        action: string;
        access?: 'read' | 'write';
        title: string;
        description?: string;
      }>;
      consumes?: string[];
    };
    /**
     * @deprecated Spec v2.5 过渡字段，仅保留向下兼容；新插件请统一使用 `automation.ruleCenter`（Spec v3.1）。
     */
    monitors?: PluginAutomationMonitorDeclaration[];
    /**
     * @deprecated Spec v2.5 过渡字段，仅保留向下兼容；新插件请统一使用 `automation.ruleCenter.staticMetadata.presets`。
     */
    templates?: PluginAutomationTemplateDeclaration[];
    /** Spec v3 / v3.1 规则中心 4 积木对象本体声明、结构化事件及 L3 云端多端协同钩子。 */
    ruleCenter?: PluginRuleCenterDeclaration;
  };
  ui?: {
    navGroup?: PluginNavGroupDeclaration;
    pages?: Array<{
      id: string;
      title: string;
      entry: string;
      icon?: IbasePluginIconName;
      iconTone?: IbasePluginIconTone;
      placement: 'main' | 'dock' | 'settings';
    }>;
    slots?: Array<{
      id: string;
      slot: IbaseSlotId;
      label: string;
      description?: string;
      icon?: IbasePluginIconName;
      iconTone?: IbasePluginIconTone;
      order?: number;
      /** 默认 true；设为 false 时在左侧菜单等入口默认隐藏，仍可在设置「菜单管理」中手动开启。 */
      defaultVisible?: boolean;
      when?: IbasePluginSlotWhen;
      action: IbasePluginSlotAction;
    }>;
    widgets?: IbasePluginWidgetDeclaration[];
  };
  contributes?: PluginContributesDeclaration;
  /** 可选跨 Harness 通用角色清单（最多 8 项，须 compatibility.contractVersion === 2）。 */
  agents?: PluginAgentProfileDeclaration[];
}

export type WorkspaceScopeMode = 'all' | 'preferred' | 'strict';

export interface WorkspacePluginScope {
  mode: WorkspaceScopeMode;
  connectionIds: string[];
  updatedAt: string;
}

export interface BusinessConnectionIdentity {
  accountId: string;
  tenantId?: string;
  verifiedAt: string;
  status: 'verified' | 'expired' | 'unverified';
}

export interface BusinessConnectionSummary {
  id: string;
  pluginId: string;
  connectorId: string;
  label: string;
  loginUrl: string;
  allowedOrigins: string[];
  accountField?: string;
  tenantField?: string;
  expectedAccount?: string;
  expectedTenant?: string;
  externalRef?: string;
  proxy?: { mode: 'none' } | null;
  identity?: BusinessConnectionIdentity;
  createdAt: string;
  updatedAt: string;
}

export interface CreateBusinessConnectionPayload {
  id?: string;
  connectorId?: string;
  label: string;
  loginUrl?: string;
  allowedOrigins?: string[];
  accountField?: string;
  tenantField?: string;
  expectedAccount?: string;
  expectedTenant?: string;
  externalRef?: string;
  proxy?: { mode: 'none' } | null;
}

export interface PluginObjectRef {
  pluginId: string;
  connectionId?: string;
  tenantId?: string;
  objectType: string;
  objectId: string;
  label: string;
  summary?: string;
}

export type PluginSqlParams = unknown[] | Record<string, unknown>;

export interface PluginDbClient {
  query<T extends Record<string, unknown> = Record<string, unknown>>(sql: string, params?: PluginSqlParams): Promise<T[]>;
  run(sql: string, params?: PluginSqlParams): Promise<{ changes: number; lastInsertRowid: number | string }>;
  transaction(
    operations: Array<{ sql: string; params?: PluginSqlParams }>,
  ): Promise<Array<{ changes: number; lastInsertRowid: number | string }>>;
  migrate(version: number, sql: string): Promise<{ applied: boolean; version: number }>;
  version(): Promise<number>;
}

export interface PluginStorageClient {
  get<T = unknown>(key: string): Promise<T | null>;
  set(key: string, value: unknown): Promise<boolean>;
  delete(key: string): Promise<boolean>;
  list(prefix?: string): Promise<Array<{ key: string; value: unknown }>>;
}

export interface PluginUiContextSnapshot {
  pluginId: string;
  workspacePath: string;
  scope: WorkspacePluginScope;
  connections: BusinessConnectionSummary[];
}

export interface PluginThemeSnapshot {
  theme: 'light' | 'dark';
  vars: Record<string, string>;
  cssText?: string;
}

export interface PluginLocaleMeta {
  code: string;
  label: string;
  nativeLabel: string;
  dir: 'ltr' | 'rtl';
}

export interface PluginLocaleSnapshot {
  locale: string;
  fallbackLocale: string;
  dir: 'ltr' | 'rtl';
  availableLocales: PluginLocaleMeta[];
  commonMessages: Record<string, string>;
}

export interface PluginActionBarPayload {
  statusTone?: 'ok' | 'warn' | 'err' | 'idle';
  statusText?: string;
  primaryLabel?: string;
  primaryAction?: string;
}

export type PluginNoticeLevel = 'info' | 'success' | 'warning' | 'error';

export type PluginNoticeActionKind = 'openPage' | 'openDockTab';

export interface PluginNoticeAction {
  label: string;
  kind: PluginNoticeActionKind;
  target: string;
  params?: Record<string, string>;
}

export interface PluginNotifyInput {
  level?: PluginNoticeLevel;
  title: string;
  description?: string;
  dedupeKey?: string;
  durationMs?: number;
  persist?: boolean;
  action?: PluginNoticeAction;
}

export type PluginMessageActionKind =
  | 'openPage'
  | 'openDockTab'
  | 'openHostView'
  | 'openConnectionLogin'
  | 'invokeAction'
  | 'askAi';

export interface PluginMessageAskAiPayload {
  prompt: string;
  contextTitle?: string;
  contextBody?: string;
  ruleId?: string;
  pluginId?: string;
  runId?: string;
  taskId?: string;
}

export interface PluginMessageInvokeActionPayload {
  /** 可选目标业务连接 ID（必须归属当前插件自身）。 */
  connectionId?: string;
  /** 传给本插件已声明 service action 的结构化入参（宿主在执行前按 inputSchema 校验，序列化后 ≤ 8 KiB）。 */
  params?: Record<string, unknown>;
}

export interface PluginMessagePublishAction {
  id?: string;
  label: string;
  kind: PluginMessageActionKind;
  /**
   * 动作目标：
   * - `openPage` / `openDockTab`：本插件声明的 `pageId`（必填）；
   * - `openHostView`：宿主白名单视图 `'tasks' | 'settings' | 'conversation'`（必填）；
   * - `invokeAction`：本插件在 `service.actions[]` 中声明的动作名（必填）；
   * - `openConnectionLogin`：可选业务连接 ID（省略时由宿主自动解析当前插件活跃/已过期连接）；
   * - `askAi`：不使用 `target`，请使用 `aiPayload`。
   */
  target?: string;
  /** 跳转类动作的字符串参数（`openPage` / `openDockTab` / `openHostView`）。 */
  params?: Record<string, string>;
  /** `kind === 'askAi'` 时的 AI 诊断上下文载荷。 */
  aiPayload?: PluginMessageAskAiPayload;
  /** `kind === 'invokeAction'` 时的结构化调用载荷（`connectionId` + `params`）。 */
  actionPayload?: PluginMessageInvokeActionPayload;
  /** 可选（Spec v3.2.4+）：仅对 `invokeAction` 生效；确认执行成功后自动将本条待处理消息标为已处理（`resolved`）。 */
  autoResolve?: boolean;
  primary?: boolean;
}

export interface PluginMessagePublishInput {
  topic?: string;
  /**
   * 消息形态：
   * - `'notice'`（默认）：纯知会型消息；
   * - `'actionable'`：待用户处理/异常恢复/待办告警消息；**必须附带至少 1 个可执行动作（`action` 或 `actions[]`，最多 4 个）**。
   */
  kind?: 'notice' | 'actionable';
  level?: PluginNoticeLevel;
  title: string;
  description?: string;
  bodyMarkdown?: string;
  evidence?: string[];
  dedupeKey?: string;
  durationMs?: number;
  persist?: boolean;
  action?: PluginMessagePublishAction;
  actions?: PluginMessagePublishAction[];
}

export interface PluginMessagePublishResult {
  accepted: boolean;
  id?: string;
  reason?: 'rate_limited' | string;
  deduped?: boolean;
}

export interface PluginMessagesApi {
  /** 向客户端统一消息中心（MessageHub）发布结构化业务消息（同时支持服务端 `ctx.messages.publish` 与插件 UI `window.ibasePlugin.messages.publish`）。 */
  publish(input: PluginMessagePublishInput): Promise<PluginMessagePublishResult>;
}

export type PluginConfirmTone = 'default' | 'danger';

export interface PluginConfirmInput {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: PluginConfirmTone;
}

export type PluginTaskReportPhase = 'running' | 'succeeded' | 'failed' | 'cancelled';

export interface PluginTaskReportInput {
  taskId: string;
  title: string;
  phase: PluginTaskReportPhase;
  message: string;
  percent?: number;
}

export interface BusinessConnectionSecretStatus {
  hasSecrets: boolean;
  keys: string[];
  updatedAt?: string;
}

export interface PluginConnectionSecretSignSpec {
  algorithm?: 'md5' | 'sha256';
  mode: 'sorted-kv-prefix' | 'sorted-kv-wrap';
  secretKey: string;
  signField?: string;
  target: 'form' | 'query';
  fields?: Record<string, string>;
  injectSecrets?: Record<string, string>;
  appendSecrets?: string[];
  extractResponseSecrets?: Record<string, string>;
}

export interface PluginConnectionCookieHashSignSpec {
  cookieName: string;
  delimiter?: string;
  partIndex?: number;
  template: string;
  algorithm?: 'md5' | 'sha256';
  queryParam: string;
}

export interface PluginConnectionSecretHeaderSpec {
  secretKey: string;
  prefix?: string;
  optional?: boolean;
}

export interface IbasePluginBridge {
  context: {
    get(): Promise<PluginUiContextSnapshot>;
    onChange(listener: (ctx: PluginUiContextSnapshot) => void): () => void;
  };
  theme: {
    get(): Promise<PluginThemeSnapshot>;
    onChange(listener: (theme: PluginThemeSnapshot) => void): () => void;
  };
  locale: {
    get(): Promise<PluginLocaleSnapshot>;
    onChange(listener: (locale: PluginLocaleSnapshot) => void): () => void;
  };
  storage: PluginStorageClient;
  db: PluginDbClient;
  connections: {
    list(): Promise<BusinessConnectionSummary[]>;
    listAll(): Promise<BusinessConnectionSummary[]>;
    create(input: CreateBusinessConnectionPayload): Promise<BusinessConnectionSummary>;
    update(connectionId: string, patch: Partial<Omit<CreateBusinessConnectionPayload, 'id' | 'connectorId'>>): Promise<BusinessConnectionSummary>;
    clearSession(connectionId: string): Promise<BusinessConnectionSummary>;
    remove(connectionId: string): Promise<boolean>;
    openLogin(connectionId: string, url?: string): Promise<{ url: string; partition: string; label: string }>;
    openLoginWindow?(connectionId: string, options?: Record<string, unknown>): Promise<Record<string, unknown>>;
    autoRelogin?(connectionId: string, options?: Record<string, unknown>): Promise<Record<string, unknown>>;
    verify(connectionId: string, verifyUrl?: string): Promise<BusinessConnectionSummary>;
    saveCredentials?(connectionId: string, input: { accountName: string; password: string }): Promise<{ hasCredentials: boolean; accountName?: string; updatedAt?: string }>;
    getCredentialStatus?(connectionId: string): Promise<{ hasCredentials: boolean; accountName?: string; updatedAt?: string }>;
    clearCredentials?(connectionId: string): Promise<boolean>;
    saveSecrets?(connectionId: string, secrets: Record<string, string>): Promise<BusinessConnectionSecretStatus>;
    getSecretStatus?(connectionId: string): Promise<BusinessConnectionSecretStatus>;
    clearSecrets?(connectionId: string, keys?: string[]): Promise<BusinessConnectionSecretStatus>;
  };
  scope: {
    get(): Promise<{ workspacePath: string; scope: WorkspacePluginScope }>;
    set(mode: WorkspaceScopeMode, connectionIds: string[]): Promise<WorkspacePluginScope>;
  };
  operations: {
    invoke<T = unknown>(action: string, options?: { connectionId?: string; params?: Record<string, unknown> }): Promise<T>;
  };
  runtime?: PluginRuntimeApi;
  inbox?: PluginInboxApi;
  messages?: PluginMessagesApi;
  ai?: PluginAiApi;
  agent: {
    attachRef(ref: PluginObjectRef): Promise<PluginObjectRef>;
    attachContext(snapshot: PluginContextSnapshotInput): Promise<PluginContextSnapshot>;
    prefillPrompt(text: string): Promise<boolean>;
  };
  ui: {
    openPage(pageId: string, params?: Record<string, string>): Promise<boolean>;
    openDockTab(pageId: string, params?: Record<string, string>): Promise<boolean>;
    /** Navigate to a whitelisted host shell view (e.g. tasks / settings / conversation) with optional plugin filter & focus target. */
    openHostView?(view: PluginHostViewId, options?: PluginOpenHostViewOptions): Promise<boolean>;
    closePanel(): Promise<boolean>;
    setActionBar(payload: PluginActionBarPayload | null): Promise<boolean>;
    invalidateWidgets(widgetIds?: string[]): Promise<boolean>;
    notify(input: PluginNotifyInput): Promise<boolean>;
    confirm(input: PluginConfirmInput): Promise<boolean>;
    reportTask(input: PluginTaskReportInput): Promise<boolean>;
  };
  sharedContext?: {
    get(): Promise<Record<string, unknown>>;
    patch(patch: Record<string, unknown>): Promise<Record<string, unknown>>;
    onChanged(listener: (state: Record<string, unknown>) => void): () => void;
  };
}

export type PluginHostViewId = 'tasks' | 'settings' | 'conversation';
export type PluginHostViewTasksTab = 'sops' | 'rules' | 'schedules' | 'audit' | 'runs';

export interface PluginOpenHostViewOptions {
  /** Target sub-tab inside the host `tasks` view. */
  tab?: PluginHostViewTasksTab;
  /** Optional whitelisted sub-view (e.g. settings category or tasks sub-view). */
  subView?: string;
  /** Optional plugin ID to pre-filter host lists (defaults to the calling plugin's ID in `tasks` view). */
  pluginId?: string;
  /** Optional SOP instance ID to focus/highlight in the host automation panel. */
  sopInstanceId?: string;
  /** Optional rule ID to focus/highlight in the host automation panel. */
  ruleId?: string;
}

export interface PluginConnectionFetchInput {
  connectionId?: string;
  url: string;
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  bodyEncoding?: 'utf8' | 'base64';
  responseType?: 'text' | 'base64';
  timeoutMs?: number;
  followSameOriginRedirects?: boolean;
  allowSessionCookies?: boolean;
  cookieHashSign?: PluginConnectionCookieHashSignSpec;
  secretSign?: PluginConnectionSecretSignSpec;
  secretHeaders?: Record<string, PluginConnectionSecretHeaderSpec>;
  extractResponseSecrets?: Record<string, string>;
  sideEffect?: 'read' | 'write';
}

export interface PluginConnectionFetchResult<TJson = unknown> {
  status: number;
  contentType: string;
  json?: TJson;
  text: string;
  base64?: string;
  finalUrl?: string;
  accountId?: string;
  tenantId?: string;
}

export type AutomationTrigger =
  | { mode: 'cron'; expression: string; timezone?: string }
  | {
      mode: 'interval_window';
      intervalMinutes: number;
      daysOfWeek?: number[];
      dayTimeRanges?: Array<{ start: string; end: string }>;
      dateRange?: { start?: string; end?: string };
      timezone?: string;
    }
  | { mode: 'once'; runAt: string }
  | { mode: 'signal'; topic: string; sourcePluginId?: string; objectType?: string };

export interface AutomationJobUpsertInput {
  id: string;
  title: string;
  enabled?: boolean;
  trigger: AutomationTrigger;
  targetAction: string;
  connectionId?: string;
  params?: Record<string, unknown>;
  admission?: {
    resourceKey?: string;
    batchGroup?: { key: string; limit: number };
    priority?: 'urgent' | 'normal';
  };
  throttle?: {
    windowDedupe?: boolean;
    cooldownSec?: number;
    maxPerDay?: number;
  };
  resilience?: {
    misfirePolicy?: 'skip' | 'run_once_if_in_window';
    consecutiveFailurePauseLimit?: number;
    dryRun?: boolean;
  };
  editPageId?: string;
  editParams?: Record<string, string>;
}

export interface AutomationEvaluateRequest {
  engine: 'tri-state' | 'zen-jdm';
  facts: Record<string, unknown>;
  conditions?: Array<{
    id?: string | number;
    fact: string;
    label?: string;
    operator: string;
    value?: unknown;
    rhsFact?: string;
    rhsMultiplier?: number;
    valueType?: 'number' | 'enum' | 'boolean' | 'string';
  }>;
  program?: Record<string, unknown>;
  decision?: Record<string, unknown>;
  requiredFacts?: string[];
}

export interface AutomationEvaluateResult {
  engine: 'tri-state' | 'zen-jdm';
  status: 'MATCHED' | 'NOT_MATCHED' | 'UNKNOWN';
  matched: boolean;
  output?: unknown;
  results?: unknown[];
  trace?: unknown;
  missingFacts?: string[];
  details?: string;
}

export interface PluginRuntimeApi {
  schedules: {
    list(): Promise<unknown[]>;
    upsert(job: AutomationJobUpsertInput): Promise<unknown>;
    remove(jobId: string): Promise<boolean>;
    setEnabled(jobId: string, enabled: boolean): Promise<unknown>;
    runNow(jobId: string, options?: { dryRun?: boolean }): Promise<unknown>;
  };
  signals: {
    emit(input: {
      topic: string;
      ref?: PluginObjectRef;
      payload?: Record<string, unknown>;
      hop?: number;
      traceId?: string;
    }): Promise<{ accepted: boolean; routed: number; id: string }>;
    listAvailable(): Promise<Array<{ pluginId: string; pluginName: string; topic: string }>>;
    requestSubscription(input: { topic: string; sourcePluginId?: string; reason?: string }): Promise<{ granted: boolean; grant?: unknown }>;
    listSubscriptions(): Promise<unknown[]>;
  };
  capabilities: {
    listAvailable(): Promise<Array<{ pluginId: string; pluginName: string; name: string; access?: 'read' | 'write'; title: string; description?: string }>>;
    requestAccess(input: { capability: string; access?: 'read' | 'write'; providerPluginId?: string; reason?: string }): Promise<{ granted: boolean; grant?: unknown }>;
    query<T = unknown>(capability: string, params?: Record<string, unknown>, options?: { providerPluginId?: string; connectionId?: string }): Promise<PluginControlResult<T>>;
    invoke?<T = unknown>(capability: string, params?: Record<string, unknown>, options?: { providerPluginId?: string; connectionId?: string }): Promise<PluginControlResult<T>>;
  };
  evaluate(request: AutomationEvaluateRequest): Promise<AutomationEvaluateResult>;
  grants: {
    list(): Promise<unknown[]>;
    request(input: {
      action: string;
      connectionId?: string;
      title: string;
      summary: string;
      maxExecutionsPerDay?: number;
      maxTotalExecutions?: number;
      paramLimits?: Record<string, { min?: number; max?: number; maxLength?: number }>;
      ttlMinutes?: number;
    }): Promise<{ granted: boolean; grant?: unknown }>;
    revoke(grantId: string): Promise<boolean>;
  };
  escalateToAgent(input: {
    label: string;
    summary: string;
    refs?: PluginObjectRef[];
    prompt?: string;
    coalesceKey?: string;
    hop?: number;
    /** 默认 'draft'（挂靠前台草稿）；'background-run' 在用户开启无人值守 AI 时自动拉起后台 Agent 处置。 */
    mode?: 'draft' | 'background-run';
  }): Promise<{ accepted: boolean; reason?: string; coalesced?: boolean; effectiveMode?: 'draft' | 'background-run' }>;
  agent?: {
    /** 去 Pi 化的通用 Agent 协作入口：触发基座智能体任务。 */
    runTask(input: {
      label?: string;
      title?: string;
      summary?: string;
      prompt?: string;
      refs?: PluginObjectRef[];
      dedupeKey?: string;
      mode?: 'draft' | 'background' | 'background-run';
    }): Promise<{ accepted: boolean; reason?: string; coalesced?: boolean; effectiveMode?: 'draft' | 'background-run' }>;
  };
  rules?: {
    /** 通知宿主立即失效本插件的规则中心动态元数据缓存并触发规则契约完整性守护检查。 */
    invalidateMetadata(reason?: string): Promise<{ ok: boolean; checkedRules?: number; pausedRules?: number }>;
  };
  audits(limit?: number): Promise<unknown[]>;
}

export type PluginInboxSeverity = 'info' | 'warning' | 'urgent';
export type PluginInboxStatus = 'pending' | 'executing' | 'resolved' | 'dismissed';
export type ProposalRiskLevel = 'low' | 'medium' | 'high';

export interface PluginActionProposalItem {
  id: string;
  label: string;
  description?: string;
  pluginId: string;
  action: string;
  connectionId?: string;
  params?: Record<string, unknown>;
  defaultChecked?: boolean;
  riskLevel?: ProposalRiskLevel;
}

export interface PluginInboxItem {
  id: string;
  pluginId: string;
  pluginName?: string;
  domain?: IbasePluginBusinessDomain;
  dedupeKey?: string;
  severity: PluginInboxSeverity;
  tag?: string;
  title: string;
  summary?: string;
  evidence?: string[];
  deepLink?: { pageId: string; params?: Record<string, string>; label?: string };
  proposal?: {
    title?: string;
    riskLevel?: ProposalRiskLevel;
    actions: PluginActionProposalItem[];
  };
  status: PluginInboxStatus;
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string;
}

export interface PluginInboxUpsertInput {
  id?: string;
  dedupeKey?: string;
  domain?: IbasePluginBusinessDomain;
  severity?: PluginInboxSeverity;
  tag?: string;
  title: string;
  summary?: string;
  evidence?: string[];
  deepLink?: { pageId: string; params?: Record<string, string>; label?: string };
  proposal?: {
    title?: string;
    riskLevel?: ProposalRiskLevel;
    actions: Array<{
      id?: string;
      label: string;
      description?: string;
      pluginId?: string;
      action: string;
      connectionId?: string;
      params?: Record<string, unknown>;
      defaultChecked?: boolean;
      riskLevel?: ProposalRiskLevel;
    }>;
  };
}

export interface PluginInboxApi {
  list(): Promise<{ items: PluginInboxItem[]; pendingCount: number }>;
  upsert(input: PluginInboxUpsertInput): Promise<PluginInboxItem>;
  resolve(id: string, status?: 'resolved' | 'dismissed'): Promise<PluginInboxItem | null>;
}

export interface PluginAiImageInput {
  /** 仅允许 png/jpeg/webp/gif base64 dataUrl（单张 ≤ 6 MiB，每次最多 4 张）。 */
  dataUrl: string;
  detail?: 'auto' | 'low' | 'high';
}

export interface PluginAiCompleteInput {
  prompt: string;
  system?: string;
  context?: Record<string, unknown> | string;
  images?: PluginAiImageInput[];
  purpose?: string;
  responseFormat?: 'text' | 'json';
  outputSchema?: Record<string, unknown>;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}

export interface PluginAiCompleteData {
  text: string;
  json?: unknown;
  model: string;
  durationMs: number;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
}

export type PluginAiImageQuality = 'auto' | 'low' | 'medium' | 'high' | 'xhigh' | 'max' | 'standard' | 'hd';
export type PluginAiImageOutputFormat = 'png' | 'jpeg' | 'webp';
export type PluginAiImageBackground = 'auto' | 'transparent' | 'opaque';
export type PluginAiImageInputFidelity = 'low' | 'high';

export interface PluginAiGenerateImageInput {
  prompt: string;
  provider?: string;
  modelId?: string;
  size?: string;
  n?: number;
  quality?: PluginAiImageQuality;
  outputFormat?: PluginAiImageOutputFormat;
  background?: PluginAiImageBackground;
  purpose?: string;
  timeoutMs?: number;
}

export interface PluginAiEditImageInput {
  prompt: string;
  images: PluginAiImageInput[];
  mask?: PluginAiImageInput;
  provider?: string;
  modelId?: string;
  size?: string;
  n?: number;
  quality?: PluginAiImageQuality;
  outputFormat?: PluginAiImageOutputFormat;
  background?: PluginAiImageBackground;
  inputFidelity?: PluginAiImageInputFidelity;
  purpose?: string;
  timeoutMs?: number;
}

export interface PluginAiImageOutputItem {
  dataUrl?: string;
  url?: string;
  mimeType: string;
  revisedPrompt?: string;
}

export interface PluginAiImageData {
  images: PluginAiImageOutputItem[];
  model: string;
  provider?: string;
  durationMs: number;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
}

export interface PluginAiApi {
  /** 宿主轻量直调 AI 原语（无会话、无工具循环、支持 JSON Schema 校验输出）。 */
  complete(input: PluginAiCompleteInput): Promise<PluginControlResult<PluginAiCompleteData>>;
  /** 宿主受控图片生成协议（OpenAI Images API `/images/generations`，凭据不出主进程）。 */
  generateImage?(input: PluginAiGenerateImageInput): Promise<PluginControlResult<PluginAiImageData>>;
  /** 宿主受控图片编辑协议（OpenAI Images API `/images/edits` multipart，支持参考图与蒙版，凭据不出主进程）。 */
  editImage?(input: PluginAiEditImageInput): Promise<PluginControlResult<PluginAiImageData>>;
}

export interface PluginServiceLogger {
  debug(message: string, fields?: Record<string, unknown>): void;
  info(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
}

export interface PluginExportedCookieItem {
  name: string;
  value: string;
  domain: string;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  expirationDate?: number;
}

export interface PluginServiceContext {
  pluginId: string;
  workspacePath?: string;
  connectionId?: string;
  /** 本次调用链追踪 ID（跨轻信号、跨插件能力桥与日志贯通）。 */
  traceId: string;
  /** 可选父调用链追踪 ID（跨插件调用或自动化编排透传）。 */
  parentTraceId?: string;
  /** 单次服务动作调用请求 ID。 */
  requestId: string;
  /** 结构化脱敏日志器（写入宿主诊断缓冲与插件 logs/service-YYYY-MM-DD.jsonl）。 */
  log: PluginServiceLogger;
  automation?: {
    jobId?: string;
    windowKey?: string;
    batchId?: string;
    dryRun?: boolean;
    signal?: { id: string; topic: string; sourcePluginId: string; ref?: PluginObjectRef; payload?: Record<string, unknown>; hop: number; traceId: string };
  };
  storage: {
    get<T = unknown>(key: string): Promise<T | undefined>;
    set(key: string, value: unknown): Promise<void>;
    delete(key: string): Promise<boolean>;
    list(prefix?: string): Promise<Array<{ key: string; value: unknown }>>;
  };
  db: PluginDbClient;
  /** 宿主通用数据集与大结果文件仓（Spec v3.1：支持自然键超集复用、标签写失效、本地 0 Token 二次聚合与四重自动清理）。 */
  dataset: {
    save(input: {
      records: Record<string, unknown>[];
      schemaId?: string;
      fields?: string[];
      queryKey?: string;
      grainKey?: string;
      cacheScope?: 'session' | 'connection';
      cacheTags?: string[];
      coverage?: 'all' | 'subset';
      ttlMs?: number;
      expiresAt?: string | number;
      runKind?: 'session' | 'task_run' | 'rule_tick';
      connectionId?: string;
      summary?: Record<string, unknown>;
    }): Promise<Record<string, unknown>>;
    find(input: {
      queryKey?: string;
      grainKey?: string;
      requiredFields?: string[];
      requireAllCoverage?: boolean;
      cacheScope?: 'session' | 'connection';
      connectionId?: string;
      runKind?: 'session' | 'task_run' | 'rule_tick';
    }): Promise<Record<string, unknown> | null>;
    read(input: {
      ref: string;
      cursor?: number;
      limit?: number;
      fields?: string[];
      maxBytes?: number;
    }): Promise<Record<string, unknown>>;
    query(input: Record<string, unknown>): Promise<Record<string, unknown>>;
    invalidate(input?: { connectionId?: string; tags?: string[] }): Promise<{ invalidatedScopes?: number; invalidatedTags?: number }>;
  };
  connections: {
    list(): Promise<BusinessConnectionSummary[]>;
    getCredentialStatus?(connectionId?: string): Promise<{ hasCredentials: boolean; accountName?: string; updatedAt?: string }>;
    getSecretStatus?(connectionId?: string): Promise<BusinessConnectionSecretStatus>;
    autoRelogin?(options: Record<string, unknown>): Promise<{ ok: boolean; loggedIn: boolean; reason: string; finalUrl?: string; manualLoginRequired?: boolean; autoFilled?: boolean }>;
    fetch<TJson = unknown>(input: PluginConnectionFetchInput): Promise<PluginConnectionFetchResult<TJson>>;
    removeCookies?(input: { connectionId?: string; domain: string; names: string[] }): Promise<{ removed: number }>;
    flushCookies?(input?: { connectionId?: string }): Promise<{ captured: number }>;
    exportCookies?(input?: {
      connectionId?: string;
      domain?: string;
      names?: string[];
      format?: 'array' | 'header';
    }): Promise<{ cookies: PluginExportedCookieItem[]; cookieHeader: string }>;
    importCookies?(input: {
      connectionId?: string;
      cookies: Array<{
        name: string;
        value: string;
        domain: string;
        path?: string;
        secure?: boolean;
        httpOnly?: boolean;
        sameSite?: 'unspecified' | 'no_restriction' | 'lax' | 'strict';
        expirationDate?: number;
      }>;
    }): Promise<{ imported: number }>;
  };
  runtime?: PluginRuntimeApi;
  inbox?: PluginInboxApi;
  messages?: PluginMessagesApi;
  ai?: PluginAiApi;
  remote?: {
    grantStatus(): Promise<{ granted: boolean; grant?: unknown }>;
    requestAccess(reason?: string): Promise<{ granted: boolean; grant?: unknown }>;
    revokeAccess(): Promise<{ revoked: boolean }>;
    audits?(limit?: number): Promise<unknown[]>;
    secrets: {
      read(connectionId: string): Promise<Record<string, string> | null>;
    };
    channelSecrets?: {
      save(connectionId: string, secrets: Record<string, string>): Promise<{ hasSecrets: boolean; keys: string[]; updatedAt?: string }>;
      createConnection(input: Record<string, unknown>): Promise<{ id: string; connectorId: string; label: string }>;
    };
    session: {
      status(): Promise<Record<string, unknown>>;
      list(limitOrOptions?: number | Record<string, unknown>): Promise<Array<Record<string, unknown>>>;
      listSessions?(limitOrOptions?: number | Record<string, unknown>): Promise<Array<Record<string, unknown>>>;
      listWorkspaces?(): Promise<{ activeWorkspacePath?: string; workspaces: Array<{ workspacePath: string; name: string; sessionCount: number; archived: boolean }> }>;
      listRoles?(): Promise<{ activeProfileId?: string; profiles: Array<{ id: string; name: string; source: 'builtin' | 'plugin' | 'custom'; pluginId?: string; pluginName?: string }> }>;
      listModels?(): Promise<{ currentModelId?: string; models: Array<{ id: string; name: string; provider: string; reasoning?: boolean }> }>;
      setModel?(input: Record<string, unknown>): Promise<{ ok: boolean; modelId?: string; name?: string; provider?: string; reason?: string }>;
      send(input: Record<string, unknown>): Promise<Record<string, unknown>>;
      stop(input: Record<string, unknown>): Promise<Record<string, unknown>>;
    };
    interaction: {
      listPending(): Promise<{ approvals: Array<Record<string, unknown>>; questions: Array<Record<string, unknown>> }>;
      respondApproval(input: Record<string, unknown>): Promise<{ ok: boolean; reason?: string }>;
      respondQuestion(input: Record<string, unknown>): Promise<{ ok: boolean; reason?: string }>;
    };
    scheduler: {
      list(): Promise<Array<Record<string, unknown>>>;
      runNow(input: Record<string, unknown>): Promise<Record<string, unknown>>;
      setEnabled(input: Record<string, unknown>): Promise<Record<string, unknown>>;
    };
    plugin: {
      list(): Promise<Array<Record<string, unknown>>>;
      invoke(input: Record<string, unknown>): Promise<unknown>;
    };
  };
  notify?(input: PluginNotifyInput): Promise<void>;
  reportProgress?(input: PluginTaskReportInput): Promise<void>;
  invalidateWidgets?(widgetIds?: string[]): Promise<void>;
}

export type PluginServiceActionHandler<
  TParams extends Record<string, unknown> = Record<string, unknown>,
  TResult = unknown,
> = (params: TParams, context: PluginServiceContext) => Promise<TResult> | TResult;

export interface PluginServiceRegisterApi {
  readonly pluginId: string;
  registerAction<TParams extends Record<string, unknown> = Record<string, unknown>, TResult = unknown>(
    name: string,
    handler: PluginServiceActionHandler<TParams, TResult>,
  ): void;
  onHostEvent?(handler: (event: { type: string; payload: Record<string, unknown>; timestamp: number }, context: PluginServiceContext) => Promise<void> | void): void;
  onDispose(handler: () => Promise<void> | void): void;
}

export interface PluginServiceModule {
  actions?: Record<string, PluginServiceActionHandler>;
  activate?(api: PluginServiceRegisterApi): Promise<void> | void;
  dispose?(): Promise<void> | void;
}

// ---------------- Business Write Approval Diff, Declarative Cards & Lightweight Playbook (Additive v3.1+) ----------------

export type BusinessApprovalDiffScalar = string | number | boolean | null;

export interface BusinessApprovalDiffLabeledValue {
  /** 可选原始机器值（用于悬停提示与技术详情对照）。 */
  value?: BusinessApprovalDiffScalar;
  /** 主视图优先展示的人类可读文案（如「待审批」「已确认采购」）。 */
  label: string;
}

export type BusinessApprovalDiffValue =
  | BusinessApprovalDiffScalar
  | BusinessApprovalDiffLabeledValue;

export interface BusinessApprovalDiffItem {
  field: string;
  label?: string;
  /** 变更前值：标量或 `{ value, label }` 结构；主视图优先展示 `beforeLabel` / `label`。 */
  before?: BusinessApprovalDiffValue;
  /** 变更后值：标量或 `{ value, label }` 结构；主视图优先展示 `afterLabel` / `label`。 */
  after?: BusinessApprovalDiffValue;
  /** 可选（Spec v3.2.3+）：变更前人类可读展示文案（主视图优先显示，原始值放入悬停提示或技术详情）。 */
  beforeLabel?: string;
  /** 可选（Spec v3.2.3+）：变更后人类可读展示文案（主视图优先显示，原始值放入悬停提示或技术详情）。 */
  afterLabel?: string;
  unit?: string;
}

export interface BusinessApprovalDisplayField {
  /** 可选：关联写操作入参原始字段名（用于技术详情对照与去重）。 */
  field?: string;
  /** 主视图展示的中文/人话字段名。 */
  label: string;
  /** 字段值：标量或 `{ value, label }` 结构；若提供 `valueLabel` 或 `label`，主视图优先展示人话文案。 */
  value?: BusinessApprovalDiffValue;
  /** 可选：人类可读展示文案（主视图优先显示，原始值放入悬停提示或技术详情）。 */
  valueLabel?: string;
  unit?: string;
}

export interface BusinessApprovalDiff {
  /** 可选：清晰业务主标题（存在时写操作确认弹窗主标题优先展示，替代通用技术动作名）。 */
  title?: string;
  /** 可选：清晰业务摘要标题（未提供 title 时写操作确认弹窗主标题优先展示）。 */
  summary?: string;
  riskLevel?: 'low' | 'medium' | 'high';
  impactCount?: number;
  targetSummary?: string;
  changes: BusinessApprovalDiffItem[];
  /** 可选（Spec v3.2.3+）：插件显式声明的主视图人话摘要字段（如「备注说明」「审批结论」）。 */
  displayFields?: BusinessApprovalDisplayField[];
}

export type BusinessCardTone = 'primary' | 'default' | 'danger';
export type BusinessBadgeTone = 'positive' | 'negative' | 'warning' | 'neutral' | 'info';

export type BusinessColumnFormat =
  | 'text'
  | 'number'
  | 'currency'
  | 'percent'
  | 'badge'
  | 'tags'
  | 'boolean'
  | 'date'
  | 'progress'
  | 'link';

export type BusinessCellValue =
  | string
  | number
  | boolean
  | null
  | Array<string | number>
  | Record<string, unknown>;

export interface BusinessStatusBadge {
  label: string;
  tone?: BusinessBadgeTone;
}

export interface BusinessCardAction {
  label: string;
  prompt: string;
  tone?: BusinessCardTone;
}

export interface BusinessKpiCardSpec {
  kind: 'kpi';
  title: string;
  subtitle?: string;
  metrics: Array<{
    label: string;
    value: string | number;
    delta?: string;
    tone?: 'positive' | 'negative' | 'warning' | 'neutral';
  }>;
  actions?: BusinessCardAction[];
}

export interface BusinessTableColumn {
  key: string;
  label: string;
  align?: 'left' | 'right' | 'center';
  format?: BusinessColumnFormat;
  sortable?: boolean;
  filterable?: boolean;
  badgeTones?: Record<string, BusinessBadgeTone>;
  currencySymbol?: string;
}

export interface BusinessTableFilterSpec {
  key: string;
  label?: string;
  type: 'select' | 'multi-select' | 'range';
  options?: string[];
}

export interface BusinessTableRowAction {
  label: string;
  promptTemplate: string;
  tone?: BusinessCardTone;
}

export interface BusinessTableBatchAction {
  label: string;
  promptTemplate: string;
  tone?: BusinessCardTone;
  requireSelection?: boolean;
}

export interface BusinessTableCardSpec {
  kind: 'table';
  title: string;
  subtitle?: string;
  columns: BusinessTableColumn[];
  rows: Array<Record<string, BusinessCellValue>>;
  rowKey?: string;
  selectable?: boolean;
  searchable?: boolean;
  sortable?: boolean;
  pageSize?: number;
  expandable?: boolean;
  filters?: BusinessTableFilterSpec[];
  rowActions?: BusinessTableRowAction[];
  batchActions?: BusinessTableBatchAction[];
}

export interface BusinessFormCardSpec {
  kind: 'form';
  title: string;
  description?: string;
  fields: Array<{
    name: string;
    label: string;
    type: 'text' | 'number' | 'select' | 'textarea' | 'date' | 'toggle';
    required?: boolean;
    placeholder?: string;
    defaultValue?: string | number | boolean;
    options?: Array<{ label: string; value: string }>;
  }>;
  submitLabel?: string;
  promptTemplate: string;
}

export interface BusinessPlaybookCardSpec {
  kind: 'playbook';
  title: string;
  summary?: string;
  steps: Array<{
    id: string;
    kind: 'action' | 'dataset' | 'llm' | 'approval';
    title: string;
    status: 'pending' | 'running' | 'waiting_approval' | 'done' | 'failed' | 'skipped';
    detail?: string;
  }>;
  runPrompt?: string;
  runLabel?: string;
}

export interface BusinessDetailCardSpec {
  kind: 'detail';
  title: string;
  subtitle?: string;
  status?: BusinessStatusBadge;
  sections: Array<{
    title?: string;
    items: Array<{
      label: string;
      value: BusinessCellValue;
      format?: BusinessColumnFormat;
      tone?: BusinessBadgeTone;
      currencySymbol?: string;
    }>;
  }>;
  actions?: BusinessCardAction[];
}

export interface BusinessListCardSpec {
  kind: 'list';
  title: string;
  subtitle?: string;
  items: Array<{
    id: string;
    title: string;
    subtitle?: string;
    status?: BusinessStatusBadge;
    tags?: string[];
    meta?: Array<{ label: string; value: string | number }>;
    detail?: string;
    actions?: BusinessCardAction[];
  }>;
  searchable?: boolean;
  filterByStatus?: boolean;
  selectable?: boolean;
  pageSize?: number;
  batchActions?: BusinessTableBatchAction[];
}

export type BusinessCardSpec =
  | BusinessKpiCardSpec
  | BusinessTableCardSpec
  | BusinessFormCardSpec
  | BusinessPlaybookCardSpec
  | BusinessDetailCardSpec
  | BusinessListCardSpec;

export type PluginPlaybookStepKind = 'action' | 'dataset' | 'llm' | 'approval';

export interface PluginPlaybookStep {
  id: string;
  kind: PluginPlaybookStepKind;
  title: string;
  description?: string;
  /** Referenced plugin service action name when kind === 'action' | 'dataset'. */
  action?: string;
  /** Optional default action parameters or template bindings. */
  params?: Record<string, unknown>;
  /** Optional prompt instruction when kind === 'llm'. */
  promptTemplate?: string;
  /** Whether human confirmation is required before executing this step. */
  requiresApproval?: boolean;
}

export interface PluginPlaybookManifest {
  id: string;
  title: string;
  summary?: string;
  domain?: IbasePluginBusinessDomain;
  tags?: string[];
  steps: PluginPlaybookStep[];
  defaultRunPrompt?: string;
}

declare global {
  interface Window {
    readonly ibasePlugin?: IbasePluginBridge;
    readonly IbaseI18n?: {
      createI18n(options?: {
        messages?: Record<string, Record<string, string>>;
        defaultLocale?: string;
        fallbackLocale?: string;
        autoSync?: boolean;
        autoDom?: boolean;
        onLocaleChange?: (locale: string, instance: unknown) => void;
      }): {
        readonly ready: Promise<unknown>;
        getLocale(): string;
        getDir(): 'ltr' | 'rtl';
        getAvailableLocales(): PluginLocaleMeta[];
        registerMessages(localeCode: string, dict: Record<string, string>): void;
        setLocale(localeCode: string): void;
        t(key: string, params?: Record<string, string | number | boolean | null | undefined>, fallback?: string): string;
        applyDom(scope?: ParentNode): void;
        onChange(listener: (locale: string, instance: unknown) => void): () => void;
      };
      interpolate(template: string, params?: Record<string, string | number | boolean | null | undefined>): string;
      normalizeLocale(input?: string | null, availableLocales?: PluginLocaleMeta[]): string;
    };
  }
}

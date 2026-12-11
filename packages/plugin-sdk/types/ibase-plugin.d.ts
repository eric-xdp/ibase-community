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

export interface IbasePluginServiceActionDeclaration {
  name: string;
  title: string;
  sideEffect: 'read' | 'write';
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
  /** Wire transport: remote HTTPS streamable HTTP ('http') or local stdio subprocess ('stdio'). */
  transport: PluginMcpServerTransport;
  /**
   * Default 'federated': NEVER flat-injected into Agent context; indexed into unified
   * CapabilitySearch and called via ibase_plugin_search / ibase_plugin_describe / ibase_plugin_invoke.
   * 'passthrough' opts into direct MCP projection where permitted by host policy.
   */
  exposure?: PluginMcpServerExposure;
  /** Remote HTTPS endpoint URL (transport === 'http' only; for 'http', either url or credentialsAction MUST be declared). */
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
  /** Optional dynamic HTTPS endpoint URL (supplies or overrides static url for http transport). */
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

export interface PluginContributesDeclaration {
  modelProviders?: PluginModelProviderContribution[];
  mcpServers?: PluginMcpServerContribution[];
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
  ai?: PluginAiApi;
  agent: {
    attachRef(ref: PluginObjectRef): Promise<PluginObjectRef>;
    attachContext(snapshot: PluginContextSnapshotInput): Promise<PluginContextSnapshot>;
    prefillPrompt(text: string): Promise<boolean>;
  };
  ui: {
    openPage(pageId: string, params?: Record<string, string>): Promise<boolean>;
    openDockTab(pageId: string, params?: Record<string, string>): Promise<boolean>;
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

export interface PluginAiApi {
  /** 宿主轻量直调 AI 原语（无会话、无工具循环、支持 JSON Schema 校验输出）。 */
  complete(input: PluginAiCompleteInput): Promise<PluginControlResult<PluginAiCompleteData>>;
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

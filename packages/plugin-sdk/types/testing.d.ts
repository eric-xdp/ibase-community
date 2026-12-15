import type {
  AutomationEvaluateRequest,
  AutomationEvaluateResult,
  BusinessConnectionSummary,
  IbasePluginManifestV2,
  PluginAiCompleteData,
  PluginAiCompleteInput,
  PluginConnectionFetchInput,
  PluginConnectionFetchResult,
  PluginControlResult,
  PluginExportedCookieItem,
  PluginInboxItem,
  PluginMcpServerContribution,
  PluginMessageChannelContribution,
  PluginModelProviderContribution,
  PluginModelProviderCredentialsResponse,
  PluginModelProviderModelsResponse,
  PluginModelProviderUsageResponse,
  PluginServiceContext,
  PluginServiceModule,
} from './ibase-plugin.js';

export interface MockFetchRoute {
  match: string | RegExp | ((input: PluginConnectionFetchInput) => boolean);
  method?: string;
  respond:
    | PluginConnectionFetchResult
    | ((input: PluginConnectionFetchInput) => PluginConnectionFetchResult | Promise<PluginConnectionFetchResult>);
}

export interface PluginTestSpies {
  kv: Map<string, unknown>;
  jobs: Map<string, unknown>;
  grants: unknown[];
  emittedSignals: Array<Record<string, unknown>>;
  escalations: Array<Record<string, unknown>>;
  inboxItems: PluginInboxItem[];
  publishedMessages: Array<Record<string, unknown>>;
  metadataInvalidations: Array<{ reason: string | null; ts: string }>;
  datasets: Map<string, { meta: Record<string, unknown>; records: Record<string, unknown>[] }>;
  notifications: Array<Record<string, unknown>>;
  invalidatedWidgets: Array<string[] | undefined>;
  removedCookies: Array<Record<string, unknown>>;
  flushedCookies: Array<Record<string, unknown>>;
  exportedCookies: Array<Record<string, unknown>>;
  importedCookies: Array<Record<string, unknown>>;
  aiCalls: Array<Record<string, unknown>>;
  logs: Array<{
    timestamp: string;
    pluginId: string;
    level: 'debug' | 'info' | 'warn' | 'error';
    message: string;
    traceId: string;
    requestId: string;
    fields?: Record<string, unknown>;
  }>;
}

export declare function createMemorySqliteDb(): PluginServiceContext['db'] & { raw: unknown; close(): void };

export declare function createRouteFetchMock(routes?: MockFetchRoute[]): ((
  input: PluginConnectionFetchInput,
) => Promise<PluginConnectionFetchResult>) & {
  calls: Array<PluginConnectionFetchInput & { calledAt: string }>;
};

export declare function evaluateTriStateStandalone(req: AutomationEvaluateRequest): AutomationEvaluateResult;

export declare function invokeActionWithContract<T = unknown>(input: {
  pluginModule: PluginServiceModule | { default?: PluginServiceModule };
  manifest: Pick<IbasePluginManifestV2, 'service'>;
  action: string;
  params?: Record<string, unknown>;
  ctx: PluginServiceContext;
  source?: 'ui' | 'agent' | 'slot' | 'automation' | 'remote';
}): Promise<T>;

export declare function createPluginServiceContext(options?: {
  pluginId?: string;
  connectionId?: string;
  traceId?: string;
  parentTraceId?: string;
  requestId?: string;
  connections?: BusinessConnectionSummary[];
  secretsByConnection?: Record<string, Record<string, string>>;
  credentialsByConnection?: Record<string, { accountName?: string; updatedAt?: string }>;
  fetchHandler?: (input: PluginConnectionFetchInput) => Promise<PluginConnectionFetchResult> | PluginConnectionFetchResult;
  autoReloginHandler?: (opts: Record<string, unknown>) => Promise<Record<string, unknown>> | Record<string, unknown>;
  evaluateFn?: (req: AutomationEvaluateRequest) => Promise<AutomationEvaluateResult> | AutomationEvaluateResult;
  capabilityQueryFn?: (capability: string, params?: Record<string, unknown>, opts?: Record<string, unknown>) => Promise<unknown> | unknown;
  capabilityInvokeFn?: (capability: string, params?: Record<string, unknown>, opts?: Record<string, unknown>) => Promise<unknown> | unknown;
  aiCompleteFn?: (input: PluginAiCompleteInput) => Promise<PluginControlResult<PluginAiCompleteData>> | PluginControlResult<PluginAiCompleteData>;
  exportedCookiesByConnection?: Record<string, PluginExportedCookieItem[]>;
  workspacePath?: string;
}): Promise<PluginServiceContext & { _spies: PluginTestSpies }>;

export interface AssertModelProviderContractOptions {
  ctx?: PluginServiceContext;
  pluginId?: string;
  modelId?: string;
  allowHttpLocalhost?: boolean;
  minExpiryLeadMs?: number;
  now?: () => number;
}

export interface AssertModelProviderContractResult {
  models: PluginModelProviderModelsResponse;
  credentials: PluginModelProviderCredentialsResponse;
  usage?: PluginModelProviderUsageResponse;
}

export declare function assertModelProviderContract(
  service: PluginServiceModule | { default?: PluginServiceModule },
  providerDecl: PluginModelProviderContribution,
  opts?: AssertModelProviderContractOptions,
): Promise<AssertModelProviderContractResult>;

export interface AssertMcpServerManifestContractResult {
  count: number;
  serverIds: string[];
  servers: PluginMcpServerContribution[];
}

export declare function assertMcpServerManifestContract(
  manifest: Pick<IbasePluginManifestV2, 'compatibility' | 'contributes' | 'service'>,
  opts?: { allowEmpty?: boolean },
): AssertMcpServerManifestContractResult;

export interface MockMcpToolDefinition {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  annotations?: Record<string, unknown>;
  handler: (
    args: Record<string, unknown>,
    reqMeta: { headers: Record<string, string | string[] | undefined>; method: string; url: string },
  ) => unknown | Promise<unknown>;
}

export interface MockMcpHttpServerRequestLog {
  method: string;
  url: string;
  rpcMethod?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
  authorized: boolean;
  receivedAt: string;
}

export interface MockMcpHttpServerOptions {
  path?: string;
  serverName?: string;
  serverVersion?: string;
  protocolVersion?: string;
  requiredHeaders?: Record<string, string>;
  authenticate?: (headers: Record<string, string | string[] | undefined>) => boolean | Promise<boolean>;
  onRequest?: (record: MockMcpHttpServerRequestLog) => void;
}

export interface MockMcpHttpServerHandle {
  url: string;
  port: number;
  server: unknown;
  requests: MockMcpHttpServerRequestLog[];
  close(): Promise<void>;
}

export declare function createMockMcpHttpServer(
  tools?: MockMcpToolDefinition[],
  opts?: MockMcpHttpServerOptions,
): Promise<MockMcpHttpServerHandle>;

export interface AssertRuleCenterContractResult {
  revision: string;
  objectTypeCount: number;
  factSourceCount: number;
  actionCount: number;
  sampleObjects: Array<Record<string, unknown>>;
  sampleFacts: Record<string, unknown> | null;
}

export declare function assertRuleCenterContract(
  service: PluginServiceModule | { default?: PluginServiceModule },
  manifest: Pick<IbasePluginManifestV2, 'id' | 'automation'>,
  opts?: { ctx?: PluginServiceContext; pluginId?: string; probeRuntime?: boolean },
): Promise<AssertRuleCenterContractResult>;

export interface AssertMessageChannelContractResult {
  endpoints: Array<{
    endpointId: string;
    label: string;
    channelTag?: string;
    online: boolean;
    boundTargetsCount?: number;
    capabilities: string[];
  }>;
  deliveryResult: Record<string, unknown> | null;
}

export declare function assertMessageChannelContract(
  service: PluginServiceModule | { default?: PluginServiceModule },
  channelDecl: PluginMessageChannelContribution,
  opts?: { ctx?: PluginServiceContext; pluginId?: string; endpointId?: string; probeDeliver?: boolean },
): Promise<AssertMessageChannelContractResult>;

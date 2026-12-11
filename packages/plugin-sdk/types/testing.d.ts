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

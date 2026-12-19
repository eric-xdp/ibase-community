export type * from './ibase-plugin.js';
import type {
  IbasePluginBusinessDomain,
  PluginControlError,
  PluginControlErrorCode,
  PluginControlMeta,
  PluginControlResult,
  PluginMessageActionKind,
  PluginServiceContext,
  PluginServiceLogger,
  PluginWriteLedgerStatus,
  RuleCoordinationVerifyResponse,
  RuleFactFetchResponse,
  RuleFactStatus,
  RuleFactValueWrapper,
  RuleObjectSelectItem,
  RuleObjectSelectResponse,
  StandardRuleLinkKey,
} from './ibase-plugin.js';

export declare const CONTROL_ERROR_CODES: readonly PluginControlErrorCode[];
export declare const CONTROL_ERROR_CODE_SET: Set<string>;
export declare const HARD_CIRCUIT_BREAK_CODES: readonly ('AUTH_EXPIRED' | 'CAPTCHA_REQUIRED')[];
export declare const PLUGIN_BUSINESS_DOMAINS: readonly IbasePluginBusinessDomain[];
export declare const LEDGER_STATUS: Readonly<{
  NOT_SENT: 'not_sent';
  UNCERTAIN: 'uncertain';
  SUCCEEDED: 'succeeded';
  REJECTED: 'rejected';
}>;
export declare const RULE_FACT_STATUS: Readonly<{
  VALID: 'VALID';
  DATA_UNAVAILABLE: 'DATA_UNAVAILABLE';
  AUTH_REQUIRED: 'AUTH_REQUIRED';
  FACTS_UNSTABLE: 'FACTS_UNSTABLE';
  WRITE_CONFLICT: 'WRITE_CONFLICT';
}>;
export declare const RULE_FACT_STATUSES: readonly RuleFactStatus[];
export declare const PLUGIN_MESSAGE_ACTION_KINDS: readonly PluginMessageActionKind[];
export declare const STANDARD_RULE_LINK_KEYS: readonly StandardRuleLinkKey[];

export declare function sanitizeControlText(value: unknown, maxLen?: number): string;
export declare function isHardCircuitBreakCode(code: unknown): boolean;
export declare function isValidLedgerStatus(status: unknown): status is PluginWriteLedgerStatus;

export declare function okEnvelope<T = unknown>(
  data: T,
  meta?: Partial<PluginControlMeta>,
  ctx?: Pick<PluginServiceContext, 'traceId' | 'requestId'>,
): PluginControlResult<T>;

export declare function errEnvelope<T = unknown>(
  code: PluginControlErrorCode | string,
  message: string,
  opts?: {
    retryable?: boolean;
    subCode?: string;
    details?: Record<string, unknown>;
    data?: T;
    meta?: Partial<PluginControlMeta>;
    ctx?: Pick<PluginServiceContext, 'traceId' | 'requestId'>;
  },
): PluginControlResult<T>;

export declare function classifyError(err: unknown): PluginControlError;

export declare function normalizePagination(
  params?: { page?: unknown; pageSize?: unknown; limit?: unknown; cursor?: unknown },
  defaults?: { pageSize?: number; maxPageSize?: number },
): { page: number; pageSize: number; offset: number; cursor?: string };

export declare function getPluginLogger(ctx?: Partial<PluginServiceContext>): PluginServiceLogger;

export declare function validateActionParamsAgainstSchema(
  params: unknown,
  schema?: Record<string, unknown>,
): { ok: boolean; message?: string; field?: string };

export declare function okRuleObjects(
  input?: {
    items?: RuleObjectSelectItem[];
    total?: number;
    hasMore?: boolean;
    nextCursor?: string;
  },
  meta?: Partial<PluginControlMeta>,
  ctx?: Pick<PluginServiceContext, 'traceId' | 'requestId'>,
): PluginControlResult<RuleObjectSelectResponse>;

export declare function okRuleFacts(
  input?: {
    factStatus?: RuleFactStatus;
    statusMessage?: string;
    message?: string;
    globalMetrics?: Record<string, RuleFactValueWrapper>;
    byObject?: RuleFactFetchResponse['byObject'];
    nextWatermark?: RuleFactFetchResponse['nextWatermark'];
    watermark?: RuleFactFetchResponse['nextWatermark'];
  },
  meta?: Partial<PluginControlMeta>,
  ctx?: Pick<PluginServiceContext, 'traceId' | 'requestId'>,
): PluginControlResult<RuleFactFetchResponse>;

export declare function okRuleVerifyProceed(
  input?: {
    runToken?: string;
    leaseExpiresAt?: string;
    leaseUntil?: string;
    ownerRuntimeKey?: string;
    serverTime?: string;
    reason?: string;
  },
  meta?: Partial<PluginControlMeta>,
  ctx?: Pick<PluginServiceContext, 'traceId' | 'requestId'>,
): PluginControlResult<Extract<RuleCoordinationVerifyResponse, { decision: 'PROCEED' }>>;

export declare function okRuleVerifySkip(
  input?: {
    decision?: 'SKIP_NOT_OWNER' | 'SKIP_ALREADY_RUN';
    latestOwnerRuntimeKey?: string;
    ownerRuntimeKey?: string;
    reason?: string;
    serverTime?: string;
  },
  meta?: Partial<PluginControlMeta>,
  ctx?: Pick<PluginServiceContext, 'traceId' | 'requestId'>,
): PluginControlResult<Extract<RuleCoordinationVerifyResponse, { decision: 'SKIP_NOT_OWNER' | 'SKIP_ALREADY_RUN' }>>;

export declare function okRuleVerifyStale(
  input?: {
    latestRuleSnapshot?: Record<string, unknown>;
    ownerRuntimeKey?: string;
    reason?: string;
    serverTime?: string;
  },
  meta?: Partial<PluginControlMeta>,
  ctx?: Pick<PluginServiceContext, 'traceId' | 'requestId'>,
): PluginControlResult<Extract<RuleCoordinationVerifyResponse, { decision: 'STALE_CONFIG' }>>;

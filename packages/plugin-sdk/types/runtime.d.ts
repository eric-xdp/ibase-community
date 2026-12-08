export type * from './ibase-plugin.js';
import type {
  IbasePluginBusinessDomain,
  PluginControlError,
  PluginControlErrorCode,
  PluginControlMeta,
  PluginControlResult,
  PluginServiceContext,
  PluginServiceLogger,
  PluginWriteLedgerStatus,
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

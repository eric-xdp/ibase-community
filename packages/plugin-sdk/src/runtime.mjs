/**
 * @ibase/plugin-sdk/runtime — Zero-dependency runtime helpers for Ibase Spec v2.2+ business plugins.
 *
 * Safe to bundle directly into `dist/service.mjs` (zero external runtime dependencies).
 */

export const CONTROL_ERROR_CODES = Object.freeze([
  'AUTH_EXPIRED',
  'CAPTCHA_REQUIRED',
  'RATE_LIMITED',
  'PERMISSION_DENIED',
  'INVALID_PARAMS',
  'NOT_FOUND',
  'CONFLICT',
  'NOT_CONFIGURED',
  'TIMEOUT',
  'UPSTREAM_ERROR',
]);

export const CONTROL_ERROR_CODE_SET = new Set(CONTROL_ERROR_CODES);

export const HARD_CIRCUIT_BREAK_CODES = Object.freeze([
  'AUTH_EXPIRED',
  'CAPTCHA_REQUIRED',
]);

export const PLUGIN_BUSINESS_DOMAINS = Object.freeze([
  'ecommerce',
  'office',
  'knowledge',
  'dev',
  'general',
]);

/** Canonical four-state write ledger statuses shared across all Ibase business plugins. */
export const LEDGER_STATUS = Object.freeze({
  NOT_SENT: 'not_sent',
  UNCERTAIN: 'uncertain',
  SUCCEEDED: 'succeeded',
  REJECTED: 'rejected',
});

/** Canonical Rule Center Spec v3 fact integrity statuses (Fail-Closed when !== 'VALID'). */
export const RULE_FACT_STATUS = Object.freeze({
  VALID: 'VALID',
  DATA_UNAVAILABLE: 'DATA_UNAVAILABLE',
  AUTH_REQUIRED: 'AUTH_REQUIRED',
  FACTS_UNSTABLE: 'FACTS_UNSTABLE',
  WRITE_CONFLICT: 'WRITE_CONFLICT',
});

export const RULE_FACT_STATUSES = Object.freeze(Object.values(RULE_FACT_STATUS));
const RULE_FACT_STATUS_SET = new Set(RULE_FACT_STATUSES);

/** Allowed action kinds for plugin-published MessageHub messages (Spec v3.2.4+). */
export const PLUGIN_MESSAGE_ACTION_KINDS = Object.freeze([
  'openPage',
  'openDockTab',
  'openHostView',
  'openConnectionLogin',
  'invokeAction',
  'askAi',
]);

/** Industry-neutral cross-plugin semantic link keys for Rule Center Spec v3 slot matching. */
export const STANDARD_RULE_LINK_KEYS = Object.freeze([
  'sku_code',
  'spu_code',
  'barcode',
  'order_no',
  'ticket_no',
  'contract_no',
  'invoice_no',
  'shop_id',
  'warehouse_code',
  'customer_code',
  'supplier_code',
  'user_email',
  'employee_no',
  'account_id',
  'external_id',
  'url',
]);

const RETRYABLE_DEFAULT_CODES = new Set(['RATE_LIMITED', 'TIMEOUT', 'UPSTREAM_ERROR']);
const CTRL_OR_BIDI_RE = /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g;

function isPlainRecord(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function sanitizeControlText(value, maxLen = 280) {
  const raw = typeof value === 'string' ? value : String(value ?? '');
  return raw.replace(CTRL_OR_BIDI_RE, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function isHardCircuitBreakCode(code) {
  return code === 'AUTH_EXPIRED' || code === 'CAPTCHA_REQUIRED';
}

export function isValidLedgerStatus(status) {
  return (
    status === LEDGER_STATUS.NOT_SENT
    || status === LEDGER_STATUS.UNCERTAIN
    || status === LEDGER_STATUS.SUCCEEDED
    || status === LEDGER_STATUS.REJECTED
  );
}

/** Build a standard PluginControlResult<T> success envelope. */
export function okEnvelope(data, meta = {}, ctx) {
  const fetchedAt = typeof meta?.fetchedAt === 'string' && !Number.isNaN(Date.parse(meta.fetchedAt))
    ? meta.fetchedAt
    : new Date().toISOString();
  const normalizedMeta = { fetchedAt };
  if (typeof meta?.ttlSeconds === 'number' && Number.isFinite(meta.ttlSeconds) && meta.ttlSeconds >= 0) {
    normalizedMeta.ttlSeconds = Math.min(86_400, Math.round(meta.ttlSeconds));
  }
  if (typeof meta?.caliber === 'string' && meta.caliber.trim()) {
    normalizedMeta.caliber = sanitizeControlText(meta.caliber, 80);
  }
  if (typeof meta?.partial === 'boolean') {
    normalizedMeta.partial = meta.partial;
  }
  if (typeof meta?.partialHint === 'string' && meta.partialHint.trim()) {
    normalizedMeta.partialHint = sanitizeControlText(meta.partialHint, 180);
  }
  const traceId = meta?.traceId || ctx?.traceId;
  const requestId = meta?.requestId || ctx?.requestId;
  if (typeof traceId === 'string' && traceId.trim()) normalizedMeta.traceId = traceId.trim().slice(0, 80);
  if (typeof requestId === 'string' && requestId.trim()) normalizedMeta.requestId = requestId.trim().slice(0, 80);
  return { ok: true, data, meta: normalizedMeta };
}

/** Build a standard PluginControlResult failure envelope (enforces 10 codes & hard circuit break). */
export function errEnvelope(code, message, opts = {}) {
  const safeCode = CONTROL_ERROR_CODE_SET.has(code) ? code : 'UPSTREAM_ERROR';
  const safeMessage = sanitizeControlText(message || safeCode, 280) || safeCode;
  const retryable = isHardCircuitBreakCode(safeCode)
    ? false
    : (typeof opts.retryable === 'boolean' ? opts.retryable : RETRYABLE_DEFAULT_CODES.has(safeCode));

  const error = { code: safeCode, message: safeMessage, retryable };
  if (typeof opts.subCode === 'string' && /^[A-Za-z0-9._:-]{1,80}$/.test(opts.subCode.trim())) {
    error.subCode = opts.subCode.trim();
  }
  if (opts.details && typeof opts.details === 'object' && !Array.isArray(opts.details)) {
    error.details = opts.details;
  }

  const metaInput = opts.meta ?? {};
  const meta = {
    fetchedAt: typeof metaInput.fetchedAt === 'string' && !Number.isNaN(Date.parse(metaInput.fetchedAt))
      ? metaInput.fetchedAt
      : new Date().toISOString(),
  };
  if (typeof metaInput.caliber === 'string' && metaInput.caliber.trim()) {
    meta.caliber = sanitizeControlText(metaInput.caliber, 80);
  }
  const traceId = metaInput.traceId || opts.ctx?.traceId;
  const requestId = metaInput.requestId || opts.ctx?.requestId;
  if (typeof traceId === 'string' && traceId.trim()) meta.traceId = traceId.trim().slice(0, 80);
  if (typeof requestId === 'string' && requestId.trim()) meta.requestId = requestId.trim().slice(0, 80);

  return {
    ok: false,
    ...(opts.data !== undefined ? { data: opts.data } : {}),
    error,
    meta,
  };
}

/** Normalize any Error or unstructured payload into one of the 10 standard control error codes. */
export function classifyError(err) {
  if (err && typeof err === 'object' && CONTROL_ERROR_CODE_SET.has(err.code)) {
    const code = err.code;
    const message = sanitizeControlText(err.message || code, 280) || code;
    const retryable = isHardCircuitBreakCode(code)
      ? false
      : (typeof err.retryable === 'boolean' ? err.retryable : RETRYABLE_DEFAULT_CODES.has(code));
    return {
      code,
      message,
      retryable,
      ...(typeof err.subCode === 'string' && err.subCode.trim() ? { subCode: err.subCode.trim().slice(0, 80) } : {}),
    };
  }
  const message = sanitizeControlText(err instanceof Error ? err.message : err, 280) || '插件动作执行失败';
  const lower = message.toLowerCase();
  if (/captcha|滑块|验证码|人机验证|风控验证/.test(lower)) {
    return { code: 'CAPTCHA_REQUIRED', message, retryable: false };
  }
  if (/auth_expired|401\b|unauthorized|登录.*过期|登录.*失效|cookie.*失效|会话.*过期|重新登录/.test(lower)) {
    return { code: 'AUTH_EXPIRED', message, retryable: false };
  }
  if (/429\b|rate.?limit|too many requests|限流|频率过快/.test(lower)) {
    return { code: 'RATE_LIMITED', message, retryable: true };
  }
  if (/403\b|forbidden|permission_denied|无权限|拒绝访问|scope.*denied|not allowed/.test(lower)) {
    return { code: 'PERMISSION_DENIED', message, retryable: false };
  }
  if (/invalid_params|ibase_plugin_invalid|参数.*无效|参数错误|400\b/.test(lower)) {
    return { code: 'INVALID_PARAMS', message, retryable: false };
  }
  if (/not_configured|unconfigured|未配置|缺少配置|未绑定|请先配置/.test(lower)) {
    return { code: 'NOT_CONFIGURED', message, retryable: false };
  }
  if (/not_found|404\b|未找到|不存在/.test(lower)) {
    return { code: 'NOT_FOUND', message, retryable: false };
  }
  if (/\bconflict\b|409\b|状态冲突|幂等冲突|重复提交|already exists/.test(lower)) {
    return { code: 'CONFLICT', message, retryable: false };
  }
  if (/timeout|timed out|etimedout|超时/.test(lower)) {
    return { code: 'TIMEOUT', message, retryable: true };
  }
  return { code: 'UPSTREAM_ERROR', message, retryable: true };
}

/** Normalize standard list pagination parameters (page / pageSize / cursor). */
export function normalizePagination(params = {}, defaults = {}) {
  const defaultPageSize = Number.isInteger(defaults.pageSize) && defaults.pageSize > 0 ? defaults.pageSize : 20;
  const maxPageSize = Number.isInteger(defaults.maxPageSize) && defaults.maxPageSize > 0 ? defaults.maxPageSize : 100;
  const rawPage = Number(params?.page ?? 1);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.trunc(rawPage) : 1;
  const rawSize = Number(params?.pageSize ?? params?.limit ?? defaultPageSize);
  const pageSize = Number.isFinite(rawSize)
    ? Math.max(1, Math.min(maxPageSize, Math.trunc(rawSize)))
    : defaultPageSize;
  const cursor = typeof params?.cursor === 'string' && params.cursor.trim() ? params.cursor.trim() : undefined;
  return { page, pageSize, offset: (page - 1) * pageSize, ...(cursor ? { cursor } : {}) };
}

/** Obtain the host-injected structured logger with safe console fallback for offline tests. */
export function getPluginLogger(ctx) {
  if (ctx?.log && typeof ctx.log.info === 'function') {
    return ctx.log;
  }
  const emit = (level, message, fields) => {
    const fn = level === 'error' ? console.error : (level === 'warn' ? console.warn : console.info);
    if (fields && typeof fields === 'object') fn(`[${level}] ${message}`, fields);
    else fn(`[${level}] ${message}`);
  };
  return {
    debug: (message, fields) => emit('debug', message, fields),
    info: (message, fields) => emit('info', message, fields),
    warn: (message, fields) => emit('warn', message, fields),
    error: (message, fields) => emit('error', message, fields),
  };
}

function matchesJsonSchemaType(value, expected) {
  if (expected === 'string') return typeof value === 'string';
  if (expected === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (expected === 'integer') return typeof value === 'number' && Number.isInteger(value);
  if (expected === 'boolean') return typeof value === 'boolean';
  if (expected === 'array') return Array.isArray(value);
  if (expected === 'object') return isPlainRecord(value);
  if (expected === 'null') return value === null;
  return true;
}

function validateSchemaNode(value, schema, fieldPath, depth) {
  if (depth > 8) return { ok: true };
  const label = fieldPath || 'params';

  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type)
      ? schema.type.filter(t => typeof t === 'string')
      : (typeof schema.type === 'string' ? [schema.type] : []);
    if (types.length > 0 && !types.some(t => matchesJsonSchemaType(value, t))) {
      return { ok: false, field: label, message: `字段 ${label} 类型应为 ${types.join('|')}` };
    }
  }
  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    if (!schema.enum.some(allowed => Object.is(allowed, value))) {
      return { ok: false, field: label, message: `字段 ${label} 取值不在允许枚举内` };
    }
  }
  if (typeof value === 'string') {
    if (typeof schema.minLength === 'number' && value.length < schema.minLength) {
      return { ok: false, field: label, message: `字段 ${label} 长度不能少于 ${schema.minLength}` };
    }
    if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) {
      return { ok: false, field: label, message: `字段 ${label} 长度不能超过 ${schema.maxLength}` };
    }
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    if (typeof schema.minimum === 'number' && value < schema.minimum) {
      return { ok: false, field: label, message: `字段 ${label} 不能小于 ${schema.minimum}` };
    }
    if (typeof schema.maximum === 'number' && value > schema.maximum) {
      return { ok: false, field: label, message: `字段 ${label} 不能大于 ${schema.maximum}` };
    }
  }
  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) {
      return { ok: false, field: label, message: `字段 ${label} 至少需要 ${schema.minItems} 项` };
    }
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) {
      return { ok: false, field: label, message: `字段 ${label} 最多允许 ${schema.maxItems} 项` };
    }
    if (isPlainRecord(schema.items)) {
      for (let i = 0; i < value.length; i += 1) {
        const res = validateSchemaNode(value[i], schema.items, `${label}[${i}]`, depth + 1);
        if (!res.ok) return res;
      }
    }
  }
  if (isPlainRecord(value)) {
    if (Array.isArray(schema.required)) {
      for (const reqKey of schema.required) {
        if (typeof reqKey !== 'string') continue;
        if (value[reqKey] === undefined) {
          const reqPath = fieldPath ? `${fieldPath}.${reqKey}` : reqKey;
          return { ok: false, field: reqPath, message: `缺少必填字段 ${reqPath}` };
        }
      }
    }
    const props = isPlainRecord(schema.properties) ? schema.properties : undefined;
    if (props) {
      for (const [k, propSchema] of Object.entries(props)) {
        if (value[k] === undefined || !isPlainRecord(propSchema)) continue;
        const nextPath = fieldPath ? `${fieldPath}.${k}` : k;
        const propRes = validateSchemaNode(value[k], propSchema, nextPath, depth + 1);
        if (!propRes.ok) return propRes;
      }
    }
    if (schema.additionalProperties === false && props) {
      for (const k of Object.keys(value)) {
        if (!Object.hasOwn(props, k)) {
          const unknownPath = fieldPath ? `${fieldPath}.${k}` : k;
          return { ok: false, field: unknownPath, message: `不允许未声明的字段 ${unknownPath}` };
        }
      }
    }
  }
  return { ok: true };
}

/** Zero-dependency JSON Schema subset validator matching host PluginPlatform.invokeAction behavior. */
export function validateActionParamsAgainstSchema(params, schema) {
  if (!schema || !isPlainRecord(schema)) return { ok: true };
  return validateSchemaNode(params === undefined ? {} : params, schema, '', 0);
}

function cleanOptionalText(value, maxLen = 280) {
  if (typeof value !== 'string') return undefined;
  const cleaned = sanitizeControlText(value, maxLen);
  return cleaned || undefined;
}

/** Build a standard Spec v3 `selectRuleObjects` PluginControlResult response. */
export function okRuleObjects(input = {}, meta = {}, ctx) {
  const items = Array.isArray(input?.items) ? input.items : [];
  const rawTotal = input?.total;
  const total = typeof rawTotal === 'number' && Number.isFinite(rawTotal) && rawTotal >= 0
    ? Math.trunc(rawTotal)
    : items.length;
  const hasMore = Boolean(input?.hasMore);
  const nextCursor = cleanOptionalText(input?.nextCursor, 256);
  return okEnvelope({
    items,
    total,
    hasMore,
    ...(nextCursor ? { nextCursor } : {}),
  }, meta, ctx);
}

/** Build a standard Spec v3 `fetchRuleFacts` PluginControlResult response (Fail-Closed status normalization). */
export function okRuleFacts(input = {}, meta = {}, ctx) {
  const rawStatus = input?.factStatus === undefined ? RULE_FACT_STATUS.VALID : input.factStatus;
  const factStatus = typeof rawStatus === 'string' && RULE_FACT_STATUS_SET.has(rawStatus)
    ? rawStatus
    : RULE_FACT_STATUS.DATA_UNAVAILABLE;
  const statusMessage = cleanOptionalText(input?.statusMessage ?? input?.message, 280);
  const globalMetrics = isPlainRecord(input?.globalMetrics) ? input.globalMetrics : undefined;
  const byObject = isPlainRecord(input?.byObject) ? input.byObject : undefined;
  const rawWatermark = input?.nextWatermark ?? input?.watermark;
  const nextWatermark = isPlainRecord(rawWatermark) ? rawWatermark : undefined;
  return okEnvelope({
    factStatus,
    ...(statusMessage ? { statusMessage } : {}),
    ...(globalMetrics ? { globalMetrics } : {}),
    ...(byObject ? { byObject } : {}),
    ...(nextWatermark ? { nextWatermark } : {}),
  }, meta, ctx);
}

/** Build a standard Spec v3 L3 `verifyRunAction` PROCEED decision response. */
export function okRuleVerifyProceed(input = {}, meta = {}, ctx) {
  const runToken = cleanOptionalText(input?.runToken, 160);
  const leaseExpiresAt = cleanOptionalText(input?.leaseExpiresAt ?? input?.leaseUntil, 80);
  const ownerRuntimeKey = cleanOptionalText(input?.ownerRuntimeKey, 160);
  const serverTime = cleanOptionalText(input?.serverTime, 80);
  const reason = cleanOptionalText(input?.reason, 280);
  return okEnvelope({
    decision: 'PROCEED',
    ...(runToken ? { runToken } : {}),
    ...(leaseExpiresAt ? { leaseExpiresAt } : {}),
    ...(ownerRuntimeKey ? { ownerRuntimeKey } : {}),
    ...(serverTime ? { serverTime } : {}),
    ...(reason ? { reason } : {}),
  }, meta, ctx);
}

/** Build a standard Spec v3 L3 `verifyRunAction` SKIP_NOT_OWNER / SKIP_ALREADY_RUN decision response. */
export function okRuleVerifySkip(input = {}, meta = {}, ctx) {
  const decision = input?.decision === 'SKIP_ALREADY_RUN' ? 'SKIP_ALREADY_RUN' : 'SKIP_NOT_OWNER';
  const latestOwnerRuntimeKey = decision === 'SKIP_NOT_OWNER'
    ? cleanOptionalText(input?.latestOwnerRuntimeKey ?? input?.ownerRuntimeKey, 160)
    : undefined;
  const reason = cleanOptionalText(input?.reason, 280);
  const serverTime = cleanOptionalText(input?.serverTime, 80);
  return okEnvelope({
    decision,
    ...(latestOwnerRuntimeKey ? { latestOwnerRuntimeKey } : {}),
    ...(reason ? { reason } : {}),
    ...(serverTime ? { serverTime } : {}),
  }, meta, ctx);
}

/** Build a standard Spec v3 L3 `verifyRunAction` STALE_CONFIG decision response. */
export function okRuleVerifyStale(input = {}, meta = {}, ctx) {
  const latestRuleSnapshot = isPlainRecord(input?.latestRuleSnapshot) ? input.latestRuleSnapshot : undefined;
  const ownerRuntimeKey = cleanOptionalText(input?.ownerRuntimeKey, 160);
  const reason = cleanOptionalText(input?.reason, 280);
  const serverTime = cleanOptionalText(input?.serverTime, 80);
  return okEnvelope({
    decision: 'STALE_CONFIG',
    ...(latestRuleSnapshot ? { latestRuleSnapshot } : {}),
    ...(ownerRuntimeKey ? { ownerRuntimeKey } : {}),
    ...(reason ? { reason } : {}),
    ...(serverTime ? { serverTime } : {}),
  }, meta, ctx);
}

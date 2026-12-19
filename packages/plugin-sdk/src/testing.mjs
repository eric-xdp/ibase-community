/**
 * @ibase/plugin-sdk/testing — 100% clientRoot-free Node 24 test harness for Ibase Spec v3.1 (compatible with v2.2+) plugins.
 *
 * Includes:
 * - In-memory Node 24 SQLite (`createMemorySqliteDb`)
 * - Deterministic fetch mock (`createRouteFetchMock`)
 * - Built-in Kleene tri-state evaluator (`evaluateTriStateStandalone`) matching host evaluator semantics
 * - Built-in contract-enforced action invoker (`invokeActionWithContract`) checking `exposure`, `inputSchema`, and hard circuit break
 * - Model provider offline contract verifier (`assertModelProviderContract`)
 * - MCP manifest contract verifier (`assertMcpServerManifestContract`) & local HTTP mock server (`createMockMcpHttpServer`)
 * - Spec v3.1/v3.2 Rule Center contract verifier (`assertRuleCenterContract`), SOP Provider SPI verifier (`assertSopProviderContract`), & External Message Channel SPI verifier (`assertMessageChannelContract`)
 * - Complete `createPluginServiceContext` with `dataset.*`, `messages.publish`, `runtime.rules.invalidateMetadata`, `traceId`, `log`, `connections.*`, `runtime.*`, and `remote.*` spies
 */
import crypto from 'node:crypto';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import {
  PLUGIN_MESSAGE_ACTION_KINDS,
  RULE_FACT_STATUSES,
  isHardCircuitBreakCode,
  validateActionParamsAgainstSchema,
} from './runtime.mjs';

const PLUGIN_MESSAGE_ACTION_KIND_SET = new Set(PLUGIN_MESSAGE_ACTION_KINDS);
const VALID_HOST_VIEWS = new Set(['tasks', 'settings', 'conversation']);
const CONN_ID_RE = /^[a-z0-9][a-z0-9_-]{1,63}$/;
const TOKEN_RE = /^[a-zA-Z0-9._:-]{1,64}$/;

function validateMockMessageAction(action) {
  if (!isObj(action)) throw new Error('IBASE_NOTIFICATION_INVALID: notify.action');
  if (typeof action.kind !== 'string' || !PLUGIN_MESSAGE_ACTION_KIND_SET.has(action.kind)) {
    throw new Error('IBASE_NOTIFICATION_INVALID: notify.action.kind');
  }
  if (typeof action.label !== 'string' || !action.label.trim() || action.label.trim().length > 24) {
    throw new Error('IBASE_NOTIFICATION_INVALID: notify.action.label');
  }
  if (action.autoResolve !== undefined && typeof action.autoResolve !== 'boolean') {
    throw new Error('IBASE_NOTIFICATION_INVALID: notify.action.autoResolve');
  }
  if (action.kind === 'askAi') {
    if (!isObj(action.aiPayload) || typeof action.aiPayload.prompt !== 'string' || !action.aiPayload.prompt.trim()) {
      throw new Error('IBASE_NOTIFICATION_INVALID: notify.action.aiPayload.prompt');
    }
    return;
  }
  if (action.kind === 'invokeAction') {
    if (typeof action.target !== 'string' || !TOKEN_RE.test(action.target)) {
      throw new Error('IBASE_NOTIFICATION_INVALID: notify.action.target');
    }
    if (action.actionPayload !== undefined) {
      if (!isObj(action.actionPayload)) throw new Error('IBASE_NOTIFICATION_INVALID: notify.action.actionPayload');
      if (action.actionPayload.connectionId !== undefined && (typeof action.actionPayload.connectionId !== 'string' || !CONN_ID_RE.test(action.actionPayload.connectionId))) {
        throw new Error('IBASE_NOTIFICATION_INVALID: notify.action.actionPayload.connectionId');
      }
      if (action.actionPayload.params !== undefined && !isObj(action.actionPayload.params)) {
        throw new Error('IBASE_NOTIFICATION_INVALID: notify.action.actionPayload.params');
      }
    }
    return;
  }
  if (action.kind === 'openConnectionLogin') {
    if (action.target !== undefined && (typeof action.target !== 'string' || !CONN_ID_RE.test(action.target))) {
      throw new Error('IBASE_NOTIFICATION_INVALID: notify.action.target');
    }
    return;
  }
  if (action.kind === 'openHostView') {
    if (typeof action.target !== 'string' || !VALID_HOST_VIEWS.has(action.target)) {
      throw new Error('IBASE_NOTIFICATION_INVALID: notify.action.openHostView');
    }
    return;
  }
  if (typeof action.target !== 'string' || !TOKEN_RE.test(action.target)) {
    throw new Error('IBASE_NOTIFICATION_INVALID: notify.action.target');
  }
}

function validateMockMessagePublishInput(input) {
  if (!isObj(input)) throw new Error('IBASE_NOTIFICATION_INVALID: message');
  if (typeof input.title !== 'string' || !input.title.trim() || input.title.trim().length > 120) {
    throw new Error('IBASE_NOTIFICATION_INVALID: message.title');
  }
  if (input.kind !== undefined && input.kind !== 'notice' && input.kind !== 'actionable') {
    throw new Error('IBASE_NOTIFICATION_INVALID: message.kind');
  }
  let normalizedActions = [];
  if (input.actions !== undefined) {
    if (!Array.isArray(input.actions) || input.actions.length > 4) {
      throw new Error('IBASE_NOTIFICATION_INVALID: message.actions');
    }
    for (const act of input.actions) validateMockMessageAction(act);
    normalizedActions = input.actions;
  } else if (input.action !== undefined) {
    validateMockMessageAction(input.action);
    normalizedActions = [input.action];
  }
  if (input.kind === 'actionable' && normalizedActions.length === 0) {
    throw new Error('IBASE_NOTIFICATION_INVALID: message.actions required for actionable message');
  }
}

export function createMemorySqliteDb() {
  const db = new DatabaseSync(':memory:');
  let schemaVersion = 0;
  return {
    raw: db,
    async version() {
      return schemaVersion;
    },
    async migrate(ver, sql) {
      if (ver <= schemaVersion) return { applied: false, version: schemaVersion };
      db.exec(sql);
      schemaVersion = ver;
      return { applied: true, version: schemaVersion };
    },
    async query(sql, params = []) {
      const stmt = db.prepare(sql);
      const rows = Array.isArray(params) ? stmt.all(...params) : stmt.all(params);
      return rows.map((r) => ({ ...r }));
    },
    async run(sql, params = []) {
      const stmt = db.prepare(sql);
      const res = Array.isArray(params) ? stmt.run(...params) : stmt.run(params);
      return { changes: Number(res.changes ?? 0), lastInsertRowid: res.lastInsertRowid ?? 0 };
    },
    async transaction(operations) {
      db.exec('BEGIN');
      try {
        const results = [];
        for (const op of operations) {
          const stmt = db.prepare(op.sql);
          const p = op.params ?? [];
          const res = Array.isArray(p) ? stmt.run(...p) : stmt.run(p);
          results.push({ changes: Number(res.changes ?? 0), lastInsertRowid: res.lastInsertRowid ?? 0 });
        }
        db.exec('COMMIT');
        return results;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
    close() {
      db.close();
    },
  };
}

export function createRouteFetchMock(routes = []) {
  const calls = [];
  async function handler(input) {
    calls.push({ ...input, calledAt: new Date().toISOString() });
    for (const route of routes) {
      const matched = typeof route.match === 'function'
        ? route.match(input)
        : (route.match instanceof RegExp ? route.match.test(input.url) : input.url.includes(String(route.match)));
      if (!matched) continue;
      if (route.method && String(input.method || 'GET').toUpperCase() !== route.method.toUpperCase()) continue;
      return typeof route.respond === 'function' ? route.respond(input) : route.respond;
    }
    throw new Error(`Unhandled mock fetch: ${input.method || 'GET'} ${input.url}`);
  }
  handler.calls = calls;
  return handler;
}

const OP_MAP = {
  '>': 'GT', GT: 'GT',
  '>=': 'GTE', GTE: 'GTE', GT_EQ: 'GTE',
  '<': 'LT', LT: 'LT',
  '<=': 'LTE', LTE: 'LTE', LT_EQ: 'LTE',
  '=': 'EQ', '==': 'EQ', EQ: 'EQ',
  '!=': 'NE', '<>': 'NE', NE: 'NE', NEQ: 'NE',
  IN: 'IN',
  NOT_IN: 'NOT_IN',
};

function isObj(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function unwrapFact(facts, key) {
  let raw;
  if (Object.hasOwn(facts, key)) {
    raw = facts[key];
  } else if (key.includes('.')) {
    let cur = facts;
    for (const part of key.split('.')) {
      if (!isObj(cur) || !Object.hasOwn(cur, part)) {
        cur = undefined;
        break;
      }
      cur = cur[part];
    }
    raw = cur;
  }
  if (raw === undefined || raw === null) return { available: false, reason: '事实数据缺失', value: null };
  if (isObj(raw) && Object.hasOwn(raw, 'value') && (raw.status === 'ok' || raw.status === 'missing' || raw.status === 'stale')) {
    if (raw.status !== 'ok' || raw.value === undefined || raw.value === null) {
      return { available: false, reason: raw.status === 'stale' ? '事实数据已过期' : '事实数据缺失', value: null };
    }
    return { available: true, value: raw.value };
  }
  return { available: true, value: raw };
}

function toFiniteNumber(value) {
  if (value === null || value === undefined || typeof value === 'boolean') return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function toBool(value) {
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === '1' || value === 'true') return true;
  if (value === 0 || value === '0' || value === 'false') return false;
  return null;
}

function aggTri(type, statuses) {
  if (statuses.length === 0) return 'UNKNOWN';
  if (type === 'all') {
    if (statuses.includes('NOT_MATCHED')) return 'NOT_MATCHED';
    return statuses.includes('UNKNOWN') ? 'UNKNOWN' : 'MATCHED';
  }
  if (statuses.includes('MATCHED')) return 'MATCHED';
  return statuses.includes('UNKNOWN') ? 'UNKNOWN' : 'NOT_MATCHED';
}

function evalCond(cond, facts) {
  const label = cond.label?.trim() || cond.fact;
  const op = OP_MAP[String(cond.operator ?? '').trim().toUpperCase()];
  const base = { ...(cond.id !== undefined ? { id: cond.id } : {}), fact: cond.fact, label, operator: cond.operator };
  if (!op) return { ...base, status: 'UNKNOWN', matched: false, actualValue: null, threshold: cond.value ?? null, details: `不支持的操作符：${cond.operator}` };
  const fact = unwrapFact(facts, cond.fact);
  if (!fact.available) return { ...base, status: 'UNKNOWN', matched: false, actualValue: null, threshold: cond.value ?? null, details: `${label}${fact.reason}` };

  const valueType = cond.valueType ?? (typeof cond.value === 'boolean' ? 'boolean' : (op === 'IN' || op === 'NOT_IN' ? 'enum' : 'number'));
  if (valueType === 'boolean') {
    const a = toBool(fact.value);
    const b = toBool(cond.value);
    if (a === null || b === null || (op !== 'EQ' && op !== 'NE')) {
      return { ...base, status: 'UNKNOWN', matched: false, actualValue: fact.value, threshold: cond.value ?? null, details: '布尔比较值或操作符无效' };
    }
    const matched = op === 'EQ' ? a === b : a !== b;
    return { ...base, status: matched ? 'MATCHED' : 'NOT_MATCHED', matched, actualValue: a, threshold: b, details: '' };
  }
  if (valueType === 'enum' || valueType === 'string') {
    const actualStr = String(fact.value).trim();
    if (op === 'IN' || op === 'NOT_IN') {
      if (!Array.isArray(cond.value)) return { ...base, status: 'UNKNOWN', matched: false, actualValue: actualStr, threshold: cond.value ?? null, details: 'IN/NOT_IN 要求数组阈值' };
      const list = cond.value.map(v => String(v).trim());
      const contains = list.includes(actualStr);
      const matched = op === 'IN' ? contains : !contains;
      return { ...base, status: matched ? 'MATCHED' : 'NOT_MATCHED', matched, actualValue: actualStr, threshold: list, details: '' };
    }
    if ((op !== 'EQ' && op !== 'NE') || cond.value === undefined || cond.value === null) {
      return { ...base, status: 'UNKNOWN', matched: false, actualValue: actualStr, threshold: cond.value ?? null, details: '枚举/文本比较无效' };
    }
    const targetStr = String(cond.value).trim();
    const matched = op === 'EQ' ? actualStr === targetStr : actualStr !== targetStr;
    return { ...base, status: matched ? 'MATCHED' : 'NOT_MATCHED', matched, actualValue: actualStr, threshold: targetStr, details: '' };
  }
  const actualNum = toFiniteNumber(fact.value);
  if (actualNum === null) return { ...base, status: 'UNKNOWN', matched: false, actualValue: fact.value, threshold: cond.value ?? null, details: `${label}不是有效数值` };
  let thresholdNum = null;
  if (cond.rhsFact) {
    const rhs = unwrapFact(facts, cond.rhsFact);
    const rhsNum = rhs.available ? toFiniteNumber(rhs.value) : null;
    const mult = cond.rhsMultiplier !== undefined ? toFiniteNumber(cond.rhsMultiplier) : 100;
    if (rhsNum === null || mult === null || mult <= 0) {
      return { ...base, status: 'UNKNOWN', matched: false, actualValue: actualNum, threshold: null, details: `右侧对比事实缺失或倍率无效：${cond.rhsFact}` };
    }
    thresholdNum = Number((rhsNum * (mult / 100)).toFixed(6));
  } else {
    thresholdNum = toFiniteNumber(cond.value);
  }
  if (thresholdNum === null || op === 'IN' || op === 'NOT_IN') {
    return { ...base, status: 'UNKNOWN', matched: false, actualValue: actualNum, threshold: cond.value ?? null, details: '数值比较阈值或操作符无效' };
  }
  const matched = op === 'GT' ? actualNum > thresholdNum
    : op === 'GTE' ? actualNum >= thresholdNum
    : op === 'LT' ? actualNum < thresholdNum
    : op === 'LTE' ? actualNum <= thresholdNum
    : op === 'EQ' ? actualNum === thresholdNum
    : actualNum !== thresholdNum;
  return { ...base, status: matched ? 'MATCHED' : 'NOT_MATCHED', matched, actualValue: actualNum, threshold: thresholdNum, details: '' };
}

function evalTree(node, byRef) {
  if ('ref' in node) {
    const res = byRef.get(String(node.ref).trim());
    if (!res) return { type: 'invalid', status: 'UNKNOWN', details: `缺少条件结果：${String(node.ref)}` };
    return { type: 'condition', ref: node.ref, status: res.status, result: res };
  }
  if ('not' in node) {
    const child = evalTree(node.not[0], byRef);
    const status = child.status === 'UNKNOWN' ? 'UNKNOWN' : (child.status === 'MATCHED' ? 'NOT_MATCHED' : 'MATCHED');
    return { type: 'not', status, children: [child] };
  }
  const isAll = 'all' in node;
  const children = (isAll ? node.all : node.any).map(c => evalTree(c, byRef));
  return { type: isAll ? 'all' : 'any', status: aggTri(isAll ? 'all' : 'any', children.map(c => c.status)), children };
}

/**
 * Standalone Kleene tri-state evaluator matching host `evaluator.ts` behavior without `clientRoot`.
 */
export function evaluateTriStateStandalone(req) {
  const facts = isObj(req?.facts) ? req.facts : {};
  const missingFacts = [];
  if (Array.isArray(req?.requiredFacts)) {
    for (const key of req.requiredFacts) {
      if (!unwrapFact(facts, String(key)).available) missingFacts.push(String(key));
    }
    if (missingFacts.length > 0) {
      return {
        engine: req?.engine || 'tri-state',
        status: 'UNKNOWN',
        matched: false,
        missingFacts,
        details: `缺失必需事实：${missingFacts.join(', ')}`,
      };
    }
  }
  const conditions = Array.isArray(req?.conditions) ? req.conditions : [];
  if (conditions.length === 0) {
    return { engine: req?.engine || 'tri-state', status: 'UNKNOWN', matched: false, results: [], details: '条件列表不能为空' };
  }
  const results = conditions.map((c, idx) => evalCond(c, facts));
  const byRef = new Map();
  conditions.forEach((c, idx) => {
    byRef.set(String(c.id ?? idx), results[idx]);
  });
  let trace;
  let status;
  if (isObj(req?.program)) {
    trace = evalTree(req.program, byRef);
    status = trace.status;
  } else {
    status = aggTri('all', results.map(r => r.status));
    trace = { type: 'all', status, children: results.map((r, i) => ({ type: 'condition', ref: conditions[i].id ?? i, status: r.status, result: r })) };
  }
  return {
    engine: req?.engine || 'tri-state',
    status,
    matched: status === 'MATCHED',
    results,
    trace,
  };
}

/**
 * Invoke a plugin action through the exact same contract guards as host `PluginPlatform.invokeAction`:
 * 1. Manifest action existence check
 * 2. `exposure: 'ui-only'` enforcement against caller `source`
 * 3. Runtime `inputSchema` validation before executing handler
 * 4. Hard circuit-break `retryable: false` invariant & `traceId`/`requestId` stamping
 */
export async function invokeActionWithContract({
  pluginModule,
  manifest,
  action,
  params = {},
  ctx,
  source = 'agent',
}) {
  const actionsDecl = manifest?.service?.actions ?? [];
  const decl = actionsDecl.find(a => a.name === action);
  if (!decl) throw new Error(`IBASE_PLUGIN_ACTION_NOT_FOUND: ${action}`);
  if (decl.exposure === 'ui-only' && source !== 'ui') {
    throw new Error(`IBASE_PLUGIN_ACTION_UI_ONLY: ${action}`);
  }
  if (decl.inputSchema) {
    const check = validateActionParamsAgainstSchema(params, decl.inputSchema);
    if (!check.ok) {
      throw new Error(`IBASE_PLUGIN_INVALID_PARAMS: ${check.message}`);
    }
  }
  const mod = pluginModule?.default ?? pluginModule;
  const handler = mod?.actions?.[action];
  if (typeof handler !== 'function') {
    throw new Error(`IBASE_PLUGIN_ACTION_HANDLER_MISSING: ${action}`);
  }
  const raw = await handler(params, ctx);
  if (isObj(raw) && typeof raw.ok === 'boolean') {
    if (!raw.ok && isObj(raw.error) && isHardCircuitBreakCode(raw.error.code)) {
      raw.error.retryable = false;
    }
    if (isObj(raw.meta)) {
      if (!raw.meta.traceId && ctx?.traceId) raw.meta.traceId = ctx.traceId;
      if (!raw.meta.requestId && ctx?.requestId) raw.meta.requestId = ctx.requestId;
    }
  }
  return raw;
}

export async function createPluginServiceContext(options = {}) {
  const {
    pluginId = 'demo-plugin',
    connectionId = 'conn-default',
    connections = [],
    secretsByConnection = {},
    credentialsByConnection = {},
    fetchHandler,
    autoReloginHandler,
    evaluateFn,
    capabilityQueryFn,
    capabilityInvokeFn,
    aiCompleteFn,
    aiGenerateImageFn,
    aiEditImageFn,
    exportedCookiesByConnection = {},
    workspacePath,
  } = options;

  const db = createMemorySqliteDb();
  const kv = new Map();
  const jobs = new Map();
  const grants = [];
  const emittedSignals = [];
  const escalations = [];
  const inboxItems = [];
  const publishedMessages = [];
  const metadataInvalidations = [];
  const datasets = new Map();
  const datasetTagEpochs = new Map();
  let datasetSeq = 0;
  const aiCalls = [];
  const notifications = [];
  const invalidatedWidgets = [];
  const removedCookies = [];
  const flushedCookies = [];
  const exportedCookies = [];
  const importedCookies = [];
  const logs = [];
  const traceId = options.traceId || `trace-${Date.now().toString(36)}`;
  const parentTraceId = typeof options.parentTraceId === 'string' && options.parentTraceId.trim()
    ? options.parentTraceId.trim()
    : undefined;
  const requestId = options.requestId || `req-${Date.now().toString(36)}`;
  const remoteAudits = [];
  let remoteConnSeq = 0;

  const resolvedEvaluate = evaluateFn || ((req) => evaluateTriStateStandalone(req));

  const pushLog = (level, message, fields) => {
    logs.push({
      timestamp: new Date().toISOString(),
      pluginId,
      level,
      message: String(message ?? ''),
      traceId,
      requestId,
      ...(fields && typeof fields === 'object' && !Array.isArray(fields) ? { fields } : {}),
    });
  };

  const getTagEpoch = (connKey, tag) => datasetTagEpochs.get(`${connKey}::${tag}`) ?? 0;
  const bumpTagEpoch = (connKey, tag) => {
    const k = `${connKey}::${tag}`;
    datasetTagEpochs.set(k, (datasetTagEpochs.get(k) ?? 0) + 1);
  };
  const isDatasetEntryFresh = (entry) => {
    if (!entry) return false;
    if (entry.expiresAtMs && Date.now() > entry.expiresAtMs) return false;
    for (const [tag, savedEpoch] of Object.entries(entry.tagEpochs || {})) {
      if (getTagEpoch(entry.connKey, tag) !== savedEpoch) return false;
    }
    return true;
  };

  return {
    pluginId,
    connectionId,
    traceId,
    ...(parentTraceId ? { parentTraceId } : {}),
    requestId,
    ...(workspacePath ? { workspacePath } : {}),
    log: {
      debug: (message, fields) => pushLog('debug', message, fields),
      info: (message, fields) => pushLog('info', message, fields),
      warn: (message, fields) => pushLog('warn', message, fields),
      error: (message, fields) => pushLog('error', message, fields),
    },
    db,
    dataset: {
      async save(input = {}) {
        const records = Array.isArray(input.records) ? input.records.map((r) => ({ ...r })) : [];
        datasetSeq += 1;
        const hash = crypto
          .createHash('sha256')
          .update(`${pluginId}:${datasetSeq}:${Date.now()}:${records.length}`)
          .digest('hex');
        const ref = `r_${hash}`;
        const connKey = typeof input.connectionId === 'string' && input.connectionId.trim()
          ? input.connectionId.trim()
          : '__unscoped__';
        const fields = Array.isArray(input.fields) && input.fields.length > 0
          ? [...input.fields]
          : (records[0] && isObj(records[0]) ? Object.keys(records[0]) : []);
        const cacheTags = Array.isArray(input.cacheTags)
          ? input.cacheTags.filter((t) => typeof t === 'string' && t.trim()).slice(0, 8)
          : [];
        const tagEpochs = {};
        for (const tag of cacheTags) {
          tagEpochs[tag] = getTagEpoch(connKey, tag);
        }
        if (cacheTags.length > 0) {
          tagEpochs['*'] = getTagEpoch(connKey, '*');
        }
        const expiresAtMs = typeof input.expiresAt === 'number'
          ? input.expiresAt
          : (typeof input.expiresAt === 'string' && !Number.isNaN(Date.parse(input.expiresAt))
              ? Date.parse(input.expiresAt)
              : (typeof input.ttlMs === 'number' && input.ttlMs > 0 ? Date.now() + input.ttlMs : Date.now() + 600_000));
        const meta = {
          ref,
          kind: 'dataset',
          pluginId,
          connectionId: connKey === '__unscoped__' ? undefined : connKey,
          schemaId: input.schemaId,
          fields,
          recordCount: records.length,
          queryKey: input.queryKey,
          grainKey: input.grainKey,
          cacheScope: input.cacheScope || 'session',
          cacheTags,
          coverage: input.coverage || 'all',
          runKind: input.runKind || 'session',
          expiresAt: new Date(expiresAtMs).toISOString(),
          ...(input.summary ? { summary: input.summary } : {}),
        };
        datasets.set(ref, { meta, records, connKey, tagEpochs, expiresAtMs });
        return meta;
      },
      async find(input = {}) {
        const wantConn = typeof input.connectionId === 'string' && input.connectionId.trim()
          ? input.connectionId.trim()
          : undefined;
        const requiredFields = Array.isArray(input.requiredFields) ? input.requiredFields : [];
        const candidates = [...datasets.values()].reverse();
        for (const entry of candidates) {
          if (!isDatasetEntryFresh(entry)) continue;
          if (wantConn && entry.connKey !== wantConn) continue;
          if (input.cacheScope && entry.meta.cacheScope !== input.cacheScope) continue;
          if (input.queryKey && entry.meta.queryKey !== input.queryKey) continue;
          if (input.grainKey && entry.meta.grainKey !== input.grainKey) continue;
          if (input.requireAllCoverage && entry.meta.coverage !== 'all') continue;
          if (requiredFields.length > 0 && !requiredFields.every((f) => entry.meta.fields.includes(f))) continue;
          return { ...entry.meta };
        }
        return null;
      },
      async read(input = {}) {
        const entry = datasets.get(input.ref);
        if (!entry || !isDatasetEntryFresh(entry)) {
          throw new Error(`IBASE_DATASET_NOT_FOUND: ${String(input.ref || '')}`);
        }
        const cursor = Math.max(0, Math.floor(Number(input.cursor) || 0));
        const limit = Math.max(1, Math.min(500, Math.floor(Number(input.limit) || 50)));
        const slice = entry.records.slice(cursor, cursor + limit).map((row) => {
          if (!Array.isArray(input.fields) || input.fields.length === 0) return { ...row };
          const projected = {};
          for (const f of input.fields) projected[f] = row[f];
          return projected;
        });
        const nextCursor = cursor + slice.length < entry.records.length ? cursor + slice.length : null;
        return {
          ref: entry.meta.ref,
          records: slice,
          total: entry.records.length,
          cursor,
          nextCursor,
          hasMore: nextCursor !== null,
        };
      },
      async query(input = {}) {
        const entry = datasets.get(input.ref);
        if (!entry || !isDatasetEntryFresh(entry)) {
          throw new Error(`IBASE_DATASET_NOT_FOUND: ${String(input.ref || '')}`);
        }
        let rows = entry.records.map((r) => ({ ...r }));
        const limit = Math.max(1, Math.min(500, Math.floor(Number(input.limit) || rows.length || 50)));
        const groupBy = Array.isArray(input.groupBy) ? input.groupBy : [];
        const aggregations = Array.isArray(input.aggregations) ? input.aggregations : [];
        if (groupBy.length > 0 || aggregations.length > 0) {
          const buckets = new Map();
          for (const row of rows) {
            const keyParts = groupBy.map((g) => (Array.isArray(g) ? g.join('.') : String(g)));
            const bucketKey = JSON.stringify(keyParts.map((k) => row[k] ?? null));
            if (!buckets.has(bucketKey)) {
              const seed = {};
              for (const k of keyParts) seed[k] = row[k] ?? null;
              buckets.set(bucketKey, { seed, items: [] });
            }
            buckets.get(bucketKey).items.push(row);
          }
          rows = [...buckets.values()].map(({ seed, items }) => {
            const out = { ...seed };
            for (const agg of aggregations) {
              const as = agg.as;
              if (!as) continue;
              if (agg.op === 'count') {
                out[as] = items.length;
              } else if (agg.op === 'ratio') {
                const numKey = Array.isArray(agg.numerator) ? agg.numerator.join('.') : agg.numerator;
                const denKey = Array.isArray(agg.denominator) ? agg.denominator.join('.') : agg.denominator;
                let num = 0; let den = 0; let hasNum = false; let hasDen = false;
                for (const it of items) {
                  const nv = toFiniteNumber(it[numKey]);
                  const dv = toFiniteNumber(it[denKey]);
                  if (nv !== null) { num += nv; hasNum = true; }
                  if (dv !== null) { den += dv; hasDen = true; }
                }
                const scale = typeof agg.scale === 'number' && Number.isFinite(agg.scale) ? agg.scale : 1;
                out[as] = hasNum && hasDen && den !== 0 ? (num / den) * scale : null;
              } else {
                const fk = Array.isArray(agg.field) ? agg.field.join('.') : agg.field;
                const vals = items.map((it) => toFiniteNumber(it[fk])).filter((v) => v !== null);
                if (vals.length === 0) out[as] = null;
                else if (agg.op === 'sum') out[as] = vals.reduce((a, b) => a + b, 0);
                else if (agg.op === 'avg') out[as] = vals.reduce((a, b) => a + b, 0) / vals.length;
                else if (agg.op === 'min') out[as] = Math.min(...vals);
                else if (agg.op === 'max') out[as] = Math.max(...vals);
              }
            }
            return out;
          });
        }
        return {
          ref: entry.meta.ref,
          records: rows.slice(0, limit),
          totalMatched: rows.length,
        };
      },
      async invalidate(input = {}) {
        const connKey = typeof input?.connectionId === 'string' && input.connectionId.trim()
          ? input.connectionId.trim()
          : '__unscoped__';
        const tags = Array.isArray(input?.tags)
          ? input.tags.filter((t) => typeof t === 'string' && t.trim())
          : [];
        if (tags.length > 0) {
          for (const tag of tags) {
            bumpTagEpoch(connKey, tag);
            if (connKey !== '__unscoped__') bumpTagEpoch('__unscoped__', tag);
          }
          return { invalidatedScopes: 0, invalidatedTags: tags.length };
        }
        let removed = 0;
        for (const [ref, entry] of [...datasets.entries()]) {
          if (connKey === '__unscoped__' || entry.connKey === connKey) {
            datasets.delete(ref);
            removed += 1;
          }
        }
        return { invalidatedScopes: removed, invalidatedTags: 0 };
      },
    },
    storage: {
      async get(key) { return kv.has(key) ? kv.get(key) : undefined; },
      async set(key, value) { kv.set(key, value); },
      async delete(key) { return kv.delete(key); },
      async list(prefix = '') {
        return [...kv.entries()]
          .filter(([k]) => !prefix || k.startsWith(prefix))
          .map(([key, value]) => ({ key, value }));
      },
    },
    connections: {
      async list() { return connections; },
      async getCredentialStatus(cid = connectionId) {
        const rec = credentialsByConnection[cid];
        return rec
          ? { hasCredentials: true, accountName: rec.accountName, updatedAt: rec.updatedAt || new Date().toISOString() }
          : { hasCredentials: false };
      },
      async getSecretStatus(cid = connectionId) {
        const rec = secretsByConnection[cid];
        const keys = rec && typeof rec === 'object' ? Object.keys(rec) : [];
        return { hasSecrets: keys.length > 0, keys, ...(keys.length > 0 ? { updatedAt: new Date().toISOString() } : {}) };
      },
      async autoRelogin(opts = {}) {
        if (autoReloginHandler) return autoReloginHandler(opts);
        return { ok: false, loggedIn: false, reason: 'mock_relogin_unconfigured', manualLoginRequired: true };
      },
      async fetch(input) {
        if (!fetchHandler) throw new Error(`Unexpected fetch: ${input.url}`);
        return fetchHandler(input);
      },
      async removeCookies(input) {
        removedCookies.push(input);
        return { removed: Array.isArray(input?.names) ? input.names.length : 0 };
      },
      async flushCookies(input) {
        flushedCookies.push(input || {});
        return { captured: 1 };
      },
      async exportCookies(input = {}) {
        const cid = input.connectionId ?? connectionId;
        exportedCookies.push({ ...input, connectionId: cid });
        const list = exportedCookiesByConnection[cid] ?? [];
        const cookieHeader = list.map(c => `${c.name}=${c.value}`).join('; ');
        return { cookies: list, cookieHeader };
      },
      async importCookies(input) {
        const cid = input.connectionId ?? connectionId;
        const cookies = Array.isArray(input?.cookies) ? input.cookies : [];
        importedCookies.push({ ...input, connectionId: cid });
        exportedCookiesByConnection[cid] = [...cookies];
        return { imported: cookies.length };
      },
    },
    runtime: {
      schedules: {
        async list() { return [...jobs.values()]; },
        async upsert(job) {
          const rec = { ...job, enabled: job.enabled !== false, updatedAt: new Date().toISOString() };
          jobs.set(job.id, rec);
          return rec;
        },
        async remove(jobId) { return jobs.delete(jobId); },
        async setEnabled(jobId, enabled) {
          const rec = jobs.get(jobId);
          if (!rec) return null;
          rec.enabled = Boolean(enabled);
          return rec;
        },
        async runNow(jobId) { return { jobId, ok: true }; },
      },
      signals: {
        async emit(input) {
          const payload = { ...input, traceId: input?.traceId || traceId };
          emittedSignals.push(payload);
          return { accepted: true, routed: 1, id: `sig_${emittedSignals.length}` };
        },
        async listAvailable() { return []; },
        async requestSubscription() { return { granted: true }; },
        async listSubscriptions() { return []; },
      },
      capabilities: {
        async listAvailable() { return []; },
        async requestAccess() { return { granted: true }; },
        async query(cap, params, opts) {
          if (capabilityQueryFn) return capabilityQueryFn(cap, params, opts);
          return { ok: false, error: { code: 'PERMISSION_DENIED', message: 'not granted', retryable: false } };
        },
        async invoke(cap, params, opts) {
          if (capabilityInvokeFn) return capabilityInvokeFn(cap, params, opts);
          if (capabilityQueryFn) return capabilityQueryFn(cap, params, opts);
          return { ok: false, error: { code: 'PERMISSION_DENIED', message: 'not granted', retryable: false } };
        },
      },
      async evaluate(req) {
        return resolvedEvaluate(req);
      },
      grants: {
        async list() { return grants; },
        async request(input) {
          const g = { id: `grant_${grants.length + 1}`, ...input, status: 'active' };
          grants.push(g);
          return { granted: true, grant: g };
        },
        async revoke(id) {
          const idx = grants.findIndex((g) => g.id === id);
          if (idx >= 0) { grants.splice(idx, 1); return true; }
          return false;
        },
      },
      async escalateToAgent(input) {
        escalations.push(input);
        return { accepted: true, coalesced: false, effectiveMode: input?.mode === 'background-run' ? 'background-run' : 'draft' };
      },
      agent: {
        async runTask(input) {
          escalations.push(input);
          const effectiveMode = input?.mode === 'background' || input?.mode === 'background-run' ? 'background-run' : 'draft';
          return { accepted: true, coalesced: false, effectiveMode };
        },
      },
      rules: {
        async invalidateMetadata(reason) {
          metadataInvalidations.push({ reason: reason ?? null, ts: new Date().toISOString() });
          return { ok: true, checkedRules: 0, pausedRules: 0 };
        },
      },
      async audits() {
        return [{ id: 'aud_1', kind: 'schedule', status: 'succeeded', createdAt: new Date().toISOString() }];
      },
    },
    inbox: {
      async list() {
        return {
          items: [...inboxItems],
          pendingCount: inboxItems.filter(i => i.status === 'pending').length,
        };
      },
      async upsert(input) {
        const now = new Date().toISOString();
        const item = {
          id: input?.id || `inbox_${inboxItems.length + 1}`,
          pluginId,
          status: 'pending',
          severity: input?.severity || 'info',
          createdAt: now,
          updatedAt: now,
          ...input,
        };
        const idx = input?.dedupeKey
          ? inboxItems.findIndex(x => x.dedupeKey === input.dedupeKey && x.status === 'pending')
          : -1;
        if (idx >= 0) inboxItems[idx] = { ...inboxItems[idx], ...item, id: inboxItems[idx].id };
        else inboxItems.unshift(item);
        return idx >= 0 ? inboxItems[idx] : item;
      },
      async resolve(id, status = 'resolved') {
        const found = inboxItems.find(x => x.id === id);
        if (!found) return null;
        found.status = status;
        found.updatedAt = new Date().toISOString();
        return found;
      },
    },
    ai: {
      async complete(input) {
        aiCalls.push(input);
        if (typeof aiCompleteFn === 'function') return aiCompleteFn(input);
        return {
          ok: true,
          data: {
            text: input?.responseFormat === 'json' || input?.outputSchema ? '{}' : 'mock-ai-ok',
            ...(input?.responseFormat === 'json' || input?.outputSchema ? { json: {} } : {}),
            model: 'mock-model',
            durationMs: 1,
          },
          meta: { fetchedAt: new Date().toISOString() },
        };
      },
      async generateImage(input) {
        aiCalls.push({ kind: 'generateImage', ...input });
        if (typeof aiGenerateImageFn === 'function') return aiGenerateImageFn(input);
        return {
          ok: true,
          data: {
            images: [{
              dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
              mimeType: 'image/png',
            }],
            model: input?.modelId || 'mock-image-model',
            provider: input?.provider || 'mock',
            durationMs: 1,
          },
          meta: { fetchedAt: new Date().toISOString() },
        };
      },
      async editImage(input) {
        aiCalls.push({ kind: 'editImage', ...input });
        if (typeof aiEditImageFn === 'function') return aiEditImageFn(input);
        return {
          ok: true,
          data: {
            images: [{
              dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
              mimeType: 'image/png',
            }],
            model: input?.modelId || 'mock-image-model',
            provider: input?.provider || 'mock',
            durationMs: 1,
          },
          meta: { fetchedAt: new Date().toISOString() },
        };
      },
    },
    remote: {
      async grantStatus() { return { granted: false, declared: null, grant: null }; },
      async requestAccess() { return { granted: false }; },
      async revokeAccess() { return { revoked: true }; },
      async audits(limit) {
        return typeof limit === 'number' && limit >= 0 ? remoteAudits.slice(0, limit) : [...remoteAudits];
      },
      secrets: {
        async read(cid) { return secretsByConnection[cid] ?? null; },
      },
      channelSecrets: {
        async save(cid, secrets) {
          const merged = { ...(secretsByConnection[cid] || {}), ...(secrets || {}) };
          secretsByConnection[cid] = merged;
          const keys = Object.keys(merged);
          return {
            hasSecrets: keys.length > 0,
            keys,
            ...(keys.length > 0 ? { updatedAt: new Date().toISOString() } : {}),
          };
        },
        async createConnection(input = {}) {
          remoteConnSeq += 1;
          const id = typeof input.id === 'string' && input.id.trim()
            ? input.id.trim()
            : `remote-conn-${remoteConnSeq}`;
          const connectorId = typeof input.connectorId === 'string' && input.connectorId.trim()
            ? input.connectorId.trim()
            : 'default';
          const label = typeof input.label === 'string' && input.label.trim()
            ? input.label.trim()
            : `Connection ${remoteConnSeq}`;
          return { id, connectorId, label };
        },
      },
      session: {
        async status() { return { status: 'idle' }; },
        async list() { return []; },
        async listSessions() { return []; },
        async listWorkspaces() {
          const workspaces = workspacePath
            ? [{ workspacePath, name: workspacePath.split(/[/\\]/).filter(Boolean).pop() || 'workspace', sessionCount: 0, archived: false }]
            : [];
          return { ...(workspacePath ? { activeWorkspacePath: workspacePath } : {}), workspaces };
        },
        async listRoles() {
          return {
            activeProfileId: 'default',
            profiles: [{ id: 'default', name: 'Default', source: 'builtin' }],
          };
        },
        async listModels() {
          return {
            currentModelId: 'mock-model',
            models: [{ id: 'mock-model', name: 'Mock Model', provider: 'mock', reasoning: false }],
          };
        },
        async setModel(input = {}) {
          const modelId = typeof input.modelId === 'string' && input.modelId.trim() ? input.modelId.trim() : 'mock-model';
          const provider = typeof input.provider === 'string' && input.provider.trim() ? input.provider.trim() : 'mock';
          return { ok: true, modelId, name: modelId, provider };
        },
        async send() { return { ok: true }; },
        async stop() { return { ok: true }; },
      },
      interaction: {
        async listPending() { return { approvals: [], questions: [] }; },
        async respondApproval() { return { ok: true }; },
        async respondQuestion() { return { ok: true }; },
      },
      scheduler: {
        async list() { return [...jobs.values()]; },
        async runNow() { return { ok: true }; },
        async setEnabled() { return { ok: true }; },
      },
      plugin: {
        async list() { return []; },
        async invoke() { return { ok: true }; },
      },
    },
    messages: {
      async publish(input) {
        validateMockMessagePublishInput(input);
        const id = `msg_${publishedMessages.length + 1}`;
        publishedMessages.push({ id, ...input, publishedAt: new Date().toISOString() });
        return { accepted: true, id };
      },
    },
    async notify(input) {
      notifications.push(input);
      return { accepted: true };
    },
    async reportProgress() {},
    async invalidateWidgets(ids) {
      invalidatedWidgets.push(ids);
    },
    _spies: {
      kv,
      jobs,
      grants,
      emittedSignals,
      escalations,
      inboxItems,
      publishedMessages,
      metadataInvalidations,
      datasets,
      aiCalls,
      notifications,
      invalidatedWidgets,
      removedCookies,
      flushedCookies,
      exportedCookies,
      importedCookies,
      logs,
    },
  };
}

const CONTRACT_NAMESPACE_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const CONTRACT_CTRL_OR_BIDI_RE = /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/;
const CONTRACT_URL_UNSAFE_RE = /[\s\\\x00-\x1f\x7f]/;
const CONTRACT_HEADER_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,127}$/;
const CONTRACT_ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const CONTRACT_MCP_SHELL_META_RE = /[;&|<>`$\r\n]/;
const CONTRACT_MCP_ARG_UNSAFE_RE = /[\x00\r\n]/;

const ALLOWED_MCP_SERVER_FIELDS = new Set([
  'id', 'name', 'description', 'transport', 'exposure', 'url',
  'command', 'args', 'env', 'headers', 'credentialsAction',
  'domains', 'tags', 'defaultSideEffect', 'timeoutMs',
]);
const VALID_MCP_TRANSPORTS = new Set(['http', 'stdio']);
const VALID_MCP_EXPOSURES = new Set(['federated', 'passthrough']);
const VALID_MCP_SIDE_EFFECTS = new Set(['read', 'write']);
const VALID_PROVIDER_PROTOCOLS = new Set(['openai-compatible']);
const LOCALHOST_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

function assertCond(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function validateSafeUrl(raw, label, { allowHttpLocalhost = false } = {}) {
  assertCond(
    typeof raw === 'string' && raw.length > 0 && raw.length <= 2048 && !CONTRACT_URL_UNSAFE_RE.test(raw),
    `${label}: must be a clean URL string (<= 2048 chars)`,
  );
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`${label}: malformed URL`);
  }
  assertCond(!parsed.username && !parsed.password, `${label}: embedded URL credentials are forbidden`);
  if (parsed.protocol === 'https:') {
    assertCond(Boolean(parsed.hostname), `${label}: missing hostname`);
    return parsed;
  }
  if (allowHttpLocalhost && parsed.protocol === 'http:' && LOCALHOST_HOSTS.has(parsed.hostname.toLowerCase())) {
    return parsed;
  }
  throw new Error(`${label}: unsafe URL protocol or host (must be https://${allowHttpLocalhost ? ' or http://localhost' : ''})`);
}

function validateHeadersRecord(headers, label, maxEntries = 32) {
  assertCond(isObj(headers), `${label}: must be a plain object`);
  const entries = Object.entries(headers);
  assertCond(entries.length <= maxEntries, `${label}: at most ${maxEntries} entries allowed`);
  for (const [k, v] of entries) {
    assertCond(CONTRACT_HEADER_KEY_RE.test(k), `${label}: invalid header name '${k}'`);
    assertCond(
      typeof v === 'string' && v.length <= 2048 && !CONTRACT_MCP_ARG_UNSAFE_RE.test(v),
      `${label}: invalid header value for '${k}'`,
    );
  }
}

/**
 * Offline-verify a Spec v2.4 plugin model provider implementation (`modelsAction`,
 * `credentialsAction`, and optional `usageAction`) against the host contract.
 *
 * Rejects unsafe `baseUrl` values (non-https, embedded credentials, control chars),
 * missing/empty `apiKey`, malformed or expired `expiresAt`, and mismatched `providerId`/`protocol`.
 */
export async function assertModelProviderContract(service, providerDecl, opts = {}) {
  assertCond(isObj(providerDecl), 'assertModelProviderContract: providerDecl must be an object');
  assertCond(
    typeof providerDecl.id === 'string' && CONTRACT_NAMESPACE_RE.test(providerDecl.id),
    `assertModelProviderContract: invalid providerDecl.id: ${providerDecl.id}`,
  );
  assertCond(
    VALID_PROVIDER_PROTOCOLS.has(providerDecl.protocol),
    `assertModelProviderContract: unsupported providerDecl.protocol: ${providerDecl.protocol}`,
  );
  assertCond(
    typeof providerDecl.modelsAction === 'string' && providerDecl.modelsAction.trim().length > 0,
    'assertModelProviderContract: missing providerDecl.modelsAction',
  );
  assertCond(
    typeof providerDecl.credentialsAction === 'string' && providerDecl.credentialsAction.trim().length > 0,
    'assertModelProviderContract: missing providerDecl.credentialsAction',
  );

  const mod = service?.default ?? service;
  assertCond(isObj(mod) && isObj(mod.actions), 'assertModelProviderContract: service must export an actions map');
  const modelsHandler = mod.actions[providerDecl.modelsAction];
  const credsHandler = mod.actions[providerDecl.credentialsAction];
  assertCond(typeof modelsHandler === 'function', `assertModelProviderContract: missing handler for modelsAction '${providerDecl.modelsAction}'`);
  assertCond(typeof credsHandler === 'function', `assertModelProviderContract: missing handler for credentialsAction '${providerDecl.credentialsAction}'`);

  let usageHandler;
  if (providerDecl.usageAction !== undefined) {
    assertCond(
      typeof providerDecl.usageAction === 'string' && providerDecl.usageAction.trim().length > 0,
      'assertModelProviderContract: invalid providerDecl.usageAction',
    );
    usageHandler = mod.actions[providerDecl.usageAction];
    assertCond(typeof usageHandler === 'function', `assertModelProviderContract: missing handler for usageAction '${providerDecl.usageAction}'`);
  }

  const ctx = opts.ctx || await createPluginServiceContext({
    pluginId: opts.pluginId || providerDecl.id,
  });
  const nowFn = typeof opts.now === 'function' ? opts.now : Date.now;
  const minExpiryLeadMs = typeof opts.minExpiryLeadMs === 'number' && Number.isFinite(opts.minExpiryLeadMs)
    ? opts.minExpiryLeadMs
    : 0;

  // 1. Verify modelsAction
  const modelsRes = await modelsHandler({ providerId: providerDecl.id, refresh: true }, ctx);
  assertCond(isObj(modelsRes) && modelsRes.ok === true && isObj(modelsRes.data), 'modelsAction must return an ok PluginControlResult with data object');
  const modelsData = modelsRes.data;
  assertCond(modelsData.providerId === providerDecl.id, `modelsAction data.providerId mismatch (expected '${providerDecl.id}', got '${modelsData.providerId}')`);
  assertCond(typeof modelsData.available === 'boolean', 'modelsAction data.available must be boolean');
  assertCond(Array.isArray(modelsData.models), 'modelsAction data.models must be an array');

  const modelIds = new Set();
  for (let i = 0; i < modelsData.models.length; i += 1) {
    const m = modelsData.models[i];
    assertCond(isObj(m), `modelsAction data.models[${i}] must be an object`);
    assertCond(typeof m.id === 'string' && m.id.trim().length > 0, `modelsAction data.models[${i}].id must be a non-empty string`);
    assertCond(typeof m.name === 'string' && m.name.trim().length > 0, `modelsAction data.models[${i}].name must be a non-empty string`);
    assertCond(!modelIds.has(m.id), `modelsAction duplicate model id: ${m.id}`);
    modelIds.add(m.id);
    if (m.contextWindow !== undefined) {
      assertCond(typeof m.contextWindow === 'number' && Number.isFinite(m.contextWindow) && m.contextWindow > 0, `modelsAction invalid contextWindow on ${m.id}`);
    }
    if (m.maxOutputTokens !== undefined) {
      assertCond(typeof m.maxOutputTokens === 'number' && Number.isFinite(m.maxOutputTokens) && m.maxOutputTokens > 0, `modelsAction invalid maxOutputTokens on ${m.id}`);
    }
  }
  if (modelsData.defaultModelId !== undefined) {
    assertCond(typeof modelsData.defaultModelId === 'string' && modelsData.defaultModelId.trim().length > 0, 'modelsAction data.defaultModelId must be a non-empty string');
    if (modelsData.models.length > 0) {
      assertCond(modelIds.has(modelsData.defaultModelId), `modelsAction data.defaultModelId '${modelsData.defaultModelId}' not found in data.models`);
    }
  }

  // 2. Verify credentialsAction
  const targetModelId = opts.modelId || modelsData.defaultModelId || modelsData.models[0]?.id;
  const credsRes = await credsHandler(
    { providerId: providerDecl.id, ...(targetModelId ? { modelId: targetModelId } : {}), forceRefresh: false },
    ctx,
  );
  assertCond(isObj(credsRes) && credsRes.ok === true && isObj(credsRes.data), 'credentialsAction must return an ok PluginControlResult with data object');
  const credsData = credsRes.data;
  assertCond(credsData.providerId === providerDecl.id, `credentialsAction data.providerId mismatch (expected '${providerDecl.id}', got '${credsData.providerId}')`);
  assertCond(credsData.protocol === providerDecl.protocol, `credentialsAction data.protocol mismatch (expected '${providerDecl.protocol}', got '${credsData.protocol}')`);
  validateSafeUrl(credsData.baseUrl, 'credentialsAction data.baseUrl', { allowHttpLocalhost: Boolean(opts.allowHttpLocalhost) });
  assertCond(
    typeof credsData.apiKey === 'string' && credsData.apiKey.trim().length > 0 && !CONTRACT_MCP_ARG_UNSAFE_RE.test(credsData.apiKey),
    'credentialsAction data.apiKey must be a non-empty string without control characters',
  );
  assertCond(typeof credsData.expiresAt === 'string' && credsData.expiresAt.trim().length > 0, 'credentialsAction data.expiresAt must be an ISO-8601 string');
  const expiresAtMs = Date.parse(credsData.expiresAt);
  assertCond(!Number.isNaN(expiresAtMs), `credentialsAction data.expiresAt is not a valid date: ${credsData.expiresAt}`);
  assertCond(
    expiresAtMs > nowFn() + minExpiryLeadMs,
    `credentialsAction data.expiresAt must be in the future (${credsData.expiresAt})`,
  );
  if (credsData.headers !== undefined) {
    validateHeadersRecord(credsData.headers, 'credentialsAction data.headers');
  }
  if (credsData.refreshBeforeSeconds !== undefined) {
    assertCond(
      typeof credsData.refreshBeforeSeconds === 'number' && Number.isFinite(credsData.refreshBeforeSeconds) && credsData.refreshBeforeSeconds >= 0,
      'credentialsAction data.refreshBeforeSeconds must be a non-negative finite number',
    );
  }

  // 3. Verify optional usageAction
  let usageData;
  if (usageHandler) {
    const usageRes = await usageHandler({ providerId: providerDecl.id, refresh: true }, ctx);
    assertCond(isObj(usageRes) && usageRes.ok === true && isObj(usageRes.data), 'usageAction must return an ok PluginControlResult with data object');
    usageData = usageRes.data;
    assertCond(usageData.providerId === providerDecl.id, `usageAction data.providerId mismatch (expected '${providerDecl.id}', got '${usageData.providerId}')`);
    assertCond(typeof usageData.available === 'boolean', 'usageAction data.available must be boolean');
    assertCond(
      typeof usageData.updatedAt === 'string' && !Number.isNaN(Date.parse(usageData.updatedAt)),
      'usageAction data.updatedAt must be a valid ISO-8601 timestamp',
    );
    for (const metricKey of ['balance', 'used', 'quota']) {
      if (usageData[metricKey] !== undefined) {
        assertCond(
          typeof usageData[metricKey] === 'number' && Number.isFinite(usageData[metricKey]),
          `usageAction data.${metricKey} must be a finite number`,
        );
      }
    }
  }

  return {
    models: modelsData,
    credentials: credsData,
    ...(usageData !== undefined ? { usage: usageData } : {}),
  };
}

/**
 * Verify a plugin manifest's `contributes.mcpServers[]` declarations against Spec v2.4 rules.
 */
export function assertMcpServerManifestContract(manifest, opts = {}) {
  assertCond(isObj(manifest), 'assertMcpServerManifestContract: manifest must be a plain object');
  if (manifest.compatibility !== undefined) {
    assertCond(
      manifest.compatibility?.contractVersion === 2,
      'contributes.mcpServers requires compatibility.contractVersion === 2',
    );
  }
  const servers = manifest?.contributes?.mcpServers;
  assertCond(Array.isArray(servers), 'Missing or invalid contributes.mcpServers array');
  if (!opts.allowEmpty) {
    assertCond(servers.length > 0, 'contributes.mcpServers must declare at least one MCP server');
  }
  assertCond(servers.length <= 8, 'contributes.mcpServers exceeds maximum of 8 entries');

  const declaredActions = new Set(
    Array.isArray(manifest?.service?.actions)
      ? manifest.service.actions.filter((a) => isObj(a) && typeof a.name === 'string').map((a) => a.name)
      : [],
  );

  const seenIds = new Set();
  for (let i = 0; i < servers.length; i += 1) {
    const srv = servers[i];
    assertCond(isObj(srv), `contributes.mcpServers[${i}] must be a plain object`);
    for (const key of Object.keys(srv)) {
      assertCond(ALLOWED_MCP_SERVER_FIELDS.has(key), `Invalid contributes.mcpServers field: ${key}`);
    }
    assertCond(
      typeof srv.id === 'string' && CONTRACT_NAMESPACE_RE.test(srv.id),
      `Invalid mcpServer id: ${srv.id}`,
    );
    const idKey = srv.id.toLowerCase();
    assertCond(!seenIds.has(idKey), `Duplicate mcpServer id: ${srv.id}`);
    seenIds.add(idKey);

    assertCond(
      typeof srv.name === 'string' && srv.name.trim().length > 0 && srv.name.trim().length <= 80 && !CONTRACT_CTRL_OR_BIDI_RE.test(srv.name),
      `Invalid mcpServer name on ${srv.id}`,
    );
    if (srv.description !== undefined) {
      assertCond(
        typeof srv.description === 'string' && srv.description.trim().length > 0 && srv.description.trim().length <= 200 && !CONTRACT_CTRL_OR_BIDI_RE.test(srv.description),
        `Invalid mcpServer description on ${srv.id}`,
      );
    }
    assertCond(VALID_MCP_TRANSPORTS.has(srv.transport), `Invalid mcpServer transport on ${srv.id}: ${srv.transport}`);
    if (srv.exposure !== undefined) {
      assertCond(VALID_MCP_EXPOSURES.has(srv.exposure), `Invalid mcpServer exposure on ${srv.id}: ${srv.exposure}`);
    }
    if (srv.credentialsAction !== undefined) {
      assertCond(
        typeof srv.credentialsAction === 'string' && CONTRACT_NAMESPACE_RE.test(srv.credentialsAction),
        `Invalid mcpServer ${srv.id}.credentialsAction: ${srv.credentialsAction}`,
      );
      assertCond(
        Boolean(manifest.service) && declaredActions.has(srv.credentialsAction),
        `mcpServer ${srv.id}.credentialsAction requires declared service action: ${srv.credentialsAction}`,
      );
    }

    if (srv.transport === 'http') {
      assertCond(srv.command === undefined, `mcpServer ${srv.id}.command is disallowed for transport 'http'`);
      assertCond(srv.args === undefined, `mcpServer ${srv.id}.args is disallowed for transport 'http'`);
      assertCond(srv.env === undefined, `mcpServer ${srv.id}.env is disallowed for transport 'http'`);
      assertCond(
        srv.url !== undefined || srv.credentialsAction !== undefined,
        `mcpServer ${srv.id} with transport 'http' must declare url or credentialsAction`,
      );
      if (srv.url !== undefined) {
        validateSafeUrl(srv.url, `mcpServer ${srv.id}.url`);
      }
      if (srv.headers !== undefined) {
        validateHeadersRecord(srv.headers, `mcpServer ${srv.id}.headers`, 32);
      }
    } else {
      assertCond(srv.url === undefined, `mcpServer ${srv.id}.url is disallowed for transport 'stdio'`);
      assertCond(srv.headers === undefined, `mcpServer ${srv.id}.headers is disallowed for transport 'stdio'`);
      assertCond(
        typeof srv.command === 'string' && srv.command.trim().length > 0 && srv.command.trim().length <= 256
          && !CONTRACT_CTRL_OR_BIDI_RE.test(srv.command) && !CONTRACT_MCP_SHELL_META_RE.test(srv.command),
        `Invalid mcpServer ${srv.id}.command`,
      );
      if (srv.args !== undefined) {
        assertCond(Array.isArray(srv.args) && srv.args.length <= 32, `Invalid mcpServer ${srv.id}.args`);
        for (const arg of srv.args) {
          assertCond(
            typeof arg === 'string' && arg.length <= 512 && !CONTRACT_MCP_ARG_UNSAFE_RE.test(arg),
            `Invalid mcpServer ${srv.id}.args entry`,
          );
        }
      }
      if (srv.env !== undefined) {
        assertCond(isObj(srv.env), `Invalid mcpServer ${srv.id}.env`);
        const envEntries = Object.entries(srv.env);
        assertCond(envEntries.length <= 32, `Invalid mcpServer ${srv.id}.env (max 32 entries)`);
        for (const [ek, ev] of envEntries) {
          assertCond(CONTRACT_ENV_KEY_RE.test(ek), `Invalid mcpServer ${srv.id}.env key: ${ek}`);
          assertCond(typeof ev === 'string' && ev.length <= 2048 && !ev.includes('\0'), `Invalid mcpServer ${srv.id}.env value for ${ek}`);
        }
      }
    }

    if (srv.domains !== undefined) {
      assertCond(Array.isArray(srv.domains) && srv.domains.length <= 32, `Invalid mcpServer ${srv.id}.domains`);
      const seenDomains = new Set();
      for (const dom of srv.domains) {
        assertCond(
          typeof dom === 'string' && dom.trim().length > 0 && dom.trim().length <= 48 && !CONTRACT_CTRL_OR_BIDI_RE.test(dom),
          `Invalid mcpServer ${srv.id}.domains entry`,
        );
        const key = dom.trim().toLowerCase();
        assertCond(!seenDomains.has(key), `Duplicate mcpServer ${srv.id}.domains entry: ${dom}`);
        seenDomains.add(key);
      }
    }
    if (srv.tags !== undefined) {
      assertCond(Array.isArray(srv.tags) && srv.tags.length <= 16, `Invalid mcpServer ${srv.id}.tags`);
      const seenTags = new Set();
      for (const tag of srv.tags) {
        assertCond(
          typeof tag === 'string' && tag.trim().length > 0 && tag.trim().length <= 40 && !CONTRACT_CTRL_OR_BIDI_RE.test(tag),
          `Invalid mcpServer ${srv.id}.tags entry`,
        );
        const key = tag.trim().toLowerCase();
        assertCond(!seenTags.has(key), `Duplicate mcpServer ${srv.id}.tags entry: ${tag}`);
        seenTags.add(key);
      }
    }
    if (srv.defaultSideEffect !== undefined) {
      assertCond(
        VALID_MCP_SIDE_EFFECTS.has(srv.defaultSideEffect),
        `Invalid mcpServer ${srv.id}.defaultSideEffect: ${srv.defaultSideEffect}`,
      );
    }
    if (srv.timeoutMs !== undefined) {
      assertCond(
        Number.isInteger(srv.timeoutMs) && srv.timeoutMs >= 5000 && srv.timeoutMs <= 300000,
        `Invalid mcpServer ${srv.id}.timeoutMs (must be integer 5000..300000)`,
      );
    }
  }

  return {
    count: servers.length,
    serverIds: servers.map((s) => s.id),
    servers,
  };
}

/**
 * Spin up an offline JSON-RPC 2.0 Streamable HTTP MCP mock server on `127.0.0.1:0`
 * supporting `initialize`, `notifications/initialized`, `ping`, `tools/list`, and `tools/call`.
 *
 * Useful for offline testing MCP federation clients and dynamic `credentialsAction` header flows.
 */
export async function createMockMcpHttpServer(tools = [], opts = {}) {
  assertCond(Array.isArray(tools), 'createMockMcpHttpServer: tools must be an array');
  const toolMap = new Map();
  const toolSpecs = [];
  for (const t of tools) {
    assertCond(isObj(t) && typeof t.name === 'string' && t.name.trim().length > 0, 'createMockMcpHttpServer: each tool must have a non-empty name');
    assertCond(typeof t.handler === 'function', `createMockMcpHttpServer: tool '${t.name}' must provide a handler function`);
    assertCond(!toolMap.has(t.name), `createMockMcpHttpServer: duplicate tool name '${t.name}'`);
    toolMap.set(t.name, t);
    toolSpecs.push({
      name: t.name,
      ...(typeof t.description === 'string' ? { description: t.description } : {}),
      inputSchema: isObj(t.inputSchema) ? t.inputSchema : { type: 'object', properties: {} },
      ...(isObj(t.annotations) ? { annotations: t.annotations } : {}),
    });
  }

  const rawPath = typeof opts.path === 'string' && opts.path.trim() ? opts.path.trim() : '/mcp';
  const endpointPath = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
  const serverName = typeof opts.serverName === 'string' && opts.serverName.trim() ? opts.serverName.trim() : 'mock-mcp-server';
  const serverVersion = typeof opts.serverVersion === 'string' && opts.serverVersion.trim() ? opts.serverVersion.trim() : '1.0.0';
  const protocolVersion = typeof opts.protocolVersion === 'string' && opts.protocolVersion.trim() ? opts.protocolVersion.trim() : '2025-03-26';
  const requiredHeaders = isObj(opts.requiredHeaders)
    ? Object.entries(opts.requiredHeaders).map(([k, v]) => [k.toLowerCase(), String(v)])
    : [];
  const requests = [];

  const sendJson = (res, statusCode, payload) => {
    const body = JSON.stringify(payload);
    res.writeHead(statusCode, {
      'content-type': 'application/json; charset=utf-8',
      'content-length': Buffer.byteLength(body, 'utf8'),
    });
    res.end(body);
  };

  const server = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      if (reqUrl.pathname !== endpointPath) {
        sendJson(res, 404, { jsonrpc: '2.0', id: null, error: { code: -32004, message: `Not found: ${reqUrl.pathname}` } });
        return;
      }
      if (req.method !== 'POST') {
        sendJson(res, 405, { jsonrpc: '2.0', id: null, error: { code: -32005, message: `Method not allowed: ${req.method}` } });
        return;
      }

      // Check requiredHeaders & optional custom authenticate callback
      for (const [hdrKey, expectedVal] of requiredHeaders) {
        const actual = req.headers[hdrKey];
        const actualStr = Array.isArray(actual) ? actual.join(', ') : actual;
        if (actualStr !== expectedVal) {
          requests.push({ method: req.method, url: req.url || '/', headers: { ...req.headers }, authorized: false, receivedAt: new Date().toISOString() });
          sendJson(res, 401, { jsonrpc: '2.0', id: null, error: { code: -32001, message: `Unauthorized: missing or mismatched header '${hdrKey}'` } });
          return;
        }
      }
      if (typeof opts.authenticate === 'function') {
        const allowed = await opts.authenticate(req.headers);
        if (!allowed) {
          requests.push({ method: req.method, url: req.url || '/', headers: { ...req.headers }, authorized: false, receivedAt: new Date().toISOString() });
          sendJson(res, 401, { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Unauthorized' } });
          return;
        }
      }

      const chunks = [];
      for await (const chunk of req) {
        chunks.push(chunk);
      }
      const rawBody = Buffer.concat(chunks).toString('utf8');
      let rpc;
      try {
        rpc = JSON.parse(rawBody);
      } catch {
        sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
        return;
      }

      const rpcMethod = typeof rpc?.method === 'string' ? rpc.method : undefined;
      const record = {
        method: req.method,
        url: req.url || '/',
        rpcMethod,
        headers: { ...req.headers },
        body: rpc,
        authorized: true,
        receivedAt: new Date().toISOString(),
      };
      requests.push(record);
      if (typeof opts.onRequest === 'function') {
        opts.onRequest(record);
      }

      const id = rpc?.id ?? null;
      if (rpcMethod === 'notifications/initialized' || (rpc?.id === undefined && typeof rpcMethod === 'string' && rpcMethod.startsWith('notifications/'))) {
        res.writeHead(202);
        res.end();
        return;
      }

      if (rpcMethod === 'initialize') {
        sendJson(res, 200, {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: typeof rpc?.params?.protocolVersion === 'string' ? rpc.params.protocolVersion : protocolVersion,
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: serverName, version: serverVersion },
          },
        });
        return;
      }

      if (rpcMethod === 'ping') {
        sendJson(res, 200, { jsonrpc: '2.0', id, result: {} });
        return;
      }

      if (rpcMethod === 'tools/list') {
        sendJson(res, 200, { jsonrpc: '2.0', id, result: { tools: toolSpecs } });
        return;
      }

      if (rpcMethod === 'tools/call') {
        const toolName = rpc?.params?.name;
        const tool = typeof toolName === 'string' ? toolMap.get(toolName) : undefined;
        if (!tool) {
          sendJson(res, 200, {
            jsonrpc: '2.0',
            id,
            error: { code: -32602, message: `Unknown tool: ${String(toolName)}` },
          });
          return;
        }
        try {
          const toolArgs = isObj(rpc?.params?.arguments) ? rpc.params.arguments : {};
          const rawResult = await tool.handler(toolArgs, {
            headers: { ...req.headers },
            method: req.method,
            url: req.url || '/',
          });
          const resultPayload = isObj(rawResult) && Array.isArray(rawResult.content)
            ? rawResult
            : {
                content: [{ type: 'text', text: typeof rawResult === 'string' ? rawResult : JSON.stringify(rawResult ?? null) }],
                ...(isObj(rawResult) ? { structuredContent: rawResult } : {}),
                isError: false,
              };
          sendJson(res, 200, { jsonrpc: '2.0', id, result: resultPayload });
        } catch (err) {
          sendJson(res, 200, {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }],
              isError: true,
            },
          });
        }
        return;
      }

      sendJson(res, 200, {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${String(rpcMethod)}` },
      });
    } catch (err) {
      sendJson(res, 500, {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32603, message: err instanceof Error ? err.message : String(err) },
      });
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });

  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const url = `http://127.0.0.1:${port}${endpointPath}`;

  return {
    url,
    port,
    server,
    requests,
    async close() {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

const VALID_RULE_FACT_STATUS_SET = new Set(RULE_FACT_STATUSES);

/**
 * Offline-verify a Spec v3 / v3.1 Rule Center L2/L3 plugin implementation:
 * - Resolves `staticMetadata` or calls `metadataAction`
 * - Ensures every referenced `selectorAction`, `fetchAction`, and `action` is exported
 * - Probes the first `objectType` selector and `factSource` fetcher for valid envelope & `factStatus`
 */
export async function assertRuleCenterContract(service, manifest, opts = {}) {
  assertCond(isObj(manifest) && isObj(manifest.automation) && isObj(manifest.automation.ruleCenter), 'assertRuleCenterContract: manifest.automation.ruleCenter is required');
  const decl = manifest.automation.ruleCenter;
  assertCond(decl.specVersion === 3, `assertRuleCenterContract: specVersion must be 3 (got ${String(decl.specVersion)})`);

  const mod = service?.default ?? service;
  assertCond(isObj(mod) && isObj(mod.actions), 'assertRuleCenterContract: service must export an actions map');
  const ctx = opts.ctx || await createPluginServiceContext({ pluginId: opts.pluginId || manifest.id || 'rule-plugin' });

  let metadata = decl.staticMetadata;
  if (!metadata && typeof decl.metadataAction === 'string' && decl.metadataAction.trim()) {
    const metaHandler = mod.actions[decl.metadataAction];
    assertCond(typeof metaHandler === 'function', `assertRuleCenterContract: missing handler for metadataAction '${decl.metadataAction}'`);
    const metaRes = await metaHandler({}, ctx);
    assertCond(isObj(metaRes) && metaRes.ok === true && isObj(metaRes.data), 'assertRuleCenterContract: metadataAction must return ok envelope with metadata object');
    metadata = metaRes.data;
  }
  assertCond(isObj(metadata), 'assertRuleCenterContract: unable to resolve RuleCenterPluginMetadata');
  assertCond(metadata.schemaVersion === 3, `assertRuleCenterContract: metadata.schemaVersion must be 3 (got ${String(metadata.schemaVersion)})`);
  assertCond(typeof metadata.revision === 'string' && metadata.revision.trim().length > 0, 'assertRuleCenterContract: metadata.revision must be a non-empty string');

  const objectTypes = Array.isArray(metadata.objectTypes) ? metadata.objectTypes : [];
  const factSources = Array.isArray(metadata.factSources) ? metadata.factSources : [];
  const actions = Array.isArray(metadata.actions) ? metadata.actions : [];

  for (const ot of objectTypes) {
    assertCond(typeof mod.actions[ot.selectorAction] === 'function', `assertRuleCenterContract: missing selectorAction handler '${ot.selectorAction}'`);
  }
  for (const fs of factSources) {
    assertCond(typeof mod.actions[fs.fetchAction] === 'function', `assertRuleCenterContract: missing fetchAction handler '${fs.fetchAction}'`);
  }
  for (const act of actions) {
    assertCond(typeof mod.actions[act.action] === 'function', `assertRuleCenterContract: missing rule action handler '${act.action}'`);
  }

  let sampleObjects = [];
  if (opts.probeRuntime !== false && objectTypes.length > 0) {
    const firstOt = objectTypes[0];
    const selRes = await mod.actions[firstOt.selectorAction]({ objectType: firstOt.id, page: 1, pageSize: 5 }, ctx);
    assertCond(isObj(selRes) && selRes.ok === true && isObj(selRes.data), `assertRuleCenterContract: selectorAction '${firstOt.selectorAction}' must return ok envelope`);
    assertCond(Array.isArray(selRes.data.items), `assertRuleCenterContract: selectorAction '${firstOt.selectorAction}' data.items must be an array`);
    sampleObjects = selRes.data.items;
  }

  let sampleFacts = null;
  if (opts.probeRuntime !== false && factSources.length > 0) {
    const firstFs = factSources[0];
    const firstWindow = Array.isArray(firstFs.windows) && firstFs.windows[0] ? firstFs.windows[0] : { id: 'snapshot' };
    const metricIds = (Array.isArray(firstFs.metrics) ? firstFs.metrics : []).slice(0, 4).map((m) => m.id);
    const targets = firstFs.bindMode === 'by_object'
      ? sampleObjects.slice(0, 3).map((item, idx) => ({
          objectKey: item?.ref ? `${item.ref.pluginId}:${item.ref.objectType}:${item.ref.objectId}` : `sample-${idx}`,
          ref: item?.ref || { pluginId: manifest.id || 'rule-plugin', objectType: firstFs.acceptsObjectTypes?.[0] || 'item', objectId: `sample-${idx}`, label: `Sample ${idx}` },
        }))
      : undefined;
    const fetchRes = await mod.actions[firstFs.fetchAction]({
      ruleId: 'contract-test-rule',
      runId: 'contract-test-run',
      factSourceId: firstFs.id,
      window: { id: firstWindow.id },
      metricIds,
      ...(targets ? { targets } : {}),
    }, ctx);
    assertCond(isObj(fetchRes) && fetchRes.ok === true && isObj(fetchRes.data), `assertRuleCenterContract: fetchAction '${firstFs.fetchAction}' must return ok envelope`);
    assertCond(VALID_RULE_FACT_STATUS_SET.has(fetchRes.data.factStatus), `assertRuleCenterContract: invalid factStatus '${String(fetchRes.data.factStatus)}'`);
    sampleFacts = fetchRes.data;
  }

  return {
    revision: metadata.revision,
    objectTypeCount: objectTypes.length,
    factSourceCount: factSources.length,
    actionCount: actions.length,
    sampleObjects,
    sampleFacts,
  };
}

/**
 * Offline-verify a Spec v3.1 External Message Channel SPI (`contributes.messageChannels[]`):
 * - Checks `listEndpointsAction`, `deliverAction`, and optional `updateDeliveryAction`
 * - Invokes `listEndpointsAction` and validates endpoint shape
 * - Optionally probes `deliverAction` when at least one endpoint is returned (or `opts.endpointId` is passed)
 */
export async function assertMessageChannelContract(service, channelDecl, opts = {}) {
  assertCond(isObj(channelDecl), 'assertMessageChannelContract: channelDecl must be an object');
  assertCond(typeof channelDecl.id === 'string' && CONTRACT_NAMESPACE_RE.test(channelDecl.id), `assertMessageChannelContract: invalid channelDecl.id '${String(channelDecl.id)}'`);
  assertCond(typeof channelDecl.listEndpointsAction === 'string' && channelDecl.listEndpointsAction.trim().length > 0, 'assertMessageChannelContract: missing listEndpointsAction');
  assertCond(typeof channelDecl.deliverAction === 'string' && channelDecl.deliverAction.trim().length > 0, 'assertMessageChannelContract: missing deliverAction');

  const mod = service?.default ?? service;
  assertCond(isObj(mod) && isObj(mod.actions), 'assertMessageChannelContract: service must export an actions map');
  const listHandler = mod.actions[channelDecl.listEndpointsAction];
  const deliverHandler = mod.actions[channelDecl.deliverAction];
  assertCond(typeof listHandler === 'function', `assertMessageChannelContract: missing handler '${channelDecl.listEndpointsAction}'`);
  assertCond(typeof deliverHandler === 'function', `assertMessageChannelContract: missing handler '${channelDecl.deliverAction}'`);
  if (channelDecl.updateDeliveryAction !== undefined) {
    assertCond(typeof mod.actions[channelDecl.updateDeliveryAction] === 'function', `assertMessageChannelContract: missing handler '${channelDecl.updateDeliveryAction}'`);
  }

  const ctx = opts.ctx || await createPluginServiceContext({ pluginId: opts.pluginId || channelDecl.id });
  const listRes = await listHandler({ channelId: channelDecl.id }, ctx);
  assertCond(isObj(listRes) && listRes.ok === true && isObj(listRes.data), 'assertMessageChannelContract: listEndpointsAction must return ok envelope with data');
  assertCond(Array.isArray(listRes.data.endpoints), 'assertMessageChannelContract: data.endpoints must be an array');
  for (let i = 0; i < listRes.data.endpoints.length; i += 1) {
    const ep = listRes.data.endpoints[i];
    assertCond(isObj(ep) && typeof ep.endpointId === 'string' && ep.endpointId.trim().length > 0, `assertMessageChannelContract: endpoints[${i}].endpointId must be a non-empty string`);
    assertCond(typeof ep.label === 'string' && ep.label.trim().length > 0, `assertMessageChannelContract: endpoints[${i}].label must be a non-empty string`);
    assertCond(typeof ep.online === 'boolean', `assertMessageChannelContract: endpoints[${i}].online must be boolean`);
    assertCond(Array.isArray(ep.capabilities), `assertMessageChannelContract: endpoints[${i}].capabilities must be an array`);
  }

  let deliveryResult = null;
  const targetEndpointId = opts.endpointId || listRes.data.endpoints[0]?.endpointId;
  if (opts.probeDeliver !== false && targetEndpointId) {
    const deliverRes = await deliverHandler({
      deliveryId: 'contract-delivery-1',
      endpointId: targetEndpointId,
      message: {
        id: 'contract-msg-1',
        category: 'rule',
        kind: 'notice',
        level: 'info',
        title: 'Contract Test Message',
        summary: 'Verifying messageChannels SPI delivery contract',
        createdAt: Date.now(),
      },
    }, ctx);
    assertCond(isObj(deliverRes) && deliverRes.ok === true && isObj(deliverRes.data), 'assertMessageChannelContract: deliverAction must return ok envelope with data');
    assertCond(typeof deliverRes.data.ok === 'boolean', 'assertMessageChannelContract: deliverAction data.ok must be boolean');
    deliveryResult = deliverRes.data;
  }

  return {
    endpoints: listRes.data.endpoints,
    deliveryResult,
  };
}

const CONTRACT_SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const CONTRACT_RULE_SAFE_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/;
const CONTRACT_RULE_ACTION_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;
const ALLOWED_SOP_PROVIDER_FIELDS = new Set(['listAction', 'getAction', 'publishAction', 'checkUpdatesAction']);
const VALID_SOP_TASK_ROLES = new Set(['producer', 'observer']);
const VALID_RULE_DELTA_MODES = new Set(['current', 'delta_since_last', 'newly_entered', 'delta_since_last_action']);
const VALID_RULE_INITIAL_BASELINES = new Set(['allow', 'wait']);

function assertValidSopTemplateSpec(spec, label) {
  assertCond(isObj(spec), `${label}: SopTemplateSpec must be a plain object`);
  assertCond(spec.schemaVersion === 1, `${label}: schemaVersion must be 1 (got ${String(spec.schemaVersion)})`);
  assertCond(
    typeof spec.id === 'string' && CONTRACT_RULE_SAFE_ID_RE.test(spec.id),
    `${label}: invalid template id '${String(spec.id)}'`,
  );
  assertCond(
    typeof spec.version === 'string' && CONTRACT_SEMVER_RE.test(spec.version),
    `${label}: invalid SemVer version '${String(spec.version)}'`,
  );
  assertCond(
    typeof spec.title === 'string' && spec.title.trim().length > 0 && !CONTRACT_CTRL_OR_BIDI_RE.test(spec.title),
    `${label}: title must be a clean non-empty string`,
  );
  assertCond(
    Array.isArray(spec.rules) && spec.rules.length >= 1 && spec.rules.length <= 32,
    `${label}: rules must be a non-empty array (1..32 items)`,
  );
  const seenRuleIds = new Set();
  for (let i = 0; i < spec.rules.length; i += 1) {
    const r = spec.rules[i];
    const rLabel = `${label}.rules[${i}]`;
    assertCond(isObj(r), `${rLabel} must be a plain object`);
    assertCond(typeof r.id === 'string' && CONTRACT_RULE_SAFE_ID_RE.test(r.id), `${rLabel}.id is invalid`);
    assertCond(!seenRuleIds.has(r.id), `${label}: duplicate rule id '${r.id}'`);
    seenRuleIds.add(r.id);
    assertCond(typeof r.title === 'string' && r.title.trim().length > 0, `${rLabel}.title must be a non-empty string`);
    assertCond(Array.isArray(r.actions) && r.actions.length >= 1, `${rLabel}.actions must be a non-empty array`);
    for (let a = 0; a < r.actions.length; a += 1) {
      assertCond(isObj(r.actions[a]), `${rLabel}.actions[${a}] must be a plain object`);
    }
    if (r.conditionProgramV3 !== undefined) {
      const prog = r.conditionProgramV3;
      assertCond(isObj(prog), `${rLabel}.conditionProgramV3 must be a plain object`);
      assertCond(prog.groupLogic === 'AND' || prog.groupLogic === 'OR', `${rLabel}.conditionProgramV3.groupLogic must be 'AND' or 'OR'`);
      assertCond(Array.isArray(prog.groups) && prog.groups.length >= 1 && prog.groups.length <= 3, `${rLabel}.conditionProgramV3.groups must have 1..3 groups`);
      for (const grp of prog.groups) {
        assertCond(isObj(grp) && Array.isArray(grp.children) && grp.children.length >= 1 && grp.children.length <= 5, `${rLabel}.conditionProgramV3 group children must have 1..5 items`);
        for (const leaf of grp.children) {
          assertCond(isObj(leaf) && leaf.kind === 'compare_v3', `${rLabel}.conditionProgramV3 leaf kind must be 'compare_v3'`);
          assertCond(isObj(leaf.lhs) && typeof leaf.lhs.pluginId === 'string' && typeof leaf.lhs.factSourceId === 'string' && typeof leaf.lhs.metricId === 'string', `${rLabel}.conditionProgramV3 leaf.lhs must be a valid RuleFactOperand`);
          assertCond(isObj(leaf.rhs) && (leaf.rhs.mode === 'FIXED' || leaf.rhs.mode === 'FACT'), `${rLabel}.conditionProgramV3 leaf.rhs.mode must be 'FIXED' or 'FACT'`);
          if (leaf.rhs.mode === 'FIXED') {
            for (const k of Object.keys(leaf.rhs)) {
              assertCond(k === 'mode' || k === 'value', `${rLabel}.conditionProgramV3 leaf.rhs unknown field '${k}' for mode FIXED`);
            }
            assertCond(leaf.rhs.value !== undefined, `${rLabel}.conditionProgramV3 leaf.rhs.value is required for mode FIXED`);
          } else {
            for (const k of Object.keys(leaf.rhs)) {
              assertCond(k === 'mode' || k === 'operand' || k === 'multiplierPct', `${rLabel}.conditionProgramV3 leaf.rhs unknown field '${k}' for mode FACT (wrap pluginId/factSourceId/window/metricId inside rhs.operand)`);
            }
            assertCond(
              isObj(leaf.rhs.operand)
                && typeof leaf.rhs.operand.pluginId === 'string'
                && typeof leaf.rhs.operand.factSourceId === 'string'
                && typeof leaf.rhs.operand.metricId === 'string',
              `${rLabel}.conditionProgramV3 leaf.rhs.operand must be a valid RuleFactOperand`,
            );
            if (leaf.rhs.multiplierPct !== undefined) {
              assertCond(
                typeof leaf.rhs.multiplierPct === 'number'
                  && Number.isFinite(leaf.rhs.multiplierPct)
                  && leaf.rhs.multiplierPct >= 0.01
                  && leaf.rhs.multiplierPct <= 100_000,
                `${rLabel}.conditionProgramV3 leaf.rhs.multiplierPct must be in 0.01..100000`,
              );
            }
          }
          if (leaf.deltaMode !== undefined) {
            assertCond(VALID_RULE_DELTA_MODES.has(leaf.deltaMode), `${rLabel}.conditionProgramV3 invalid deltaMode '${String(leaf.deltaMode)}'`);
          }
          if (leaf.initialBaseline !== undefined) {
            assertCond(VALID_RULE_INITIAL_BASELINES.has(leaf.initialBaseline), `${rLabel}.conditionProgramV3 invalid initialBaseline '${String(leaf.initialBaseline)}'`);
          }
        }
      }
    }
  }
  if (spec.tasks !== undefined) {
    assertCond(Array.isArray(spec.tasks) && spec.tasks.length <= 16, `${label}: tasks must be an array (at most 16 items)`);
    const seenTaskIds = new Set();
    for (let i = 0; i < spec.tasks.length; i += 1) {
      const t = spec.tasks[i];
      const tLabel = `${label}.tasks[${i}]`;
      assertCond(isObj(t), `${tLabel} must be a plain object`);
      assertCond(typeof t.id === 'string' && CONTRACT_RULE_SAFE_ID_RE.test(t.id), `${tLabel}.id is invalid`);
      assertCond(!seenTaskIds.has(t.id), `${label}: duplicate task id '${t.id}'`);
      seenTaskIds.add(t.id);
      assertCond(typeof t.title === 'string' && t.title.trim().length > 0, `${tLabel}.title must be a non-empty string`);
      assertCond(VALID_SOP_TASK_ROLES.has(t.role), `${tLabel}.role must be 'producer' or 'observer' (got '${String(t.role)}')`);
      assertCond(typeof t.promptTemplate === 'string' && t.promptTemplate.trim().length > 0, `${tLabel}.promptTemplate must be a non-empty string`);
    }
  }
}

/**
 * Offline-verify a Spec v3.2 SOP Provider SPI (`automation.ruleCenter.sopProvider`):
 * - Always validates manifest `sopProvider` declaration & `service.actions` sideEffect/exposure invariants
 *   (`listAction`, `getAction`, and optional `checkUpdatesAction` MUST be declared read-only non-ui-only actions;
 *   optional `publishAction` MUST be a declared non-ui-only action).
 * - When `handlers` (an action map or plugin service module) is passed, invokes `listAction` and `getAction`
 *   and asserts valid `PluginControlResult` envelopes and `SopTemplateSpec` schema compliance.
 */
export async function assertSopProviderContract(manifest, handlers, opts = {}) {
  assertCond(isObj(manifest), 'assertSopProviderContract: manifest must be a plain object');
  const rc = manifest?.automation?.ruleCenter;
  assertCond(isObj(rc) && isObj(rc.sopProvider), 'assertSopProviderContract: manifest.automation.ruleCenter.sopProvider is required');
  const sopProvider = rc.sopProvider;
  for (const key of Object.keys(sopProvider)) {
    assertCond(ALLOWED_SOP_PROVIDER_FIELDS.has(key), `assertSopProviderContract: invalid sopProvider field '${key}'`);
  }

  const actionsDecl = manifest?.service?.actions;
  assertCond(Array.isArray(actionsDecl) && actionsDecl.length > 0, 'assertSopProviderContract: manifest.service.actions must declare provider actions');
  const actionMap = new Map();
  for (const a of actionsDecl) {
    if (isObj(a) && typeof a.name === 'string') actionMap.set(a.name, a);
  }

  const assertProviderAction = (actionName, fieldName, { requireReadOnly = false } = {}) => {
    assertCond(
      typeof actionName === 'string' && CONTRACT_RULE_ACTION_NAME_RE.test(actionName.trim()),
      `assertSopProviderContract: invalid sopProvider.${fieldName}: ${String(actionName)}`,
    );
    const trimmed = actionName.trim();
    const decl = actionMap.get(trimmed);
    assertCond(Boolean(decl), `assertSopProviderContract: sopProvider.${fieldName} references undeclared action '${trimmed}'`);
    assertCond(decl.exposure !== 'ui-only', `assertSopProviderContract: sopProvider.${fieldName} cannot reference ui-only action '${trimmed}'`);
    if (requireReadOnly) {
      assertCond(
        decl.sideEffect === 'read',
        `assertSopProviderContract: sopProvider.${fieldName} must reference a read-only action (got '${decl.sideEffect}' on '${trimmed}')`,
      );
    }
    return trimmed;
  };

  const listAction = assertProviderAction(sopProvider.listAction, 'listAction', { requireReadOnly: true });
  const getAction = assertProviderAction(sopProvider.getAction, 'getAction', { requireReadOnly: true });
  const checkUpdatesAction = sopProvider.checkUpdatesAction !== undefined
    ? assertProviderAction(sopProvider.checkUpdatesAction, 'checkUpdatesAction', { requireReadOnly: true })
    : undefined;
  const publishAction = sopProvider.publishAction !== undefined
    ? assertProviderAction(sopProvider.publishAction, 'publishAction', { requireReadOnly: false })
    : undefined;

  if (handlers === undefined || handlers === null) {
    return {
      sopProvider: {
        listAction,
        getAction,
        ...(publishAction ? { publishAction } : {}),
        ...(checkUpdatesAction ? { checkUpdatesAction } : {}),
      },
      templates: null,
      sampleTemplate: null,
    };
  }

  const rawMod = handlers?.default ?? handlers;
  const actionHandlers = isObj(rawMod?.actions) ? rawMod.actions : rawMod;
  assertCond(isObj(actionHandlers), 'assertSopProviderContract: handlers must be an action map or plugin service module');

  const listHandler = actionHandlers[listAction];
  const getHandler = actionHandlers[getAction];
  assertCond(typeof listHandler === 'function', `assertSopProviderContract: missing handler for listAction '${listAction}'`);
  assertCond(typeof getHandler === 'function', `assertSopProviderContract: missing handler for getAction '${getAction}'`);
  if (checkUpdatesAction !== undefined) {
    assertCond(typeof actionHandlers[checkUpdatesAction] === 'function', `assertSopProviderContract: missing handler for checkUpdatesAction '${checkUpdatesAction}'`);
  }
  if (publishAction !== undefined) {
    assertCond(typeof actionHandlers[publishAction] === 'function', `assertSopProviderContract: missing handler for publishAction '${publishAction}'`);
  }

  const ctx = opts.ctx || await createPluginServiceContext({ pluginId: opts.pluginId || manifest.id || 'sop-plugin' });

  // 1. Invoke listAction
  const listRes = await listHandler({}, ctx);
  assertCond(isObj(listRes) && listRes.ok === true && isObj(listRes.data), `assertSopProviderContract: listAction '${listAction}' must return ok envelope with data object`);
  const templates = Array.isArray(listRes.data.templates)
    ? listRes.data.templates
    : (Array.isArray(listRes.data.items) ? listRes.data.items : null);
  assertCond(Array.isArray(templates), `assertSopProviderContract: listAction '${listAction}' data.templates (or data.items) must be an array`);
  for (let i = 0; i < templates.length; i += 1) {
    const item = templates[i];
    assertCond(isObj(item), `assertSopProviderContract: templates[${i}] must be an object`);
    assertCond(typeof item.id === 'string' && CONTRACT_RULE_SAFE_ID_RE.test(item.id), `assertSopProviderContract: templates[${i}].id is invalid`);
    assertCond(typeof item.version === 'string' && CONTRACT_SEMVER_RE.test(item.version), `assertSopProviderContract: templates[${i}].version must be valid SemVer`);
    assertCond(typeof item.title === 'string' && item.title.trim().length > 0, `assertSopProviderContract: templates[${i}].title must be a non-empty string`);
  }

  // 2. Invoke getAction when a template is available (or opts.templateId is provided)
  let sampleTemplate = null;
  const targetId = opts.templateId || templates[0]?.id;
  const targetVersion = opts.templateVersion || templates[0]?.version;
  if (targetId) {
    const getRes = await getHandler({ id: targetId, ...(targetVersion ? { version: targetVersion } : {}) }, ctx);
    assertCond(isObj(getRes) && getRes.ok === true && isObj(getRes.data), `assertSopProviderContract: getAction '${getAction}' must return ok envelope with data object`);
    const spec = isObj(getRes.data.template) ? getRes.data.template : getRes.data;
    assertValidSopTemplateSpec(spec, `assertSopProviderContract(${getAction})`);
    assertCond(spec.id === targetId, `assertSopProviderContract: getAction returned template id '${spec.id}', expected '${targetId}'`);
    sampleTemplate = spec;
  }

  return {
    sopProvider: {
      listAction,
      getAction,
      ...(publishAction ? { publishAction } : {}),
      ...(checkUpdatesAction ? { checkUpdatesAction } : {}),
    },
    templates,
    sampleTemplate,
  };
}

/**
 * @ibase/plugin-sdk/testing — 100% clientRoot-free Node 24 test harness for Ibase Spec v2.2+ plugins.
 *
 * Includes:
 * - In-memory Node 24 SQLite (`createMemorySqliteDb`)
 * - Deterministic fetch mock (`createRouteFetchMock`)
 * - Built-in Kleene tri-state evaluator (`evaluateTriStateStandalone`) matching host evaluator semantics
 * - Built-in contract-enforced action invoker (`invokeActionWithContract`) checking `exposure`, `inputSchema`, and hard circuit break
 * - Complete `createPluginServiceContext` with `traceId`, `requestId`, `log`, `connections.*`, `runtime.*`, and `remote.*` spies
 */
import { DatabaseSync } from 'node:sqlite';
import {
  isHardCircuitBreakCode,
  validateActionParamsAgainstSchema,
} from './runtime.mjs';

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
  const aiCalls = [];
  const notifications = [];
  const invalidatedWidgets = [];
  const removedCookies = [];
  const flushedCookies = [];
  const exportedCookies = [];
  const importedCookies = [];
  const logs = [];
  const traceId = options.traceId || `trace-${Date.now().toString(36)}`;
  const requestId = options.requestId || `req-${Date.now().toString(36)}`;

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

  return {
    pluginId,
    connectionId,
    traceId,
    requestId,
    ...(workspacePath ? { workspacePath } : {}),
    log: {
      debug: (message, fields) => pushLog('debug', message, fields),
      info: (message, fields) => pushLog('info', message, fields),
      warn: (message, fields) => pushLog('warn', message, fields),
      error: (message, fields) => pushLog('error', message, fields),
    },
    db,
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
    },
    remote: {
      async grantStatus() { return { granted: false, declared: null, grant: null }; },
      async requestAccess() { return { granted: false }; },
      async revokeAccess() { return { revoked: true }; },
      secrets: {
        async read(cid) { return secretsByConnection[cid] ?? null; },
      },
      session: {
        async status() { return { status: 'idle' }; },
        async list() { return []; },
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
    async notify(input) {
      notifications.push(input);
      return { accepted: true };
    },
    async reportProgress() {},
    async invalidateWidgets(ids) {
      invalidatedWidgets.push(ids);
    },
    _spies: { kv, jobs, grants, emittedSignals, escalations, inboxItems, aiCalls, notifications, invalidatedWidgets, removedCookies, flushedCookies, exportedCookies, importedCookies, logs },
  };
}

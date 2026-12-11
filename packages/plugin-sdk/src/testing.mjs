/**
 * @ibase/plugin-sdk/testing — 100% clientRoot-free Node 24 test harness for Ibase Spec v2.4 (v2.2+) plugins.
 *
 * Includes:
 * - In-memory Node 24 SQLite (`createMemorySqliteDb`)
 * - Deterministic fetch mock (`createRouteFetchMock`)
 * - Built-in Kleene tri-state evaluator (`evaluateTriStateStandalone`) matching host evaluator semantics
 * - Built-in contract-enforced action invoker (`invokeActionWithContract`) checking `exposure`, `inputSchema`, and hard circuit break
 * - Model provider offline contract verifier (`assertModelProviderContract`)
 * - MCP manifest contract verifier (`assertMcpServerManifestContract`) & local HTTP mock server (`createMockMcpHttpServer`)
 * - Complete `createPluginServiceContext` with `traceId`, `requestId`, `log`, `connections.*`, `runtime.*`, and `remote.*` spies
 */
import http from 'node:http';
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

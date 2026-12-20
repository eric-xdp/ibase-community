#!/usr/bin/env node
/**
 * ibase-plugin — Zero-dependency official Node 24 CLI for Ibase Spec v2.4 (compatible with v2.2+) business plugins.
 *
 * Commands:
 *   ibase-plugin init-workspace [targetDir] [--name "<Workspace>"] [--first-plugin <id>] [--first-name "<Name>"] [--domain <domain>] [--client <path>] [--force]
 *   ibase-plugin create --id <id> --name "<Name>" --domain <ecommerce|office|knowledge|dev|general> [--template <action-suite|pure-mcp|model-provider|daemon-remote|agent-profile>] [--with-connector <httpsUrl>] [--out <dir>] [--force]
 *   ibase-plugin validate <pluginDir>
 *   ibase-plugin pack <pluginDir> [--out <file.zip>]
 *   ibase-plugin build-feed --dir <pluginsDir> --base-url <downloadBaseUrl> [--out <catalog.json>] [--artifacts-dir <dir>] [--policy-file <policies.json>]
 *   ibase-plugin dev <pluginDir> [--profile <name>] [--client <path-to-Ibase.exe>]
 *     （默认拉起当前源码客户端并按插件 id 自动派生 profile；--client / IBASE_CLIENT_BIN 仅用于发版验收的安装版）
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PLUGIN_BUSINESS_DOMAINS } from '../src/runtime.mjs';

const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9._-]{0,99}$/;
const PACKAGE_NAME_RE = /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const ID_TOKEN_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const NAMESPACE_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const AGENT_ID_RE = /^[a-z0-9][a-z0-9._-]{1,47}$/;
const TOPIC_RE = /^[a-z0-9][a-z0-9._:-]{1,95}$/;
const CTRL_RE = /[\x00-\x1f\x7f]/;
const CTRL_OR_BIDI_RE = /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/;
const MULTILINE_CTRL_OR_BIDI_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/;
const DEVICE_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9]|conin\$|conout\$)(\.|$)/i;
const SECRET_RE = /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----|\bAKIA[0-9A-Z]{16}\b|\b(?:ghp_|github_pat_|sk-proj-)[A-Za-z0-9_-]{20,}|["']?(?:api[_-]?key|appsecret|access_token|refresh_token|_tb_token_|cookie|authorization)["']?\s*[:=]\s*["']?(?:Bearer\s+)?[A-Za-z0-9+_/=.;%-]{16,}/i;

const MAX_FILES = 2048;
const MAX_FILE_BYTES = 64 * 1024 * 1024;
const MAX_TOTAL_BYTES = 256 * 1024 * 1024;
const MAX_ARCHIVE_BYTES = 64 * 1024 * 1024;
const MAX_SCHEMA_BYTES = 16 * 1024;
const MAX_PLUGIN_SUMMARY_LEN = 200;
const MAX_PLUGIN_DOMAINS = 32;
const MAX_DOMAIN_LEN = 48;
const MAX_SERVICE_ACTIONS = 500;
const MAX_ACTION_TAGS = 16;
const MAX_ACTION_TAG_LEN = 40;
const MAX_MODEL_PROVIDERS = 8;
const MAX_MCP_SERVERS = 8;
const MAX_MESSAGE_CHANNELS = 4;
const MAX_MESSAGE_TOPICS = 32;
const MAX_PLUGIN_DOCS = 24;
const MAX_PLUGIN_DOC_BYTES = 256 * 1024;
const MAX_PLUGIN_DOC_KEYWORDS = 12;
const MAX_RULE_CENTER_EVENTS = 32;
const MAX_RULE_CENTER_EVENT_FIELDS = 24;
const MAX_MCP_ARGS = 32;
const MAX_MCP_ARG_LEN = 512;
const MAX_MCP_ENV_ENTRIES = 32;
const MAX_MCP_HEADERS_ENTRIES = 32;
const MAX_MCP_VALUE_LEN = 2048;
const MCP_SHELL_META_RE = /[;&|<>`$\r\n]/;
const MCP_ARG_UNSAFE_RE = /[\x00\r\n]/;
const MCP_ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const MCP_HEADER_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,127}$/;
const URL_UNSAFE_RE = /[\s\\\x00-\x1f\x7f]/;
const MAX_PLUGIN_AGENTS = 8;
const MAX_AGENT_PROMPT_BYTES = 32 * 1024;
const MAX_AGENT_SKILLS = 8;

const FORBIDDEN_SEGMENTS = new Set([
  'node_modules', '__pycache__', 'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock',
  'auth.json', 'models.json', 'cookies.json', 'credentials.json', 'id_rsa', 'id_ed25519',
]);
const FORBIDDEN_PKG_KEYS = ['scripts', 'dependencies', 'optionalDependencies', 'bundledDependencies', 'bundleDependencies', 'workspaces'];
const ALLOWED_PKG_KEYS = new Set(['name', 'version', 'description', 'author', 'license', 'private', 'keywords', 'type', 'pi']);
const ALLOWED_META_KEYS = new Set([
  '$schema', 'id', 'name', 'summary', 'domains', 'distribution', 'required', 'category',
  'compatibility', 'capabilities', 'changelog',
  'ui', 'service', 'connectors', 'storage', 'automation', 'contributes', 'agents',
]);
const ALLOWED_CONTRIBUTES_KEYS = new Set(['modelProviders', 'mcpServers', 'messageChannels', 'messageTopics', 'docs']);
const ALLOWED_MESSAGE_CHANNEL_KEYS = new Set(['id', 'name', 'description', 'listEndpointsAction', 'deliverAction', 'updateDeliveryAction']);
const ALLOWED_MESSAGE_TOPIC_KEYS = new Set(['id', 'title', 'description', 'defaultLevel']);
const ALLOWED_PLUGIN_DOC_KEYS = new Set(['id', 'title', 'path', 'summary', 'group', 'order', 'audience', 'keywords']);
const VALID_DOC_AUDIENCES = new Set(['user', 'admin', 'developer']);
const PLUGIN_DOC_ID_RE = /^[a-z0-9][a-z0-9._-]{1,47}$/;
const VALID_NOTICE_LEVELS = new Set(['info', 'success', 'warning', 'error']);
const ALLOWED_AUTOMATION_KEYS = new Set(['signals', 'capabilities', 'monitors', 'templates', 'ruleCenter']);
const RULE_CENTER_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/;
const RULE_CENTER_QUALIFIED_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,167}$/;
const RULE_CENTER_ACTION_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;
const RULE_CENTER_FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const RULE_CENTER_VALUE_TYPES = new Set(['number', 'boolean', 'string', 'enum']);
const RULE_CENTER_COMPARE_OPS = new Set(['GT', 'GTE', 'LT', 'LTE', 'EQ', 'NE', 'IN', 'NOT_IN']);
const RULE_CENTER_BIND_MODES = new Set(['global', 'by_object']);
const RULE_CENTER_GRANULARITIES = new Set(['per_object', 'batch', 'per_run']);
const RULE_CENTER_MAX_OBJECT_TYPES = 32;
const RULE_CENTER_MAX_FACT_SOURCES = 64;
const RULE_CENTER_MAX_METRICS_PER_SOURCE = 64;
const RULE_CENTER_MAX_WINDOWS_PER_SOURCE = 32;
const RULE_CENTER_MAX_ACTIONS = 64;
const RULE_CENTER_MAX_PRESETS = 32;
const RULE_CENTER_MAX_SOP_TEMPLATES = 16;
const RULE_CENTER_MAX_SOP_RULES = 32;
const RULE_CENTER_MAX_SOP_TASKS = 16;
const RULE_CENTER_MAX_LINK_KEYS = 8;
const RULE_CENTER_MAX_ENUM_VALUES = 64;
const RULE_CENTER_MAX_CONFLICTS = 32;
const RULE_CENTER_TTL_MIN_SEC = 30;
const RULE_CENTER_TTL_MAX_SEC = 86_400;
const RULE_DELTA_MODES = new Set(['current', 'delta_since_last', 'newly_entered', 'delta_since_last_action']);
const RULE_INITIAL_BASELINES = new Set(['allow', 'wait']);
const RULE_GROUP_LOGICS = new Set(['AND', 'OR']);
const RULE_INNER_LOGICS = new Set(['ALL', 'ANY', 'NONE']);
const RULE_OPERAND_SOURCE_KINDS = new Set(['fact', 'event']);
const RULE_PARAM_KEY_RE = /^[a-zA-Z0-9_$-]{1,64}$/;
const RULE_DATE_OR_ISO_RE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2}))?$/;
const RULE_MAX_IN_VALUES = 100;
const RULE_MULTIPLIER_PCT_MIN = 0.01;
const RULE_MULTIPLIER_PCT_MAX = 100_000;
const SOP_TASK_ROLES = new Set(['producer', 'observer']);
const ALLOWED_MODEL_PROVIDER_KEYS = new Set(['id', 'name', 'protocol', 'description', 'modelsAction', 'credentialsAction', 'usageAction']);
const ALLOWED_MCP_SERVER_KEYS = new Set([
  'id', 'name', 'description', 'transport', 'exposure', 'url',
  'command', 'args', 'env', 'headers', 'credentialsAction',
  'domains', 'tags', 'defaultSideEffect', 'timeoutMs',
]);
const ALLOWED_AGENT_KEYS = new Set(['id', 'name', 'description', 'promptFile', 'icon', 'recommendedSkills', 'preferredHarnessId', 'preferredModelId']);
const VALID_MODEL_PROVIDER_PROTOCOLS = new Set(['openai-compatible']);
const VALID_MCP_TRANSPORTS = new Set(['http', 'stdio']);
const VALID_MCP_EXPOSURES = new Set(['federated', 'passthrough']);
const VALID_MCP_DEFAULT_SIDE_EFFECTS = new Set(['read', 'write']);
const ALLOWED_SERVICE_KEYS = new Set(['entry', 'actions', 'idleTimeoutMs', 'lifecycle', 'remote']);
const ALLOWED_COMPAT_KEYS = new Set(['contractVersion', 'piVersion', 'minHostVersion', 'platforms']);
const ALLOWED_PLATFORMS = new Set(['win32', 'darwin', 'linux']);
const ALLOWED_TEXT_EXT = new Set(['.md', '.json', '.txt', '.js', '.mjs', '.cjs', '.html', '.css', '.svg']);
const ALLOWED_BIN_EXT = new Set(['.png', '.webp', '.woff2', '.wasm']);
const VALID_CATEGORIES = new Set(['business', 'agent', 'skill', 'mcp']);
const VALID_DOMAINS = new Set(PLUGIN_BUSINESS_DOMAINS);
const VALID_RISK_LEVELS = new Set(['low', 'medium', 'high']);
const VALID_EXPOSURES = new Set(['agent', 'ui-only']);
const VALID_LIFECYCLES = new Set(['on-demand', 'daemon']);
const VALID_COOKIE_ACCESS = new Set(['none', 'trusted-service']);
const VALID_STORAGE_ENGINES = new Set(['kv', 'sqlite', 'both']);
const VALID_WIDGET_KINDS = new Set(['metric', 'list', 'table', 'chart', 'actions']);
const VALID_WIDGET_SPANS = new Set(['sm', 'md', 'lg']);
const VALID_SLOTS = new Set([
  'sidebar.nav.plugins', 'header.actions', 'main.pluginPage', 'home.cards',
  'composer.toolbar', 'composer.context', 'conversation.header', 'message.actions',
  'dock.tabs', 'workspace.item.actions', 'tasks.actions', 'settings.sections',
]);
const VALID_REMOTE_EVENTS = new Set([
  'notification', 'task_progress', 'approval_request', 'approval_resolved',
  'question_request', 'question_resolved', 'session_snapshot',
]);
const VALID_REMOTE_CONTROLS = new Set(['session', 'interaction', 'scheduler', 'plugin', 'channel_secrets']);
const VALID_ICON_TONES = new Set(['neutral', 'blue', 'gold', 'mint', 'coral']);
const VALID_ICONS = new Set([
  'plug', 'layers', 'layout-grid', 'panel-right', 'sliders-horizontal', 'wrench', 'sparkles', 'compass', 'bookmark', 'star',
  'store', 'shopping-bag', 'shopping-cart', 'package', 'truck', 'receipt', 'wallet', 'credit-card', 'tag', 'percent',
  'chart-bar', 'chart-line', 'chart-pie', 'table', 'database', 'activity', 'gauge', 'trending-up',
  'file-text', 'file-spreadsheet', 'folder-open', 'mail', 'message-square', 'clipboard-list',
  'globe', 'link-2', 'refresh-cw', 'calendar', 'clock', 'shield-check',
]);

function fail(msg) {
  throw new Error(msg);
}

function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function isSafeRelativePluginPath(value) {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= 240
    && value === value.normalize('NFC')
    && !/[\\<>:"|?*\x00-\x1f\x7f]/.test(value)
    && value.split('/').every((part) => (
      part !== ''
      && part !== '.'
      && part !== '..'
      && !/[. ]$/.test(part)
      && !DEVICE_RE.test(part.split('.')[0].trimEnd())
    ));
}

function writeLf(filePath, content) {
  mkdirSync(path.dirname(filePath), { recursive: true });
  const normalized = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  writeFileSync(filePath, normalized.endsWith('\n') ? normalized : `${normalized}\n`, 'utf8');
}

const SDK_CLOUD_METADATA_HOST_SUFFIXES = [
  'metadata.google.internal',
  'metadata.goog',
  'metadata.azure.internal',
  'metadata.tencentyun.com',
];

function normalizeSdkHostname(rawHostname) {
  let host = String(rawHostname || '').trim().toLowerCase();
  if (host.startsWith('[') && host.endsWith(']')) {
    host = host.slice(1, -1);
  }
  const zoneIdx = host.indexOf('%');
  if (zoneIdx !== -1) {
    host = host.slice(0, zoneIdx);
  }
  return host.replace(/\.+$/, '');
}

function parseSdkIpv4Parts(host) {
  const parts = host.split('.');
  if (parts.length !== 4) return null;
  const nums = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    nums.push(n);
  }
  return nums;
}

function parseSdkIpv6Groups(host) {
  if (!host.includes(':')) return null;
  let normalized = host;
  const lastColon = normalized.lastIndexOf(':');
  if (lastColon !== -1 && normalized.includes('.')) {
    const v4 = parseSdkIpv4Parts(normalized.slice(lastColon + 1));
    if (!v4) return null;
    const high = ((v4[0] << 8) | v4[1]).toString(16);
    const low = ((v4[2] << 8) | v4[3]).toString(16);
    normalized = `${normalized.slice(0, lastColon + 1)}${high}:${low}`;
  }
  const doubleColonParts = normalized.split('::');
  if (doubleColonParts.length > 2) return null;
  const parseSide = (side) => {
    if (!side) return [];
    const tokens = side.split(':');
    const out = [];
    for (const token of tokens) {
      if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
      out.push(parseInt(token, 16));
    }
    return out;
  };
  if (doubleColonParts.length === 1) {
    const groups = parseSide(doubleColonParts[0]);
    return groups && groups.length === 8 ? groups : null;
  }
  const left = parseSide(doubleColonParts[0]);
  const right = parseSide(doubleColonParts[1]);
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...new Array(missing).fill(0), ...right];
}

function extractSdkEmbeddedIpv4(groups) {
  const [g0, g1, g2, g3, g4, g5, g6, g7] = groups;
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && (g5 === 0xffff || (g5 === 0 && (g6 !== 0 || g7 > 1)))) {
    return [g6 >> 8, g6 & 0xff, g7 >> 8, g7 & 0xff];
  }
  return null;
}

function isSdkLoopbackHost(hostname) {
  const host = normalizeSdkHostname(hostname);
  if (!host) return false;
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  const ipv4 = parseSdkIpv4Parts(host);
  if (ipv4) return ipv4[0] === 127;
  const ipv6 = parseSdkIpv6Groups(host);
  if (ipv6) {
    if (ipv6[0] === 0 && ipv6[1] === 0 && ipv6[2] === 0 && ipv6[3] === 0 && ipv6[4] === 0 && ipv6[5] === 0 && ipv6[6] === 0 && ipv6[7] === 1) {
      return true;
    }
    const embedded = extractSdkEmbeddedIpv4(ipv6);
    if (embedded) return embedded[0] === 127;
  }
  return false;
}

function isSdkCloudMetadataOrUnsafeHost(hostname) {
  const host = normalizeSdkHostname(hostname);
  if (!host) return true;
  if (SDK_CLOUD_METADATA_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`))) {
    return true;
  }
  const checkIpv4Unsafe = (parts) => {
    const [a, b, c, d] = parts;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 100 && b === 100 && c === 100 && d === 200) return true;
    return false;
  };
  const ipv4 = parseSdkIpv4Parts(host);
  if (ipv4) return checkIpv4Unsafe(ipv4);
  const ipv6 = parseSdkIpv6Groups(host);
  if (ipv6) {
    const [g0, g1, g2, g3, g4, g5, g6, g7] = ipv6;
    if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0 && g6 === 0 && g7 === 0) {
      return true;
    }
    if ((g0 & 0xffc0) === 0xfe80) return true;
    if (g0 === 0xfd00 && g1 === 0x0ec2 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0 && g6 === 0 && g7 === 0x0254) {
      return true;
    }
    const embedded = extractSdkEmbeddedIpv4(ipv6);
    if (embedded) return checkIpv4Unsafe(embedded);
  }
  return false;
}

function parseConnectorUrl(raw, label) {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 2048 || /[\s\\\u0000-\u001f\u007f]/u.test(raw)) {
    fail(`Invalid ${label}`);
  }
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    fail(`Invalid ${label}: malformed URL`);
  }
  if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || !parsed.hostname || parsed.username || parsed.password) {
    fail(`Invalid ${label}: must be http:// or https:// without credentials`);
  }
  if (isSdkCloudMetadataOrUnsafeHost(parsed.hostname)) {
    fail(`Invalid ${label}: forbidden cloud metadata or unsafe host`);
  }
  if (parsed.protocol === 'http:' && isSdkLoopbackHost(parsed.hostname)) {
    fail(`Invalid ${label}: loopback http:// is not allowed in plugin manifest`);
  }
  return parsed;
}

function parseConnectorOrigin(raw, label) {
  const parsed = parseConnectorUrl(raw, label);
  if ((parsed.pathname && parsed.pathname !== '/') || parsed.search || parsed.hash) {
    fail(`Invalid ${label}: origin must not include path, query, or hash`);
  }
  return parsed.origin;
}

function parseHttpsUrl(raw, label) {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 2048 || CTRL_RE.test(raw)) {
    fail(`Invalid ${label}`);
  }
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    fail(`Invalid ${label}: malformed URL`);
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    fail(`Invalid ${label}: must be https:// without credentials`);
  }
  return parsed;
}

function parseHttpsOrigin(raw, label) {
  const parsed = parseHttpsUrl(raw, label);
  if ((parsed.pathname && parsed.pathname !== '/') || parsed.search || parsed.hash) {
    fail(`Invalid ${label}: origin must not include path, query, or hash`);
  }
  return parsed.origin;
}

function assertRuleCenterAllowedKeys(obj, allowed, label) {
  for (const key of Object.keys(obj)) {
    if (RULE_CENTER_FORBIDDEN_KEYS.has(key) || !allowed.has(key)) {
      fail(`Invalid ${label} field: ${key}`);
    }
  }
}

function assertRuleCenterCleanLine(value, label, maxLen, allowMultiline = false) {
  const re = allowMultiline ? MULTILINE_CTRL_OR_BIDI_RE : CTRL_OR_BIDI_RE;
  if (typeof value !== 'string' || re.test(value)) {
    fail(`Invalid ${label}`);
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLen) {
    fail(`Invalid ${label} (must be non-empty string <= ${maxLen} chars)`);
  }
  return trimmed;
}

function assertRuleCenterSafeId(value, label, qualified = false) {
  const re = qualified ? RULE_CENTER_QUALIFIED_ID_RE : RULE_CENTER_ID_RE;
  if (typeof value !== 'string' || !re.test(value) || RULE_CENTER_FORBIDDEN_KEYS.has(value)) {
    fail(`Invalid ${label}: ${value}`);
  }
  return value;
}

function assertRuleCenterIdArray(raw, label, maxLen, qualified = false) {
  if (!Array.isArray(raw) || raw.length > maxLen) {
    fail(`Invalid ${label} (must be array with at most ${maxLen} items)`);
  }
  const seen = new Set();
  const out = [];
  for (let i = 0; i < raw.length; i += 1) {
    const id = assertRuleCenterSafeId(raw[i], `${label}[${i}]`, qualified);
    if (seen.has(id)) fail(`Duplicate ${label} entry: ${id}`);
    seen.add(id);
    out.push(id);
  }
  return out;
}

function assertRuleCenterJsonRecord(raw, label) {
  if (!isPlainObject(raw)) fail(`Invalid ${label}`);
  const serialized = JSON.stringify(raw);
  if (typeof serialized !== 'string' || Buffer.byteLength(serialized, 'utf8') > MAX_SCHEMA_BYTES) {
    fail(`${label} exceeds 16 KiB limit`);
  }
}

function assertRuleCenterDeclaredAction(raw, label, actionMap, opts = {}) {
  if (typeof raw !== 'string' || CTRL_OR_BIDI_RE.test(raw)) {
    fail(`Invalid ${label}: ${raw}`);
  }
  const name = raw.trim();
  if (!RULE_CENTER_ACTION_NAME_RE.test(name) || RULE_CENTER_FORBIDDEN_KEYS.has(name)) {
    fail(`Invalid ${label}: ${raw}`);
  }
  const decl = actionMap.get(name);
  if (!decl) {
    fail(`${label} references undeclared action: ${name}`);
  }
  if (decl.exposure === 'ui-only') {
    fail(`${label} cannot reference ui-only action: ${name}`);
  }
  if (opts.requireReadOnly && decl.sideEffect !== 'read') {
    fail(`${label} must reference a read-only action (got write action ${name})`);
  }
  if (opts.expectedSideEffect && decl.sideEffect !== opts.expectedSideEffect) {
    fail(`${label} sideEffect mismatch for ${name} (declared ${decl.sideEffect}, expected ${opts.expectedSideEffect})`);
  }
  return name;
}

function validateRuleCenterMetricBounds(bounds, valueType, label) {
  if (!isPlainObject(bounds)) fail(`Invalid ${label}`);
  assertRuleCenterAllowedKeys(bounds, new Set(['min', 'exclusiveMin', 'max', 'exclusiveMax', 'enumValues']), label);
  const hasNumeric = bounds.min !== undefined || bounds.exclusiveMin !== undefined || bounds.max !== undefined || bounds.exclusiveMax !== undefined;
  if (hasNumeric && valueType !== 'number') {
    fail(`${label}: numeric bounds require valueType === 'number'`);
  }
  for (const key of ['min', 'exclusiveMin', 'max', 'exclusiveMax']) {
    if (bounds[key] !== undefined && (typeof bounds[key] !== 'number' || !Number.isFinite(bounds[key]))) {
      fail(`Invalid ${label}.${key}`);
    }
  }
  if (bounds.min !== undefined && bounds.max !== undefined && bounds.min > bounds.max) {
    fail(`Invalid ${label}: min (${bounds.min}) > max (${bounds.max})`);
  }
  if (bounds.exclusiveMin !== undefined && bounds.max !== undefined && bounds.exclusiveMin >= bounds.max) {
    fail(`Invalid ${label}: exclusiveMin >= max`);
  }
  if (bounds.min !== undefined && bounds.exclusiveMax !== undefined && bounds.min >= bounds.exclusiveMax) {
    fail(`Invalid ${label}: min >= exclusiveMax`);
  }
  if (bounds.exclusiveMin !== undefined && bounds.exclusiveMax !== undefined && bounds.exclusiveMin >= bounds.exclusiveMax) {
    fail(`Invalid ${label}: exclusiveMin >= exclusiveMax`);
  }
  if (bounds.enumValues !== undefined) {
    if (!Array.isArray(bounds.enumValues) || bounds.enumValues.length === 0 || bounds.enumValues.length > RULE_CENTER_MAX_ENUM_VALUES) {
      fail(`Invalid ${label}.enumValues (must contain 1..${RULE_CENTER_MAX_ENUM_VALUES} items)`);
    }
    for (let i = 0; i < bounds.enumValues.length; i += 1) {
      const item = bounds.enumValues[i];
      if (typeof item !== 'string' && typeof item !== 'number' && typeof item !== 'boolean') {
        fail(`Invalid ${label}.enumValues[${i}]`);
      }
      if (typeof item === 'number' && !Number.isFinite(item)) fail(`Invalid ${label}.enumValues[${i}]`);
      if (valueType === 'number' && typeof item !== 'number') fail(`Invalid ${label}.enumValues[${i}]`);
      if (valueType === 'boolean' && typeof item !== 'boolean') fail(`Invalid ${label}.enumValues[${i}]`);
      if (valueType === 'string' && typeof item !== 'string') fail(`Invalid ${label}.enumValues[${i}]`);
    }
  }
}

function assertRuleCenterParamKey(value, label) {
  if (typeof value !== 'string' || !RULE_PARAM_KEY_RE.test(value) || RULE_CENTER_FORBIDDEN_KEYS.has(value)) {
    fail(`Invalid ${label}: ${value}`);
  }
  return value;
}

function assertRuleCenterPrimitiveValue(value, label, maxStrLen = 256) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) fail(`Invalid ${label}`);
    return value;
  }
  if (typeof value === 'string') {
    if (CTRL_OR_BIDI_RE.test(value) || value.length > maxStrLen || SECRET_RE.test(value)) {
      fail(`Invalid ${label}`);
    }
    return value;
  }
  fail(`Invalid ${label}`);
}

function validateRuleWindowSelection(raw, label) {
  if (!isPlainObject(raw)) fail(`Invalid ${label}`);
  assertRuleCenterAllowedKeys(raw, new Set(['id', 'days', 'startDate', 'endDate']), label);
  assertRuleCenterSafeId(raw.id, `${label}.id`);
  if (raw.days !== undefined) {
    if (typeof raw.days !== 'number' || !Number.isSafeInteger(raw.days) || raw.days < 1 || raw.days > 3650) {
      fail(`Invalid ${label}.days (expected integer 1..3650)`);
    }
  }
  if (raw.startDate !== undefined) {
    if (typeof raw.startDate !== 'string' || !RULE_DATE_OR_ISO_RE.test(raw.startDate) || Number.isNaN(Date.parse(raw.startDate))) {
      fail(`Invalid ${label}.startDate`);
    }
  }
  if (raw.endDate !== undefined) {
    if (typeof raw.endDate !== 'string' || !RULE_DATE_OR_ISO_RE.test(raw.endDate) || Number.isNaN(Date.parse(raw.endDate))) {
      fail(`Invalid ${label}.endDate`);
    }
  }
  if (raw.startDate !== undefined && raw.endDate !== undefined && Date.parse(raw.startDate) > Date.parse(raw.endDate)) {
    fail(`Invalid ${label}: startDate exceeds endDate`);
  }
}

function validateRuleFactOperand(raw, label) {
  if (!isPlainObject(raw)) fail(`Invalid ${label}`);
  assertRuleCenterAllowedKeys(
    raw,
    new Set(['sourceKind', 'pluginId', 'factSourceId', 'window', 'metricId', 'keyMapping', 'params']),
    label,
  );
  if (raw.sourceKind !== undefined) {
    if (typeof raw.sourceKind !== 'string' || !RULE_OPERAND_SOURCE_KINDS.has(raw.sourceKind)) {
      fail(`Invalid ${label}.sourceKind: ${raw.sourceKind}`);
    }
  }
  if (typeof raw.pluginId !== 'string' || !PLUGIN_ID_RE.test(raw.pluginId)) {
    fail(`Invalid ${label}.pluginId: ${raw.pluginId}`);
  }
  if (raw.sourceKind === 'event') {
    if (typeof raw.factSourceId !== 'string' || !TOPIC_RE.test(raw.factSourceId)) {
      fail(`Invalid ${label}.factSourceId: ${raw.factSourceId}`);
    }
    if (raw.window !== undefined) {
      validateRuleWindowSelection(raw.window, `${label}.window`);
    }
  } else {
    assertRuleCenterSafeId(raw.factSourceId, `${label}.factSourceId`);
    validateRuleWindowSelection(raw.window, `${label}.window`);
  }
  assertRuleCenterSafeId(raw.metricId, `${label}.metricId`);
  if (raw.keyMapping !== undefined) {
    if (!isPlainObject(raw.keyMapping)) fail(`Invalid ${label}.keyMapping`);
    assertRuleCenterAllowedKeys(raw.keyMapping, new Set(['fromTargetAttr', 'toParam']), `${label}.keyMapping`);
    assertRuleCenterParamKey(raw.keyMapping.fromTargetAttr, `${label}.keyMapping.fromTargetAttr`);
    assertRuleCenterParamKey(raw.keyMapping.toParam, `${label}.keyMapping.toParam`);
  }
  if (raw.params !== undefined) {
    assertRuleCenterJsonRecord(raw.params, `${label}.params`);
  }
}

function validateRuleConditionProgramV3(program, label) {
  if (!isPlainObject(program)) fail(`Invalid ${label}`);
  assertRuleCenterAllowedKeys(program, new Set(['groupLogic', 'groups']), label);
  if (!RULE_GROUP_LOGICS.has(program.groupLogic)) {
    fail(`Invalid ${label}.groupLogic: ${program.groupLogic}`);
  }
  if (!Array.isArray(program.groups) || program.groups.length === 0 || program.groups.length > 3) {
    fail(`Invalid ${label}.groups (must contain 1..3 items)`);
  }
  for (let g = 0; g < program.groups.length; g += 1) {
    const grp = program.groups[g];
    const gLabel = `${label}.groups[${g}]`;
    if (!isPlainObject(grp)) fail(`Invalid ${gLabel}`);
    assertRuleCenterAllowedKeys(grp, new Set(['id', 'logic', 'children']), gLabel);
    if (grp.id !== undefined) assertRuleCenterSafeId(grp.id, `${gLabel}.id`);
    if (!RULE_INNER_LOGICS.has(grp.logic)) fail(`Invalid ${gLabel}.logic: ${grp.logic}`);
    if (!Array.isArray(grp.children) || grp.children.length === 0 || grp.children.length > 5) {
      fail(`Invalid ${gLabel}.children (must contain 1..5 items)`);
    }
    for (let c = 0; c < grp.children.length; c += 1) {
      const leaf = grp.children[c];
      const cLabel = `${gLabel}.children[${c}]`;
      if (!isPlainObject(leaf)) fail(`Invalid ${cLabel}`);
      assertRuleCenterAllowedKeys(leaf, new Set(['kind', 'id', 'lhs', 'op', 'rhs', 'deltaMode', 'initialBaseline']), cLabel);
      if (leaf.kind !== 'compare_v3') fail(`Invalid ${cLabel}.kind (expected 'compare_v3')`);
      if (leaf.id !== undefined) assertRuleCenterSafeId(leaf.id, `${cLabel}.id`);
      validateRuleFactOperand(leaf.lhs, `${cLabel}.lhs`);
      if (!RULE_CENTER_COMPARE_OPS.has(leaf.op)) fail(`Invalid ${cLabel}.op: ${leaf.op}`);
      if (!isPlainObject(leaf.rhs) || typeof leaf.rhs.mode !== 'string') {
        fail(`Invalid ${cLabel}.rhs`);
      }
      if (leaf.rhs.mode === 'FIXED') {
        assertRuleCenterAllowedKeys(leaf.rhs, new Set(['mode', 'value']), `${cLabel}.rhs`);
        if (leaf.op === 'IN' || leaf.op === 'NOT_IN') {
          if (!Array.isArray(leaf.rhs.value) || leaf.rhs.value.length === 0 || leaf.rhs.value.length > RULE_MAX_IN_VALUES) {
            fail(`Invalid ${cLabel}.rhs.value (expected array of 1..${RULE_MAX_IN_VALUES} primitives)`);
          }
          for (let i = 0; i < leaf.rhs.value.length; i += 1) {
            assertRuleCenterPrimitiveValue(leaf.rhs.value[i], `${cLabel}.rhs.value[${i}]`, 256);
          }
        } else {
          assertRuleCenterPrimitiveValue(leaf.rhs.value, `${cLabel}.rhs.value`, 256);
        }
      } else if (leaf.rhs.mode === 'FACT') {
        assertRuleCenterAllowedKeys(leaf.rhs, new Set(['mode', 'operand', 'multiplierPct']), `${cLabel}.rhs`);
        validateRuleFactOperand(leaf.rhs.operand, `${cLabel}.rhs.operand`);
        if (leaf.rhs.multiplierPct !== undefined) {
          if (
            typeof leaf.rhs.multiplierPct !== 'number'
            || !Number.isFinite(leaf.rhs.multiplierPct)
            || leaf.rhs.multiplierPct < RULE_MULTIPLIER_PCT_MIN
            || leaf.rhs.multiplierPct > RULE_MULTIPLIER_PCT_MAX
          ) {
            fail(`Invalid ${cLabel}.rhs.multiplierPct (must be in ${RULE_MULTIPLIER_PCT_MIN}..${RULE_MULTIPLIER_PCT_MAX})`);
          }
        }
      } else {
        fail(`Invalid ${cLabel}.rhs.mode: ${leaf.rhs.mode}`);
      }
      if (leaf.deltaMode !== undefined && !RULE_DELTA_MODES.has(leaf.deltaMode)) {
        fail(`Invalid ${cLabel}.deltaMode: ${leaf.deltaMode}`);
      }
      if (leaf.initialBaseline !== undefined && !RULE_INITIAL_BASELINES.has(leaf.initialBaseline)) {
        fail(`Invalid ${cLabel}.initialBaseline: ${leaf.initialBaseline}`);
      }
    }
  }
}

function validateSopTemplateSpec(tpl, label) {
  if (!isPlainObject(tpl)) fail(`Invalid ${label}`);
  assertRuleCenterAllowedKeys(
    tpl,
    new Set([
      'schemaVersion', 'id', 'version', 'title', 'description',
      'pluginId', 'providerPluginId', 'paramsSchema', 'defaultParams',
      'rules', 'tasks', 'changelog',
    ]),
    label,
  );
  if (tpl.schemaVersion !== 1) {
    fail(`Invalid ${label}.schemaVersion (expected 1)`);
  }
  const id = assertRuleCenterSafeId(tpl.id, `${label}.id`);
  if (typeof tpl.version !== 'string' || !SEMVER_RE.test(tpl.version)) {
    fail(`Invalid ${label}.version (expected valid SemVer, got ${tpl.version})`);
  }
  assertRuleCenterCleanLine(tpl.title, `${label}.title`, 120);
  if (tpl.description !== undefined) assertRuleCenterCleanLine(tpl.description, `${label}.description`, 500, true);
  if (tpl.pluginId !== undefined && (typeof tpl.pluginId !== 'string' || !PLUGIN_ID_RE.test(tpl.pluginId))) {
    fail(`Invalid ${label}.pluginId: ${tpl.pluginId}`);
  }
  if (tpl.providerPluginId !== undefined && (typeof tpl.providerPluginId !== 'string' || !PLUGIN_ID_RE.test(tpl.providerPluginId))) {
    fail(`Invalid ${label}.providerPluginId: ${tpl.providerPluginId}`);
  }
  if (tpl.paramsSchema !== undefined) assertRuleCenterJsonRecord(tpl.paramsSchema, `${label}.paramsSchema`);
  if (tpl.defaultParams !== undefined) assertRuleCenterJsonRecord(tpl.defaultParams, `${label}.defaultParams`);
  if (tpl.changelog !== undefined) assertRuleCenterCleanLine(tpl.changelog, `${label}.changelog`, 4000, true);

  if (!Array.isArray(tpl.rules) || tpl.rules.length === 0 || tpl.rules.length > RULE_CENTER_MAX_SOP_RULES) {
    fail(`Invalid ${label}.rules (must be non-empty array with 1..${RULE_CENTER_MAX_SOP_RULES} items)`);
  }
  const seenRuleIds = new Set();
  for (let r = 0; r < tpl.rules.length; r += 1) {
    const rule = tpl.rules[r];
    const rLabel = `${label}.rules[${r}]`;
    if (!isPlainObject(rule)) fail(`Invalid ${rLabel}`);
    assertRuleCenterAllowedKeys(
      rule,
      new Set([
        'id', 'title', 'description', 'priority', 'isGuardrail', 'exitSopOnSuccess',
        'schedule', 'conditionProgramV3', 'actions', 'throttle', 'autoPreauthorizeWrite',
      ]),
      rLabel,
    );
    const rid = assertRuleCenterSafeId(rule.id, `${rLabel}.id`);
    if (seenRuleIds.has(rid)) fail(`Duplicate rule id in ${label}: ${rid}`);
    seenRuleIds.add(rid);
    assertRuleCenterCleanLine(rule.title, `${rLabel}.title`, 120);
    if (rule.description !== undefined) assertRuleCenterCleanLine(rule.description, `${rLabel}.description`, 500, true);
    if (rule.priority !== undefined && (!Number.isInteger(rule.priority) || rule.priority < 0 || rule.priority > 10000)) {
      fail(`Invalid ${rLabel}.priority (expected integer 0..10000)`);
    }
    if (rule.isGuardrail !== undefined && typeof rule.isGuardrail !== 'boolean') fail(`Invalid ${rLabel}.isGuardrail`);
    if (rule.exitSopOnSuccess !== undefined && typeof rule.exitSopOnSuccess !== 'boolean') fail(`Invalid ${rLabel}.exitSopOnSuccess`);
    if (rule.schedule !== undefined) assertRuleCenterCleanLine(rule.schedule, `${rLabel}.schedule`, 120);
    if (rule.conditionProgramV3 !== undefined) {
      validateRuleConditionProgramV3(rule.conditionProgramV3, `${rLabel}.conditionProgramV3`);
    }
    if (!Array.isArray(rule.actions) || rule.actions.length === 0 || rule.actions.length > 16) {
      fail(`Invalid ${rLabel}.actions (must be non-empty array with 1..16 items)`);
    }
    for (let a = 0; a < rule.actions.length; a += 1) {
      if (!isPlainObject(rule.actions[a])) fail(`Invalid ${rLabel}.actions[${a}]`);
    }
    if (rule.throttle !== undefined) assertRuleCenterJsonRecord(rule.throttle, `${rLabel}.throttle`);
    if (rule.autoPreauthorizeWrite !== undefined && typeof rule.autoPreauthorizeWrite !== 'boolean') {
      fail(`Invalid ${rLabel}.autoPreauthorizeWrite`);
    }
  }

  if (tpl.tasks !== undefined) {
    if (!Array.isArray(tpl.tasks) || tpl.tasks.length > RULE_CENTER_MAX_SOP_TASKS) {
      fail(`Invalid ${label}.tasks (must be array with at most ${RULE_CENTER_MAX_SOP_TASKS} items)`);
    }
    const seenTaskIds = new Set();
    for (let tk = 0; tk < tpl.tasks.length; tk += 1) {
      const task = tpl.tasks[tk];
      const tkLabel = `${label}.tasks[${tk}]`;
      if (!isPlainObject(task)) fail(`Invalid ${tkLabel}`);
      assertRuleCenterAllowedKeys(
        task,
        new Set(['id', 'title', 'role', 'promptTemplate', 'schedule', 'enabled']),
        tkLabel,
      );
      const tid = assertRuleCenterSafeId(task.id, `${tkLabel}.id`);
      if (seenTaskIds.has(tid)) fail(`Duplicate task id in ${label}: ${tid}`);
      seenTaskIds.add(tid);
      assertRuleCenterCleanLine(task.title, `${tkLabel}.title`, 120);
      if (!SOP_TASK_ROLES.has(task.role)) {
        fail(`Invalid ${tkLabel}.role (expected 'producer' or 'observer', got ${task.role})`);
      }
      assertRuleCenterCleanLine(task.promptTemplate, `${tkLabel}.promptTemplate`, 4000, true);
      if (task.schedule !== undefined) assertRuleCenterCleanLine(task.schedule, `${tkLabel}.schedule`, 120);
      if (task.enabled !== undefined && typeof task.enabled !== 'boolean') fail(`Invalid ${tkLabel}.enabled`);
    }
  }

  return id;
}

function validateRuleCenterMetadata(meta, actionMap, prefix = 'automation.ruleCenter.staticMetadata') {
  if (!isPlainObject(meta)) fail(`Invalid ${prefix}`);
  assertRuleCenterAllowedKeys(
    meta,
    new Set(['schemaVersion', 'revision', 'objectTypes', 'factSources', 'actions', 'presets', 'events', 'sopTemplates']),
    prefix,
  );
  if (meta.schemaVersion !== 3) fail(`${prefix}.schemaVersion must be 3`);
  assertRuleCenterCleanLine(meta.revision, `${prefix}.revision`, 64);

  // 1. objectTypes
  if (!Array.isArray(meta.objectTypes) || meta.objectTypes.length > RULE_CENTER_MAX_OBJECT_TYPES) {
    fail(`Invalid ${prefix}.objectTypes (must be array with at most ${RULE_CENTER_MAX_OBJECT_TYPES} items)`);
  }
  const seenObjectTypes = new Set();
  const parentMap = new Map();
  for (let i = 0; i < meta.objectTypes.length; i += 1) {
    const ot = meta.objectTypes[i];
    const otLabel = `${prefix}.objectTypes[${i}]`;
    if (!isPlainObject(ot)) fail(`Invalid ${otLabel}`);
    assertRuleCenterAllowedKeys(
      ot,
      new Set(['id', 'label', 'description', 'parentType', 'linkKeys', 'selectorAction', 'filterSchema', 'detailPageId']),
      otLabel,
    );
    const id = assertRuleCenterSafeId(ot.id, `${otLabel}.id`);
    if (seenObjectTypes.has(id)) fail(`Duplicate ruleCenter objectType id: ${id}`);
    seenObjectTypes.add(id);
    assertRuleCenterCleanLine(ot.label, `${otLabel}.label`, 80);
    if (ot.description !== undefined) assertRuleCenterCleanLine(ot.description, `${otLabel}.description`, 300);
    if (ot.parentType !== undefined) {
      const parentId = assertRuleCenterSafeId(ot.parentType, `${otLabel}.parentType`);
      parentMap.set(id, parentId);
    }
    if (ot.linkKeys !== undefined) {
      assertRuleCenterIdArray(ot.linkKeys, `${otLabel}.linkKeys`, RULE_CENTER_MAX_LINK_KEYS);
    }
    assertRuleCenterDeclaredAction(ot.selectorAction, `${otLabel}.selectorAction`, actionMap, { requireReadOnly: true });
    if (ot.filterSchema !== undefined) assertRuleCenterJsonRecord(ot.filterSchema, `${otLabel}.filterSchema`);
    if (ot.detailPageId !== undefined) assertRuleCenterSafeId(ot.detailPageId, `${otLabel}.detailPageId`);
  }
  for (const [childId, parentId] of parentMap.entries()) {
    if (!seenObjectTypes.has(parentId)) {
      fail(`ruleCenter objectType ${childId} references unknown parentType: ${parentId}`);
    }
    const visited = new Set([childId]);
    let cur = parentId;
    while (cur !== undefined) {
      if (visited.has(cur)) fail(`ruleCenter objectType ${childId} has cyclic parentType chain`);
      visited.add(cur);
      cur = parentMap.get(cur);
    }
  }

  // 2. factSources
  if (!Array.isArray(meta.factSources) || meta.factSources.length > RULE_CENTER_MAX_FACT_SOURCES) {
    fail(`Invalid ${prefix}.factSources (must be array with at most ${RULE_CENTER_MAX_FACT_SOURCES} items)`);
  }
  const seenFactSources = new Set();
  for (let i = 0; i < meta.factSources.length; i += 1) {
    const fsItem = meta.factSources[i];
    const fsLabel = `${prefix}.factSources[${i}]`;
    if (!isPlainObject(fsItem)) fail(`Invalid ${fsLabel}`);
    assertRuleCenterAllowedKeys(
      fsItem,
      new Set(['id', 'label', 'description', 'bindMode', 'acceptsObjectTypes', 'acceptsLinkKeys', 'fetchAction', 'maxBatchSize', 'cacheTtlMs', 'cacheScope', 'cacheTags', 'windows', 'paramsSchema', 'metrics']),
      fsLabel,
    );
    const id = assertRuleCenterSafeId(fsItem.id, `${fsLabel}.id`);
    if (seenFactSources.has(id)) fail(`Duplicate ruleCenter factSource id: ${id}`);
    seenFactSources.add(id);
    assertRuleCenterCleanLine(fsItem.label, `${fsLabel}.label`, 80);
    if (fsItem.description !== undefined) assertRuleCenterCleanLine(fsItem.description, `${fsLabel}.description`, 300);
    if (!RULE_CENTER_BIND_MODES.has(fsItem.bindMode)) fail(`Invalid ${fsLabel}.bindMode: ${fsItem.bindMode}`);
    if (fsItem.acceptsObjectTypes !== undefined) {
      assertRuleCenterIdArray(fsItem.acceptsObjectTypes, `${fsLabel}.acceptsObjectTypes`, RULE_CENTER_MAX_OBJECT_TYPES);
    }
    if (fsItem.acceptsLinkKeys !== undefined) {
      assertRuleCenterIdArray(fsItem.acceptsLinkKeys, `${fsLabel}.acceptsLinkKeys`, RULE_CENTER_MAX_LINK_KEYS);
    }
    assertRuleCenterDeclaredAction(fsItem.fetchAction, `${fsLabel}.fetchAction`, actionMap, { requireReadOnly: true });
    if (fsItem.maxBatchSize !== undefined && (!Number.isInteger(fsItem.maxBatchSize) || fsItem.maxBatchSize < 1 || fsItem.maxBatchSize > 500)) {
      fail(`Invalid ${fsLabel}.maxBatchSize (expected integer 1..500)`);
    }
    if (
      fsItem.cacheTtlMs !== undefined
      && (!Number.isInteger(fsItem.cacheTtlMs) || (fsItem.cacheTtlMs !== 0 && (fsItem.cacheTtlMs < 10000 || fsItem.cacheTtlMs > 604800000)))
    ) {
      fail(`Invalid ${fsLabel}.cacheTtlMs (expected 0 or integer 10000..604800000)`);
    }
    if (fsItem.cacheScope !== undefined && fsItem.cacheScope !== 'session' && fsItem.cacheScope !== 'connection') {
      fail(`Invalid ${fsLabel}.cacheScope (expected 'session' or 'connection')`);
    }
    if (fsItem.cacheTags !== undefined) {
      if (!Array.isArray(fsItem.cacheTags) || fsItem.cacheTags.length > 8) fail(`Invalid ${fsLabel}.cacheTags`);
      const seen = new Set();
      for (const t of fsItem.cacheTags) {
        if (typeof t !== 'string' || !/^[a-z0-9][a-z0-9._:-]{0,47}$/.test(t) || seen.has(t)) fail(`Invalid ${fsLabel}.cacheTags`);
        seen.add(t);
      }
    }
    if (!Array.isArray(fsItem.windows) || fsItem.windows.length === 0 || fsItem.windows.length > RULE_CENTER_MAX_WINDOWS_PER_SOURCE) {
      fail(`Invalid ${fsLabel}.windows (must contain 1..${RULE_CENTER_MAX_WINDOWS_PER_SOURCE} items)`);
    }
    const seenWindows = new Set();
    for (let w = 0; w < fsItem.windows.length; w += 1) {
      const win = fsItem.windows[w];
      const wLabel = `${fsLabel}.windows[${w}]`;
      if (!isPlainObject(win)) fail(`Invalid ${wLabel}`);
      assertRuleCenterAllowedKeys(win, new Set(['id', 'label', 'supportsCustomDays', 'supportsDateRange']), wLabel);
      const wid = assertRuleCenterSafeId(win.id, `${wLabel}.id`);
      if (seenWindows.has(wid)) fail(`Duplicate window id in ${fsLabel}: ${wid}`);
      seenWindows.add(wid);
      assertRuleCenterCleanLine(win.label, `${wLabel}.label`, 80);
      if (win.supportsCustomDays !== undefined && typeof win.supportsCustomDays !== 'boolean') fail(`Invalid ${wLabel}.supportsCustomDays`);
      if (win.supportsDateRange !== undefined && typeof win.supportsDateRange !== 'boolean') fail(`Invalid ${wLabel}.supportsDateRange`);
    }
    if (fsItem.paramsSchema !== undefined) assertRuleCenterJsonRecord(fsItem.paramsSchema, `${fsLabel}.paramsSchema`);
    if (!Array.isArray(fsItem.metrics) || fsItem.metrics.length === 0 || fsItem.metrics.length > RULE_CENTER_MAX_METRICS_PER_SOURCE) {
      fail(`Invalid ${fsLabel}.metrics (must contain 1..${RULE_CENTER_MAX_METRICS_PER_SOURCE} items)`);
    }
    const seenMetrics = new Set();
    for (let m = 0; m < fsItem.metrics.length; m += 1) {
      const metric = fsItem.metrics[m];
      const mLabel = `${fsLabel}.metrics[${m}]`;
      if (!isPlainObject(metric)) fail(`Invalid ${mLabel}`);
      assertRuleCenterAllowedKeys(
        metric,
        new Set(['id', 'label', 'description', 'valueType', 'unit', 'precision', 'operators', 'bounds', 'supportsDelta', 'defaultOp', 'defaultValue']),
        mLabel,
      );
      const mid = assertRuleCenterSafeId(metric.id, `${mLabel}.id`);
      if (seenMetrics.has(mid)) fail(`Duplicate metric id in ${fsLabel}: ${mid}`);
      seenMetrics.add(mid);
      assertRuleCenterCleanLine(metric.label, `${mLabel}.label`, 80);
      if (metric.description !== undefined) assertRuleCenterCleanLine(metric.description, `${mLabel}.description`, 240);
      if (!RULE_CENTER_VALUE_TYPES.has(metric.valueType)) fail(`Invalid ${mLabel}.valueType: ${metric.valueType}`);
      if (metric.unit !== undefined) assertRuleCenterCleanLine(metric.unit, `${mLabel}.unit`, 24);
      if (metric.precision !== undefined && (!Number.isInteger(metric.precision) || metric.precision < 0 || metric.precision > 8)) {
        fail(`Invalid ${mLabel}.precision`);
      }
      if (metric.operators !== undefined) {
        if (!Array.isArray(metric.operators) || metric.operators.length === 0 || metric.operators.length > RULE_CENTER_COMPARE_OPS.size) {
          fail(`Invalid ${mLabel}.operators`);
        }
        const seenOps = new Set();
        for (const op of metric.operators) {
          if (!RULE_CENTER_COMPARE_OPS.has(op) || seenOps.has(op)) fail(`Invalid ${mLabel}.operators entry: ${op}`);
          seenOps.add(op);
        }
      }
      if (metric.bounds !== undefined) {
        validateRuleCenterMetricBounds(metric.bounds, metric.valueType, `${mLabel}.bounds`);
      }
      if (metric.supportsDelta !== undefined && typeof metric.supportsDelta !== 'boolean') {
        fail(`Invalid ${mLabel}.supportsDelta`);
      }
      if (metric.defaultOp !== undefined) {
        if (!RULE_CENTER_COMPARE_OPS.has(metric.defaultOp)) fail(`Invalid ${mLabel}.defaultOp: ${metric.defaultOp}`);
        if (Array.isArray(metric.operators) && !metric.operators.includes(metric.defaultOp)) {
          fail(`${mLabel}.defaultOp (${metric.defaultOp}) not in operators`);
        }
      }
      if (metric.defaultValue !== undefined) {
        const dv = metric.defaultValue;
        if (typeof dv !== 'number' && typeof dv !== 'boolean' && typeof dv !== 'string') fail(`Invalid ${mLabel}.defaultValue`);
        if (typeof dv === 'number' && !Number.isFinite(dv)) fail(`Invalid ${mLabel}.defaultValue`);
        if (metric.valueType === 'number' && typeof dv !== 'number') fail(`Invalid ${mLabel}.defaultValue`);
        if (metric.valueType === 'boolean' && typeof dv !== 'boolean') fail(`Invalid ${mLabel}.defaultValue`);
        if (metric.valueType === 'string' && typeof dv !== 'string') fail(`Invalid ${mLabel}.defaultValue`);
        if (Array.isArray(metric.bounds?.enumValues) && !metric.bounds.enumValues.some((v) => Object.is(v, dv))) {
          fail(`${mLabel}.defaultValue not in bounds.enumValues`);
        }
      }
    }
  }

  // 3. actions
  if (!Array.isArray(meta.actions) || meta.actions.length > RULE_CENTER_MAX_ACTIONS) {
    fail(`Invalid ${prefix}.actions (must be array with at most ${RULE_CENTER_MAX_ACTIONS} items)`);
  }
  const seenActions = new Set();
  for (let i = 0; i < meta.actions.length; i += 1) {
    const act = meta.actions[i];
    const aLabel = `${prefix}.actions[${i}]`;
    if (!isPlainObject(act)) fail(`Invalid ${aLabel}`);
    assertRuleCenterAllowedKeys(
      act,
      new Set(['id', 'label', 'description', 'bindMode', 'acceptsObjectTypes', 'acceptsLinkKeys', 'granularity', 'maxBatchSize', 'invalidatesTags', 'action', 'sideEffect', 'paramsSchema', 'conflictsWith']),
      aLabel,
    );
    const id = assertRuleCenterSafeId(act.id, `${aLabel}.id`);
    if (seenActions.has(id)) fail(`Duplicate ruleCenter action id: ${id}`);
    seenActions.add(id);
    assertRuleCenterCleanLine(act.label, `${aLabel}.label`, 80);
    if (act.description !== undefined) assertRuleCenterCleanLine(act.description, `${aLabel}.description`, 300);
    if (!RULE_CENTER_BIND_MODES.has(act.bindMode)) fail(`Invalid ${aLabel}.bindMode: ${act.bindMode}`);
    if (act.acceptsObjectTypes !== undefined) {
      assertRuleCenterIdArray(act.acceptsObjectTypes, `${aLabel}.acceptsObjectTypes`, RULE_CENTER_MAX_OBJECT_TYPES);
    }
    if (act.acceptsLinkKeys !== undefined) {
      assertRuleCenterIdArray(act.acceptsLinkKeys, `${aLabel}.acceptsLinkKeys`, RULE_CENTER_MAX_LINK_KEYS);
    }
    if (!RULE_CENTER_GRANULARITIES.has(act.granularity)) fail(`Invalid ${aLabel}.granularity: ${act.granularity}`);
    if (act.maxBatchSize !== undefined && (!Number.isInteger(act.maxBatchSize) || act.maxBatchSize < 1 || act.maxBatchSize > 500)) {
      fail(`Invalid ${aLabel}.maxBatchSize (expected integer 1..500)`);
    }
    if (act.invalidatesTags !== undefined) {
      if (act.sideEffect !== 'write') fail(`${aLabel}.invalidatesTags is only allowed on write actions`);
      if (!Array.isArray(act.invalidatesTags) || act.invalidatesTags.length > 8) fail(`Invalid ${aLabel}.invalidatesTags`);
      const seen = new Set();
      for (const t of act.invalidatesTags) {
        if (typeof t !== 'string' || (t !== '*' && !/^[a-z0-9][a-z0-9._:-]{0,47}$/.test(t)) || seen.has(t)) {
          fail(`Invalid ${aLabel}.invalidatesTags`);
        }
        seen.add(t);
      }
    }
    if (act.sideEffect !== 'read' && act.sideEffect !== 'write') fail(`Invalid ${aLabel}.sideEffect: ${act.sideEffect}`);
    assertRuleCenterDeclaredAction(act.action, `${aLabel}.action`, actionMap, { expectedSideEffect: act.sideEffect });
    if (act.paramsSchema !== undefined) assertRuleCenterJsonRecord(act.paramsSchema, `${aLabel}.paramsSchema`);
    if (act.conflictsWith !== undefined) {
      const conflicts = assertRuleCenterIdArray(act.conflictsWith, `${aLabel}.conflictsWith`, RULE_CENTER_MAX_CONFLICTS, true);
      if (conflicts.includes(id)) fail(`${aLabel}.conflictsWith cannot reference self (${id})`);
    }
  }

  // 4. presets (optional)
  if (meta.presets !== undefined) {
    if (!Array.isArray(meta.presets) || meta.presets.length > RULE_CENTER_MAX_PRESETS) {
      fail(`Invalid ${prefix}.presets (must be array with at most ${RULE_CENTER_MAX_PRESETS} items)`);
    }
    const seenPresets = new Set();
    for (let i = 0; i < meta.presets.length; i += 1) {
      const preset = meta.presets[i];
      const pLabel = `${prefix}.presets[${i}]`;
      if (!isPlainObject(preset)) fail(`Invalid ${pLabel}`);
      assertRuleCenterAllowedKeys(
        preset,
        new Set(['id', 'label', 'description', 'defaultObjectType', 'pinnedFactSources', 'pinnedActions', 'draftSeed']),
        pLabel,
      );
      const id = assertRuleCenterSafeId(preset.id, `${pLabel}.id`);
      if (seenPresets.has(id)) fail(`Duplicate ruleCenter preset id: ${id}`);
      seenPresets.add(id);
      assertRuleCenterCleanLine(preset.label, `${pLabel}.label`, 80);
      if (preset.description !== undefined) assertRuleCenterCleanLine(preset.description, `${pLabel}.description`, 300);
      if (preset.defaultObjectType !== undefined) assertRuleCenterSafeId(preset.defaultObjectType, `${pLabel}.defaultObjectType`);
      if (preset.pinnedFactSources !== undefined) {
        assertRuleCenterIdArray(preset.pinnedFactSources, `${pLabel}.pinnedFactSources`, RULE_CENTER_MAX_FACT_SOURCES, true);
      }
      if (preset.pinnedActions !== undefined) {
        assertRuleCenterIdArray(preset.pinnedActions, `${pLabel}.pinnedActions`, RULE_CENTER_MAX_ACTIONS, true);
      }
      if (preset.draftSeed !== undefined) assertRuleCenterJsonRecord(preset.draftSeed, `${pLabel}.draftSeed`);
    }
  }

  // 5. events (optional, Spec v3.1)
  if (meta.events !== undefined) {
    if (!Array.isArray(meta.events) || meta.events.length > MAX_RULE_CENTER_EVENTS) {
      fail(`Invalid ${prefix}.events (must be array with at most ${MAX_RULE_CENTER_EVENTS} items)`);
    }
    const seenTopics = new Set();
    for (let i = 0; i < meta.events.length; i += 1) {
      const ev = meta.events[i];
      const eLabel = `${prefix}.events[${i}]`;
      if (!isPlainObject(ev)) fail(`Invalid ${eLabel}`);
      assertRuleCenterAllowedKeys(
        ev,
        new Set(['topic', 'label', 'description', 'objectType', 'linkKeys', 'fields']),
        eLabel,
      );
      if (typeof ev.topic !== 'string' || !TOPIC_RE.test(ev.topic)) {
        fail(`Invalid ${eLabel}.topic: ${ev?.topic}`);
      }
      if (seenTopics.has(ev.topic)) fail(`Duplicate ${eLabel}.topic: ${ev.topic}`);
      seenTopics.add(ev.topic);
      assertRuleCenterCleanLine(ev.label, `${eLabel}.label`, 80);
      if (ev.description !== undefined) assertRuleCenterCleanLine(ev.description, `${eLabel}.description`, 300);
      if (ev.objectType !== undefined) assertRuleCenterSafeId(ev.objectType, `${eLabel}.objectType`);
      if (ev.linkKeys !== undefined) {
        assertRuleCenterIdArray(ev.linkKeys, `${eLabel}.linkKeys`, RULE_CENTER_MAX_LINK_KEYS);
      }
      if (ev.fields !== undefined) {
        if (!Array.isArray(ev.fields) || ev.fields.length > MAX_RULE_CENTER_EVENT_FIELDS) {
          fail(`Invalid ${eLabel}.fields (must be array with at most ${MAX_RULE_CENTER_EVENT_FIELDS} items)`);
        }
        const seenFields = new Set();
        for (let f = 0; f < ev.fields.length; f += 1) {
          const fld = ev.fields[f];
          const fLabel = `${eLabel}.fields[${f}]`;
          if (!isPlainObject(fld)) fail(`Invalid ${fLabel}`);
          assertRuleCenterAllowedKeys(
            fld,
            new Set(['id', 'label', 'description', 'valueType', 'unit', 'precision', 'operators', 'bounds', 'supportsDelta', 'defaultOp', 'defaultValue']),
            fLabel,
          );
          const fid = assertRuleCenterSafeId(fld.id, `${fLabel}.id`);
          if (seenFields.has(fid)) fail(`Duplicate field id in ${eLabel}: ${fid}`);
          seenFields.add(fid);
          assertRuleCenterCleanLine(fld.label, `${fLabel}.label`, 80);
          if (fld.description !== undefined) assertRuleCenterCleanLine(fld.description, `${fLabel}.description`, 240);
          if (!RULE_CENTER_VALUE_TYPES.has(fld.valueType)) fail(`Invalid ${fLabel}.valueType: ${fld.valueType}`);
          if (fld.bounds !== undefined) {
            validateRuleCenterMetricBounds(fld.bounds, fld.valueType, `${fLabel}.bounds`);
          }
        }
      }
    }
  }

  // 6. sopTemplates (optional, Spec v3.2)
  if (meta.sopTemplates !== undefined) {
    if (!Array.isArray(meta.sopTemplates) || meta.sopTemplates.length > RULE_CENTER_MAX_SOP_TEMPLATES) {
      fail(`Invalid ${prefix}.sopTemplates (must be array with at most ${RULE_CENTER_MAX_SOP_TEMPLATES} items)`);
    }
    const seenSopTemplates = new Set();
    for (let i = 0; i < meta.sopTemplates.length; i += 1) {
      const id = validateSopTemplateSpec(meta.sopTemplates[i], `${prefix}.sopTemplates[${i}]`);
      if (seenSopTemplates.has(id)) fail(`Duplicate ruleCenter sopTemplate id: ${id}`);
      seenSopTemplates.add(id);
    }
  }
}

function validateRuleCenterDeclaration(raw, actionMap) {
  if (!isPlainObject(raw)) fail('Invalid automation.ruleCenter declaration');
  const allowedKeys = new Set(['specVersion', 'staticMetadata', 'metadataAction', 'metadataTtlSec', 'coordination', 'sopProvider']);
  for (const key of Object.keys(raw)) {
    if (key === 'events') {
      fail('automation.ruleCenter has unknown field "events" (move "events" inside "automation.ruleCenter.staticMetadata.events")');
    }
    if (RULE_CENTER_FORBIDDEN_KEYS.has(key) || !allowedKeys.has(key)) {
      fail(`automation.ruleCenter has unknown field "${key}"`);
    }
  }
  if (raw.specVersion !== 3) {
    fail('automation.ruleCenter.specVersion must be 3');
  }
  if (raw.staticMetadata === undefined && raw.metadataAction === undefined) {
    fail('automation.ruleCenter requires at least one of staticMetadata or metadataAction');
  }
  if (raw.staticMetadata !== undefined) {
    validateRuleCenterMetadata(raw.staticMetadata, actionMap, 'automation.ruleCenter.staticMetadata');
  }
  if (raw.metadataAction !== undefined) {
    assertRuleCenterDeclaredAction(raw.metadataAction, 'automation.ruleCenter.metadataAction', actionMap, { requireReadOnly: true });
  }
  if (raw.metadataTtlSec !== undefined) {
    if (!Number.isInteger(raw.metadataTtlSec) || raw.metadataTtlSec < RULE_CENTER_TTL_MIN_SEC || raw.metadataTtlSec > RULE_CENTER_TTL_MAX_SEC) {
      fail(`Invalid automation.ruleCenter.metadataTtlSec (must be integer ${RULE_CENTER_TTL_MIN_SEC}..${RULE_CENTER_TTL_MAX_SEC})`);
    }
  }
  if (raw.coordination !== undefined) {
    if (!isPlainObject(raw.coordination)) fail('Invalid automation.ruleCenter.coordination');
    assertRuleCenterAllowedKeys(
      raw.coordination,
      new Set(['verifyRunAction', 'reportRunAction', 'syncRuleAction', 'transferOwnerAction']),
      'automation.ruleCenter.coordination',
    );
    if (raw.coordination.verifyRunAction !== undefined) {
      assertRuleCenterDeclaredAction(
        raw.coordination.verifyRunAction,
        'automation.ruleCenter.coordination.verifyRunAction',
        actionMap,
        { requireReadOnly: true },
      );
    }
    for (const hookKey of ['reportRunAction', 'syncRuleAction', 'transferOwnerAction']) {
      if (raw.coordination[hookKey] !== undefined) {
        assertRuleCenterDeclaredAction(
          raw.coordination[hookKey],
          `automation.ruleCenter.coordination.${hookKey}`,
          actionMap,
          {},
        );
      }
    }
  }
  if (raw.sopProvider !== undefined) {
    if (!isPlainObject(raw.sopProvider)) fail('Invalid automation.ruleCenter.sopProvider');
    assertRuleCenterAllowedKeys(
      raw.sopProvider,
      new Set(['listAction', 'getAction', 'publishAction', 'checkUpdatesAction']),
      'automation.ruleCenter.sopProvider',
    );
    assertRuleCenterDeclaredAction(
      raw.sopProvider.listAction,
      'automation.ruleCenter.sopProvider.listAction',
      actionMap,
      { requireReadOnly: true },
    );
    assertRuleCenterDeclaredAction(
      raw.sopProvider.getAction,
      'automation.ruleCenter.sopProvider.getAction',
      actionMap,
      { requireReadOnly: true },
    );
    if (raw.sopProvider.checkUpdatesAction !== undefined) {
      assertRuleCenterDeclaredAction(
        raw.sopProvider.checkUpdatesAction,
        'automation.ruleCenter.sopProvider.checkUpdatesAction',
        actionMap,
        { requireReadOnly: true },
      );
    }
    if (raw.sopProvider.publishAction !== undefined) {
      assertRuleCenterDeclaredAction(
        raw.sopProvider.publishAction,
        'automation.ruleCenter.sopProvider.publishAction',
        actionMap,
        {},
      );
    }
  }
}

function collectPluginFiles(root) {
  if (!existsSync(root) || !lstatSync(root).isDirectory()) {
    fail(`Directory not found: ${root}`);
  }
  const files = new Map();
  const seenLower = new Map();
  let totalBytes = 0;

  const registerPath = (rel, isDir) => {
    const parts = rel.split('/');
    for (let i = 1; i <= parts.length; i += 1) {
      const sub = parts.slice(0, i).join('/');
      const subDir = i < parts.length ? true : isDir;
      const lower = sub.toLowerCase();
      const prev = seenLower.get(lower);
      if (prev && (prev.name !== sub || prev.isDir !== subDir)) {
        fail(`Case-insensitive path collision: ${sub}`);
      }
      seenLower.set(lower, { name: sub, isDir: subDir });
    }
  };

  const walk = (dir) => {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const abs = path.join(dir, entry.name);
      const stat = lstatSync(abs);
      if (stat.isSymbolicLink()) fail(`Symlink not allowed: ${abs}`);
      if (entry.name.startsWith('.') || FORBIDDEN_SEGMENTS.has(entry.name.toLowerCase())) {
        fail(`Forbidden path segment: ${entry.name}`);
      }
      if (DEVICE_RE.test(entry.name)) fail(`Windows reserved name not allowed: ${entry.name}`);
      const rel = path.relative(root, abs).replace(/\\/g, '/');
      if (stat.isDirectory()) {
        registerPath(rel, true);
        walk(abs);
        continue;
      }
      if (!stat.isFile()) continue;
      registerPath(rel, false);
      const ext = path.extname(entry.name).toLowerCase();
      const isLicense = rel === 'LICENSE';
      if (!isLicense && !ALLOWED_TEXT_EXT.has(ext) && !ALLOWED_BIN_EXT.has(ext)) {
        fail(`Disallowed file extension: ${rel}`);
      }
      const buf = readFileSync(abs);
      totalBytes += buf.length;
      if (buf.length > MAX_FILE_BYTES) fail(`File exceeds 64 MiB limit: ${rel}`);
      if (files.size + 1 > MAX_FILES || totalBytes > MAX_TOTAL_BYTES) {
        fail('Unpacked plugin exceeds size/file count limit');
      }
      if (isLicense || ALLOWED_TEXT_EXT.has(ext)) {
        const text = buf.toString('utf8');
        if (text.includes('\r')) fail(`CRLF line endings not allowed (use LF): ${rel}`);
        if (SECRET_RE.test(text)) fail(`Potential hardcoded secret detected in ${rel}`);
      }
      files.set(rel, { size: buf.length, sha256: createHash('sha256').update(buf).digest('hex'), buf });
    }
  };
  walk(root);
  return { files, totalBytes };
}

function validateAndCollect(pluginDir) {
  const root = path.resolve(pluginDir);
  const { files, totalBytes } = collectPluginFiles(root);

  if (!files.has('package.json')) fail('Missing package.json');
  if (!files.has('plugin.json')) fail('Missing plugin.json');
  if (!files.has('README.md') || files.get('README.md').size === 0) fail('Missing non-empty README.md');
  if (!files.has('LICENSE') || files.get('LICENSE').size === 0) fail('Missing non-empty LICENSE');

  const pkg = JSON.parse(files.get('package.json').buf.toString('utf8'));
  const meta = JSON.parse(files.get('plugin.json').buf.toString('utf8'));

  if (!isPlainObject(pkg)) fail('Invalid package.json');
  if (!isPlainObject(meta)) fail('Invalid plugin.json');

  for (const forbidden of FORBIDDEN_PKG_KEYS) {
    if (pkg[forbidden] !== undefined) fail(`package.json must not declare '${forbidden}' (plugins must be zero-install self-contained)`);
  }
  for (const key of Object.keys(pkg)) {
    if (!ALLOWED_PKG_KEYS.has(key)) fail(`Unsupported package.json field: ${key}`);
  }
  if (typeof pkg.name !== 'string' || !PACKAGE_NAME_RE.test(pkg.name)) fail('Invalid package.json name');
  if (typeof pkg.version !== 'string' || !SEMVER_RE.test(pkg.version)) fail('Invalid package.json precise SemVer version');
  for (const f of ['description', 'author', 'license']) {
    if (typeof pkg[f] !== 'string' || !pkg[f].trim()) fail(`Missing package.json.${f}`);
  }

  for (const key of Object.keys(meta)) {
    if (!ALLOWED_META_KEYS.has(key)) fail(`Invalid plugin.json field: ${key}`);
  }
  if (meta.$schema !== undefined && (typeof meta.$schema !== 'string' || !meta.$schema.trim() || meta.$schema.length > 512)) {
    fail('Invalid plugin.json $schema');
  }
  if (typeof meta.id !== 'string' || !PLUGIN_ID_RE.test(meta.id)) fail('Invalid plugin.json id');
  if (typeof meta.name !== 'string' || !meta.name.trim() || CTRL_RE.test(meta.name)) fail('Invalid plugin.json name');
  if (meta.summary !== undefined) {
    if (typeof meta.summary !== 'string' || !meta.summary.trim() || meta.summary.length > MAX_PLUGIN_SUMMARY_LEN || CTRL_RE.test(meta.summary)) {
      fail(`Invalid plugin.json summary (must be non-empty string <= ${MAX_PLUGIN_SUMMARY_LEN} chars)`);
    }
  }
  if (meta.domains !== undefined) {
    if (!Array.isArray(meta.domains) || meta.domains.length > MAX_PLUGIN_DOMAINS) {
      fail(`Invalid plugin.json domains (must be array with at most ${MAX_PLUGIN_DOMAINS} items)`);
    }
    const seenDomains = new Set();
    for (const d of meta.domains) {
      if (typeof d !== 'string' || !d.trim() || d.trim().length > MAX_DOMAIN_LEN || CTRL_OR_BIDI_RE.test(d)) {
        fail(`Invalid plugin.json domain entry (must be non-empty string <= ${MAX_DOMAIN_LEN} chars)`);
      }
      const key = d.trim().toLowerCase();
      if (seenDomains.has(key)) fail(`Duplicate plugin.json domain entry: ${d}`);
      seenDomains.add(key);
    }
  }
  if (!VALID_CATEGORIES.has(meta.category)) fail(`Invalid plugin.json category: ${meta.category}`);
  if (meta.distribution !== 'builtin' && meta.distribution !== 'market') fail('Invalid plugin.json distribution');
  if (typeof meta.required !== 'boolean') fail('Invalid plugin.json required');
  if (meta.required && meta.distribution !== 'builtin') fail('Only builtin plugins may set required: true');
  if (!Array.isArray(meta.capabilities)) fail('Invalid plugin.json capabilities');

  if (!isPlainObject(meta.compatibility)) fail('Invalid plugin.json compatibility');
  for (const key of Object.keys(meta.compatibility)) {
    if (!ALLOWED_COMPAT_KEYS.has(key)) fail(`Unknown compatibility field: ${key}`);
  }
  const contractVersion = meta.compatibility.contractVersion;
  if (contractVersion !== 1 && contractVersion !== 2) fail('compatibility.contractVersion must be 1 or 2');
  if (typeof meta.compatibility.piVersion !== 'string' || !SEMVER_RE.test(meta.compatibility.piVersion)) {
    fail('Invalid compatibility.piVersion');
  }
  if (meta.compatibility.minHostVersion !== undefined
    && (typeof meta.compatibility.minHostVersion !== 'string' || !SEMVER_RE.test(meta.compatibility.minHostVersion))) {
    fail('Invalid compatibility.minHostVersion');
  }
  if (!Array.isArray(meta.compatibility.platforms) || meta.compatibility.platforms.length === 0
    || new Set(meta.compatibility.platforms).size !== meta.compatibility.platforms.length
    || meta.compatibility.platforms.some((p) => !ALLOWED_PLATFORMS.has(p))) {
    fail('Invalid compatibility.platforms');
  }

  // Validate storage
  if (meta.storage !== undefined) {
    if (!isPlainObject(meta.storage)) fail('Invalid storage');
    if (typeof meta.storage.namespace !== 'string' || !NAMESPACE_RE.test(meta.storage.namespace)) {
      fail('Invalid storage.namespace');
    }
    if (!Number.isInteger(meta.storage.schemaVersion) || meta.storage.schemaVersion < 1 || meta.storage.schemaVersion > 1000) {
      fail('Invalid storage.schemaVersion');
    }
    if (meta.storage.engine !== undefined && !VALID_STORAGE_ENGINES.has(meta.storage.engine)) {
      fail('Invalid storage.engine');
    }
  }

  // Validate connectors & collect origins
  const allConnectorOrigins = new Set();
  const originsByConnector = new Map();
  if (meta.connectors !== undefined) {
    if (!Array.isArray(meta.connectors) || meta.connectors.length > 16) fail('Invalid connectors');
    for (const conn of meta.connectors) {
      if (!isPlainObject(conn) || typeof conn.id !== 'string' || !ID_TOKEN_RE.test(conn.id)) {
        fail(`Invalid connector id: ${conn?.id}`);
      }
      if (originsByConnector.has(conn.id)) fail(`Duplicate connector id: ${conn.id}`);
      if (typeof conn.name !== 'string' || !conn.name.trim() || CTRL_RE.test(conn.name)) {
        fail(`Invalid connector name: ${conn.id}`);
      }
      const loginParsed = parseConnectorUrl(conn.loginUrl, `connector ${conn.id}.loginUrl`);
      const connOrigins = new Set([loginParsed.origin]);
      allConnectorOrigins.add(loginParsed.origin);
      if (conn.allowedOrigins !== undefined) {
        if (!Array.isArray(conn.allowedOrigins) || conn.allowedOrigins.length > 32) {
          fail(`Invalid connector ${conn.id}.allowedOrigins`);
        }
        for (const rawOrigin of conn.allowedOrigins) {
          const origin = parseConnectorOrigin(rawOrigin, `connector ${conn.id}.allowedOrigins`);
          connOrigins.add(origin);
          allConnectorOrigins.add(origin);
        }
      }
      if (conn.cookieAccess !== undefined && !VALID_COOKIE_ACCESS.has(conn.cookieAccess)) {
        fail(`Invalid connector ${conn.id}.cookieAccess: ${conn.cookieAccess}`);
      }
      originsByConnector.set(conn.id, connOrigins);
    }
  }

  // Validate service
  const actionMap = new Map();
  const executableWhitelist = new Set();
  if (meta.service !== undefined) {
    if (contractVersion !== 2) fail('service requires compatibility.contractVersion === 2');
    if (!isPlainObject(meta.service)) fail('Invalid service declaration');
    for (const key of Object.keys(meta.service)) {
      if (!ALLOWED_SERVICE_KEYS.has(key)) fail(`Invalid service field: ${key}`);
    }
    if (typeof meta.service.entry !== 'string' || !files.has(meta.service.entry) || !/\.(?:c?js|mjs)$/.test(meta.service.entry)) {
      fail(`Missing or invalid service.entry file: ${meta.service.entry}`);
    }
    executableWhitelist.add(meta.service.entry);
    if (meta.service.lifecycle !== undefined && !VALID_LIFECYCLES.has(meta.service.lifecycle)) {
      fail(`Invalid service.lifecycle: ${meta.service.lifecycle}`);
    }
    if (meta.service.idleTimeoutMs !== undefined
      && (!Number.isInteger(meta.service.idleTimeoutMs) || meta.service.idleTimeoutMs < 5000 || meta.service.idleTimeoutMs > 3600000)) {
      fail('Invalid service.idleTimeoutMs (must be integer 5000..3600000)');
    }
    if (meta.service.remote !== undefined) {
      if (!isPlainObject(meta.service.remote)) fail('Invalid service.remote');
      if (meta.service.remote.events !== undefined) {
        if (!Array.isArray(meta.service.remote.events) || meta.service.remote.events.some((e) => !VALID_REMOTE_EVENTS.has(e))) {
          fail('Invalid service.remote.events');
        }
      }
      if (meta.service.remote.controls !== undefined) {
        if (!Array.isArray(meta.service.remote.controls) || meta.service.remote.controls.some((c) => !VALID_REMOTE_CONTROLS.has(c))) {
          fail('Invalid service.remote.controls');
        }
        if (meta.service.remote.controls.includes('channel_secrets') && allConnectorOrigins.size === 0) {
          fail('service.remote.controls includes channel_secrets which requires connectors with allowedOrigins');
        }
      }
    }
    if (!Array.isArray(meta.service.actions) || meta.service.actions.length === 0) {
      fail('service.actions must be a non-empty array');
    }
    if (meta.service.actions.length > MAX_SERVICE_ACTIONS) {
      fail(`service.actions exceeds maximum limit of ${MAX_SERVICE_ACTIONS} (got ${meta.service.actions.length})`);
    }
    for (const act of meta.service.actions) {
      if (!isPlainObject(act) || typeof act.name !== 'string' || !ID_TOKEN_RE.test(act.name)) {
        fail(`Invalid action name: ${act?.name}`);
      }
      if (actionMap.has(act.name)) fail(`Duplicate action name: ${act.name}`);
      if (typeof act.title !== 'string' || !act.title.trim() || CTRL_RE.test(act.title)) {
        fail(`Invalid action title on ${act.name}`);
      }
      if (act.sideEffect !== 'read' && act.sideEffect !== 'write') fail(`Invalid sideEffect on ${act.name}`);
      if (act.riskLevel !== undefined && !VALID_RISK_LEVELS.has(act.riskLevel)) {
        fail(`Invalid riskLevel on ${act.name} (expected 'low', 'medium', or 'high')`);
      }
      if (act.approvalFields !== undefined) {
        if (act.sideEffect !== 'write') {
          fail(`approvalFields on ${act.name} is only allowed on write actions`);
        }
        if (!Array.isArray(act.approvalFields) || act.approvalFields.length > 8) {
          fail(`Invalid approvalFields on ${act.name} (must be array with at most 8 items)`);
        }
        const SENSITIVE_APPROVAL_KEY_PATTERNS = [
          'token', 'secret', 'password', 'passwd', 'cookie',
          'authorization', 'apikey', 'api_key', 'session', 'credential', 'private',
        ];
        const isSensitiveApprovalKey = (rawKey) => {
          const norm = String(rawKey).trim().toLowerCase().replace(/[\s-]+/g, '_');
          if (!norm) return false;
          const squashed = norm.replace(/_/g, '');
          return SENSITIVE_APPROVAL_KEY_PATTERNS.some((t) => norm.includes(t) || squashed.includes(t.replace(/_/g, '')));
        };
        const allowedApprovalFieldKeys = new Set(['field', 'label', 'valueLabels', 'unit']);
        const seenApprovalFields = new Set();
        for (const af of act.approvalFields) {
          if (!isPlainObject(af)) fail(`Invalid approvalFields entry on ${act.name}`);
          for (const k of Object.keys(af)) {
            if (!allowedApprovalFieldKeys.has(k)) {
              fail(`Unexpected key "${k}" in approvalFields on ${act.name}`);
            }
          }
          if (
            typeof af.field !== 'string'
            || !/^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/.test(af.field)
            || af.field === '__proto__'
            || af.field === 'constructor'
            || af.field === 'prototype'
            || isSensitiveApprovalKey(af.field)
            || seenApprovalFields.has(af.field)
          ) {
            fail(`Invalid approvalFields.field on ${act.name}: ${af.field}`);
          }
          seenApprovalFields.add(af.field);
          if (
            typeof af.label !== 'string'
            || !af.label.trim()
            || af.label.trim().length > 48
            || CTRL_OR_BIDI_RE.test(af.label)
            || isSensitiveApprovalKey(af.label)
          ) {
            fail(`Invalid approvalFields.label on ${act.name}`);
          }
          if (af.valueLabels !== undefined) {
            if (!isPlainObject(af.valueLabels)) fail(`Invalid approvalFields.valueLabels on ${act.name}`);
            const entries = Object.entries(af.valueLabels);
            if (entries.length > 32) fail(`Invalid approvalFields.valueLabels on ${act.name} (max 32 entries)`);
            for (const [vk, vv] of entries) {
              if (!vk || vk.length > 64 || vk === '__proto__' || vk === 'constructor' || vk === 'prototype' || CTRL_RE.test(vk)) {
                fail(`Invalid approvalFields.valueLabels key on ${act.name}`);
              }
              if (typeof vv !== 'string' || !vv.trim() || vv.trim().length > 80 || CTRL_OR_BIDI_RE.test(vv)) {
                fail(`Invalid approvalFields.valueLabels value on ${act.name}`);
              }
            }
          }
          if (af.unit !== undefined) {
            if (typeof af.unit !== 'string' || !af.unit.trim() || af.unit.trim().length > 24 || CTRL_OR_BIDI_RE.test(af.unit)) {
              fail(`Invalid approvalFields.unit on ${act.name}`);
            }
          }
        }
      }
      if (act.supportsDryRunPreview !== undefined && typeof act.supportsDryRunPreview !== 'boolean') {
        fail(`Invalid supportsDryRunPreview on ${act.name} (expected boolean)`);
      }
      if (act.exposure !== undefined && !VALID_EXPOSURES.has(act.exposure)) fail(`Invalid exposure on ${act.name}`);
      if (act.domain !== undefined) {
        if (typeof act.domain !== 'string' || !act.domain.trim() || act.domain.trim().length > MAX_DOMAIN_LEN || CTRL_OR_BIDI_RE.test(act.domain)) {
          fail(`Invalid domain on ${act.name} (must be non-empty string <= ${MAX_DOMAIN_LEN} chars)`);
        }
      }
      if (act.tags !== undefined) {
        if (!Array.isArray(act.tags) || act.tags.length > MAX_ACTION_TAGS) {
          fail(`Invalid tags on ${act.name} (must be array with at most ${MAX_ACTION_TAGS} items)`);
        }
        const seenTags = new Set();
        for (const tag of act.tags) {
          if (typeof tag !== 'string' || !tag.trim() || tag.length > MAX_ACTION_TAG_LEN || CTRL_RE.test(tag)) {
            fail(`Invalid tag on ${act.name} (each tag must be non-empty string <= ${MAX_ACTION_TAG_LEN} chars)`);
          }
          if (seenTags.has(tag)) fail(`Duplicate tag on ${act.name}: ${tag}`);
          seenTags.add(tag);
        }
      }
      if (act.timeoutMs !== undefined && (!Number.isInteger(act.timeoutMs) || act.timeoutMs < 5000 || act.timeoutMs > 300000)) {
        fail(`Invalid timeoutMs on ${act.name} (must be integer 5000..300000)`);
      }
      if (
        act.cacheTtlMs !== undefined
        && (!Number.isInteger(act.cacheTtlMs) || (act.cacheTtlMs !== 0 && (act.cacheTtlMs < 10000 || act.cacheTtlMs > 604800000)))
      ) {
        fail(`Invalid cacheTtlMs on ${act.name} (must be 0 or integer 10000..604800000)`);
      }
      if (act.cacheScope !== undefined && act.cacheScope !== 'session' && act.cacheScope !== 'connection') {
        fail(`Invalid cacheScope on ${act.name} (expected 'session' or 'connection')`);
      }
      if (act.cacheTags !== undefined) {
        if (!Array.isArray(act.cacheTags) || act.cacheTags.length > 8) fail(`Invalid cacheTags on ${act.name}`);
        const seen = new Set();
        for (const t of act.cacheTags) {
          if (typeof t !== 'string' || !/^[a-z0-9][a-z0-9._:-]{0,47}$/.test(t) || seen.has(t)) fail(`Invalid cacheTags on ${act.name}`);
          seen.add(t);
        }
      }
      if (act.invalidatesTags !== undefined) {
        if (act.sideEffect !== 'write') fail(`invalidatesTags on ${act.name} is only allowed on write actions`);
        if (!Array.isArray(act.invalidatesTags) || act.invalidatesTags.length > 8) fail(`Invalid invalidatesTags on ${act.name}`);
        const seen = new Set();
        for (const t of act.invalidatesTags) {
          if (typeof t !== 'string' || (t !== '*' && !/^[a-z0-9][a-z0-9._:-]{0,47}$/.test(t)) || seen.has(t)) {
            fail(`Invalid invalidatesTags on ${act.name}`);
          }
          seen.add(t);
        }
      }
      for (const schemaKey of ['inputSchema', 'outputSchema']) {
        if (act[schemaKey] !== undefined) {
          if (!isPlainObject(act[schemaKey])) fail(`Invalid ${schemaKey} on ${act.name}`);
          if (Buffer.byteLength(JSON.stringify(act[schemaKey]), 'utf8') > MAX_SCHEMA_BYTES) {
            fail(`${schemaKey} on ${act.name} exceeds 16 KiB limit`);
          }
        }
      }
      actionMap.set(act.name, act);
    }
  }

  // Validate UI (pages, slots, widgets)
  if (meta.ui !== undefined) {
    if (contractVersion !== 2) fail('ui requires compatibility.contractVersion === 2');
    if (!isPlainObject(meta.ui)) fail('Invalid ui declaration');
    if (meta.ui.navGroup !== undefined) {
      if (!isPlainObject(meta.ui.navGroup) || typeof meta.ui.navGroup.id !== 'string' || !ID_TOKEN_RE.test(meta.ui.navGroup.id)) {
        fail('Invalid ui.navGroup.id');
      }
      if (typeof meta.ui.navGroup.title !== 'string' || !meta.ui.navGroup.title.trim() || CTRL_RE.test(meta.ui.navGroup.title) || meta.ui.navGroup.title.trim().length > 48) {
        fail('Invalid ui.navGroup.title');
      }
      if (meta.ui.navGroup.icon !== undefined && !VALID_ICONS.has(meta.ui.navGroup.icon)) {
        fail(`Invalid ui.navGroup.icon: ${meta.ui.navGroup.icon}`);
      }
      if (meta.ui.navGroup.iconTone !== undefined && !VALID_ICON_TONES.has(meta.ui.navGroup.iconTone)) {
        fail(`Invalid ui.navGroup.iconTone: ${meta.ui.navGroup.iconTone}`);
      }
      if (meta.ui.navGroup.order !== undefined && (!Number.isFinite(meta.ui.navGroup.order) || meta.ui.navGroup.order < -999 || meta.ui.navGroup.order > 9999)) {
        fail('Invalid ui.navGroup.order');
      }
      if (meta.ui.navGroup.collapsible !== undefined && typeof meta.ui.navGroup.collapsible !== 'boolean') {
        fail('Invalid ui.navGroup.collapsible');
      }
    }
    const pagesById = new Map();
    for (const pg of meta.ui.pages ?? []) {
      if (!isPlainObject(pg) || typeof pg.id !== 'string' || !ID_TOKEN_RE.test(pg.id)) fail(`Invalid page id: ${pg?.id}`);
      if (pagesById.has(pg.id)) fail(`Duplicate page id: ${pg.id}`);
      if (typeof pg.entry !== 'string' || !files.has(pg.entry)) fail(`Missing UI page entry: ${pg.entry}`);
      if (pg.icon && !VALID_ICONS.has(pg.icon)) fail(`Invalid icon on page ${pg.id}: ${pg.icon}`);
      if (pg.iconTone && !VALID_ICON_TONES.has(pg.iconTone)) fail(`Invalid iconTone on page ${pg.id}: ${pg.iconTone}`);
      if (pg.placement !== undefined && pg.placement !== 'main' && pg.placement !== 'dock' && pg.placement !== 'settings') {
        fail(`Invalid placement on page ${pg.id}: ${pg.placement}`);
      }
      pagesById.set(pg.id, pg);
    }

    const slotIds = new Set();
    for (const sl of meta.ui.slots ?? []) {
      if (!isPlainObject(sl) || typeof sl.id !== 'string' || !ID_TOKEN_RE.test(sl.id)) fail(`Invalid slot id: ${sl?.id}`);
      if (slotIds.has(sl.id)) fail(`Duplicate slot id: ${sl.id}`);
      slotIds.add(sl.id);
      if (!VALID_SLOTS.has(sl.slot)) fail(`Invalid slot target on ${sl.id}: ${sl.slot}`);
      if (typeof sl.label !== 'string' || !sl.label.trim() || CTRL_RE.test(sl.label)) fail(`Invalid slot label on ${sl.id}`);
      if (sl.icon && !VALID_ICONS.has(sl.icon)) fail(`Invalid icon on slot ${sl.id}: ${sl.icon}`);
      if (sl.iconTone && !VALID_ICON_TONES.has(sl.iconTone)) fail(`Invalid iconTone on slot ${sl.id}: ${sl.iconTone}`);
      if (sl.defaultVisible !== undefined && typeof sl.defaultVisible !== 'boolean') {
        fail(`Invalid defaultVisible on slot ${sl.id}: must be boolean`);
      }
      const act = sl.action;
      if (!isPlainObject(act) || typeof act.type !== 'string') fail(`Invalid slot action on ${sl.id}`);
      const checkSlotActionAllowedKeys = (allowedKeys) => {
        for (const key of Object.keys(act)) {
          if (!allowedKeys.has(key)) {
            if (key === 'query' && allowedKeys.has('params')) {
              fail(`Slot ${sl.id} action has unknown field "query" (use "params" instead)`);
            }
            fail(`Slot ${sl.id} action has unknown field "${key}"`);
          }
        }
      };
      const checkSlotActionStringParams = (params) => {
        if (params === undefined) return;
        if (!isPlainObject(params) || Object.keys(params).length > 16) {
          fail(`Invalid slot ${sl.id} action.params (must be plain object with at most 16 string entries)`);
        }
        for (const [k, v] of Object.entries(params)) {
          if (!/^[a-z0-9._-]{1,64}$/i.test(k) || typeof v !== 'string' || v.length > 500 || CTRL_RE.test(v)) {
            fail(`Invalid slot ${sl.id} action.params entry "${k}" (values must be strings <= 500 chars)`);
          }
        }
      };
      if (act.type === 'openPage') {
        checkSlotActionAllowedKeys(new Set(['type', 'pageId', 'params']));
        if (typeof act.pageId !== 'string' || !pagesById.has(act.pageId)) {
          fail(`Slot ${sl.id} openPage references missing page: ${act.pageId}`);
        }
        checkSlotActionStringParams(act.params);
      } else if (act.type === 'openDockTab') {
        checkSlotActionAllowedKeys(new Set(['type', 'pageId', 'params']));
        const pg = typeof act.pageId === 'string' ? pagesById.get(act.pageId) : undefined;
        if (!pg || pg.placement !== 'dock') fail(`Slot ${sl.id} openDockTab requires dock page: ${act.pageId}`);
        checkSlotActionStringParams(act.params);
      } else if (act.type === 'openBrowserUrl') {
        checkSlotActionAllowedKeys(new Set(['type', 'url', 'connectorId', 'title']));
        const parsed = parseConnectorUrl(act.url, `slot ${sl.id}.action.url`);
        if (act.connectorId !== undefined) {
          if (typeof act.connectorId !== 'string' || !ID_TOKEN_RE.test(act.connectorId)) {
            fail(`Invalid slot ${sl.id} openBrowserUrl.connectorId: ${act.connectorId}`);
          }
          const allowed = originsByConnector.get(act.connectorId);
          if (!allowed || !allowed.has(parsed.origin)) {
            fail(`Slot ${sl.id} openBrowserUrl origin ${parsed.origin} not in connector ${act.connectorId}.allowedOrigins`);
          }
        } else if (!allConnectorOrigins.has(parsed.origin)) {
          fail(`Slot ${sl.id} openBrowserUrl origin ${parsed.origin} not in any connector allowedOrigins`);
        }
        if (act.title !== undefined && (typeof act.title !== 'string' || !act.title.trim() || act.title.length > 80 || CTRL_RE.test(act.title))) {
          fail(`Invalid slot ${sl.id} openBrowserUrl.title`);
        }
      } else if (act.type === 'prefillPrompt') {
        checkSlotActionAllowedKeys(new Set(['type', 'template']));
        if (typeof act.template !== 'string' || !act.template.trim() || act.template.length > 4000 || CTRL_RE.test(act.template)) {
          fail(`Invalid slot ${sl.id} prefillPrompt.template`);
        }
      } else if (act.type === 'invokeOperation') {
        checkSlotActionAllowedKeys(new Set(['type', 'action', 'params']));
        if (typeof act.action !== 'string' || !actionMap.has(act.action)) {
          fail(`Slot ${sl.id} invokeOperation references undeclared action: ${act.action}`);
        }
        if (act.params !== undefined && (!isPlainObject(act.params) || Object.keys(act.params).length > 32)) {
          fail(`Invalid slot ${sl.id} invokeOperation.params`);
        }
      } else if (act.type === 'openSettings') {
        checkSlotActionAllowedKeys(new Set(['type', 'section']));
        if (act.section !== undefined && (typeof act.section !== 'string' || !ID_TOKEN_RE.test(act.section))) {
          fail(`Invalid slot ${sl.id} openSettings.section`);
        }
      } else {
        fail(`Unsupported slot action type on ${sl.id}: ${act.type}`);
      }
    }

    const widgetIds = new Set();
    for (const w of meta.ui.widgets ?? []) {
      if (!isPlainObject(w) || typeof w.id !== 'string' || !ID_TOKEN_RE.test(w.id)) fail(`Invalid widget id: ${w?.id}`);
      if (widgetIds.has(w.id)) fail(`Duplicate widget id: ${w.id}`);
      widgetIds.add(w.id);
      if (!VALID_WIDGET_KINDS.has(w.kind)) fail(`Invalid widget kind: ${w.kind}`);
      if (w.domain && !VALID_DOMAINS.has(w.domain)) fail(`Invalid widget domain: ${w.domain}`);
      if (w.defaultSpan && !VALID_WIDGET_SPANS.has(w.defaultSpan)) fail(`Invalid widget defaultSpan: ${w.defaultSpan}`);
      if (w.icon && !VALID_ICONS.has(w.icon)) fail(`Invalid widget icon: ${w.icon}`);
      if (w.iconTone && !VALID_ICON_TONES.has(w.iconTone)) fail(`Invalid widget iconTone: ${w.iconTone}`);
      if (w.drillPageId && !pagesById.has(w.drillPageId)) fail(`Widget drillPageId missing page: ${w.drillPageId}`);
      if (meta.service && !actionMap.has(w.action)) fail(`Widget action not declared: ${w.action}`);
      if (meta.service && actionMap.get(w.action)?.sideEffect !== 'read') fail(`Widget action must be read-only: ${w.action}`);
    }
  }

  // Validate automation
  if (meta.automation !== undefined) {
    if (!isPlainObject(meta.automation)) fail('Invalid automation');
    for (const key of Object.keys(meta.automation)) {
      if (!ALLOWED_AUTOMATION_KEYS.has(key)) fail(`Invalid automation field: ${key}`);
    }
    for (const topic of [...(meta.automation.signals?.emits ?? []), ...(meta.automation.signals?.consumes ?? [])]) {
      if (typeof topic !== 'string' || !TOPIC_RE.test(topic)) fail(`Invalid signal topic: ${topic}`);
    }
    for (const exp of meta.automation.capabilities?.exports ?? []) {
      if (!isPlainObject(exp) || typeof exp.name !== 'string' || !TOPIC_RE.test(exp.name)) {
        fail(`Invalid capability name: ${exp?.name}`);
      }
      const decl = actionMap.get(exp.action);
      if (!decl) fail(`Exported capability action missing: ${exp.action}`);
      if (decl.exposure === 'ui-only') fail(`ui-only action cannot be exported via capability bridge: ${exp.action}`);
      if (decl.sideEffect === 'write' && exp.access !== 'write') {
        fail(`Write capability must explicitly declare access: 'write': ${exp.name}`);
      }
    }
    if (meta.automation.monitors !== undefined) {
      if (!Array.isArray(meta.automation.monitors) || meta.automation.monitors.length > 32) {
        fail('Invalid automation.monitors (must be array with at most 32 items)');
      }
    }
    if (meta.automation.templates !== undefined) {
      if (!Array.isArray(meta.automation.templates) || meta.automation.templates.length > 16) {
        fail('Invalid automation.templates (must be array with at most 16 items)');
      }
    }
    if (meta.automation.ruleCenter !== undefined) {
      if (contractVersion !== 2) fail('automation.ruleCenter requires compatibility.contractVersion === 2');
      validateRuleCenterDeclaration(meta.automation.ruleCenter, actionMap);
    }
  }

  // Validate contributes (Spec v2.3+)
  if (meta.contributes !== undefined) {
    if (contractVersion !== 2) fail('contributes requires compatibility.contractVersion === 2');
    if (!isPlainObject(meta.contributes)) fail('Invalid contributes declaration');
    for (const key of Object.keys(meta.contributes)) {
      if (!ALLOWED_CONTRIBUTES_KEYS.has(key)) fail(`Invalid contributes field: ${key}`);
    }
    if (meta.contributes.modelProviders !== undefined) {
      const providers = meta.contributes.modelProviders;
      if (!Array.isArray(providers) || providers.length > MAX_MODEL_PROVIDERS) {
        fail(`Invalid contributes.modelProviders (must be array with at most ${MAX_MODEL_PROVIDERS} items)`);
      }
      const providerIds = new Set();
      for (const mp of providers) {
        if (!isPlainObject(mp)) fail('Invalid contributes.modelProviders entry');
        for (const key of Object.keys(mp)) {
          if (!ALLOWED_MODEL_PROVIDER_KEYS.has(key)) fail(`Invalid contributes.modelProviders field: ${key}`);
        }
        if (typeof mp.id !== 'string' || !NAMESPACE_RE.test(mp.id)) {
          fail(`Invalid modelProvider id: ${mp?.id}`);
        }
        const mpIdKey = mp.id.toLowerCase();
        if (providerIds.has(mpIdKey)) fail(`Duplicate modelProvider id: ${mp.id}`);
        providerIds.add(mpIdKey);
        if (typeof mp.name !== 'string' || !mp.name.trim() || mp.name.trim().length > 80 || CTRL_OR_BIDI_RE.test(mp.name)) {
          fail(`Invalid modelProvider name on ${mp.id}`);
        }
        if (!VALID_MODEL_PROVIDER_PROTOCOLS.has(mp.protocol)) {
          fail(`Invalid modelProvider protocol on ${mp.id}: ${mp.protocol}`);
        }
        if (mp.description !== undefined) {
          if (typeof mp.description !== 'string' || !mp.description.trim() || mp.description.trim().length > 200 || CTRL_OR_BIDI_RE.test(mp.description)) {
            fail(`Invalid modelProvider description on ${mp.id} (must be clean non-empty string <= 200 chars)`);
          }
        }
        if (typeof mp.modelsAction !== 'string' || !actionMap.has(mp.modelsAction)) {
          fail(`modelProvider ${mp.id} modelsAction references undeclared action: ${mp.modelsAction}`);
        }
        if (typeof mp.credentialsAction !== 'string' || !actionMap.has(mp.credentialsAction)) {
          fail(`modelProvider ${mp.id} credentialsAction references undeclared action: ${mp.credentialsAction}`);
        }
        if (mp.usageAction !== undefined && (typeof mp.usageAction !== 'string' || !actionMap.has(mp.usageAction))) {
          fail(`modelProvider ${mp.id} usageAction references undeclared action: ${mp.usageAction}`);
        }
      }
    }
    if (meta.contributes.mcpServers !== undefined) {
      const servers = meta.contributes.mcpServers;
      if (!Array.isArray(servers) || servers.length > MAX_MCP_SERVERS) {
        fail(`Invalid contributes.mcpServers (must be array with at most ${MAX_MCP_SERVERS} items)`);
      }
      const serverIds = new Set();
      for (const srv of servers) {
        if (!isPlainObject(srv)) fail('Invalid contributes.mcpServers entry');
        for (const key of Object.keys(srv)) {
          if (!ALLOWED_MCP_SERVER_KEYS.has(key)) fail(`Invalid contributes.mcpServers field: ${key}`);
        }
        if (typeof srv.id !== 'string' || !NAMESPACE_RE.test(srv.id)) {
          fail(`Invalid mcpServer id: ${srv?.id}`);
        }
        const srvIdKey = srv.id.toLowerCase();
        if (serverIds.has(srvIdKey)) fail(`Duplicate mcpServer id: ${srv.id}`);
        serverIds.add(srvIdKey);
        if (typeof srv.name !== 'string' || !srv.name.trim() || srv.name.trim().length > 80 || CTRL_OR_BIDI_RE.test(srv.name)) {
          fail(`Invalid mcpServer name on ${srv.id}`);
        }
        if (srv.description !== undefined) {
          if (typeof srv.description !== 'string' || !srv.description.trim() || srv.description.trim().length > 200 || CTRL_OR_BIDI_RE.test(srv.description)) {
            fail(`Invalid mcpServer description on ${srv.id} (must be clean non-empty string <= 200 chars)`);
          }
        }
        if (typeof srv.transport !== 'string' || !VALID_MCP_TRANSPORTS.has(srv.transport)) {
          fail(`Invalid mcpServer transport on ${srv.id}: ${srv.transport}`);
        }
        if (srv.exposure !== undefined && (typeof srv.exposure !== 'string' || !VALID_MCP_EXPOSURES.has(srv.exposure))) {
          fail(`Invalid mcpServer exposure on ${srv.id}: ${srv.exposure}`);
        }
        if (srv.credentialsAction !== undefined) {
          if (typeof srv.credentialsAction !== 'string' || !NAMESPACE_RE.test(srv.credentialsAction)) {
            fail(`Invalid mcpServer ${srv.id} credentialsAction: ${srv.credentialsAction}`);
          }
          if (!meta.service || !actionMap.has(srv.credentialsAction)) {
            fail(`mcpServer ${srv.id} credentialsAction requires declared service action: ${srv.credentialsAction}`);
          }
        }
        if (srv.transport === 'http') {
          if (srv.command !== undefined) fail(`mcpServer ${srv.id} command is disallowed when transport is 'http'`);
          if (srv.args !== undefined) fail(`mcpServer ${srv.id} args is disallowed when transport is 'http'`);
          if (srv.env !== undefined) fail(`mcpServer ${srv.id} env is disallowed when transport is 'http'`);
          if (srv.url === undefined && srv.credentialsAction === undefined) {
            fail(`mcpServer ${srv.id} with transport 'http' must declare url or credentialsAction`);
          }
          if (srv.url !== undefined) {
            if (typeof srv.url !== 'string' || URL_UNSAFE_RE.test(srv.url)) {
              fail(`Invalid mcpServer ${srv.id}.url`);
            }
            parseHttpsUrl(srv.url, `mcpServer ${srv.id}.url`);
          }
          if (srv.headers !== undefined) {
            if (!isPlainObject(srv.headers)) fail(`Invalid mcpServer ${srv.id}.headers`);
            const headerEntries = Object.entries(srv.headers);
            if (headerEntries.length > MAX_MCP_HEADERS_ENTRIES) {
              fail(`Invalid mcpServer ${srv.id}.headers (at most ${MAX_MCP_HEADERS_ENTRIES} entries)`);
            }
            for (const [hk, hv] of headerEntries) {
              if (!MCP_HEADER_KEY_RE.test(hk)) fail(`Invalid mcpServer ${srv.id}.headers key: ${hk}`);
              if (typeof hv !== 'string' || hv.length > MAX_MCP_VALUE_LEN || MCP_ARG_UNSAFE_RE.test(hv)) {
                fail(`Invalid mcpServer ${srv.id}.headers value for ${hk}`);
              }
            }
          }
        } else {
          if (srv.url !== undefined) fail(`mcpServer ${srv.id} url is disallowed when transport is 'stdio'`);
          if (srv.headers !== undefined) fail(`mcpServer ${srv.id} headers is disallowed when transport is 'stdio'`);
          if (typeof srv.command !== 'string' || !srv.command.trim() || srv.command.trim().length > 256 || CTRL_OR_BIDI_RE.test(srv.command) || MCP_SHELL_META_RE.test(srv.command)) {
            fail(`Invalid mcpServer ${srv.id}.command (required clean string <= 256 chars without shell metacharacters)`);
          }
          if (srv.args !== undefined) {
            if (!Array.isArray(srv.args) || srv.args.length > MAX_MCP_ARGS) {
              fail(`Invalid mcpServer ${srv.id}.args (must be array with at most ${MAX_MCP_ARGS} items)`);
            }
            for (const arg of srv.args) {
              if (typeof arg !== 'string' || arg.length > MAX_MCP_ARG_LEN || MCP_ARG_UNSAFE_RE.test(arg)) {
                fail(`Invalid mcpServer ${srv.id}.args entry`);
              }
            }
          }
          if (srv.env !== undefined) {
            if (!isPlainObject(srv.env)) fail(`Invalid mcpServer ${srv.id}.env`);
            const envEntries = Object.entries(srv.env);
            if (envEntries.length > MAX_MCP_ENV_ENTRIES) {
              fail(`Invalid mcpServer ${srv.id}.env (at most ${MAX_MCP_ENV_ENTRIES} entries)`);
            }
            for (const [ek, ev] of envEntries) {
              if (!MCP_ENV_KEY_RE.test(ek)) fail(`Invalid mcpServer ${srv.id}.env key: ${ek}`);
              if (typeof ev !== 'string' || ev.length > MAX_MCP_VALUE_LEN || ev.includes('\0')) {
                fail(`Invalid mcpServer ${srv.id}.env value for ${ek}`);
              }
            }
          }
        }
        if (srv.domains !== undefined) {
          if (!Array.isArray(srv.domains) || srv.domains.length > MAX_PLUGIN_DOMAINS) {
            fail(`Invalid mcpServer ${srv.id}.domains (must be array with at most ${MAX_PLUGIN_DOMAINS} items)`);
          }
          const seenDomains = new Set();
          for (const d of srv.domains) {
            if (typeof d !== 'string' || !d.trim() || d.trim().length > MAX_DOMAIN_LEN || CTRL_OR_BIDI_RE.test(d)) {
              fail(`Invalid mcpServer ${srv.id}.domains entry`);
            }
            const dKey = d.trim().toLowerCase();
            if (seenDomains.has(dKey)) fail(`Duplicate mcpServer ${srv.id}.domains entry: ${d}`);
            seenDomains.add(dKey);
          }
        }
        if (srv.tags !== undefined) {
          if (!Array.isArray(srv.tags) || srv.tags.length > MAX_ACTION_TAGS) {
            fail(`Invalid mcpServer ${srv.id}.tags (must be array with at most ${MAX_ACTION_TAGS} items)`);
          }
          const seenTags = new Set();
          for (const t of srv.tags) {
            if (typeof t !== 'string' || !t.trim() || t.trim().length > MAX_ACTION_TAG_LEN || CTRL_OR_BIDI_RE.test(t)) {
              fail(`Invalid mcpServer ${srv.id}.tags entry`);
            }
            const tKey = t.trim().toLowerCase();
            if (seenTags.has(tKey)) fail(`Duplicate mcpServer ${srv.id}.tags entry: ${t}`);
            seenTags.add(tKey);
          }
        }
        if (srv.defaultSideEffect !== undefined && !VALID_MCP_DEFAULT_SIDE_EFFECTS.has(srv.defaultSideEffect)) {
          fail(`Invalid mcpServer ${srv.id}.defaultSideEffect: ${srv.defaultSideEffect}`);
        }
        if (srv.timeoutMs !== undefined && (!Number.isInteger(srv.timeoutMs) || srv.timeoutMs < 5000 || srv.timeoutMs > 300000)) {
          fail(`Invalid mcpServer ${srv.id}.timeoutMs (must be integer 5000..300000)`);
        }
      }
    }
    if (meta.contributes.messageChannels !== undefined) {
      const channels = meta.contributes.messageChannels;
      if (!Array.isArray(channels) || channels.length > MAX_MESSAGE_CHANNELS) {
        fail(`Invalid contributes.messageChannels (must be array with at most ${MAX_MESSAGE_CHANNELS} items)`);
      }
      if (channels.length > 0 && !meta.service) {
        fail('contributes.messageChannels requires service');
      }
      const seenChannelIds = new Set();
      for (const ch of channels) {
        if (!isPlainObject(ch)) fail('Invalid contributes.messageChannels entry');
        for (const key of Object.keys(ch)) {
          if (!ALLOWED_MESSAGE_CHANNEL_KEYS.has(key)) fail(`Invalid contributes.messageChannels field: ${key}`);
        }
        if (typeof ch.id !== 'string' || !NAMESPACE_RE.test(ch.id)) {
          fail(`Invalid messageChannel id: ${ch?.id}`);
        }
        const chIdKey = ch.id.toLowerCase();
        if (seenChannelIds.has(chIdKey)) fail(`Duplicate messageChannel id: ${ch.id}`);
        seenChannelIds.add(chIdKey);
        if (typeof ch.name !== 'string' || !ch.name.trim() || ch.name.trim().length > 80 || CTRL_OR_BIDI_RE.test(ch.name)) {
          fail(`Invalid messageChannel name on ${ch.id}`);
        }
        if (ch.description !== undefined) {
          if (typeof ch.description !== 'string' || !ch.description.trim() || ch.description.trim().length > 200 || CTRL_OR_BIDI_RE.test(ch.description)) {
            fail(`Invalid messageChannel description on ${ch.id} (must be clean non-empty string <= 200 chars)`);
          }
        }
        if (typeof ch.listEndpointsAction !== 'string' || !actionMap.has(ch.listEndpointsAction)) {
          fail(`messageChannel ${ch.id} listEndpointsAction references undeclared action: ${ch.listEndpointsAction}`);
        }
        if (typeof ch.deliverAction !== 'string' || !actionMap.has(ch.deliverAction)) {
          fail(`messageChannel ${ch.id} deliverAction references undeclared action: ${ch.deliverAction}`);
        }
        if (ch.updateDeliveryAction !== undefined && (typeof ch.updateDeliveryAction !== 'string' || !actionMap.has(ch.updateDeliveryAction))) {
          fail(`messageChannel ${ch.id} updateDeliveryAction references undeclared action: ${ch.updateDeliveryAction}`);
        }
      }
    }
    if (meta.contributes.messageTopics !== undefined) {
      const topics = meta.contributes.messageTopics;
      if (!Array.isArray(topics) || topics.length > MAX_MESSAGE_TOPICS) {
        fail(`Invalid contributes.messageTopics (must be array with at most ${MAX_MESSAGE_TOPICS} items)`);
      }
      const seenTopicIds = new Set();
      for (const topic of topics) {
        if (!isPlainObject(topic)) fail('Invalid contributes.messageTopics entry');
        for (const key of Object.keys(topic)) {
          if (!ALLOWED_MESSAGE_TOPIC_KEYS.has(key)) fail(`Invalid contributes.messageTopics field: ${key}`);
        }
        if (typeof topic.id !== 'string' || !NAMESPACE_RE.test(topic.id)) {
          fail(`Invalid messageTopic id: ${topic?.id}`);
        }
        if (seenTopicIds.has(topic.id)) fail(`Duplicate messageTopic id: ${topic.id}`);
        seenTopicIds.add(topic.id);
        if (typeof topic.title !== 'string' || !topic.title.trim() || topic.title.trim().length > 80 || CTRL_OR_BIDI_RE.test(topic.title)) {
          fail(`Invalid messageTopic title on ${topic.id}`);
        }
        if (topic.description !== undefined) {
          if (typeof topic.description !== 'string' || !topic.description.trim() || topic.description.trim().length > 200 || CTRL_OR_BIDI_RE.test(topic.description)) {
            fail(`Invalid messageTopic description on ${topic.id} (must be clean non-empty string <= 200 chars)`);
          }
        }
        if (topic.defaultLevel !== undefined && !VALID_NOTICE_LEVELS.has(topic.defaultLevel)) {
          fail(`Invalid messageTopic defaultLevel on ${topic.id}: ${topic.defaultLevel}`);
        }
      }
    }
    if (meta.contributes.docs !== undefined) {
      const docs = meta.contributes.docs;
      if (!Array.isArray(docs) || docs.length > MAX_PLUGIN_DOCS) {
        fail(`Invalid contributes.docs (must be array with at most ${MAX_PLUGIN_DOCS} items)`);
      }
      const seenDocIds = new Set();
      for (let i = 0; i < docs.length; i += 1) {
        const doc = docs[i];
        if (!isPlainObject(doc)) fail(`Invalid contributes.docs[${i}] entry`);
        for (const key of Object.keys(doc)) {
          if (!ALLOWED_PLUGIN_DOC_KEYS.has(key)) fail(`Invalid contributes.docs[${i}] field: ${key}`);
        }
        if (typeof doc.id !== 'string' || !PLUGIN_DOC_ID_RE.test(doc.id)) {
          fail(`Invalid contributes.docs[${i}].id: ${doc?.id}`);
        }
        if (seenDocIds.has(doc.id)) fail(`Duplicate contributes.docs id: ${doc.id}`);
        seenDocIds.add(doc.id);
        if (typeof doc.title !== 'string' || !doc.title.trim() || doc.title.trim().length > 64 || CTRL_OR_BIDI_RE.test(doc.title)) {
          fail(`Invalid contributes.docs[${i}].title on ${doc.id}`);
        }
        if (typeof doc.path !== 'string' || !isSafeRelativePluginPath(doc.path) || !doc.path.toLowerCase().endsWith('.md') || doc.path.length > 180) {
          fail(`Invalid contributes.docs[${i}].path on ${doc.id}: ${doc?.path}`);
        }
        const docEntry = files.get(doc.path);
        if (!docEntry) {
          fail(`Missing contributes.docs[${i}].path on ${doc.id}: ${doc.path}`);
        }
        if (docEntry.size > MAX_PLUGIN_DOC_BYTES) {
          fail(`contributes.docs[${i}].path exceeds 256 KiB limit (${docEntry.size} bytes): ${doc.path}`);
        }
        if (doc.summary !== undefined) {
          if (typeof doc.summary !== 'string' || !doc.summary.trim() || doc.summary.trim().length > 180 || CTRL_OR_BIDI_RE.test(doc.summary)) {
            fail(`Invalid contributes.docs[${i}].summary on ${doc.id}`);
          }
        }
        if (doc.group !== undefined) {
          if (typeof doc.group !== 'string' || !doc.group.trim() || doc.group.trim().length > 40 || CTRL_OR_BIDI_RE.test(doc.group)) {
            fail(`Invalid contributes.docs[${i}].group on ${doc.id}`);
          }
        }
        if (doc.order !== undefined) {
          if (typeof doc.order !== 'number' || !Number.isInteger(doc.order) || doc.order < 0 || doc.order > 999) {
            fail(`Invalid contributes.docs[${i}].order on ${doc.id}`);
          }
        }
        if (doc.audience !== undefined && !VALID_DOC_AUDIENCES.has(doc.audience)) {
          fail(`Invalid contributes.docs[${i}].audience on ${doc.id}: ${doc.audience}`);
        }
        if (doc.keywords !== undefined) {
          if (!Array.isArray(doc.keywords) || doc.keywords.length > MAX_PLUGIN_DOC_KEYWORDS) {
            fail(`Invalid contributes.docs[${i}].keywords on ${doc.id}`);
          }
          for (const kw of doc.keywords) {
            if (typeof kw !== 'string' || !kw.trim() || kw.trim().length > 32 || CTRL_OR_BIDI_RE.test(kw)) {
              fail(`Invalid contributes.docs[${i}].keywords entry on ${doc.id}`);
            }
          }
        }
      }
    }
  }

  // Validate agents[] (Spec v2.3+ cross-harness role profiles)
  if (meta.agents !== undefined) {
    if (contractVersion !== 2) fail('agents requires compatibility.contractVersion === 2');
    if (!Array.isArray(meta.agents) || meta.agents.length > MAX_PLUGIN_AGENTS) {
      fail(`Invalid plugin.json agents (must be array with at most ${MAX_PLUGIN_AGENTS} items)`);
    }
    const seenAgentIds = new Set();
    for (let i = 0; i < meta.agents.length; i += 1) {
      const agent = meta.agents[i];
      if (!isPlainObject(agent)) fail(`Invalid agents[${i}] declaration`);
      for (const key of Object.keys(agent)) {
        if (!ALLOWED_AGENT_KEYS.has(key)) fail(`Invalid agents[${i}] field: ${key}`);
      }
      if (typeof agent.id !== 'string' || !AGENT_ID_RE.test(agent.id)) {
        fail(`Invalid agents[${i}].id: ${agent?.id}`);
      }
      const agentIdKey = agent.id.toLowerCase();
      if (seenAgentIds.has(agentIdKey)) fail(`Duplicate agent id: ${agent.id}`);
      seenAgentIds.add(agentIdKey);
      if (typeof agent.name !== 'string' || !agent.name.trim() || agent.name.trim().length > 48 || CTRL_RE.test(agent.name)) {
        fail(`Invalid agents[${i}].name on ${agent.id}`);
      }
      if (typeof agent.description !== 'string' || !agent.description.trim() || agent.description.trim().length > 180 || CTRL_RE.test(agent.description)) {
        fail(`Invalid agents[${i}].description on ${agent.id}`);
      }
      if (typeof agent.promptFile !== 'string' || !isSafeRelativePluginPath(agent.promptFile) || !agent.promptFile.toLowerCase().endsWith('.md')) {
        fail(`Invalid agents[${i}].promptFile on ${agent.id}: ${agent?.promptFile}`);
      }
      const promptEntry = files.get(agent.promptFile);
      if (!promptEntry) {
        fail(`Missing agents[${i}].promptFile on ${agent.id}: ${agent.promptFile}`);
      }
      if (promptEntry.size > MAX_AGENT_PROMPT_BYTES) {
        fail(`agents[${i}].promptFile exceeds 32 KiB limit (${promptEntry.size} bytes): ${agent.promptFile}`);
      }
      if (agent.icon !== undefined && !VALID_ICONS.has(agent.icon)) {
        fail(`Invalid agents[${i}].icon on ${agent.id}: ${agent.icon}`);
      }
      if (agent.recommendedSkills !== undefined) {
        if (!Array.isArray(agent.recommendedSkills) || agent.recommendedSkills.length > MAX_AGENT_SKILLS) {
          fail(`Invalid agents[${i}].recommendedSkills on ${agent.id} (must be array with at most ${MAX_AGENT_SKILLS} items)`);
        }
        for (const skill of agent.recommendedSkills) {
          if (typeof skill !== 'string' || !skill.trim() || skill.trim().length > 80 || CTRL_RE.test(skill)) {
            fail(`Invalid agents[${i}].recommendedSkills entry on ${agent.id}`);
          }
        }
      }
      if (agent.preferredHarnessId !== undefined) {
        if (typeof agent.preferredHarnessId !== 'string' || !agent.preferredHarnessId.trim() || agent.preferredHarnessId.trim().length > 64 || CTRL_RE.test(agent.preferredHarnessId)) {
          fail(`Invalid agents[${i}].preferredHarnessId on ${agent.id}`);
        }
      }
      if (agent.preferredModelId !== undefined) {
        if (typeof agent.preferredModelId !== 'string' || !agent.preferredModelId.trim() || agent.preferredModelId.trim().length > 160 || CTRL_RE.test(agent.preferredModelId)) {
          fail(`Invalid agents[${i}].preferredModelId on ${agent.id}`);
        }
      }
    }
  }

  // Validate declared Pi resources & executable file boundaries
  const pi = isPlainObject(pkg.pi) ? pkg.pi : { extensions: [], skills: [], prompts: [] };
  const piExtensions = Array.isArray(pi.extensions) ? pi.extensions : [];
  for (const extEntry of piExtensions) {
    for (const name of files.keys()) {
      if (name === extEntry || name.startsWith(`${extEntry}/`)) executableWhitelist.add(name);
    }
  }
  const hasPiResources = ['extensions', 'skills', 'prompts'].some((k) => Array.isArray(pi[k]) && pi[k].length > 0);
  const hasV2McpServers = Array.isArray(meta.contributes?.mcpServers) && meta.contributes.mcpServers.length > 0;
  const hasV2 = Boolean(meta.service || meta.ui?.pages?.length || meta.ui?.slots?.length || meta.ui?.widgets?.length || meta.connectors?.length || hasV2McpServers);
  const hasV2Agents = Array.isArray(meta.agents) && meta.agents.length > 0;
  if (contractVersion === 1 && !hasPiResources) fail('Contract v1 requires non-empty pi resources');
  if (contractVersion === 2 && !hasPiResources && !hasV2 && !hasV2Agents) fail('Plugin must declare at least one Pi or v2 resource');
  if (meta.category === 'business' && !(contractVersion === 2 && hasV2)) {
    fail('business category requires contractVersion 2 with ui, service, connectors, or contributes.mcpServers');
  }

  for (const rel of files.keys()) {
    if (!/\.(?:c?js|mjs)$/.test(rel)) continue;
    if (contractVersion === 2 && rel.startsWith('dist/ui/')) continue;
    if (contractVersion === 2 && meta.service && rel.startsWith('dist/service/')) continue;
    if (executableWhitelist.has(rel)) continue;
    fail(`Undeclared executable file: ${rel} (place service modules under dist/service/ or UI scripts under dist/ui/)`);
  }

  const sortedEntries = [...files.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const combinedDigest = createHash('sha256')
    .update(sortedEntries.map(([k, v]) => `${k}:${v.sha256}`).join('\n'))
    .digest('hex');

  return {
    id: meta.id,
    version: pkg.version,
    fileCount: files.size,
    totalBytes,
    digest: combinedDigest,
    files: new Map(sortedEntries),
  };
}

export function validatePluginDirectory(pluginDir) {
  const { id, version, fileCount, totalBytes, digest } = validateAndCollect(pluginDir);
  return { id, version, fileCount, totalBytes, digest };
}

// --- Zero-dependency deterministic ZIP (ZIP_STORED, DOS 1980-01-01, UTF-8, sorted paths) ---
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function createDeterministicZipBuffer(filesMap) {
  const sorted = [...filesMap.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  const DOS_TIME = 0x0000;
  const DOS_DATE = 0x0021; // 1980-01-01
  const EXTERNAL_FILE_ATTR = ((0o100644 << 16) >>> 0);

  for (const [name, entry] of sorted) {
    const nameBuf = Buffer.from(name, 'utf8');
    const dataBuf = Buffer.isBuffer(entry) ? entry : entry.buf;
    const checksum = crc32(dataBuf);
    const size = dataBuf.length;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(size, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBuf, dataBuf);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE((3 << 8) | 20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(size, 20);
    central.writeUInt32LE(size, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(EXTERNAL_FILE_ATTR, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuf);

    offset += local.length + nameBuf.length + dataBuf.length;
  }

  const centralDirBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(sorted.length, 8);
  eocd.writeUInt16LE(sorted.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirBuf, eocd]);
}

export function packPluginDirectory(pluginDir, outPath) {
  const checked = validateAndCollect(pluginDir);
  const zipBuf = createDeterministicZipBuffer(checked.files);
  if (zipBuf.length > MAX_ARCHIVE_BYTES) {
    fail(`Packed archive exceeds 64 MiB limit (${zipBuf.length} bytes)`);
  }
  const dest = outPath
    ? path.resolve(outPath)
    : path.resolve(path.dirname(path.resolve(pluginDir)), `${checked.id}-${checked.version}.zip`);
  mkdirSync(path.dirname(dest), { recursive: true });
  writeFileSync(dest, zipBuf);
  const sha256 = createHash('sha256').update(zipBuf).digest('hex');
  return {
    id: checked.id,
    version: checked.version,
    fileCount: checked.fileCount,
    archivePath: dest,
    archiveBytes: zipBuf.length,
    sha256,
  };
}

export const CREATE_TEMPLATES = Object.freeze([
  'action-suite',
  'pure-mcp',
  'model-provider',
  'daemon-remote',
  'agent-profile',
]);
const VALID_CREATE_TEMPLATES = new Set(CREATE_TEMPLATES);

function buildPureMcpTemplate({ id, trimmedName, domain, author, connectorUrl, targetDir, license }) {
  const mcpServerId = id.length <= 60 ? `${id}-mcp` : id.slice(0, 64);
  const endpointUrl = connectorUrl || 'https://mcp.example.com/v1';

  const pkg = {
    name: `@ibase-community/${id}`,
    version: '0.1.0',
    description: `${trimmedName} - Ibase Spec v2.4 pure MCP plugin (${domain})`,
    author: author.trim(),
    license: 'MIT',
    private: true,
    type: 'module',
    keywords: ['ibase-plugin', 'pi-package', 'mcp', domain],
    pi: { extensions: [], skills: [], prompts: [] },
  };

  const manifest = {
    $schema: 'https://ibase.dev/schemas/plugin.v2.4.schema.json',
    id,
    name: trimmedName,
    summary: `${trimmedName.slice(0, 140)} 外部 MCP 联邦插件（${domain}）`,
    domains: [domain],
    category: 'mcp',
    distribution: 'market',
    required: false,
    compatibility: {
      contractVersion: 2,
      piVersion: '1.3.0',
      platforms: ['win32', 'darwin', 'linux'],
    },
    capabilities: [
      `${trimmedName} 外部 MCP 工具联邦检索（默认 federated，零常驻服务进程）`,
    ],
    changelog: '0.1.0 初始版本（由 ibase-plugin create --template pure-mcp 生成）',
    contributes: {
      mcpServers: [
        {
          id: mcpServerId,
          name: `${trimmedName.slice(0, 68)} MCP`,
          description: `${trimmedName.slice(0, 120)} 远程 HTTPS MCP 服务（默认 federated 联邦检索，不平铺注入上下文）`,
          transport: 'http',
          exposure: 'federated',
          url: endpointUrl,
          domains: [domain],
          tags: ['mcp', domain, 'federated'],
          defaultSideEffect: 'read',
          timeoutMs: 30000,
        },
      ],
    },
  };

  const readme = `# ${trimmedName} (\`${id}\`)

基于 \`@ibase/plugin-sdk\` 生成的 **Ibase Spec v2.4 纯外部 MCP 联邦插件**（零 \`service\`、零 UI、零常驻进程）。

## 工作方式

- 默认使用 \`exposure: "federated"\`：外部 MCP 工具不会直接平铺注入 Agent 上下文，而是统一进入宿主 CapabilitySearch 索引，由 Agent 按需检索与调用。
- 在 \`plugin.json\` 中修改 \`contributes.mcpServers[0].url\` 为你的远程 HTTPS MCP 端点即可生效。

## 进阶配置指引

### 1. 动态短期凭据（\`credentialsAction\`）

如果上游 MCP 端点需要动态 OAuth Token 或租户级请求头，**禁止**将密钥硬编码在 \`plugin.json\`，请补充极薄 \`service\` 与 \`ui-only\` 凭据签发动作：

\`\`\`jsonc
// plugin.json 片段示例：
// "service": {
//   "entry": "dist/service.mjs",
//   "idleTimeoutMs": 60000,
//   "actions": [
//     {
//       "name": "mcp.credentials",
//       "title": "签发 MCP 短期凭据",
//       "sideEffect": "read",
//       "exposure": "ui-only"
//     }
//   ]
// },
// "contributes": {
//   "mcpServers": [
//     {
//       "id": "${mcpServerId}",
//       "name": "${trimmedName.slice(0, 68)} MCP",
//       "transport": "http",
//       "exposure": "federated",
//       "credentialsAction": "mcp.credentials"
//       // credentialsAction 返回 { ok: true, data: { serverId, url, headers: { Authorization: "Bearer <short-lived-token>" }, expiresAt } }
//     }
//   ]
// }
\`\`\`

### 2. 透传模式（\`exposure: "passthrough"\`）

仅当宿主策略明确允许且需要将少量高频工具直接投影给 Agent 时，才将 \`exposure\` 从 \`"federated"\` 调整为 \`"passthrough"\`：

\`\`\`jsonc
// "exposure": "passthrough" // 默认与推荐始终为 "federated"，避免上下文工具爆炸
\`\`\`

## 校验、真机联调与打包发布

\`\`\`bash
# 1. 静态与 Spec v2.4 契约校验（无需客户端）
ibase-plugin validate .

# 2. 在安装版 Ibase 客户端中热重载真机联调
ibase-plugin dev .

# 3. 打包确定性发布 ZIP
ibase-plugin pack . --out ./${id}-0.1.0.zip
\`\`\`
`;

  writeLf(path.join(targetDir, 'package.json'), JSON.stringify(pkg, null, 2));
  writeLf(path.join(targetDir, 'plugin.json'), JSON.stringify(manifest, null, 2));
  writeLf(path.join(targetDir, 'README.md'), readme);
  writeLf(path.join(targetDir, 'LICENSE'), license);
}

function buildModelProviderTemplate({ id, trimmedName, domain, author, connectorUrl, connectorOrigin, targetDir, license }) {
  const providerId = id.slice(0, 64);
  const baseApiUrl = connectorOrigin ? `${connectorOrigin}/v1` : 'https://api.example.com/v1';

  const pkg = {
    name: `@ibase-community/${id}`,
    version: '0.1.0',
    description: `${trimmedName} - Ibase Spec v2.4 model provider plugin (${domain})`,
    author: author.trim(),
    license: 'MIT',
    private: true,
    type: 'module',
    keywords: ['ibase-plugin', 'pi-package', 'model-provider', domain],
    pi: { extensions: [], skills: [], prompts: [] },
  };

  const manifest = {
    $schema: 'https://ibase.dev/schemas/plugin.v2.4.schema.json',
    id,
    name: trimmedName,
    summary: `${trimmedName.slice(0, 140)} OpenAI 兼容模型供应商插件（${domain}）`,
    domains: [domain, 'ai-provider'].filter((v, i, arr) => arr.indexOf(v) === i),
    category: 'business',
    distribution: 'market',
    required: false,
    compatibility: {
      contractVersion: 2,
      piVersion: '1.3.0',
      platforms: ['win32', 'darwin', 'linux'],
    },
    capabilities: [
      `${trimmedName} OpenAI 兼容模型目录、短期凭据签发与用量查询`,
      '零依赖 Node 24 模型供应商服务进程（dist/service.mjs）',
    ],
    changelog: '0.1.0 初始版本（由 ibase-plugin create --template model-provider 生成）',
    storage: { namespace: providerId, schemaVersion: 1, engine: 'kv' },
    ...(connectorUrl ? {
      connectors: [{
        id: 'provider-gateway',
        name: `${trimmedName.slice(0, 60)} 推理网关`,
        loginUrl: connectorUrl,
        allowedOrigins: [connectorOrigin],
      }],
    } : {}),
    service: {
      entry: 'dist/service.mjs',
      idleTimeoutMs: 60000,
      actions: [
        {
          name: 'models.list',
          title: '获取可用模型列表',
          sideEffect: 'read',
          exposure: 'ui-only',
          domain: 'ai-provider',
          tags: ['models', 'provider', 'list'],
          description: '返回当前模型供应商支持的 OpenAI 兼容模型清单',
        },
        {
          name: 'models.credentials',
          title: '签发短期推理凭据',
          sideEffect: 'read',
          exposure: 'ui-only',
          domain: 'ai-provider',
          tags: ['models', 'credentials', 'token'],
          description: '向宿主签发仅存内存的短期推理网关地址与令牌',
        },
        {
          name: 'models.usage',
          title: '查询用量与配额',
          sideEffect: 'read',
          exposure: 'ui-only',
          domain: 'ai-provider',
          tags: ['models', 'usage', 'quota'],
          description: '返回当前模型供应商的配额余额与使用统计',
        },
      ],
    },
    contributes: {
      modelProviders: [
        {
          id: providerId,
          name: trimmedName.slice(0, 80),
          protocol: 'openai-compatible',
          description: `${trimmedName.slice(0, 140)} OpenAI 兼容模型供应商`,
          modelsAction: 'models.list',
          credentialsAction: 'models.credentials',
          usageAction: 'models.usage',
        },
      ],
    },
  };

  const serviceMjs = `// Ibase Spec v2.4 模型供应商服务入口（零外部依赖，支持 modelsAction / credentialsAction / usageAction）。
const PROVIDER_ID = ${JSON.stringify(providerId)};
const DEFAULT_BASE_URL = ${JSON.stringify(baseApiUrl)};

function okEnvelope(data, ctx) {
  return {
    ok: true,
    data,
    meta: {
      fetchedAt: new Date().toISOString(),
      ...(ctx?.traceId ? { traceId: ctx.traceId } : {}),
      ...(ctx?.requestId ? { requestId: ctx.requestId } : {}),
    },
  };
}

export default {
  actions: {
    async 'models.list'(_params = {}, ctx) {
      ctx?.log?.info('Listing models for provider', { providerId: PROVIDER_ID });
      return okEnvelope({
        providerId: PROVIDER_ID,
        available: true,
        defaultModelId: 'demo-chat-v1',
        models: [
          {
            id: 'demo-chat-v1',
            name: 'Demo Chat v1',
            contextWindow: 128000,
            maxOutputTokens: 8192,
            reasoning: false,
            vision: false,
            tools: true,
            inputModalities: ['text'],
            tags: ['chat', 'tools'],
          },
        ],
      }, ctx);
    },

    async 'models.credentials'(params = {}, ctx) {
      // 生产环境请从受控连接凭据库或短期 Token 交换接口签发，严禁在源码中硬编码密钥或写入日志。
      const storedUrl = await ctx?.storage?.get?.('provider:baseUrl');
      const storedToken = await ctx?.storage?.get?.('provider:token');
      const baseUrl = typeof storedUrl === 'string' && storedUrl.startsWith('https://')
        ? storedUrl
        : DEFAULT_BASE_URL;
      const key = typeof storedToken === 'string' && storedToken.trim()
        ? storedToken.trim()
        : 'dev-short-tok';
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
      ctx?.log?.info('Issued short-lived model credentials', {
        providerId: PROVIDER_ID,
        modelId: typeof params.modelId === 'string' ? params.modelId : undefined,
        expiresAt,
      });
      return okEnvelope({
        providerId: PROVIDER_ID,
        protocol: 'openai-compatible',
        baseUrl,
        apiKey: key,
        expiresAt,
        refreshBeforeSeconds: 120,
      }, ctx);
    },

    async 'models.usage'(_params = {}, ctx) {
      return okEnvelope({
        providerId: PROVIDER_ID,
        available: true,
        currency: 'USD',
        unit: 'credits',
        balance: 100,
        used: 0,
        quota: 100,
        planName: 'Starter',
        statusText: 'ok',
        updatedAt: new Date().toISOString(),
      }, ctx);
    },
  },
  async dispose() {},
};
`;

  const readme = `# ${trimmedName} (\`${id}\`)

基于 \`@ibase/plugin-sdk\` 生成的 **Ibase Spec v2.4 模型供应商插件**（\`contributes.modelProviders[]\`）。

## 契约动作

- \`models.list\`（\`modelsAction\`）：返回 OpenAI 兼容模型清单
- \`models.credentials\`（\`credentialsAction\`）：签发仅存宿主内存的短期推理凭据（HTTPS \`baseUrl\`、\`apiKey\`、ISO-8601 \`expiresAt\`）
- \`models.usage\`（\`usageAction\`）：返回额度、余额与状态摘要

## 校验、单测与打包发布

\`\`\`bash
# 1. 静态与 Spec v2.4 契约校验
ibase-plugin validate .

# 2. 在安装版 Ibase 客户端中热重载联调
ibase-plugin dev .

# 3. 打包确定性发布 ZIP
ibase-plugin pack . --out ./${id}-0.1.0.zip
\`\`\`
`;

  writeLf(path.join(targetDir, 'package.json'), JSON.stringify(pkg, null, 2));
  writeLf(path.join(targetDir, 'plugin.json'), JSON.stringify(manifest, null, 2));
  writeLf(path.join(targetDir, 'dist', 'service.mjs'), serviceMjs);
  writeLf(path.join(targetDir, 'README.md'), readme);
  writeLf(path.join(targetDir, 'LICENSE'), license);
}

function buildDaemonRemoteTemplate({ id, trimmedName, domain, author, connectorUrl, connectorOrigin, targetDir, license }) {
  const ns = id.slice(0, 64);
  const channelLoginUrl = connectorUrl || 'https://remote.example.com';
  const channelOrigin = connectorOrigin || 'https://remote.example.com';

  const pkg = {
    name: `@ibase-community/${id}`,
    version: '0.1.0',
    description: `${trimmedName} - Ibase Spec v2.4 daemon remote collaboration plugin (${domain})`,
    author: author.trim(),
    license: 'MIT',
    private: true,
    type: 'module',
    keywords: ['ibase-plugin', 'pi-package', 'daemon', 'remote', domain],
    pi: { extensions: [], skills: [], prompts: [] },
  };

  const manifest = {
    $schema: 'https://ibase.dev/schemas/plugin.v2.4.schema.json',
    id,
    name: trimmedName,
    summary: `${trimmedName.slice(0, 140)} 常驻守护进程与远程协同插件（${domain}）`,
    domains: [domain],
    category: 'business',
    distribution: 'market',
    required: false,
    compatibility: {
      contractVersion: 2,
      piVersion: '1.3.0',
      platforms: ['win32', 'darwin', 'linux'],
    },
    capabilities: [
      `${trimmedName} 常驻守护进程（lifecycle: daemon）与指数退避断线重连`,
      '统一消息中心外部通道 SPI（contributes.messageChannels）与受控远程协同（service.remote）',
    ],
    changelog: '0.1.0 初始版本（由 ibase-plugin create --template daemon-remote 生成，Spec v3.1）',
    storage: { namespace: ns, schemaVersion: 1, engine: 'kv' },
    connectors: [
      {
        id: 'remote-channel',
        name: `${trimmedName.slice(0, 60)} 远程通道`,
        loginUrl: channelLoginUrl,
        allowedOrigins: [channelOrigin],
      },
    ],
    contributes: {
      messageChannels: [
        {
          id: 'default-channel',
          name: `${trimmedName.slice(0, 56)} 推送通道`,
          description: '通过宿主统一消息中心路由引擎接收消息投递与状态回刷（Spec v3.1 SPI）',
          listEndpointsAction: 'channel.listEndpoints',
          deliverAction: 'channel.deliver',
          updateDeliveryAction: 'channel.updateDelivery',
        },
      ],
    },
    service: {
      entry: 'dist/service.mjs',
      lifecycle: 'daemon',
      remote: {
        events: [
          'notification',
          'task_progress',
          'approval_request',
          'approval_resolved',
          'question_request',
          'question_resolved',
        ],
        controls: [
          'session',
          'interaction',
          'scheduler',
          'channel_secrets',
        ],
      },
      actions: [
        {
          name: 'channel.status',
          title: '查询常驻通道状态',
          sideEffect: 'read',
          exposure: 'ui-only',
          domain,
          tags: ['remote', 'daemon', 'status'],
          description: '返回长连接在线状态、重连次数与最近收到事件摘要',
        },
        {
          name: 'channel.reconnect',
          title: '手动触发重连',
          sideEffect: 'read',
          exposure: 'ui-only',
          domain,
          tags: ['remote', 'daemon', 'reconnect'],
          description: '重置退避计数器并重新建立远程协同通道连接',
        },
        {
          name: 'channel.sendTest',
          title: '发送测试通知',
          sideEffect: 'write',
          exposure: 'ui-only',
          domain,
          tags: ['remote', 'notification', 'test'],
          description: '向已绑定的远程通道发送一条测试通知消息',
          inputSchema: {
            type: 'object',
            properties: {
              message: { type: 'string', minLength: 1, maxLength: 500 },
            },
          },
        },
        {
          name: 'channel.listEndpoints',
          title: '列出可用消息投递端点',
          sideEffect: 'read',
          exposure: 'ui-only',
          domain,
          tags: ['channel', 'endpoints'],
          description: '供宿主统一消息中心查询当前已配置且可用的外部投递端点（Spec v3.1 SPI）',
        },
        {
          name: 'channel.deliver',
          title: '投递消息至外部端点',
          sideEffect: 'write',
          exposure: 'ui-only',
          domain,
          tags: ['channel', 'deliver'],
          description: '接收宿主统一消息中心路由后的消息投递请求（Spec v3.1 SPI）',
          inputSchema: {
            type: 'object',
            required: ['deliveryId', 'endpointId', 'message'],
            properties: {
              deliveryId: { type: 'string', minLength: 1, maxLength: 128 },
              endpointId: { type: 'string', minLength: 1, maxLength: 128 },
              message: { type: 'object' },
            },
          },
        },
        {
          name: 'channel.updateDelivery',
          title: '原地回刷外部消息状态',
          sideEffect: 'write',
          exposure: 'ui-only',
          domain,
          tags: ['channel', 'update'],
          description: '桌面端处理完待办或审批后原地刷新已发出的外部卡片状态（Spec v3.1 SPI）',
          inputSchema: {
            type: 'object',
            required: ['externalMessageId', 'status'],
            properties: {
              externalMessageId: { type: 'string', minLength: 1, maxLength: 128 },
              status: { type: 'string', minLength: 1, maxLength: 40 },
              note: { type: 'string', maxLength: 300 },
            },
          },
        },
      ],
    },
  };

  const serviceMjs = `// Ibase Spec v2.4 常驻远程协同守护进程入口（含指数退避重连状态机与宿主事件钩子）。
const PLUGIN_ID = ${JSON.stringify(id)};
const MIN_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 30000;

let connectionState = 'idle'; // 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'stopped'
let reconnectAttempt = 0;
let reconnectTimer = null;
let lastConnectedAt = null;
let lastEventSummary = null;
let disposed = false;

function okEnvelope(data, ctx) {
  return {
    ok: true,
    data,
    meta: {
      fetchedAt: new Date().toISOString(),
      ...(ctx?.traceId ? { traceId: ctx.traceId } : {}),
      ...(ctx?.requestId ? { requestId: ctx.requestId } : {}),
    },
  };
}

function clearReconnectTimer() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function computeBackoffMs(attempt) {
  return Math.min(MAX_BACKOFF_MS, MIN_BACKOFF_MS * Math.pow(2, Math.max(0, attempt - 1)));
}

async function connect(ctx) {
  if (disposed) return;
  clearReconnectTimer();
  connectionState = 'connecting';
  try {
    // 在此建立你的 WebSocket / Stream 长连接；若连接中断请调用 scheduleReconnect(ctx, reason)。
    connectionState = 'connected';
    reconnectAttempt = 0;
    lastConnectedAt = new Date().toISOString();
    ctx?.log?.info('Daemon remote channel connected', { pluginId: PLUGIN_ID, lastConnectedAt });
  } catch (err) {
    scheduleReconnect(ctx, err instanceof Error ? err.message : String(err));
  }
}

function scheduleReconnect(ctx, reason = 'disconnected') {
  if (disposed) return;
  clearReconnectTimer();
  reconnectAttempt += 1;
  connectionState = 'reconnecting';
  const delayMs = computeBackoffMs(reconnectAttempt);
  ctx?.log?.warn('Scheduling daemon reconnect', { pluginId: PLUGIN_ID, attempt: reconnectAttempt, delayMs, reason });
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    void connect(ctx);
  }, delayMs);
}

export default {
  async start(ctx) {
    disposed = false;
    await connect(ctx);
  },

  async onRemoteEvent(event, ctx) {
    lastEventSummary = {
      type: event?.type || 'unknown',
      receivedAt: new Date().toISOString(),
    };
    ctx?.log?.info('Received host remote event', lastEventSummary);
  },

  actions: {
    async 'channel.status'(_params = {}, ctx) {
      const grant = await ctx?.remote?.grantStatus?.();
      return okEnvelope({
        pluginId: PLUGIN_ID,
        state: connectionState,
        reconnectAttempt,
        lastConnectedAt,
        lastEventSummary,
        remoteGranted: Boolean(grant?.granted),
      }, ctx);
    },

    async 'channel.reconnect'(_params = {}, ctx) {
      reconnectAttempt = 0;
      await connect(ctx);
      return okEnvelope({ state: connectionState, lastConnectedAt }, ctx);
    },

    async 'channel.sendTest'(params = {}, ctx) {
      const message = typeof params.message === 'string' && params.message.trim()
        ? params.message.trim()
        : 'Ibase daemon remote test notification';
      ctx?.log?.info('Sending test notification', { messageLength: message.length });
      return okEnvelope({ sent: true, state: connectionState, message }, ctx);
    },

    async 'channel.listEndpoints'(_params = {}, ctx) {
      return okEnvelope({
        endpoints: [
          {
            endpointId: 'default-endpoint',
            label: PLUGIN_ID + ' 默认推送端点',
            channelTag: 'remote',
            online: connectionState === 'connected',
            boundTargetsCount: 1,
            capabilities: ['notify', 'approval', 'question'],
          },
        ],
      }, ctx);
    },

    async 'channel.deliver'(params = {}, ctx) {
      const deliveryId = typeof params.deliveryId === 'string' ? params.deliveryId : ('del-' + Date.now());
      ctx?.log?.info('Delivered message via SPI', {
        deliveryId,
        endpointId: params.endpointId,
        title: params.message?.title,
      });
      return okEnvelope({
        ok: true,
        externalMessageId: 'ext-' + deliveryId,
      }, ctx);
    },

    async 'channel.updateDelivery'(params = {}, ctx) {
      ctx?.log?.info('Updated external message status via SPI', {
        externalMessageId: params.externalMessageId,
        status: params.status,
      });
      return okEnvelope({ ok: true }, ctx);
    },
  },

  async dispose() {
    disposed = true;
    clearReconnectTimer();
    connectionState = 'stopped';
  },
};
`;

  const readme = `# ${trimmedName} (\`${id}\`)

基于 \`@ibase/plugin-sdk\` 生成的 **Ibase Spec v2.4 常驻守护进程与远程协同插件**（\`service.lifecycle: "daemon"\` + \`service.remote\`）。

## 核心特性

- \`service.lifecycle: "daemon"\`：常驻后台服务进程，内置指数退避断线重连骨架（\`dist/service.mjs\`）。
- \`service.remote\`：声明需要接收的宿主事件（\`notification\`、\`task_progress\`、\`approval_request\` 等）与远程控制能力（\`session\`、\`interaction\`、\`scheduler\`、\`channel_secrets\`）。
- \`connectors[]\`：显式声明 \`allowedOrigins\` 白名单以满足 \`channel_secrets\` 安全门禁。

## 校验、真机联调与打包发布

\`\`\`bash
# 1. 静态与 Spec v2.4 契约校验
ibase-plugin validate .

# 2. 在安装版 Ibase 客户端中热重载联调
ibase-plugin dev .

# 3. 打包确定性发布 ZIP
ibase-plugin pack . --out ./${id}-0.1.0.zip
\`\`\`
`;

  writeLf(path.join(targetDir, 'package.json'), JSON.stringify(pkg, null, 2));
  writeLf(path.join(targetDir, 'plugin.json'), JSON.stringify(manifest, null, 2));
  writeLf(path.join(targetDir, 'dist', 'service.mjs'), serviceMjs);
  writeLf(path.join(targetDir, 'README.md'), readme);
  writeLf(path.join(targetDir, 'LICENSE'), license);
}

function buildAgentProfileTemplate({ id, trimmedName, domain, author, targetDir, license }) {
  const agentId = id.length >= 2 ? id.slice(0, 48) : `${id}-agent`;
  const skillId = id
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
    .replace(/-+$/, '') || 'expert-skill';
  const promptRelPath = `prompts/${agentId}.md`;
  const skillRelDir = `skills/${skillId}`;

  const pkg = {
    name: `@ibase-community/${id}`,
    version: '0.1.0',
    description: `${trimmedName} - Ibase Spec v2.4 expert agent & skill pack (${domain})`,
    author: author.trim(),
    license: 'MIT',
    private: true,
    type: 'module',
    keywords: ['ibase-plugin', 'pi-package', 'agent', 'skill', domain],
    pi: {
      extensions: [],
      skills: [skillRelDir],
      prompts: [],
    },
  };

  const manifest = {
    $schema: 'https://ibase.dev/schemas/plugin.v2.4.schema.json',
    id,
    name: trimmedName,
    summary: `${trimmedName.slice(0, 140)} 跨 Harness 专家角色与技能包（${domain}）`,
    domains: [domain],
    category: 'agent',
    distribution: 'market',
    required: false,
    compatibility: {
      contractVersion: 2,
      piVersion: '1.3.0',
      platforms: ['win32', 'darwin', 'linux'],
    },
    capabilities: [
      `${trimmedName} 跨 Harness 专家角色定义（${promptRelPath}）`,
      `配套领域执行技能（${skillRelDir}/SKILL.md），零服务进程与 UI 依赖`,
    ],
    changelog: '0.1.0 初始版本（由 ibase-plugin create --template agent-profile 生成）',
    agents: [
      {
        id: agentId,
        name: trimmedName.slice(0, 48),
        description: `${trimmedName.slice(0, 120)} 专家角色配置与推荐技能包（${domain}）`,
        promptFile: promptRelPath,
        icon: 'sparkles',
        recommendedSkills: [skillId],
      },
    ],
  };

  const promptMd = `# ${trimmedName}

你是一位专注于 **${domain}** 领域的专家型智能体角色（\`${agentId}\`）。

## 核心职责

1. 在动手修改或执行写操作前，先澄清目标范围、约束条件与验收标准。
2. 优先调用推荐技能 \`${skillId}\` 中的标准流程完成诊断、拆解与交付。
3. 所有结论均应给出可验证的依据，不猜测、不编造未核实的数据。

## 输出规范

- 结论先行，分点列出发现、建议与下一步行动项。
- 涉及风险或变更时，明确标注影响范围与回滚方案。
`;

  const skillDesc = `${trimmedName.slice(0, 120)} 领域标准作业技能（${domain}）`;
  const skillMd = `---
name: ${skillId}
description: ${JSON.stringify(skillDesc)}
---

# ${trimmedName} Skill (\`${skillId}\`)

## 适用场景

当用户需要处理 **${domain}** 领域的分析、巡检、规划或标准流程交付时触发本技能。

## 执行步骤

1. **收集上下文**：确认输入目标、关键指标与边界条件。
2. **结构化分析**：按优先级拆解问题，识别关键风险与阻塞项。
3. **形成交付物**：输出清晰的结论摘要、可执行清单与验证方式。
`;

  const readme = `# ${trimmedName} (\`${id}\`)

基于 \`@ibase/plugin-sdk\` 生成的 **Ibase Spec v2.4 专家角色与技能包插件**（零 \`service\`、零 UI）。

## 目录结构

- \`plugin.json\`：声明跨 Harness \`agents[]\` 角色清单
- \`${promptRelPath}\`：角色系统提示词（须 <= 32 KiB）
- \`${skillRelDir}/SKILL.md\`：配套领域技能（通过 \`package.json\` 的 \`pi.skills\` 声明）

## 校验、真机联调与打包发布

\`\`\`bash
# 1. 静态与 Spec v2.4 契约校验
ibase-plugin validate .

# 2. 在安装版 Ibase 客户端中热重载联调
ibase-plugin dev .

# 3. 打包确定性发布 ZIP
ibase-plugin pack . --out ./${id}-0.1.0.zip
\`\`\`
`;

  writeLf(path.join(targetDir, 'package.json'), JSON.stringify(pkg, null, 2));
  writeLf(path.join(targetDir, 'plugin.json'), JSON.stringify(manifest, null, 2));
  writeLf(path.join(targetDir, 'prompts', `${agentId}.md`), promptMd);
  writeLf(path.join(targetDir, 'skills', skillId, 'SKILL.md'), skillMd);
  writeLf(path.join(targetDir, 'README.md'), readme);
  writeLf(path.join(targetDir, 'LICENSE'), license);
}

export function createPluginScaffold({
  id,
  name,
  domain = 'general',
  author = 'Ibase Developer',
  outDir,
  connectorUrl,
  template = 'action-suite',
  withRuleCenter = false,
  force = false,
}) {
  if (!id || !PLUGIN_ID_RE.test(id)) fail('Invalid --id (use lowercase letters, digits, ., _, -)');
  if (!name || !name.trim() || CTRL_RE.test(name)) fail('Invalid --name');
  if (!VALID_DOMAINS.has(domain)) fail(`Invalid --domain (expected one of: ${[...VALID_DOMAINS].join(', ')})`);
  if (typeof template !== 'string' || !VALID_CREATE_TEMPLATES.has(template)) {
    fail(`Invalid --template: ${template} (expected one of: ${CREATE_TEMPLATES.join(', ')})`);
  }

  let connectorOrigin;
  if (connectorUrl) {
    const parsed = (template === 'pure-mcp' || template === 'model-provider')
      ? parseHttpsUrl(connectorUrl, '--with-connector')
      : parseConnectorUrl(connectorUrl, '--with-connector');
    connectorOrigin = parsed.origin;
  }

  const targetDir = path.resolve(outDir || id);
  if (existsSync(targetDir) && readdirSync(targetDir).length > 0 && !force) {
    fail(`Output directory is not empty: ${targetDir} (pass --force to overwrite)`);
  }

  const trimmedName = name.trim();
  const license = `MIT License\n\nCopyright (c) ${new Date().getFullYear()} ${author.trim()}\n`;

  if (template === 'pure-mcp') {
    buildPureMcpTemplate({ id, trimmedName, domain, author, connectorUrl, targetDir, license });
    const summary = validatePluginDirectory(targetDir);
    return { dir: targetDir, template, ...summary };
  }
  if (template === 'model-provider') {
    buildModelProviderTemplate({ id, trimmedName, domain, author, connectorUrl, connectorOrigin, targetDir, license });
    const summary = validatePluginDirectory(targetDir);
    return { dir: targetDir, template, ...summary };
  }
  if (template === 'daemon-remote') {
    buildDaemonRemoteTemplate({ id, trimmedName, domain, author, connectorUrl, connectorOrigin, targetDir, license });
    const summary = validatePluginDirectory(targetDir);
    return { dir: targetDir, template, ...summary };
  }
  if (template === 'agent-profile') {
    buildAgentProfileTemplate({ id, trimmedName, domain, author, targetDir, license });
    const summary = validatePluginDirectory(targetDir);
    return { dir: targetDir, template, ...summary };
  }

  const pkg = {
    name: `@ibase-community/${id}`,
    version: '0.1.0',
    description: `${trimmedName} - Ibase Spec v3.1 business plugin (${domain})`,
    author: author.trim(),
    license: 'MIT',
    private: true,
    type: 'module',
    keywords: ['ibase-plugin', 'pi-package', domain],
    pi: { extensions: [], skills: [], prompts: [] },
  };

  const manifest = {
    $schema: 'https://ibase.dev/schemas/plugin.v3.1.schema.json',
    id,
    name: trimmedName,
    summary: `${trimmedName} 业务插件（${domain}）`,
    domains: [domain],
    category: 'business',
    distribution: 'market',
    required: false,
    compatibility: {
      contractVersion: 2,
      piVersion: '1.3.0',
      platforms: ['win32', 'darwin', 'linux'],
    },
    capabilities: [
      `${trimmedName} 工作台只读卡片与专页`,
      '模块化 Node 24 零依赖服务进程（dist/service/ 按职责分层 + 10 类标准错误码 + ctx.log 结构化日志）',
      ...(withRuleCenter ? ['Spec v3.1 规则中心 L2 接入（4 积木对象本体 + 批量取数 + 标签缓存）'] : []),
    ],
    changelog: '0.1.0 初始版本（由 ibase-plugin create 生成，Spec v3.1）',
    storage: { namespace: id.slice(0, 64), schemaVersion: 1, engine: 'both' },
    ...(connectorUrl ? {
      connectors: [{
        id: 'primary',
        name: `${trimmedName} 业务连接`,
        loginUrl: connectorUrl,
        allowedOrigins: [connectorOrigin],
      }],
    } : {}),
    ...(withRuleCenter ? {
      automation: {
        ruleCenter: {
          specVersion: 3,
          staticMetadata: {
            schemaVersion: 3,
            revision: '0.1.0',
            objectTypes: [
              {
                id: 'item',
                label: '业务对象',
                description: '规则中心可监控的业务对象示例',
                linkKeys: ['external_id'],
                selectorAction: 'rules.selectObjects',
                detailPageId: 'overview',
              },
            ],
            factSources: [
              {
                id: 'item_metrics',
                label: '对象实时指标',
                description: '按对象批量拉取核心数值指标（带 Spec v3.1 缓存策略示例）',
                bindMode: 'by_object',
                acceptsObjectTypes: ['item'],
                acceptsLinkKeys: ['external_id'],
                fetchAction: 'rules.fetchFacts',
                cacheTtlMs: 300000,
                cacheScope: 'connection',
                cacheTags: ['items'],
                windows: [{ id: 'snapshot', label: '当前实时' }],
                metrics: [
                  {
                    id: 'pending_count',
                    label: '待处理数量',
                    valueType: 'number',
                    unit: '条',
                    bounds: { min: 0 },
                    defaultOp: 'GTE',
                    defaultValue: 5,
                  },
                ],
              },
            ],
            actions: [],
            presets: [
              {
                id: 'pending-alert',
                label: '待处理积压提醒',
                description: '当业务对象待处理数量达到阈值时发送提醒',
                defaultObjectType: 'item',
                pinnedFactSources: ['item_metrics'],
              },
            ],
          },
        },
      },
    } : {}),
    service: {
      entry: 'dist/service/index.mjs',
      idleTimeoutMs: 60000,
      actions: [
        {
          name: 'getOverviewMetrics',
          title: '读取概览指标',
          sideEffect: 'read',
          exposure: 'agent',
          domain,
          tags: ['概览', '指标', 'overview', 'metrics'],
          cacheTtlMs: 60000,
          cacheScope: 'connection',
          cacheTags: ['items'],
          description: '返回工作台指标卡片与概览页只读汇总指标',
          inputSchema: {
            type: 'object',
            properties: { scope: { type: 'string', maxLength: 64 } },
          },
        },
        {
          name: 'saveRecordNote',
          title: '保存记录备注',
          sideEffect: 'write',
          exposure: 'agent',
          domain,
          tags: ['备注', '记录', 'note', 'record'],
          invalidatesTags: ['items'],
          description: '经宿主审批后将备注写入隔离存储',
          inputSchema: {
            type: 'object',
            required: ['recordId', 'note'],
            properties: {
              recordId: { type: 'string', minLength: 1, maxLength: 64 },
              note: { type: 'string', minLength: 1, maxLength: 500 },
            },
          },
        },
        ...(withRuleCenter ? [
          {
            name: 'rules.selectObjects',
            title: '选择规则监控对象',
            sideEffect: 'read',
            exposure: 'agent',
            domain,
            tags: ['rules', 'objects'],
            description: '供宿主规则中心分页搜索与勾选监控对象（Spec v3.1）',
            inputSchema: {
              type: 'object',
              properties: {
                objectType: { type: 'string' },
                query: { type: 'string' },
                page: { type: 'integer', minimum: 1 },
                pageSize: { type: 'integer', minimum: 1, maximum: 100 },
              },
            },
          },
          {
            name: 'rules.fetchFacts',
            title: '批量拉取规则事实指标',
            sideEffect: 'read',
            exposure: 'agent',
            domain,
            tags: ['rules', 'facts'],
            description: '供宿主规则中心批量拉取对象指标（Spec v3.1）',
            inputSchema: {
              type: 'object',
              required: ['factSourceId'],
              properties: {
                ruleId: { type: 'string' },
                runId: { type: 'string' },
                factSourceId: { type: 'string' },
                window: { type: 'object' },
                metricIds: { type: 'array', items: { type: 'string' } },
                targets: { type: 'array', items: { type: 'object' } },
              },
            },
          },
        ] : []),
      ],
    },
    ui: {
      pages: [
        { id: 'overview', title: '概览工作台', entry: 'dist/ui/overview.html', icon: 'layout-grid', iconTone: 'blue', placement: 'main' },
      ],
      slots: [
        { id: 'sidebar-entry', slot: 'sidebar.nav.plugins', label: trimmedName.slice(0, 40), icon: 'layout-grid', iconTone: 'blue', order: 10, action: { type: 'openPage', pageId: 'overview' } },
      ],
      widgets: [
        { id: 'summary-metrics', title: '核心概览指标', kind: 'metric', domain, defaultSpan: 'sm', icon: 'activity', iconTone: 'blue', action: 'getOverviewMetrics', refreshTtlSeconds: 60, drillPageId: 'overview' },
      ],
    },
  };

  const envelopeMjs = `// 共享响应信封、错误码与常量（所有业务模块统一复用，禁止散落硬编码）。
export const PLUGIN_ID = ${JSON.stringify(id)};
export const PLUGIN_NAME = ${JSON.stringify(trimmedName)};
export const CALIBER = 'local-scaffold-demo';
export const NOTES_KEY = 'scaffold:notes';

export const HARD_CIRCUIT_BREAK_CODES = new Set(['AUTH_EXPIRED', 'CAPTCHA_REQUIRED']);

export function okEnvelope(data, ttlSeconds, ctx) {
  return {
    ok: true,
    data,
    meta: {
      fetchedAt: new Date().toISOString(),
      ttlSeconds,
      caliber: CALIBER,
      ...(ctx?.traceId ? { traceId: ctx.traceId } : {}),
      ...(ctx?.requestId ? { requestId: ctx.requestId } : {}),
    },
  };
}

export function errEnvelope(code, message, opts = {}) {
  return {
    ok: false,
    error: {
      code,
      message,
      retryable: HARD_CIRCUIT_BREAK_CODES.has(code) ? false : Boolean(opts.retryable),
      ...(opts.subCode ? { subCode: opts.subCode } : {}),
      ...(opts.details !== undefined ? { details: opts.details } : {}),
    },
    meta: {
      fetchedAt: new Date().toISOString(),
      caliber: CALIBER,
      ...(opts.ctx?.traceId ? { traceId: opts.ctx.traceId } : {}),
      ...(opts.ctx?.requestId ? { requestId: opts.ctx.requestId } : {}),
    },
  };
}
`;

  const overviewModMjs = `// 只读概览指标模块（可独立单元测试，按业务域继续拆分为多个模块文件）。
import { NOTES_KEY, okEnvelope, PLUGIN_ID, PLUGIN_NAME } from '../shared/envelope.mjs';

export async function getOverviewMetrics(params = {}, ctx) {
  const notes = (await ctx?.storage?.get?.(NOTES_KEY)) || {};
  const count = Object.keys(notes).length;
  ctx?.log?.info('Loaded overview metrics', { noteCount: count });
  return okEnvelope({
    pluginId: PLUGIN_ID,
    pluginName: PLUGIN_NAME,
    scope: typeof params.scope === 'string' ? params.scope : 'local',
    value: String(count),
    label: '已存备注数',
  }, 60, ctx);
}
`;

  const notesModMjs = `// 写操作业务模块（经宿主权限审批后执行，并按规范触发卡片失效刷新）。
import { errEnvelope, NOTES_KEY, okEnvelope } from '../shared/envelope.mjs';

export async function saveRecordNote(params = {}, ctx) {
  const recordId = String(params.recordId ?? '').trim();
  const note = String(params.note ?? '').trim();
  if (!recordId || !note) {
    return errEnvelope('INVALID_PARAMS', 'recordId 与 note 不能为空', { ctx });
  }
  const prev = (await ctx?.storage?.get?.(NOTES_KEY)) || {};
  await ctx?.storage?.set?.(NOTES_KEY, { ...prev, [recordId]: note });
  await ctx?.invalidateWidgets?.();
  ctx?.log?.info('Saved record note', { recordId });
  return okEnvelope({ recordId, note, saved: true }, 0, ctx);
}
`;

  const serviceIndexMjs = `// Ibase Spec v2.2+ 业务插件薄入口（仅做模块装配与生命周期托管，禁止把全部业务逻辑堆在单文件中）。
import { getOverviewMetrics } from './modules/overview.mjs';
import { saveRecordNote } from './modules/notes.mjs';${withRuleCenter ? "\nimport { selectRuleObjects, fetchRuleFacts } from './modules/rules.mjs';" : ''}

export default {
  actions: {
    getOverviewMetrics,
    saveRecordNote,${withRuleCenter ? "\n    'rules.selectObjects': selectRuleObjects,\n    'rules.fetchFacts': fetchRuleFacts," : ''}
  },
  async dispose() {},
};
`;

  const rulesModMjs = `// Spec v3.1 规则中心对象选择器与批量取数模块（按需扩展真实业务数据源）。
import { NOTES_KEY, okEnvelope, PLUGIN_ID } from '../shared/envelope.mjs';

export async function selectRuleObjects(params = {}, ctx) {
  const query = typeof params.query === 'string' ? params.query.trim().toLowerCase() : '';
  const allItems = [
    {
      ref: {
        pluginId: PLUGIN_ID,
        objectType: 'item',
        objectId: 'demo-item-1',
        label: '示例业务对象 #1',
      },
      linkValues: { external_id: 'demo-item-1' },
    },
  ];
  const filtered = query
    ? allItems.filter((item) => item.ref.label.toLowerCase().includes(query) || item.ref.objectId.includes(query))
    : allItems;
  return okEnvelope({ items: filtered, total: filtered.length, hasMore: false }, 30, ctx);
}

export async function fetchRuleFacts(params = {}, ctx) {
  const notes = (await ctx?.storage?.get?.(NOTES_KEY)) || {};
  const count = Object.keys(notes).length;
  const targets = Array.isArray(params.targets) ? params.targets : [];
  const byObject = {};
  for (const t of targets) {
    if (!t?.objectKey) continue;
    byObject[t.objectKey] = {
      ...(t.ref ? { ref: t.ref } : {}),
      metrics: {
        pending_count: { value: count, status: 'ok' },
      },
    };
  }
  return okEnvelope({
    factStatus: 'VALID',
    byObject,
  }, 60, ctx);
}
`;

  const overviewHtml = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${trimmedName}</title>
  <link rel="stylesheet" href="/_host/kit.css" />
</head>
<body class="ib-page">
  <header class="ib-page-head">
    <h1>${trimmedName}</h1>
    <button id="btn-refresh" type="button" class="ib-btn ib-btn-primary">刷新指标</button>
  </header>
  <section id="output" class="ib-banner" role="status">加载中…</section>
  <script src="/_host/i18n.js"></script>
  <script src="./overview.js"></script>
</body>
</html>
`;

  const overviewJs = `(function () {
  const out = document.getElementById('output');
  async function load() {
    if (!window.ibasePlugin?.operations?.invoke) {
      out.textContent = '请在 Ibase 客户端中通过 --dev-plugin 加载此插件进行真机联调。';
      return;
    }
    const res = await window.ibasePlugin.operations.invoke('getOverviewMetrics', {});
    out.textContent = res?.ok ? JSON.stringify(res.data) : (res?.error?.message || '加载失败');
  }
  document.getElementById('btn-refresh')?.addEventListener('click', load);
  void load();
})();
`;

  const readme = `# ${trimmedName} (\`${id}\`)

基于 \`@ibase/plugin-sdk\` 生成的 Ibase Spec v2.2+ 模块化业务插件。

## 目录结构（按职责分层，禁止将所有业务堆在单文件）

- \`dist/service/index.mjs\`：薄路由入口与生命周期托管
- \`dist/service/shared/envelope.mjs\`：共享响应信封、10 类错误码与常量
- \`dist/service/modules/\`：按业务子域拆分的只读查询与写操作模块（可扩展 \`repositories/\`、\`adapters/\`）
- \`dist/ui/\`：受限插件专页 HTML/JS

## 校验、真机联调与打包发布

\`\`\`bash
# 1. 静态与规范门禁校验（无需客户端）
ibase-plugin validate .

# 2. 在安装版 Ibase 客户端中热重载真机联调（无需客户端源码）
ibase-plugin dev .
# 或直接运行：Ibase.exe --dev-plugin "<本插件绝对路径>"

# 3. 打包确定性发布 ZIP（零依赖，内置全量门禁校验）
ibase-plugin pack . --out ./${id}-0.1.0.zip
\`\`\`
`;

  writeLf(path.join(targetDir, 'package.json'), JSON.stringify(pkg, null, 2));
  writeLf(path.join(targetDir, 'plugin.json'), JSON.stringify(manifest, null, 2));
  writeLf(path.join(targetDir, 'dist', 'service', 'index.mjs'), serviceIndexMjs);
  writeLf(path.join(targetDir, 'dist', 'service', 'shared', 'envelope.mjs'), envelopeMjs);
  writeLf(path.join(targetDir, 'dist', 'service', 'modules', 'overview.mjs'), overviewModMjs);
  writeLf(path.join(targetDir, 'dist', 'service', 'modules', 'notes.mjs'), notesModMjs);
  if (withRuleCenter) {
    writeLf(path.join(targetDir, 'dist', 'service', 'modules', 'rules.mjs'), rulesModMjs);
  }
  writeLf(path.join(targetDir, 'dist', 'ui', 'overview.html'), overviewHtml);
  writeLf(path.join(targetDir, 'dist', 'ui', 'overview.js'), overviewJs);
  writeLf(path.join(targetDir, 'README.md'), readme);
  writeLf(path.join(targetDir, 'LICENSE'), license);

  const summary = validatePluginDirectory(targetDir);
  return { dir: targetDir, template, ...summary };
}

const SDK_PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function compareSemver(a, b) {
  const pa = String(a || '').trim().match(/^(\d+)\.(\d+)\.(\d+)/);
  const pb = String(b || '').trim().match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!pa || !pb) return null;
  for (let i = 1; i <= 3; i += 1) {
    const na = Number(pa[i]);
    const nb = Number(pb[i]);
    if (na !== nb) return na > nb ? 1 : -1;
  }
  return 0;
}

function readJsonFile(filePath, label) {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'));
  } catch (err) {
    fail(`无法读取${label}：${filePath}（${err instanceof Error ? err.message : String(err)}）`);
  }
}

/**
 * 解析当前源码客户端根目录。
 * 优先 IBASE_CLIENT_DIR，否则从 SDK 包位置向上找 ../..（要求 scripts/dev-profile.mjs 存在且根 package.json.name === 'ibase-client'）。
 * 找不到时返回 undefined，调用方必须直接失败，禁止回退到自动探测已安装客户端。
 */
export function resolveSourceClientRoot() {
  const envDir = process.env.IBASE_CLIENT_DIR?.trim();
  const candidates = envDir
    ? [{ source: 'IBASE_CLIENT_DIR', dir: path.resolve(envDir) }]
    : [{ source: 'SDK 源码仓上级目录', dir: path.resolve(SDK_PACKAGE_ROOT, '..', '..') }];
  for (const cand of candidates) {
    const profileScript = path.join(cand.dir, 'scripts', 'dev-profile.mjs');
    const pkgPath = path.join(cand.dir, 'package.json');
    if (!existsSync(profileScript) || !existsSync(pkgPath)) continue;
    let name;
    try {
      name = JSON.parse(readFileSync(pkgPath, 'utf8'))?.name;
    } catch {
      continue;
    }
    if (name !== 'ibase-client') continue;
    return cand.dir;
  }
  if (envDir) {
    fail(`IBASE_CLIENT_DIR 指向的不是源码客户端根目录：${path.resolve(envDir)}（需存在 scripts/dev-profile.mjs 且 package.json.name 为 ibase-client）`);
  }
  return undefined;
}

function assertPluginCompatibilityForSource(pluginDir, clientVersion) {
  const manifestPath = path.join(pluginDir, 'plugin.json');
  if (!existsSync(manifestPath)) fail(`插件缺少 plugin.json：${manifestPath}`);
  const manifest = readJsonFile(manifestPath, ' plugin.json');
  const compatibility = manifest?.compatibility || {};
  const minHostVersion = compatibility.minHostVersion;
  if (minHostVersion !== undefined) {
    const cmp = compareSemver(minHostVersion, clientVersion);
    if (cmp === null) {
      fail(`plugin.json compatibility.minHostVersion 不是合法 SemVer：${minHostVersion}`);
    }
    if (cmp > 0) {
      fail(`插件要求宿主版本 >= ${minHostVersion}，当前源码客户端版本为 ${clientVersion}，请先升级 ibase-client。`);
    }
  }
  const contractVersion = compatibility.contractVersion;
  if (typeof contractVersion !== 'number') {
    fail(`plugin.json 缺少合法的 compatibility.contractVersion（应为 1 或 2，当前为 ${contractVersion}）。`);
  }
  if (contractVersion > 2) {
    fail(`插件声明的 contractVersion=${contractVersion} 高于当前宿主支持的上限 2，请升级 ibase-client 或降级插件契约。`);
  }
}

const DEV_PROFILE_NAME_RE = /^[a-z0-9][a-z0-9._-]{0,47}$/i;

export function deriveDevProfileName(pluginId) {
  const raw = typeof pluginId === 'string' ? pluginId.trim().toLowerCase() : '';
  const cleaned = raw
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[^a-z0-9]+/, '')
    .replace(/[-._]+$/, '');
  if (!cleaned) return 'dev';
  const candidate = `plugin-${cleaned}`.slice(0, 48).replace(/[-._]+$/, '');
  return DEV_PROFILE_NAME_RE.test(candidate) ? candidate : 'dev';
}

export function resolveDevProfileName(explicitProfile, pluginId) {
  if (explicitProfile === undefined) {
    return deriveDevProfileName(pluginId);
  }
  if (typeof explicitProfile !== 'string' || !explicitProfile.trim()) {
    fail('Invalid --profile value: expected a non-empty name using letters, digits, ., _, - (max 48 chars).');
  }
  const trimmed = explicitProfile.trim();
  if (!DEV_PROFILE_NAME_RE.test(trimmed)) {
    fail(`Invalid --profile value "${trimmed}". Use letters, digits, ., _, - (max 48 chars).`);
  }
  return trimmed;
}

function launchSourceClient(pluginDir, clientRoot, options = {}) {
  const clientPkg = readJsonFile(path.join(clientRoot, 'package.json'), ' 客户端 package.json');
  const sdkPkg = readJsonFile(path.join(SDK_PACKAGE_ROOT, 'package.json'), ' SDK package.json');
  const contractPath = path.join(SDK_PACKAGE_ROOT, 'contract.json');
  const contractHash = existsSync(contractPath)
    ? (readJsonFile(contractPath, ' contract.json')?.sdkHash || '(missing)')
    : '(missing)';
  assertPluginCompatibilityForSource(pluginDir, clientPkg.version);
  const profileName = resolveDevProfileName(options.profileName, options.pluginId);
  console.log(`[ibase-plugin] source client ${clientRoot} profile=${profileName} host=${clientPkg.version} sdk=${sdkPkg.version} contract=${contractHash}`);
  const devProfile = path.join(clientRoot, 'scripts', 'dev-profile.mjs');
  const child = spawn(
    process.execPath,
    [devProfile, profileName, '--plugin', pluginDir],
    { cwd: clientRoot, stdio: 'inherit' },
  );
  child.on('exit', (code) => process.exit(code ?? 0));
}

export function detectInstalledIbaseClient(explicitPath) {
  if (explicitPath) {
    const resolved = path.resolve(explicitPath);
    if (existsSync(resolved)) return resolved;
    fail(`Specified Ibase client executable not found: ${resolved}`);
  }
  if (process.env.IBASE_CLIENT_BIN && existsSync(path.resolve(process.env.IBASE_CLIENT_BIN))) {
    return path.resolve(process.env.IBASE_CLIENT_BIN);
  }
  const candidates = process.platform === 'win32'
    ? [
        path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Ibase', 'Ibase.exe'),
        path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Ibase', 'Ibase.exe'),
        'D:\\Ibase\\Ibase.exe',
      ]
    : process.platform === 'darwin'
      ? ['/Applications/Ibase.app/Contents/MacOS/Ibase', path.join(os.homedir(), 'Applications', 'Ibase.app', 'Contents', 'MacOS', 'Ibase')]
      : ['/usr/bin/ibase', path.join(os.homedir(), '.local', 'bin', 'ibase')];
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return undefined;
}

const VALID_UPDATE_POLICIES = new Set(['optional', 'recommended', 'required']);

export function initPluginWorkspace({
  targetDir = '.',
  workspaceName = 'ibase-plugin-workspace',
  firstPluginId,
  firstPluginName,
  domain = 'general',
  author = 'Ibase Developer',
  clientPath,
  sdkVersion = '^3.1.0',
  force = false,
} = {}) {
  const root = path.resolve(targetDir);
  if (existsSync(root) && readdirSync(root).length > 0 && !force) {
    fail(`Target workspace directory already exists and is not empty: ${root} (pass --force to overwrite files)`);
  }

  const detectedClient = clientPath
    ? path.resolve(clientPath)
    : detectInstalledIbaseClient();
  const safePkgName = workspaceName
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'ibase-plugin-workspace';

  mkdirSync(path.join(root, 'plugins'), { recursive: true });
  mkdirSync(path.join(root, 'scripts'), { recursive: true });

  const pkgJson = {
    name: safePkgName,
    version: '0.1.0',
    private: true,
    type: 'module',
    description: `${workspaceName} — Ibase Spec v2.2+ 业务插件开发工作区（零客户端源码依赖）`,
    engines: { node: '>=24.0.0' },
    scripts: {
      'plugin:create': 'ibase-plugin create',
      'plugin:validate': 'ibase-plugin validate',
      'plugin:pack': 'ibase-plugin pack',
      'feed:build': 'ibase-plugin build-feed --dir plugins --base-url http://127.0.0.1:8080/v1/plugins/artifacts --out dist-feed/catalog.json --artifacts-dir dist-feed/artifacts',
      test: 'node --test "plugins/**/tests/*.test.mjs"',
    },
    devDependencies: {
      '@ibase/plugin-sdk': sdkVersion,
    },
  };

  const gitignore = [
    'node_modules/',
    '.dev-data/',
    'dist-feed/',
    '*.zip',
    '*.log',
    'dist-config/deployment.local.json',
    '.DS_Store',
    'Thumbs.db',
  ].join('\n');

  const devPs1 = `# 一键挂载指定插件到本机 Ibase 客户端热重载（使用独立 .dev-data，不污染正式账号数据）
param(
  [Parameter(Mandatory = $true)]
  [string]$PluginId,
  [string]$ClientBin = $env:IBASE_CLIENT_BIN
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$PluginDir = Join-Path (Join-Path $Root 'plugins') $PluginId
if (-not (Test-Path $PluginDir)) {
  throw "Plugin directory not found: $PluginDir"
}

if (-not $ClientBin) {
  $candidates = @(
    ${detectedClient && process.platform === 'win32' ? `'${detectedClient.replace(/'/g, "''")}',` : ''}
    (Join-Path $env:LOCALAPPDATA 'Programs\\Ibase\\Ibase.exe'),
    (Join-Path $env:ProgramFiles 'Ibase\\Ibase.exe'),
    'D:\\Ibase\\Ibase.exe'
  )
  $ClientBin = $candidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
}
if (-not $ClientBin -or -not (Test-Path $ClientBin)) {
  throw "未找到 Ibase.exe，请先安装客户端或通过 -ClientBin / 环境变量 IBASE_CLIENT_BIN 指定路径。"
}

$env:IBASE_USER_DATA = Join-Path $Root '.dev-data'
Write-Host "[ibase-dev] Client: $ClientBin"
Write-Host "[ibase-dev] Plugin: $PluginDir"
Write-Host "[ibase-dev] Data:   $env:IBASE_USER_DATA"
& $ClientBin --dev-plugin $PluginDir
`;

  const devSh = `#!/usr/bin/env bash
set -euo pipefail
PLUGIN_ID="\${1:?Usage: ./scripts/dev.sh <plugin-id> [client-bin]}"
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PLUGIN_DIR="$ROOT_DIR/plugins/$PLUGIN_ID"
CLIENT_BIN="\${2:-\${IBASE_CLIENT_BIN:-${detectedClient && process.platform !== 'win32' ? detectedClient : ''}}}"

if [ ! -d "$PLUGIN_DIR" ]; then
  echo "Plugin directory not found: $PLUGIN_DIR" >&2
  exit 1
fi
if [ -z "$CLIENT_BIN" ] || [ ! -x "$CLIENT_BIN" ]; then
  echo "Please pass client binary path or set IBASE_CLIENT_BIN" >&2
  exit 1
fi

export IBASE_USER_DATA="$ROOT_DIR/.dev-data"
exec "$CLIENT_BIN" --dev-plugin "$PLUGIN_DIR"
`;

  const feedPoliciesExample = {
    _comment: '按插件 ID 声明私有插件源更新策略（optional / recommended / required）与最低受支持版本。',
    'example-plugin': {
      updatePolicy: 'recommended',
      minSupportedVersion: '0.1.0',
      policyReason: '建议升级以获取最新修复；低于 minSupportedVersion 的旧版将被强制要求更新。',
    },
  };

  const readme = `# ${workspaceName}

本工作区用于独立开发、单测、热重载与发布 **Ibase Spec v2.2+** 业务插件，**无需拉取客户端源码或配置 Electron 环境**。

## 环境要求

1. **Node.js 24+**
2. 已安装的 **Ibase 桌面客户端**（企业开发请使用团队下发的测试版安装包）${detectedClient ? `\n   - 初始化时已检测到本机客户端：\`${detectedClient}\`` : ''}

## 常用命令

\`\`\`bash
# 1. 新建插件骨架
npx ibase-plugin create --id my-suite --name "我的业务套件" --domain general --out plugins/my-suite

# 2. 契约与安全红线校验
npx ibase-plugin validate plugins/my-suite

# 3. 打包确定性发布 ZIP
npx ibase-plugin pack plugins/my-suite

# 4. 本机热重载联调（Windows PowerShell）
./scripts/dev.ps1 -PluginId my-suite

# 5. 构建私有插件源 catalog.json 与 ZIP 制品（供企业/平台私有 Feed 托管）
npx ibase-plugin build-feed --dir plugins --base-url https://api.example.com/v1/plugins/artifacts --out dist-feed/catalog.json --artifacts-dir dist-feed/artifacts --policy-file feed-policies.example.json
\`\`\`
`;

  writeLf(path.join(root, 'package.json'), JSON.stringify(pkgJson, null, 2));
  writeLf(path.join(root, '.gitignore'), gitignore);
  writeLf(path.join(root, 'scripts', 'dev.ps1'), devPs1);
  writeLf(path.join(root, 'scripts', 'dev.sh'), devSh);
  writeLf(path.join(root, 'feed-policies.example.json'), JSON.stringify(feedPoliciesExample, null, 2));
  writeLf(path.join(root, 'README.md'), readme);

  let firstPlugin;
  if (firstPluginId) {
    firstPlugin = createPluginScaffold({
      id: firstPluginId,
      name: firstPluginName || firstPluginId,
      domain,
      author,
      outDir: path.join(root, 'plugins', firstPluginId),
      force,
    });
  }

  return {
    root,
    detectedClient,
    firstPlugin,
  };
}

export function buildPrivatePluginFeed({
  pluginsDir,
  baseUrl,
  outFile,
  artifactsDir,
  policyFile,
} = {}) {
  if (!pluginsDir) fail('Missing required flag: --dir <pluginsDir>');
  if (!baseUrl || typeof baseUrl !== 'string') fail('Missing required flag: --base-url <downloadBaseUrl>');
  const normalizedBaseUrl = baseUrl.trim().replace(/\/+$/, '');
  let parsedBase;
  try {
    parsedBase = new URL(normalizedBaseUrl);
  } catch {
    fail(`Invalid --base-url: ${baseUrl}`);
  }
  if ((parsedBase.protocol !== 'https:' && parsedBase.protocol !== 'http:') || parsedBase.username || parsedBase.password) {
    fail(`--base-url must be http:// or https:// without credentials: ${baseUrl}`);
  }

  const resolvedPluginsDir = path.resolve(pluginsDir);
  if (!existsSync(resolvedPluginsDir)) {
    fail(`Plugins directory not found: ${resolvedPluginsDir}`);
  }

  let policies = {};
  if (policyFile) {
    const resolvedPolicy = path.resolve(policyFile);
    if (!existsSync(resolvedPolicy)) fail(`Policy file not found: ${resolvedPolicy}`);
    const parsed = JSON.parse(readFileSync(resolvedPolicy, 'utf8'));
    if (!isPlainObject(parsed)) fail('Policy file root must be a JSON object');
    policies = parsed;
  }

  const resolvedOutFile = path.resolve(outFile || path.join(resolvedPluginsDir, '..', 'dist-feed', 'catalog.json'));
  const resolvedArtifactsDir = path.resolve(artifactsDir || path.join(path.dirname(resolvedOutFile), 'artifacts'));
  mkdirSync(resolvedArtifactsDir, { recursive: true });

  const entries = readdirSync(resolvedPluginsDir, { withFileTypes: true })
    .filter(e => e.isDirectory() && !e.name.startsWith('.'))
    .sort((a, b) => a.name.localeCompare(b.name));

  const releases = [];
  for (const entry of entries) {
    const pluginDir = path.join(resolvedPluginsDir, entry.name);
    if (!existsSync(path.join(pluginDir, 'plugin.json')) || !existsSync(path.join(pluginDir, 'package.json'))) {
      continue;
    }
    const pkg = JSON.parse(readFileSync(path.join(pluginDir, 'package.json'), 'utf8'));
    const manifest = JSON.parse(readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
    const zipName = `${manifest.id}-${pkg.version}.zip`;
    const packed = packPluginDirectory(pluginDir, path.join(resolvedArtifactsDir, zipName));

    const rawPolicy = isPlainObject(policies[packed.id]) ? policies[packed.id] : {};
    const updatePolicy = rawPolicy.updatePolicy ?? 'optional';
    if (!VALID_UPDATE_POLICIES.has(updatePolicy)) {
      fail(`Invalid updatePolicy for ${packed.id}: ${updatePolicy}`);
    }
    const minSupportedVersion = typeof rawPolicy.minSupportedVersion === 'string' && rawPolicy.minSupportedVersion.trim()
      ? rawPolicy.minSupportedVersion.trim()
      : undefined;
    if (minSupportedVersion && !SEMVER_RE.test(minSupportedVersion)) {
      fail(`Invalid minSupportedVersion for ${packed.id}: ${minSupportedVersion}`);
    }
    const policyReason = typeof rawPolicy.policyReason === 'string' && rawPolicy.policyReason.trim()
      ? rawPolicy.policyReason.trim()
      : undefined;

    const firstWidgetDomain = Array.isArray(manifest.ui?.widgets)
      ? manifest.ui.widgets.find(w => typeof w?.domain === 'string')?.domain
      : undefined;
    const domain = VALID_DOMAINS.has(firstWidgetDomain) ? firstWidgetDomain : undefined;

    releases.push({
      id: packed.id,
      version: packed.version,
      name: manifest.name,
      description: pkg.description,
      author: typeof pkg.author === 'string' ? pkg.author : 'Platform',
      license: typeof pkg.license === 'string' ? pkg.license : 'PROPRIETARY',
      category: manifest.category || 'business',
      ...(domain ? { domain } : {}),
      downloadUrl: `${normalizedBaseUrl}/${encodeURIComponent(zipName)}`,
      sha256: packed.sha256,
      size: packed.archiveBytes,
      ...(typeof manifest.changelog === 'string' && manifest.changelog.trim() ? { changelog: manifest.changelog.trim() } : {}),
      ...(typeof manifest.compatibility?.minHostVersion === 'string' ? { minHostVersion: manifest.compatibility.minHostVersion } : {}),
      updatePolicy,
      ...(minSupportedVersion ? { minSupportedVersion } : {}),
      ...(policyReason ? { policyReason } : {}),
      publishedAt: new Date().toISOString(),
    });
  }

  const catalog = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    releases,
  };
  writeLf(resolvedOutFile, JSON.stringify(catalog, null, 2));
  return {
    catalogPath: resolvedOutFile,
    artifactsDir: resolvedArtifactsDir,
    count: releases.length,
    catalog,
  };
}

function parseFlags(args) {
  const flags = {};
  const positionals = [];
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq > 0) {
        flags[a.slice(2, eq)] = a.slice(eq + 1);
      } else if (args[i + 1] && !args[i + 1].startsWith('--')) {
        flags[a.slice(2)] = args[i + 1];
        i += 1;
      } else {
        flags[a.slice(2)] = true;
      }
    } else {
      positionals.push(a);
    }
  }
  return { flags, positionals };
}

function printHelp() {
  console.log(`ibase-plugin (Ibase Spec v3.1 SDK CLI)

Usage:
  ibase-plugin init-workspace [targetDir] [--name "<Workspace>"] [--first-plugin <id>] [--first-name "<Name>"] [--domain <domain>] [--client <path>] [--force]
  ibase-plugin create --id <id> --name "<Name>" --domain <ecommerce|office|knowledge|dev|general> [--template <action-suite|pure-mcp|model-provider|daemon-remote|agent-profile>] [--with-rule-center] [--with-connector <httpsUrl>] [--out <dir>] [--force]
  ibase-plugin validate <pluginDir>
  ibase-plugin pack <pluginDir> [--out <file.zip>]
  ibase-plugin build-feed --dir <pluginsDir> --base-url <downloadBaseUrl> [--out <catalog.json>] [--artifacts-dir <dir>] [--policy-file <policies.json>]
  ibase-plugin dev <pluginDir> [--profile <name>] [--client <path-to-Ibase.exe>]
    默认使用当前 SDK 源码所在客户端仓的源码客户端（scripts/dev-profile.mjs），未传 --profile 时按插件 id 自动派生独立 profile；
    仅当显式传入 --client 或设置 IBASE_CLIENT_BIN 时才使用安装版客户端（发版验收场景）。
`);
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') {
    printHelp();
    return;
  }
  const { flags, positionals } = parseFlags(rest);
  if (cmd === 'init-workspace') {
    const res = initPluginWorkspace({
      targetDir: positionals[0] || flags.out || '.',
      workspaceName: typeof flags.name === 'string' ? flags.name : undefined,
      firstPluginId: typeof flags['first-plugin'] === 'string' ? flags['first-plugin'] : undefined,
      firstPluginName: typeof flags['first-name'] === 'string' ? flags['first-name'] : undefined,
      domain: typeof flags.domain === 'string' ? flags.domain : 'general',
      author: typeof flags.author === 'string' ? flags.author : undefined,
      clientPath: typeof flags.client === 'string' ? flags.client : undefined,
      force: flags.force === true,
    });
    console.log(`INITIALIZED workspace -> ${res.root}${res.firstPlugin ? ` (first plugin: ${res.firstPlugin.id}@${res.firstPlugin.version})` : ''}`);
    if (res.detectedClient) {
      console.log(`  Detected Ibase client: ${res.detectedClient}`);
    }
    return;
  }
  if (cmd === 'build-feed') {
    const res = buildPrivatePluginFeed({
      pluginsDir: typeof flags.dir === 'string' ? flags.dir : positionals[0],
      baseUrl: typeof flags['base-url'] === 'string' ? flags['base-url'] : undefined,
      outFile: typeof flags.out === 'string' ? flags.out : undefined,
      artifactsDir: typeof flags['artifacts-dir'] === 'string' ? flags['artifacts-dir'] : undefined,
      policyFile: typeof flags['policy-file'] === 'string' ? flags['policy-file'] : undefined,
    });
    console.log(`BUILT FEED (${res.count} releases) -> ${res.catalogPath} (artifacts: ${res.artifactsDir})`);
    return;
  }
  if (cmd === 'create') {
    if (flags.template === true) {
      fail(`Missing value for --template (expected one of: ${CREATE_TEMPLATES.join(', ')})`);
    }
    const res = createPluginScaffold({
      id: flags.id,
      name: flags.name,
      domain: flags.domain || 'general',
      author: flags.author,
      outDir: flags.out || positionals[0],
      connectorUrl: flags['with-connector'],
      template: flags.template !== undefined ? flags.template : 'action-suite',
      withRuleCenter: flags['with-rule-center'] === true,
      force: flags.force === true,
    });
    console.log(`CREATED ${res.id}@${res.version} [${res.template}] (${res.fileCount} files, ${res.totalBytes} bytes) -> ${res.dir}`);
    return;
  }
  if (cmd === 'validate') {
    const dir = positionals[0] || '.';
    const res = validatePluginDirectory(dir);
    console.log(`VALID ${res.id}@${res.version}: ${res.fileCount} files, ${res.totalBytes} bytes, ${res.digest}`);
    return;
  }
  if (cmd === 'pack') {
    const dir = positionals[0] || '.';
    const res = packPluginDirectory(dir, typeof flags.out === 'string' ? flags.out : undefined);
    console.log(`PACKED ${res.id}@${res.version} (${res.fileCount} files, ${res.archiveBytes} bytes, sha256=${res.sha256}) -> ${res.archivePath}`);
    return;
  }
  if (cmd === 'dev') {
    const dir = path.resolve(positionals[0] || '.');
    const summary = validatePluginDirectory(dir);
    const profileName = resolveDevProfileName(flags.profile, summary.id);
    const explicitClient = typeof flags.client === 'string' ? flags.client : undefined;
    const envClient = process.env.IBASE_CLIENT_BIN?.trim() || undefined;
    if (explicitClient || envClient) {
      // 安装版客户端仅允许在显式指定（--client / IBASE_CLIENT_BIN）时使用，用于发版验收。
      const clientBin = detectInstalledIbaseClient(explicitClient || envClient);
      if (!clientBin) {
        fail(`指定的安装版客户端不存在：${explicitClient || envClient}。请检查 --client / IBASE_CLIENT_BIN。`);
      }
      console.log(`Launching Ibase dev host for ${summary.id}@${summary.version}:`);
      console.log(`  ${clientBin} --dev-plugin "${dir}"`);
      const child = spawn(clientBin, ['--dev-plugin', dir], { detached: true, stdio: 'ignore' });
      child.unref();
      return;
    }
    const clientRoot = resolveSourceClientRoot();
    if (!clientRoot) {
      fail('未找到 ibase-client 源码客户端根目录。请设置 IBASE_CLIENT_DIR 指向源码客户端仓，或显式传入 --client <Ibase.exe路径>（仅发版验收使用安装版）。');
    }
    launchSourceClient(dir, clientRoot, { profileName, pluginId: summary.id });
    return;
  }
  fail(`Unknown command: ${cmd}`);
}

function isMainEntry() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(path.resolve(process.argv[1]));
  } catch {
    return import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
  }
}

if (isMainEntry()) {
  main().catch(err => {
    console.error(`ERROR: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}

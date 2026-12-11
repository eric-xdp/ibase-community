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
 *   ibase-plugin dev <pluginDir> [--client <path-to-Ibase.exe>]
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
const ALLOWED_CONTRIBUTES_KEYS = new Set(['modelProviders', 'mcpServers']);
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
      parseHttpsUrl(conn.loginUrl, `connector ${conn.id}.loginUrl`);
      const connOrigins = new Set();
      if (conn.allowedOrigins !== undefined) {
        if (!Array.isArray(conn.allowedOrigins) || conn.allowedOrigins.length > 32) {
          fail(`Invalid connector ${conn.id}.allowedOrigins`);
        }
        for (const rawOrigin of conn.allowedOrigins) {
          const origin = parseHttpsOrigin(rawOrigin, `connector ${conn.id}.allowedOrigins`);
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
      if (act.type === 'openPage') {
        if (!pagesById.has(act.pageId)) fail(`Slot ${sl.id} openPage references missing page: ${act.pageId}`);
      } else if (act.type === 'openDockTab') {
        const pg = pagesById.get(act.pageId);
        if (!pg || pg.placement !== 'dock') fail(`Slot ${sl.id} openDockTab requires dock page: ${act.pageId}`);
      } else if (act.type === 'openBrowserUrl') {
        const parsed = parseHttpsUrl(act.url, `slot ${sl.id}.action.url`);
        if (act.connectorId !== undefined) {
          const allowed = originsByConnector.get(act.connectorId);
          if (!allowed || !allowed.has(parsed.origin)) {
            fail(`Slot ${sl.id} openBrowserUrl origin ${parsed.origin} not in connector ${act.connectorId}.allowedOrigins`);
          }
        } else if (!allConnectorOrigins.has(parsed.origin)) {
          fail(`Slot ${sl.id} openBrowserUrl origin ${parsed.origin} not in any connector allowedOrigins`);
        }
      } else if (act.type === 'prefillPrompt') {
        if (typeof act.template !== 'string' || !act.template.trim()) fail(`Invalid slot ${sl.id} prefillPrompt.template`);
      } else if (act.type === 'invokeOperation') {
        if (!actionMap.has(act.action)) fail(`Slot ${sl.id} invokeOperation references undeclared action: ${act.action}`);
      } else if (act.type !== 'openSettings') {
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
      '宿主远程通知/审批事件订阅与受控会话协同（service.remote）',
    ],
    changelog: '0.1.0 初始版本（由 ibase-plugin create --template daemon-remote 生成）',
    storage: { namespace: ns, schemaVersion: 1, engine: 'kv' },
    connectors: [
      {
        id: 'remote-channel',
        name: `${trimmedName.slice(0, 60)} 远程通道`,
        loginUrl: channelLoginUrl,
        allowedOrigins: [channelOrigin],
      },
    ],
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
    const parsed = parseHttpsUrl(connectorUrl, '--with-connector');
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
    description: `${trimmedName} - Ibase Spec v2.4 business plugin (${domain})`,
    author: author.trim(),
    license: 'MIT',
    private: true,
    type: 'module',
    keywords: ['ibase-plugin', 'pi-package', domain],
    pi: { extensions: [], skills: [], prompts: [] },
  };

  const manifest = {
    $schema: 'https://ibase.dev/schemas/plugin.v2.4.schema.json',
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
    ],
    changelog: '0.1.0 初始版本（由 ibase-plugin create 生成）',
    storage: { namespace: id.slice(0, 64), schemaVersion: 1, engine: 'both' },
    ...(connectorUrl ? {
      connectors: [{
        id: 'primary',
        name: `${trimmedName} 业务连接`,
        loginUrl: connectorUrl,
        allowedOrigins: [connectorOrigin],
      }],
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
import { saveRecordNote } from './modules/notes.mjs';

export default {
  actions: {
    getOverviewMetrics,
    saveRecordNote,
  },
  async dispose() {},
};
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
  writeLf(path.join(targetDir, 'dist', 'ui', 'overview.html'), overviewHtml);
  writeLf(path.join(targetDir, 'dist', 'ui', 'overview.js'), overviewJs);
  writeLf(path.join(targetDir, 'README.md'), readme);
  writeLf(path.join(targetDir, 'LICENSE'), license);

  const summary = validatePluginDirectory(targetDir);
  return { dir: targetDir, template, ...summary };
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
  sdkVersion = '^2.4.0',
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
  console.log(`ibase-plugin (Ibase Spec v2.4 SDK CLI)

Usage:
  ibase-plugin init-workspace [targetDir] [--name "<Workspace>"] [--first-plugin <id>] [--first-name "<Name>"] [--domain <domain>] [--client <path>] [--force]
  ibase-plugin create --id <id> --name "<Name>" --domain <ecommerce|office|knowledge|dev|general> [--template <action-suite|pure-mcp|model-provider|daemon-remote|agent-profile>] [--with-connector <httpsUrl>] [--out <dir>] [--force]
  ibase-plugin validate <pluginDir>
  ibase-plugin pack <pluginDir> [--out <file.zip>]
  ibase-plugin build-feed --dir <pluginsDir> --base-url <downloadBaseUrl> [--out <catalog.json>] [--artifacts-dir <dir>] [--policy-file <policies.json>]
  ibase-plugin dev <pluginDir> [--client <path-to-Ibase.exe>]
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
    const clientBin = detectInstalledIbaseClient(typeof flags.client === 'string' ? flags.client : undefined);
    if (!clientBin) {
      fail('未检测到已安装的 Ibase 客户端。请通过 --client <Ibase.exe路径> 或环境变量 IBASE_CLIENT_BIN 指定，或直接运行：Ibase.exe --dev-plugin "' + dir + '"');
    }
    console.log(`Launching Ibase dev host for ${summary.id}@${summary.version}:`);
    console.log(`  ${clientBin} --dev-plugin "${dir}"`);
    const child = spawn(clientBin, ['--dev-plugin', dir], { detached: true, stdio: 'ignore' });
    child.unref();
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

/**
 * @ibase/plugin-sdk/swr — Zero-dependency lightweight Single-Flight TTL/Backoff cache helper
 * for Ibase Spec v2.4 plugins.
 *
 * WARNING — STRICT USAGE BOUNDARY:
 * - Suitable ONLY for read-heavy, low-frequency metadata/dictionaries (e.g. `shops.list`,
 *   account metadata, static catalog dictionaries, or health checks).
 * - NEVER use for:
 *   1. Write pre-checks (inventory, balance, quota, status guards, idempotency checks)
 *   2. OAuth tokens or ephemeral credentials (use host credential lifecycle + `expiresAt`)
 *   3. Realtime streams or frequently mutating operational state
 *   4. Large detail tables or unbounded datasets (use plugin SQLite storage instead)
 */

function normalizeGetArgs(keyOrOpts, maybeOpts) {
  if (keyOrOpts && typeof keyOrOpts === 'object' && !Array.isArray(keyOrOpts)) {
    return { key: 'default', opts: keyOrOpts };
  }
  return {
    key: keyOrOpts === undefined || keyOrOpts === null ? 'default' : String(keyOrOpts),
    opts: maybeOpts && typeof maybeOpts === 'object' ? maybeOpts : {},
  };
}

/**
 * Create a lightweight Single-Flight TTL + error-backoff cache for read-heavy low-frequency metadata.
 *
 * WARNING: Suitable ONLY for read-heavy low-frequency metadata/dictionaries (e.g. `shops.list`,
 * health checks). NEVER use for write pre-checks, OAuth/ephemeral credentials, realtime streams,
 * or large detail tables.
 *
 * @template T
 * @param {object} options
 * @param {number} options.ttlMs Positive cache TTL in milliseconds.
 * @param {number} [options.backoffMs=0] Optional cooldown duration in milliseconds after a fetch error.
 * @param {boolean} [options.staleOnError=false] When true, serves stale cached value if available during error/backoff.
 * @param {(key: string, ctx?: unknown) => Promise<T> | T} options.fetcher Async/sync metadata loader.
 * @param {() => number} [options.now=Date.now] Clock function (injectable for deterministic tests).
 */
export function createPluginSwrCache({
  ttlMs,
  backoffMs = 0,
  staleOnError = false,
  fetcher,
  now = Date.now,
} = {}) {
  if (typeof ttlMs !== 'number' || !Number.isFinite(ttlMs) || ttlMs <= 0) {
    throw new Error('createPluginSwrCache: ttlMs must be a positive finite number');
  }
  if (typeof backoffMs !== 'number' || !Number.isFinite(backoffMs) || backoffMs < 0) {
    throw new Error('createPluginSwrCache: backoffMs must be a non-negative finite number');
  }
  if (typeof fetcher !== 'function') {
    throw new Error('createPluginSwrCache: fetcher must be a function');
  }
  if (typeof now !== 'function') {
    throw new Error('createPluginSwrCache: now must be a function');
  }

  /** @type {Map<string, { hasValue: boolean, value: T | undefined, expiresAt: number, backoffUntil: number, lastError: unknown, inFlight: Promise<T> | null, seq: number }>} */
  const entries = new Map();
  let hits = 0;
  let misses = 0;
  let coalesced = 0;
  let backoffSkips = 0;
  let errors = 0;

  function getOrCreateEntry(key) {
    let entry = entries.get(key);
    if (!entry) {
      entry = {
        hasValue: false,
        value: undefined,
        expiresAt: 0,
        backoffUntil: 0,
        lastError: undefined,
        inFlight: null,
        seq: 0,
      };
      entries.set(key, entry);
    }
    return entry;
  }

  async function get(keyOrOpts, maybeOpts) {
    const { key, opts } = normalizeGetArgs(keyOrOpts, maybeOpts);
    const force = Boolean(opts.force);
    const entry = getOrCreateEntry(key);
    const currentNow = now();

    if (!force && entry.hasValue && currentNow < entry.expiresAt) {
      hits += 1;
      return entry.value;
    }

    if (!force && entry.inFlight) {
      coalesced += 1;
      return entry.inFlight;
    }

    if (!force && backoffMs > 0 && entry.backoffUntil > currentNow) {
      backoffSkips += 1;
      if (staleOnError && entry.hasValue) {
        return entry.value;
      }
      throw entry.lastError;
    }

    misses += 1;
    const reqSeq = entry.seq + 1;
    entry.seq = reqSeq;

    const promise = (async () => {
      try {
        const result = await fetcher(key, opts.ctx);
        if (entries.get(key) === entry && entry.seq === reqSeq) {
          entry.hasValue = true;
          entry.value = result;
          entry.expiresAt = now() + ttlMs;
          entry.backoffUntil = 0;
          entry.lastError = undefined;
        }
        return result;
      } catch (err) {
        errors += 1;
        if (entries.get(key) === entry && entry.seq === reqSeq) {
          entry.lastError = err;
          entry.backoffUntil = backoffMs > 0 ? now() + backoffMs : 0;
        }
        if (staleOnError && entry.hasValue) {
          return entry.value;
        }
        throw err;
      } finally {
        if (entry.inFlight === promise) {
          entry.inFlight = null;
        }
      }
    })();

    entry.inFlight = promise;
    return promise;
  }

  function peek(key = 'default') {
    const normalizedKey = key === undefined || key === null ? 'default' : String(key);
    const entry = entries.get(normalizedKey);
    if (!entry || !entry.hasValue) {
      return {
        hit: false,
        fresh: false,
        ...(entry && entry.backoffUntil > 0 ? { backoffUntil: entry.backoffUntil } : {}),
      };
    }
    const currentNow = now();
    return {
      hit: true,
      fresh: currentNow < entry.expiresAt,
      value: entry.value,
      expiresAt: entry.expiresAt,
      ...(entry.backoffUntil > 0 ? { backoffUntil: entry.backoffUntil } : {}),
    };
  }

  function invalidate(key) {
    if (key === undefined) {
      entries.clear();
      return;
    }
    entries.delete(String(key));
  }

  function clear() {
    entries.clear();
  }

  function stats() {
    return {
      hits,
      misses,
      coalesced,
      backoffSkips,
      errors,
      size: entries.size,
    };
  }

  return {
    get,
    peek,
    invalidate,
    clear,
    stats,
  };
}

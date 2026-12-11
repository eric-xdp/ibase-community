/**
 * Options for {@link createPluginSwrCache}.
 *
 * WARNING: Suitable ONLY for read-heavy, low-frequency metadata/dictionaries
 * (e.g. `shops.list`, health checks). NEVER use for write pre-checks,
 * OAuth/ephemeral credentials, realtime streams, or large detail tables.
 */
export interface PluginSwrCacheOptions<T = unknown> {
  /** Positive cache TTL in milliseconds. */
  ttlMs: number;
  /** Optional cooldown duration in milliseconds after a fetcher error (default: 0). */
  backoffMs?: number;
  /** When true, return stale cached value if present on fetch error / during backoff (default: false). */
  staleOnError?: boolean;
  /** Loader invoked on cache miss or force bypass. */
  fetcher: (key: string, ctx?: unknown) => Promise<T> | T;
  /** Optional injectable clock in milliseconds (default: Date.now). */
  now?: () => number;
}

export interface PluginSwrGetOptions {
  /** Bypass TTL cache, Single-Flight join, and error backoff to force a fresh fetch. */
  force?: boolean;
  /** Optional context object forwarded as the second argument to `fetcher(key, ctx)`. */
  ctx?: unknown;
}

export interface PluginSwrPeekResult<T = unknown> {
  hit: boolean;
  fresh: boolean;
  value?: T;
  expiresAt?: number;
  backoffUntil?: number;
}

export interface PluginSwrCacheStats {
  hits: number;
  misses: number;
  coalesced: number;
  backoffSkips: number;
  errors: number;
  size: number;
}

export interface PluginSwrCache<T = unknown> {
  get(opts?: PluginSwrGetOptions): Promise<T>;
  get(key: string, opts?: PluginSwrGetOptions): Promise<T>;
  peek(key?: string): PluginSwrPeekResult<T>;
  invalidate(key?: string): void;
  clear(): void;
  stats(): PluginSwrCacheStats;
}

/**
 * Create a lightweight Single-Flight TTL + error-backoff cache.
 *
 * WARNING — STRICT USAGE BOUNDARY:
 * - Suitable ONLY for read-heavy low-frequency metadata/dictionaries (e.g. `shops.list`, health checks).
 * - NEVER use for write pre-checks, OAuth/ephemeral credentials, realtime streams, or large detail tables.
 */
export declare function createPluginSwrCache<T = unknown>(
  options: PluginSwrCacheOptions<T>,
): PluginSwrCache<T>;

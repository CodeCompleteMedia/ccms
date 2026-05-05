import { tokensToCss } from './compile.js';
import type { TokensFile } from './types.js';

/**
 * Phase 1 §1.4 — runtime token compiler for the SSR Lambda.
 *
 * The build-time `ccmsTokens` Astro integration compiles a single
 * project's tokens into a static CSS file. For multi-tenant SSR, we need
 * to compile per request, per tenant. Pulling pure JS out of the integration
 * (this file) keeps the SSR Lambda from depending on Astro internals.
 *
 * Caching: results are memoized by `(tenantId, contentVersion)` — the version
 * gets bumped on every tenant publish (spec §5.1 pattern 2), so the cache is
 * automatically invalidated when content changes. Cache lives in module
 * memory: across requests within a Lambda container, gone on cold start.
 */

export interface TenantTokenConfig {
  tenantId: string;
  /**
   * Increments on every publish. Use the `content_version` field on the
   * tenant config item per spec §5.1.
   */
  contentVersion: string | number;
  tokens: TokensFile;
}

export interface CompileTokensOptions {
  /** CSS selector wrapping the variables. Defaults to `:root`. */
  selector?: string;
}

const cache = new Map<string, string>();

export function compileTokensForTenant(
  config: TenantTokenConfig,
  opts?: CompileTokensOptions,
): string {
  const key = cacheKey(config, opts);
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const css = tokensToCss(config.tokens, opts?.selector);
  cache.set(key, css);
  return css;
}

/** Clear the in-memory token cache. Intended for tests; safe to call in prod. */
export function clearTokenCache(): void {
  cache.clear();
}

/** Visible only for tests / observability. */
export function tokenCacheSize(): number {
  return cache.size;
}

function cacheKey(c: TenantTokenConfig, opts?: CompileTokensOptions): string {
  return `${c.tenantId}|${c.contentVersion}|${opts?.selector ?? ':root'}`;
}

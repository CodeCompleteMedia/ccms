import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearTokenCache,
  compileTokensForTenant,
  tokenCacheSize,
  type TenantTokenConfig,
} from './runtime.js';

beforeEach(() => clearTokenCache());

// Builders return fresh objects every call so mutations in one test don't
// leak into another via shared module-level state.
const makeTokensA = () => ({
  color: {
    bg: { value: '#0a0a0a' },
    fg: { value: '#fafafa' },
    accent: { value: '#6f5cff' },
  },
});

const makeTokensB = () => ({
  color: {
    bg: { value: '#ffffff' },
    fg: { value: '#000000' },
    accent: { value: '#ff0066' },
  },
});

function configFor(
  tenantId: string,
  version: number,
  tokens: ReturnType<typeof makeTokensA>,
): TenantTokenConfig {
  return { tenantId, contentVersion: version, tokens };
}

describe('compileTokensForTenant', () => {
  it('emits CSS custom properties from a token tree', () => {
    const css = compileTokensForTenant(configFor('acme', 1, makeTokensA()));
    expect(css).toContain(':root {');
    expect(css).toContain('--color-bg: #0a0a0a;');
    expect(css).toContain('--color-fg: #fafafa;');
    expect(css).toContain('--color-accent: #6f5cff;');
  });

  it('different tenants with different tokens produce different CSS', () => {
    const a = compileTokensForTenant(configFor('acme', 1, makeTokensA()));
    const b = compileTokensForTenant(configFor('bronte', 1, makeTokensB()));
    expect(a).not.toEqual(b);
    expect(a).toContain('#6f5cff');
    expect(b).toContain('#ff0066');
  });

  it('honors a custom selector', () => {
    const css = compileTokensForTenant(configFor('acme', 1, makeTokensA()), { selector: '.theme' });
    expect(css.startsWith('.theme {')).toBe(true);
  });
});

describe('compileTokensForTenant — caching', () => {
  it('returns cached CSS when (tenantId, contentVersion, selector) all match', () => {
    const cfg = configFor('acme', 1, makeTokensA());
    const first = compileTokensForTenant(cfg);

    // Mutate tokens object — if cache works, second call returns the
    // pre-mutation CSS, ignoring the new value.
    (cfg.tokens.color.accent as { value: string }).value = '#deadbeef';
    const second = compileTokensForTenant(cfg);

    expect(second).toEqual(first);
    expect(second).not.toContain('#deadbeef');
  });

  it('bumping contentVersion bypasses the cache', () => {
    const tokens = makeTokensA();
    const v1 = compileTokensForTenant({ tenantId: 'acme', contentVersion: 1, tokens });
    tokens.color.accent.value = '#deadbeef';
    const v2 = compileTokensForTenant({ tenantId: 'acme', contentVersion: 2, tokens });
    expect(v1).toContain('#6f5cff');
    expect(v2).toContain('#deadbeef');
  });

  it('different tenants get separate cache entries', () => {
    compileTokensForTenant(configFor('acme', 1, makeTokensA()));
    compileTokensForTenant(configFor('bronte', 1, makeTokensB()));
    expect(tokenCacheSize()).toBe(2);
  });

  it('different selectors produce different cache entries', () => {
    compileTokensForTenant(configFor('acme', 1, makeTokensA()));
    compileTokensForTenant(configFor('acme', 1, makeTokensA()), { selector: '.theme' });
    expect(tokenCacheSize()).toBe(2);
  });

  it('clearTokenCache resets size to zero', () => {
    compileTokensForTenant(configFor('acme', 1, makeTokensA()));
    compileTokensForTenant(configFor('bronte', 1, makeTokensB()));
    expect(tokenCacheSize()).toBe(2);
    clearTokenCache();
    expect(tokenCacheSize()).toBe(0);
  });
});

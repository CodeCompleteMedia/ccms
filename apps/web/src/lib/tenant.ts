import type { TokensFile } from '@ccms/tokens';

/**
 * Tenant resolution helper. Phase 1 §3.2 simplification: no DDB GSI lookup
 * yet — just returns the env-configured default tenant. When multi-tenant
 * lights up in Phase 3, this resolves Host → tenant via the DOMAIN# GSI1
 * and caches in module memory per spec §5.5.
 */

export interface Tenant {
  id: string;
  domains: string[];
  contentVersion: string | number;
  tokens: TokensFile;
}

const DEFAULT_TENANT_ID = process.env.CCMS_DEFAULT_TENANT_ID ?? 'default';

const DEFAULT_TOKENS: TokensFile = {
  color: {
    bg: { value: 'light-dark(#fafafa, #0a0a0a)' },
    fg: { value: 'light-dark(#0a0a0a, #fafafa)' },
    muted: { value: 'light-dark(#6b6b6b, #888)' },
    accent: { value: '#6f5cff' },
  },
  font: {
    body: { value: "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" },
  },
};

export async function getTenantByHost(_host: string | undefined): Promise<Tenant | null> {
  // Phase 1 cycle 1: single hardcoded tenant. Replace with GSI1 lookup
  // (DOMAIN#<host>) in the multi-tenancy round; tokens then come from the
  // tenant's CONFIG item per spec §4.4.
  return {
    id: DEFAULT_TENANT_ID,
    domains: [],
    contentVersion: 1,
    tokens: DEFAULT_TOKENS,
  };
}

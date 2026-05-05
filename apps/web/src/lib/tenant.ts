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
}

const DEFAULT_TENANT_ID = process.env.CCMS_DEFAULT_TENANT_ID ?? 'default';

export async function getTenantByHost(_host: string | undefined): Promise<Tenant | null> {
  // Phase 1 cycle 1: single hardcoded tenant. Replace with GSI1 lookup
  // (DOMAIN#<host>) in the multi-tenancy round.
  return {
    id: DEFAULT_TENANT_ID,
    domains: [],
    contentVersion: 1,
  };
}

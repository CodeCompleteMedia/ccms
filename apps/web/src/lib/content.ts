import { createDynamoSource } from '@ccms/core/sources/dynamo';
import type { ContentSource } from '@ccms/core/content-source';

let cached: ContentSource | null = null;

/**
 * Returns a read-only dynamoSource scoped to the given tenant. Memoized at
 * the per-tenant level since Lambda containers reuse — but recreated when
 * tenant changes (rare). The source itself memoizes the underlying DDB
 * client.
 */
export function getReadSource(tenantId: string): ContentSource {
  if (cached && (cached as ContentSource & { _tenantId?: string })._tenantId === tenantId) {
    return cached;
  }
  const tableName = required('CCMS_TABLE_NAME');
  const source = createDynamoSource({ tableName, tenantId, mode: 'readonly' });
  // Tag for cheap re-use comparison.
  (source as ContentSource & { _tenantId: string })._tenantId = tenantId;
  cached = source;
  return source;
}

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`missing required env var: ${name}`);
  return v;
}

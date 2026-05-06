import { CloudFrontClient, CreateInvalidationCommand } from '@aws-sdk/client-cloudfront';
import { createDynamoSource } from '@ccms/core/sources/dynamo';
import {
  EntryAlreadyExistsError,
  EntryNotFoundError,
  ReadOnlySourceError,
  type ContentSource,
} from '@ccms/core/content-source';
import type {
  APIGatewayProxyEventV2WithJWTAuthorizer,
  APIGatewayProxyStructuredResultV2,
} from 'aws-lambda';

/**
 * Editor API Lambda — Phase 1 §2.
 *
 * Routes (all behind API Gateway HTTP API + Cognito JWT authorizer except /health):
 *   GET  /health
 *   GET  /me
 *   GET  /content/:slug
 *   PUT  /content/:slug      (upsert; collection passed in body)
 *   DELETE /content/:slug?collection=...
 *
 * Future rounds add POST /content/:slug/publish (CDN invalidation),
 * POST /editor/site-token (auth bridge), media + tokens routes per
 * Appendix A.1.
 *
 * Tenant isolation: every authenticated route validates that
 * X-CCMS-Tenant ∈ jwt.claims.tenants[] BEFORE constructing the
 * dynamoSource. dynamoSource then prepends TENANT#<id> to every key.
 * Spec §6.2.
 */

const tableName = required('CCMS_TABLE_NAME');

type Event = APIGatewayProxyEventV2WithJWTAuthorizer;
type Result = APIGatewayProxyStructuredResultV2;

export type SourceMode = 'readonly' | 'readwrite';
export type SourceFactory = (tenantId: string, mode: SourceMode) => ContentSource;

/**
 * Default factory: lets dynamoSource construct its own DDB client. Tests
 * override via setSourceFactory to inject a source backed by aws-sdk-client-mock.
 */
const defaultSourceFactory: SourceFactory = (tenantId, mode) =>
  createDynamoSource({ tableName, tenantId, mode });

let sourceFactory: SourceFactory = defaultSourceFactory;

/** Test seam — override the factory used by request handlers. */
export function setSourceFactory(factory: SourceFactory): void {
  sourceFactory = factory;
}

export function resetSourceFactory(): void {
  sourceFactory = defaultSourceFactory;
}

export const handler = async (event: Event): Promise<Result> => {
  const method = event.requestContext.http.method;
  const path = event.rawPath;

  try {
    if (method === 'GET' && path === '/health') return ok({ status: 'ok' });

    // Everything below requires JWT.
    const claims = event.requestContext.authorizer?.jwt?.claims;
    if (!claims) return error(401, 'unauthorized');

    if (method === 'GET' && path === '/me') return handleMe(claims);

    const tenantId = event.headers['x-ccms-tenant'];
    if (!tenantId) return error(400, 'missing X-CCMS-Tenant header');
    const allowed = parseTenantsClaim(claims.tenants);
    if (!allowed.includes(tenantId)) return error(403, 'tenant_forbidden');

    const publishMatch = path.match(/^\/content\/(.+)\/publish$/);
    if (publishMatch && method === 'POST') {
      const slug = decodeURIComponent(publishMatch[1]!);
      return handlePublishContent(tenantId, slug);
    }

    const slugMatch = path.match(/^\/content\/(.+)$/);
    if (slugMatch) {
      const slug = decodeURIComponent(slugMatch[1]!);
      if (method === 'GET') return handleGetContent(tenantId, slug);
      if (method === 'PUT') return handlePutContent(tenantId, slug, event);
      if (method === 'DELETE') return handleDeleteContent(tenantId, slug, event);
    }

    return error(404, `route not found: ${method} ${path}`);
  } catch (e) {
    console.error('handler error', e);
    return error(500, (e as Error).message);
  }
};

function handleMe(claims: Record<string, unknown>): Result {
  return ok({
    sub: claims.sub,
    email: claims.email,
    tenants: parseTenantsClaim(claims.tenants),
    role: claims.role ?? 'editor',
  });
}

async function handleGetContent(tenantId: string, slug: string): Promise<Result> {
  const source = sourceFactory(tenantId, 'readonly');
  // Phase 1 read shape: 'pages' is the default collection. Other collections
  // can be addressed via query params later; out of scope for this round.
  try {
    const entry = await source.get('pages', slug);
    return ok(entry);
  } catch (e) {
    if (e instanceof EntryNotFoundError) return error(404, 'not_found');
    throw e;
  }
}

async function handlePutContent(
  tenantId: string,
  slug: string,
  event: Event,
): Promise<Result> {
  const body = parseJsonBody(event);
  if (!body) return error(400, 'invalid_json');
  const collection = (body.collection as string | undefined) ?? 'pages';
  const data = body.data as Record<string, unknown> | undefined;
  const patch = body.patch as Record<string, unknown> | undefined;

  const source = sourceFactory(tenantId, 'readwrite');
  try {
    if (data !== undefined) {
      // Upsert: try create, fall back to update if exists.
      try {
        await source.create(collection, slug, data);
      } catch (e) {
        if (e instanceof EntryAlreadyExistsError) {
          await source.update(collection, slug, data);
        } else {
          throw e;
        }
      }
    } else if (patch !== undefined) {
      await source.update(collection, slug, patch);
    } else {
      return error(400, 'expected `data` or `patch` in body');
    }
    // TODO §2.3 polish: write audit entry (PK AUDIT#<tenant>#<yyyy-mm>)
    return noContent();
  } catch (e) {
    if (e instanceof EntryNotFoundError) return error(404, 'not_found');
    if (e instanceof ReadOnlySourceError) return error(500, 'source misconfigured');
    throw e;
  }
}

async function handleDeleteContent(
  tenantId: string,
  slug: string,
  event: Event,
): Promise<Result> {
  const collection = event.queryStringParameters?.collection ?? 'pages';
  const source = sourceFactory(tenantId, 'readwrite');
  try {
    await source.delete(collection, slug);
    return noContent();
  } catch (e) {
    if (e instanceof EntryNotFoundError) return error(404, 'not_found');
    throw e;
  }
}

async function handlePublishContent(tenantId: string, slug: string): Promise<Result> {
  const source = sourceFactory(tenantId, 'readwrite');
  // Mark the entry as published. Fail-fast if it doesn't exist.
  try {
    await source.update<{ status: string; published_at: string }>('pages', slug, {
      status: 'published',
      published_at: new Date().toISOString(),
    });
  } catch (e) {
    if (e instanceof EntryNotFoundError) return error(404, 'not_found');
    throw e;
  }

  // Invalidate the affected paths on the data-plane distribution. If the
  // distribution id env var isn't set (e.g. in tests), the invalidation is
  // skipped — publish still succeeds in DDB and the next cache miss will
  // pick up the change after `max-age=60` regardless.
  const distId = process.env.CCMS_WEB_DISTRIBUTION_ID;
  if (distId) {
    const paths = invalidationPathsForSlug(slug);
    await invalidate(distId, paths);
    return ok({ status: 'published', invalidated: paths });
  }
  return ok({ status: 'published', invalidated: [] });
}

function invalidationPathsForSlug(slug: string): string[] {
  // Page edits invalidate the page URL itself plus the homepage (which
  // commonly lists / links to it). Tighter graphs are out of scope; spec
  // §5.1 pattern 1 acknowledges 60s cache lag is acceptable for indices.
  if (slug === 'index') return ['/'];
  return [`/${slug}`, '/'];
}

let _cf: CloudFrontClient | null = null;
function getCloudFront(): CloudFrontClient {
  // CloudFront is a global service; SDK still requires a region.
  if (!_cf) _cf = new CloudFrontClient({ region: 'us-east-1' });
  return _cf;
}

async function invalidate(distributionId: string, paths: string[]): Promise<void> {
  const cf = getCloudFront();
  await cf.send(
    new CreateInvalidationCommand({
      DistributionId: distributionId,
      InvalidationBatch: {
        CallerReference: `ccms-${Date.now()}`,
        Paths: { Quantity: paths.length, Items: paths },
      },
    }),
  );
}

// --- Helpers --------------------------------------------------------------

function ok(body: unknown): Result {
  return {
    statusCode: 200,
    headers: corsHeaders(),
    body: JSON.stringify(body),
  };
}

function noContent(): Result {
  return { statusCode: 204, headers: corsHeaders() };
}

function error(statusCode: number, message: string): Result {
  return {
    statusCode,
    headers: corsHeaders(),
    body: JSON.stringify({ error: message }),
  };
}

function corsHeaders(): Record<string, string> {
  // Set at the API Gateway level too (sst.config.ts), but echoing here keeps
  // local-test responses sane and ensures preflight short-circuits don't
  // race the gateway config.
  return {
    'content-type': 'application/json',
    'access-control-allow-origin': '*',
    'access-control-allow-credentials': 'true',
  };
}

function parseJsonBody(event: Event): Record<string, unknown> | null {
  if (!event.body) return null;
  try {
    const raw = event.isBase64Encoded
      ? Buffer.from(event.body, 'base64').toString('utf8')
      : event.body;
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function parseTenantsClaim(claim: unknown): string[] {
  if (Array.isArray(claim)) return claim.filter((s): s is string => typeof s === 'string');
  if (typeof claim === 'string') {
    if (claim.startsWith('[')) {
      try {
        const parsed = JSON.parse(claim);
        return Array.isArray(parsed)
          ? parsed.filter((s): s is string => typeof s === 'string')
          : [];
      } catch {
        return [];
      }
    }
    return claim.split(',').map((s) => s.trim()).filter(Boolean);
  }
  return [];
}

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`missing required env var: ${name}`);
  return v;
}

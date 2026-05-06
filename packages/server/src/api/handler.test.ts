import {
  CloudFrontClient,
  CreateInvalidationCommand,
} from '@aws-sdk/client-cloudfront';
import { KMSClient, SignCommand, VerifyCommand } from '@aws-sdk/client-kms';
import {
  DynamoDBClient,
  type DynamoDBClient as DynamoDBClientType,
} from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { mockClient } from 'aws-sdk-client-mock';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDynamoSource } from '@ccms/core/sources/dynamo';
import type {
  APIGatewayProxyEventV2WithJWTAuthorizer,
  APIGatewayProxyStructuredResultV2,
} from 'aws-lambda';

beforeAll(() => {
  process.env.CCMS_TABLE_NAME = 'ccms-test';
  process.env.CCMS_EDITOR_JWT_KEY_ID = 'test-key';
  process.env.CCMS_USER_POOL_ID = 'us-west-2_test';
  process.env.CCMS_COGNITO_CLIENT_ID = 'test-client';
});

const ddbMock = mockClient(DynamoDBDocumentClient);
const cfMock = mockClient(CloudFrontClient);
const kmsMock = mockClient(KMSClient);

// Lazy import so beforeAll's env var is set before the module reads it.
async function loadHandler() {
  const mod = await import('./handler.js');
  return mod;
}

beforeEach(async () => {
  ddbMock.reset();
  cfMock.reset();
  kmsMock.reset();
  delete process.env.CCMS_WEB_DISTRIBUTION_ID;
  const { setSourceFactory } = await loadHandler();
  // Inject a source backed by the mocked client, so handler.ts code goes
  // through dynamoSource and the mock intercepts every command.
  const client = DynamoDBDocumentClient.from(new DynamoDBClient({ region: 'us-west-2' }) as DynamoDBClientType);
  setSourceFactory((tenantId, mode) =>
    createDynamoSource({ tableName: 'ccms-test', tenantId, mode, client }),
  );
});

afterEach(async () => {
  const { resetSourceFactory } = await loadHandler();
  resetSourceFactory();
});

function makeEvent(input: {
  method: string;
  path: string;
  tenant?: string;
  claims?: Record<string, unknown> | null;
  body?: unknown;
  query?: Record<string, string>;
}): APIGatewayProxyEventV2WithJWTAuthorizer {
  const claims = input.claims === null ? undefined : (input.claims ?? defaultClaims);
  const headers: Record<string, string> = {};
  if (input.tenant) headers['x-ccms-tenant'] = input.tenant;
  return {
    version: '2.0',
    routeKey: '$default',
    rawPath: input.path,
    rawQueryString: '',
    headers,
    queryStringParameters: input.query,
    requestContext: {
      accountId: '0',
      apiId: 'x',
      domainName: 'x',
      domainPrefix: 'x',
      http: {
        method: input.method,
        path: input.path,
        protocol: 'HTTP/1.1',
        sourceIp: '0.0.0.0',
        userAgent: 'test',
      },
      requestId: 'r',
      routeKey: '$default',
      stage: '$default',
      time: '',
      timeEpoch: 0,
      authorizer: claims ? { jwt: { claims, scopes: null } } : (undefined as never),
    },
    isBase64Encoded: false,
    body: input.body === undefined ? undefined : JSON.stringify(input.body),
  } as unknown as APIGatewayProxyEventV2WithJWTAuthorizer;
}

const defaultClaims = {
  sub: 'user-123',
  email: 'matt@codecompletemedia.com',
  tenants: '["default","acme"]',
  role: 'editor',
};

function parse(res: APIGatewayProxyStructuredResultV2): { status: number; body: unknown } {
  return {
    status: res.statusCode ?? 0,
    body: res.body ? JSON.parse(res.body) : null,
  };
}

describe('GET /health', () => {
  it('returns 200 without auth', async () => {
    const { handler } = await loadHandler();
    const res = await handler(makeEvent({ method: 'GET', path: '/health', claims: null }));
    expect(parse(res)).toEqual({ status: 200, body: { status: 'ok' } });
  });
});

describe('GET /me', () => {
  it('returns user info with parsed tenants array', async () => {
    const { handler } = await loadHandler();
    const res = await handler(makeEvent({ method: 'GET', path: '/me' }));
    expect(parse(res).body).toMatchObject({
      sub: 'user-123',
      email: 'matt@codecompletemedia.com',
      tenants: ['default', 'acme'],
      role: 'editor',
    });
  });

  it('401s without JWT', async () => {
    const { handler } = await loadHandler();
    const res = await handler(makeEvent({ method: 'GET', path: '/me', claims: null }));
    expect(res.statusCode).toBe(401);
  });
});

describe('tenant validation', () => {
  it('400s when X-CCMS-Tenant header missing', async () => {
    const { handler } = await loadHandler();
    const res = await handler(makeEvent({ method: 'GET', path: '/content/home' }));
    expect(res.statusCode).toBe(400);
  });

  it("403s when tenant isn't in the JWT claim", async () => {
    const { handler } = await loadHandler();
    const res = await handler(
      makeEvent({ method: 'GET', path: '/content/home', tenant: 'other-tenant' }),
    );
    expect(res.statusCode).toBe(403);
  });
});

describe('GET /content/:slug', () => {
  it('returns the entry from dynamoSource', async () => {
    ddbMock.on(GetCommand).resolves({
      Item: {
        pk: 'TENANT#default',
        sk: 'PAGE#home',
        collection: 'pages',
        id: 'home',
        data: { title: 'Home' },
      },
    });
    const { handler } = await loadHandler();
    const res = await handler(
      makeEvent({ method: 'GET', path: '/content/home', tenant: 'default' }),
    );
    expect(parse(res).body).toMatchObject({
      id: 'home',
      collection: 'pages',
      data: { title: 'Home' },
    });
  });

  it('404s on missing entry', async () => {
    ddbMock.on(GetCommand).resolves({});
    const { handler } = await loadHandler();
    const res = await handler(
      makeEvent({ method: 'GET', path: '/content/gone', tenant: 'default' }),
    );
    expect(res.statusCode).toBe(404);
  });
});

describe('PUT /content/:slug', () => {
  it('upserts via create then update fallback', async () => {
    ddbMock.on(PutCommand).resolves({});
    const { handler } = await loadHandler();
    const res = await handler(
      makeEvent({
        method: 'PUT',
        path: '/content/home',
        tenant: 'default',
        body: { collection: 'pages', data: { title: 'New' } },
      }),
    );
    expect(res.statusCode).toBe(204);
    const calls = ddbMock.commandCalls(PutCommand);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.args[0].input.Item).toMatchObject({
      pk: 'TENANT#default',
      sk: 'PAGE#home',
    });
  });

  it('400s with missing body', async () => {
    const { handler } = await loadHandler();
    const res = await handler(
      makeEvent({ method: 'PUT', path: '/content/home', tenant: 'default' }),
    );
    expect(res.statusCode).toBe(400);
  });
});

describe('POST /content/:slug/publish', () => {
  it('updates DDB status and invalidates expected CloudFront paths', async () => {
    process.env.CCMS_WEB_DISTRIBUTION_ID = 'E1234DIST';
    ddbMock.on(GetCommand).resolves({
      Item: { pk: 'TENANT#default', sk: 'PAGE#about', collection: 'pages', id: 'about', data: { title: 'About' } },
    });
    ddbMock.on(PutCommand).resolves({});
    cfMock.on(CreateInvalidationCommand).resolves({});

    const { handler } = await loadHandler();
    const res = await handler(
      makeEvent({ method: 'POST', path: '/content/about/publish', tenant: 'default' }),
    );

    expect(res.statusCode).toBe(200);
    const cfCalls = cfMock.commandCalls(CreateInvalidationCommand);
    expect(cfCalls).toHaveLength(1);
    expect(cfCalls[0]?.args[0].input.DistributionId).toBe('E1234DIST');
    expect(cfCalls[0]?.args[0].input.InvalidationBatch?.Paths?.Items).toEqual(['/about', '/']);
  });

  it('homepage publish invalidates only /', async () => {
    process.env.CCMS_WEB_DISTRIBUTION_ID = 'E1234DIST';
    ddbMock.on(GetCommand).resolves({
      Item: { pk: 'TENANT#default', sk: 'PAGE#index', collection: 'pages', id: 'index', data: {} },
    });
    ddbMock.on(PutCommand).resolves({});
    cfMock.on(CreateInvalidationCommand).resolves({});

    const { handler } = await loadHandler();
    await handler(makeEvent({ method: 'POST', path: '/content/index/publish', tenant: 'default' }));

    expect(cfMock.commandCalls(CreateInvalidationCommand)[0]?.args[0].input.InvalidationBatch?.Paths?.Items).toEqual(['/']);
  });

  it('skips invalidation when CCMS_WEB_DISTRIBUTION_ID is unset', async () => {
    ddbMock.on(GetCommand).resolves({
      Item: { pk: 'TENANT#default', sk: 'PAGE#about', collection: 'pages', id: 'about', data: {} },
    });
    ddbMock.on(PutCommand).resolves({});

    const { handler } = await loadHandler();
    const res = await handler(
      makeEvent({ method: 'POST', path: '/content/about/publish', tenant: 'default' }),
    );

    expect(res.statusCode).toBe(200);
    expect(cfMock.commandCalls(CreateInvalidationCommand)).toHaveLength(0);
    expect(JSON.parse(res.body!)).toMatchObject({ status: 'published', invalidated: [] });
  });

  it('404s when entry does not exist', async () => {
    ddbMock.on(GetCommand).resolves({});
    const { handler } = await loadHandler();
    const res = await handler(
      makeEvent({ method: 'POST', path: '/content/missing/publish', tenant: 'default' }),
    );
    expect(res.statusCode).toBe(404);
  });
});

describe('POST /editor/site-token', () => {
  it('mints a 5-min site-edit JWT for a tenant the operator owns', async () => {
    kmsMock.on(SignCommand).resolves({ Signature: new Uint8Array([1, 2, 3]) });
    const { handler } = await loadHandler();
    const res = await handler(
      makeEvent({
        method: 'POST',
        path: '/editor/site-token',
        body: { tenant: 'default', slug: '/about' },
      }),
    );
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body!);
    expect(body.token).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(body.expiresInSeconds).toBe(300);

    const claims = JSON.parse(Buffer.from(body.token.split('.')[1], 'base64').toString('utf8'));
    expect(claims).toMatchObject({
      type: 'site-edit',
      tenant: 'default',
      slug: '/about',
      sub: 'user-123',
    });
  });

  it('403s if tenant is not in the JWT claim', async () => {
    const { handler } = await loadHandler();
    const res = await handler(
      makeEvent({
        method: 'POST',
        path: '/editor/site-token',
        body: { tenant: 'someone-else', slug: '/' },
      }),
    );
    expect(res.statusCode).toBe(403);
  });

  it('400s without tenant or slug', async () => {
    const { handler } = await loadHandler();
    const res = await handler(
      makeEvent({ method: 'POST', path: '/editor/site-token', body: {} }),
    );
    expect(res.statusCode).toBe(400);
  });
});

describe('in-handler auth on /content/* (overlay JWT)', () => {
  it('accepts a Bearer overlay JWT and serves /content/:slug', async () => {
    // Forge an unverified overlay JWT — KMS Verify is mocked to succeed.
    const header = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const future = Math.floor(Date.now() / 1000) + 600;
    const payload = b64u(
      JSON.stringify({
        type: 'overlay',
        sub: 'overlay-user',
        tenant: 'default',
        iat: future - 60,
        exp: future,
      }),
    );
    const token = `${header}.${payload}.AAAA`;

    kmsMock.on(VerifyCommand).resolves({ SignatureValid: true });
    ddbMock.on(GetCommand).resolves({
      Item: {
        pk: 'TENANT#default',
        sk: 'PAGE#home',
        collection: 'pages',
        id: 'home',
        data: { title: 'Home' },
      },
    });

    const { handler } = await loadHandler();
    // No claims (no API Gateway authorizer for /content/*); pass via header.
    const event = makeEvent({
      method: 'GET',
      path: '/content/home',
      tenant: 'default',
      claims: null,
    });
    event.headers.authorization = `Bearer ${token}`;
    const res = await handler(event);
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body!).data.title).toBe('Home');
  });

  it('401s without any valid token', async () => {
    kmsMock.on(VerifyCommand).resolves({ SignatureValid: false });
    const { handler } = await loadHandler();
    const event = makeEvent({
      method: 'GET',
      path: '/content/home',
      tenant: 'default',
      claims: null,
    });
    event.headers.authorization = 'Bearer not-a-real-jwt';
    const res = await handler(event);
    expect(res.statusCode).toBe(401);
  });

  it('401s without an Authorization header at all', async () => {
    const { handler } = await loadHandler();
    const event = makeEvent({
      method: 'GET',
      path: '/content/home',
      tenant: 'default',
      claims: null,
    });
    const res = await handler(event);
    expect(res.statusCode).toBe(401);
  });
});

function b64u(s: string): string {
  return Buffer.from(s, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

import { KMSClient, SignCommand, VerifyCommand } from '@aws-sdk/client-kms';
import { mockClient } from 'aws-sdk-client-mock';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const kmsMock = mockClient(KMSClient);

beforeAll(() => {
  process.env.CCMS_EDITOR_JWT_KEY_ID = 'test-key-id';
});

beforeEach(() => kmsMock.reset());
afterEach(() => kmsMock.reset());

async function loadJwt() {
  return import('./jwt.js');
}

describe('signSiteEditToken', () => {
  it('produces a JWS with header, claims, and KMS signature', async () => {
    kmsMock.on(SignCommand).resolves({ Signature: new Uint8Array([1, 2, 3, 4]) });
    const { signSiteEditToken } = await loadJwt();
    const token = await signSiteEditToken({
      sub: 'user-1',
      tenant: 'acme',
      slug: '/about',
    });
    const [headerB64, payloadB64, sigB64] = token.split('.');
    expect(headerB64).toBeTruthy();
    expect(payloadB64).toBeTruthy();
    expect(sigB64).toBeTruthy();
    const header = JSON.parse(Buffer.from(headerB64!, 'base64').toString('utf8'));
    expect(header).toMatchObject({ alg: 'RS256', typ: 'JWT', kid: 'test-key-id' });
    const claims = JSON.parse(Buffer.from(payloadB64!, 'base64').toString('utf8'));
    expect(claims).toMatchObject({
      type: 'site-edit',
      sub: 'user-1',
      tenant: 'acme',
      slug: '/about',
    });
    expect(claims.exp).toBeGreaterThan(claims.iat);
    // Default TTL is 5 min.
    expect(claims.exp - claims.iat).toBe(300);
  });

  it('passes RAW + RSASSA_PKCS1_V1_5_SHA_256 to KMS', async () => {
    kmsMock.on(SignCommand).resolves({ Signature: new Uint8Array([0]) });
    const { signSiteEditToken } = await loadJwt();
    await signSiteEditToken({ sub: 's', tenant: 't', slug: '/' });
    const call = kmsMock.commandCalls(SignCommand)[0];
    expect(call?.args[0].input).toMatchObject({
      KeyId: 'test-key-id',
      MessageType: 'RAW',
      SigningAlgorithm: 'RSASSA_PKCS1_V1_5_SHA_256',
    });
  });
});

describe('signOverlayToken', () => {
  it('default TTL is 10 min', async () => {
    kmsMock.on(SignCommand).resolves({ Signature: new Uint8Array([0]) });
    const { signOverlayToken } = await loadJwt();
    const token = await signOverlayToken({ sub: 's', tenant: 't' });
    const claims = JSON.parse(Buffer.from(token.split('.')[1]!, 'base64').toString('utf8'));
    expect(claims.exp - claims.iat).toBe(600);
    expect(claims.type).toBe('overlay');
  });
});

describe('verifyEditorToken', () => {
  it('returns claims when KMS Verify succeeds and exp is fresh', async () => {
    kmsMock.on(SignCommand).resolves({ Signature: new Uint8Array([0]) });
    kmsMock.on(VerifyCommand).resolves({ SignatureValid: true });
    const { signOverlayToken, verifyEditorToken } = await loadJwt();
    const token = await signOverlayToken({ sub: 'u', tenant: 'acme' });
    const claims = await verifyEditorToken(token);
    expect(claims).toMatchObject({ type: 'overlay', sub: 'u', tenant: 'acme' });
  });

  it('returns null when KMS Verify fails', async () => {
    kmsMock.on(SignCommand).resolves({ Signature: new Uint8Array([0]) });
    kmsMock.on(VerifyCommand).resolves({ SignatureValid: false });
    const { signOverlayToken, verifyEditorToken } = await loadJwt();
    const token = await signOverlayToken({ sub: 'u', tenant: 'acme' });
    expect(await verifyEditorToken(token)).toBeNull();
  });

  it('returns null when token is structurally invalid', async () => {
    const { verifyEditorToken } = await loadJwt();
    expect(await verifyEditorToken('not.a.jwt.too.many.parts')).toBeNull();
    expect(await verifyEditorToken('only-two.parts')).toBeNull();
    expect(await verifyEditorToken('not-base64-encoded-at-all')).toBeNull();
  });

  it('returns null when claims.exp is in the past', async () => {
    // Forge a token with exp in the past — claim parsing happens before KMS verify.
    const header = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'test-key-id' }));
    const past = Math.floor(Date.now() / 1000) - 60;
    const payload = b64u(JSON.stringify({ type: 'overlay', sub: 'u', tenant: 'acme', iat: past, exp: past }));
    const token = `${header}.${payload}.AAAA`;
    const { verifyEditorToken } = await loadJwt();
    expect(await verifyEditorToken(token)).toBeNull();
    // Also: KMS Verify should not have been called (we short-circuit on exp).
    expect(kmsMock.commandCalls(VerifyCommand)).toHaveLength(0);
  });

  it('returns null for unknown token types', async () => {
    const header = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const future = Math.floor(Date.now() / 1000) + 600;
    const payload = b64u(JSON.stringify({ type: 'cognito-stolen', sub: 'u', tenant: 'acme', iat: future - 10, exp: future }));
    const token = `${header}.${payload}.AAAA`;
    const { verifyEditorToken } = await loadJwt();
    expect(await verifyEditorToken(token)).toBeNull();
  });
});

function b64u(s: string): string {
  return Buffer.from(s, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

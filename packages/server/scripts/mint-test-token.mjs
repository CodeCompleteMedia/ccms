#!/usr/bin/env node
import { KMSClient, SignCommand } from '@aws-sdk/client-kms';

const kms = new KMSClient({ region: 'us-west-2' });
const keyId = process.argv[2];
const slug = process.argv[3] ?? '/';
const tenant = process.argv[4] ?? 'default';

if (!keyId) {
  console.error('usage: node mint-test-token.mjs <kms-key-id> [slug=/] [tenant=default]');
  process.exit(1);
}

const now = Math.floor(Date.now() / 1000);
const claims = { type: 'site-edit', sub: 'manual-test', tenant, slug, iat: now, exp: now + 300 };
const header = { alg: 'RS256', typ: 'JWT', kid: keyId };

const b64u = (s) =>
  Buffer.from(s, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64uBytes = (b) =>
  Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const message = `${b64u(JSON.stringify(header))}.${b64u(JSON.stringify(claims))}`;
const out = await kms.send(
  new SignCommand({
    KeyId: keyId,
    Message: Buffer.from(message, 'utf8'),
    MessageType: 'RAW',
    SigningAlgorithm: 'RSASSA_PKCS1_V1_5_SHA_256',
  }),
);
console.log(`${message}.${b64uBytes(out.Signature)}`);

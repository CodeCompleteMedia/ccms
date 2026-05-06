import { CognitoJwtVerifier } from 'aws-jwt-verify';
import type { CognitoAccessTokenPayload } from 'aws-jwt-verify/jwt-model';

/**
 * Cognito access-token verifier for in-handler use on /content/* (where the
 * route accepts BOTH Cognito tokens and KMS-signed overlay JWTs, so we can't
 * use the API Gateway authorizer). Cached as a singleton — aws-jwt-verify
 * fetches and caches JWKS internally.
 */

let _verifier: ReturnType<typeof CognitoJwtVerifier.create> | null = null;

function getVerifier() {
  if (_verifier) return _verifier;
  const userPoolId = required('CCMS_USER_POOL_ID');
  const clientId = required('CCMS_COGNITO_CLIENT_ID');
  _verifier = CognitoJwtVerifier.create({
    userPoolId,
    tokenUse: 'access',
    clientId,
  });
  return _verifier;
}

export async function verifyCognitoAccessToken(
  token: string,
): Promise<CognitoAccessTokenPayload | null> {
  try {
    return (await getVerifier().verify(token)) as CognitoAccessTokenPayload;
  } catch {
    return null;
  }
}

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`missing required env var: ${name}`);
  return v;
}

import {
  signSessionToken,
  signOverlayToken,
  verifyEditorToken,
} from '@ccms/server/jwt';

/**
 * Auth bridge logic on the SSR side (spec §5.2.3).
 *
 * Phase-1 simplification: stateless cookie. The session itself is a
 * KMS-signed `session` JWT (1h TTL) stored in an HttpOnly cookie. No DDB
 * session table — the JWT *is* the session record. Tradeoff: can't revoke
 * a session before its TTL elapses; acceptable for a Phase 1 dev cycle and
 * a 1-hour window. Phase 1.5 polish: optional DDB session table for
 * server-side revocation.
 */

export const COOKIE_NAME = 'ccms-editor';
const SESSION_TTL_SECONDS = 60 * 60; // 1 hour

export interface EditorSession {
  sub: string;
  tenant: string;
  apiToken: string; // Fresh 10-min overlay JWT for this render.
}

/**
 * If `?ccms-editor=<jwt>` is present, validate it as a site-edit token,
 * mint a session token, and return a Response that 302s to the clean URL
 * with the session cookie set. Returns null if the bridge isn't applicable.
 */
export async function handleEditorBridgeRequest(
  request: Request,
  expectedTenant: string,
): Promise<Response | null> {
  const url = new URL(request.url);
  const param = url.searchParams.get('ccms-editor');
  if (!param) return null;

  const claims = await verifyEditorToken(param);
  if (!claims || claims.type !== 'site-edit') {
    return new Response('invalid bridge token', { status: 400 });
  }
  if (claims.tenant !== expectedTenant) {
    return new Response('tenant mismatch', { status: 403 });
  }

  const sessionToken = await signSessionToken({
    sub: claims.sub,
    tenant: claims.tenant,
    ttlSeconds: SESSION_TTL_SECONDS,
  });

  // 302 to clean URL — query string stripped of ccms-editor.
  url.searchParams.delete('ccms-editor');
  const cleanUrl = url.pathname + (url.search || '');

  const cookie = serializeCookie({
    name: COOKIE_NAME,
    value: sessionToken,
    maxAge: SESSION_TTL_SECONDS,
    domain: url.hostname,
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
  });

  return new Response(null, {
    status: 302,
    headers: {
      Location: cleanUrl,
      'Set-Cookie': cookie,
      'Cache-Control': 'private, no-store',
    },
  });
}

/**
 * If a valid editor session cookie is present, mint a fresh overlay JWT
 * for this render and return both the operator info and the token.
 */
export async function readEditorSession(
  request: Request,
  expectedTenant: string,
): Promise<EditorSession | null> {
  const sessionToken = readCookie(request, COOKIE_NAME);
  if (!sessionToken) return null;

  const claims = await verifyEditorToken(sessionToken);
  if (!claims || claims.type !== 'session') return null;
  if (claims.tenant !== expectedTenant) return null;

  const apiToken = await signOverlayToken({ sub: claims.sub, tenant: claims.tenant });

  return { sub: claims.sub, tenant: claims.tenant, apiToken };
}

// --- cookie helpers -------------------------------------------------------

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return decodeURIComponent(rest.join('='));
  }
  return null;
}

interface SerializeCookieOptions {
  name: string;
  value: string;
  maxAge?: number;
  domain?: string;
  path?: string;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: 'Lax' | 'Strict' | 'None';
}

function serializeCookie(opts: SerializeCookieOptions): string {
  const parts = [`${opts.name}=${encodeURIComponent(opts.value)}`];
  if (opts.maxAge !== undefined) parts.push(`Max-Age=${opts.maxAge}`);
  if (opts.domain) parts.push(`Domain=${opts.domain}`);
  if (opts.path) parts.push(`Path=${opts.path}`);
  if (opts.httpOnly) parts.push('HttpOnly');
  if (opts.secure) parts.push('Secure');
  if (opts.sameSite) parts.push(`SameSite=${opts.sameSite}`);
  return parts.join('; ');
}

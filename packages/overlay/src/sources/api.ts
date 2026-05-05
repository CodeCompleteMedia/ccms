import {
  EntryAlreadyExistsError,
  EntryNotFoundError,
  type ContentSource,
  type Entry,
  type Query,
  type SourceCapabilities,
} from '@ccms/core/content-source';

/**
 * apiSource — write-only ContentSource for the inline overlay client.
 *
 * The overlay never *reads* through this adapter; it edits values it already
 * sees rendered on the page. Saves POST to the editor API at the URL embedded
 * in `<meta name="ccms:api-url">`, with the per-render bearer token from
 * `<meta name="ccms:editor-token">` and the tenant id on `<html data-ccms-tenant>`.
 * See spec §5.2.2 + §5.2.3.
 */

export interface ApiSourceOptions {
  /** Override page meta tags. Tests pass this; the production overlay omits it. */
  config?: ApiSourceConfig;
}

export interface ApiSourceConfig {
  apiUrl: string;
  tenant: string;
  /** Returns the current bearer token. Called per-request so renders can refresh it. */
  getToken(): string;
  /** Defaults to `globalThis.fetch`; overridable for tests. */
  fetch?: typeof fetch;
}

export class ApiRequestError extends Error {
  readonly status: number;
  readonly responseBody: string;
  constructor(status: number, body: string, message?: string) {
    super(message ?? `editor API request failed (${status})`);
    this.name = 'ApiRequestError';
    this.status = status;
    this.responseBody = body;
  }
}

const READ_ERROR =
  'apiSource is write-only — overlay reads from the rendered DOM, not the editor API.';

export function createApiSource(opts: ApiSourceOptions = {}): ContentSource {
  const cfg = opts.config ?? readPageConfig();
  const fetcher = cfg.fetch ?? globalThis.fetch.bind(globalThis);
  const capabilities: SourceCapabilities = { write: true, realtime: false };

  async function request(method: string, path: string, body?: unknown): Promise<Response> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${cfg.getToken()}`,
      'X-CCMS-Tenant': cfg.tenant,
    };
    let init: RequestInit = { method, headers };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init = { ...init, body: JSON.stringify(body) };
    }
    return fetcher(`${stripTrailingSlash(cfg.apiUrl)}${path}`, init);
  }

  async function expectOk(res: Response, mappers: ErrorMappers = {}): Promise<void> {
    if (res.ok) return;
    const text = await safeText(res);
    const mapper = mappers[res.status];
    if (mapper) throw mapper(text);
    throw new ApiRequestError(res.status, text);
  }

  return {
    id: 'api',
    capabilities,

    async get<T>(_collection: string, _id: string): Promise<Entry<T>> {
      throw new Error(READ_ERROR);
    },

    async list<T>(_collection: string, _query?: Query): Promise<Entry<T>[]> {
      throw new Error(READ_ERROR);
    },

    async update<T>(collection: string, id: string, patch: Partial<T>): Promise<void> {
      const res = await request('PUT', `/content/${encodeURIComponent(id)}`, {
        collection,
        patch,
      });
      await expectOk(res, {
        404: () => new EntryNotFoundError(collection, id),
      });
    },

    async create<T>(collection: string, id: string, data: T): Promise<void> {
      const res = await request('PUT', `/content/${encodeURIComponent(id)}`, {
        collection,
        data,
      });
      await expectOk(res, {
        409: () => new EntryAlreadyExistsError(collection, id),
      });
    },

    async delete(collection: string, id: string): Promise<void> {
      const res = await request('DELETE', `/content/${encodeURIComponent(id)}?collection=${encodeURIComponent(collection)}`);
      await expectOk(res, {
        404: () => new EntryNotFoundError(collection, id),
      });
    },
  };
}

type ErrorMappers = Record<number, (body: string) => Error>;

// --- Page meta lookup -----------------------------------------------------

function readPageConfig(): ApiSourceConfig {
  if (typeof document === 'undefined') {
    throw new Error('createApiSource(): no document available — pass options.config explicitly.');
  }
  const apiUrl = readMeta('ccms:api-url');
  const tenant = readDataAttr('ccmsTenant');

  if (!apiUrl) throw new Error('createApiSource(): missing <meta name="ccms:api-url">.');
  if (!tenant) throw new Error('createApiSource(): missing <html data-ccms-tenant="...">.');

  return {
    apiUrl,
    tenant,
    getToken() {
      const t = readMeta('ccms:editor-token');
      if (!t) throw new Error('createApiSource(): missing <meta name="ccms:editor-token">.');
      return t;
    },
  };
}

function readMeta(name: string): string | null {
  const el = document.querySelector(`meta[name="${name}"]`);
  return el?.getAttribute('content') ?? null;
}

function readDataAttr(name: string): string | null {
  return document.documentElement.dataset[name] ?? null;
}

function stripTrailingSlash(s: string): string {
  return s.endsWith('/') ? s.slice(0, -1) : s;
}

async function safeText(res: Response): Promise<string> {
  try {
    return await res.text();
  } catch {
    return '';
  }
}

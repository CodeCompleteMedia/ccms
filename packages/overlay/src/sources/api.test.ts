import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EntryAlreadyExistsError, EntryNotFoundError } from '@ccms/core';
import { ApiRequestError, createApiSource, type ApiSourceConfig } from './api.js';

let fetchSpy: ReturnType<typeof vi.fn>;
let cfg: ApiSourceConfig;

beforeEach(() => {
  fetchSpy = vi.fn();
  cfg = {
    apiUrl: 'https://api.your-agency.com',
    tenant: 'acme',
    getToken: () => 'jwt-token-xyz',
    fetch: fetchSpy as unknown as typeof fetch,
  };
});

function ok(): Response {
  return new Response(null, { status: 204 });
}

function err(status: number, body = ''): Response {
  return new Response(body, { status });
}

describe('createApiSource — read methods are forbidden', () => {
  it('get throws — overlay reads from the rendered DOM', async () => {
    const source = createApiSource({ config: cfg });
    await expect(source.get('pages', 'home')).rejects.toThrow(/write-only/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('list throws', async () => {
    const source = createApiSource({ config: cfg });
    await expect(source.list('blog')).rejects.toThrow(/write-only/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('createApiSource — update', () => {
  it('PUTs /content/:id with collection + patch and the right headers', async () => {
    fetchSpy.mockResolvedValue(ok());
    const source = createApiSource({ config: cfg });
    await source.update<{ title: string }>('pages', 'home', { title: 'New' });

    expect(fetchSpy).toHaveBeenCalledOnce();
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe('https://api.your-agency.com/content/home');
    expect(init.method).toBe('PUT');
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer jwt-token-xyz',
      'X-CCMS-Tenant': 'acme',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(init.body)).toEqual({
      collection: 'pages',
      patch: { title: 'New' },
    });
  });

  it('maps 404 to EntryNotFoundError', async () => {
    fetchSpy.mockResolvedValue(err(404, 'not found'));
    const source = createApiSource({ config: cfg });
    await expect(source.update('pages', 'missing', { title: 'x' })).rejects.toThrow(
      EntryNotFoundError,
    );
  });

  it('non-2xx + non-mapped status throws ApiRequestError with body', async () => {
    fetchSpy.mockResolvedValue(err(500, 'kaboom'));
    const source = createApiSource({ config: cfg });
    await expect(source.update('pages', 'home', {}))
      .rejects.toMatchObject({ name: 'ApiRequestError', status: 500, responseBody: 'kaboom' });
  });
});

describe('createApiSource — create', () => {
  it('PUTs /content/:id with collection + data', async () => {
    fetchSpy.mockResolvedValue(ok());
    const source = createApiSource({ config: cfg });
    await source.create<{ title: string }>('pages', 'about', { title: 'About' });

    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe('https://api.your-agency.com/content/about');
    expect(JSON.parse(init.body)).toEqual({
      collection: 'pages',
      data: { title: 'About' },
    });
  });

  it('maps 409 to EntryAlreadyExistsError', async () => {
    fetchSpy.mockResolvedValue(err(409));
    const source = createApiSource({ config: cfg });
    await expect(source.create('pages', 'home', { title: 'x' })).rejects.toThrow(
      EntryAlreadyExistsError,
    );
  });
});

describe('createApiSource — delete', () => {
  it('DELETEs /content/:id?collection=:collection', async () => {
    fetchSpy.mockResolvedValue(ok());
    const source = createApiSource({ config: cfg });
    await source.delete('blog', 'first-post');

    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe('https://api.your-agency.com/content/first-post?collection=blog');
    expect(init.method).toBe('DELETE');
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer jwt-token-xyz',
      'X-CCMS-Tenant': 'acme',
    });
    // No body on DELETE
    expect(init.body).toBeUndefined();
  });

  it('maps 404 to EntryNotFoundError', async () => {
    fetchSpy.mockResolvedValue(err(404));
    const source = createApiSource({ config: cfg });
    await expect(source.delete('pages', 'gone')).rejects.toThrow(EntryNotFoundError);
  });
});

describe('createApiSource — token + URL hygiene', () => {
  it('getToken is called per-request (so renders can refresh)', async () => {
    fetchSpy.mockResolvedValue(ok());
    const tokens = ['t1', 't2', 't3'];
    let i = 0;
    const source = createApiSource({
      config: { ...cfg, getToken: () => tokens[i++]! },
    });
    await source.update('pages', 'home', {});
    await source.update('pages', 'home', {});
    await source.update('pages', 'home', {});
    const auths = fetchSpy.mock.calls.map((c) => c[1].headers.Authorization);
    expect(auths).toEqual(['Bearer t1', 'Bearer t2', 'Bearer t3']);
  });

  it('strips a trailing slash from apiUrl', async () => {
    fetchSpy.mockResolvedValue(ok());
    const source = createApiSource({
      config: { ...cfg, apiUrl: 'https://api.your-agency.com/' },
    });
    await source.update('pages', 'home', {});
    expect(fetchSpy.mock.calls[0]?.[0]).toBe('https://api.your-agency.com/content/home');
  });

  it('encodeURIComponent-s the id (rare but possible for edge slugs)', async () => {
    fetchSpy.mockResolvedValue(ok());
    const source = createApiSource({ config: cfg });
    await source.update('pages', 'a/b c', {});
    expect(fetchSpy.mock.calls[0]?.[0]).toBe(
      'https://api.your-agency.com/content/a%2Fb%20c',
    );
  });
});

describe('createApiSource — capabilities', () => {
  it('reports write: true, realtime: false', () => {
    const source = createApiSource({ config: cfg });
    expect(source.capabilities).toEqual({ write: true, realtime: false });
  });
});

describe('ApiRequestError', () => {
  it('exposes status and responseBody', () => {
    const e = new ApiRequestError(503, 'maintenance');
    expect(e.status).toBe(503);
    expect(e.responseBody).toBe('maintenance');
    expect(e.name).toBe('ApiRequestError');
  });
});

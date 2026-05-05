/**
 * ccms · overlay client (dev entry)
 *
 * Activated when injected by ccmsOverlay() during astro dev. Walks the DOM
 * finding [data-ccms-id] nodes, attaches inline editing, and POSTs changes
 * to /_ccms/api/update — the dev-only Astro route that writes through
 * collectionsSource.
 *
 * The shared UI lives in mount.ts; this file just supplies the
 * fetch-based saver. The production entry (client-prod.ts) shares the
 * same UI but saves through apiSource → editor API.
 *
 * Framework-free. Target: <3 KB gzip.
 */

import { mountOverlay, type ParsedRef } from './mount.js';

mountOverlay({
  saver: async (ref: ParsedRef, value: string) => {
    try {
      const res = await fetch('/_ccms/api/update', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...ref, value }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'unknown' }));
        return { ok: false, error: (err as { error?: string }).error ?? String(res.status) };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  },
});

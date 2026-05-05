/**
 * ccms · overlay client (production entry)
 *
 * Bundled to dist/client.<sha8>.js by scripts/build-prod.mjs and served
 * from /_assets/ccms/overlay.<sha8>.js by the SSR Lambda when an editor
 * session cookie is present (spec §5.2.2).
 *
 * Configuration is read from page meta tags:
 *   <meta name="ccms:api-url"      content="https://api.your-agency.com">
 *   <meta name="ccms:editor-token" content="...">  (per-render, refreshed)
 *   <html data-ccms-tenant="acme">
 *
 * Saves go through apiSource → editor API → DDB. SSR Lambda stays
 * read-only (spec §6.3).
 */

import { createApiSource } from './sources/api.js';
import { mountOverlay, type ParsedRef } from './mount.js';

const source = createApiSource();

mountOverlay({
  saver: async (ref: ParsedRef, value: string) => {
    try {
      await source.update(ref.collection, ref.id, { [ref.field]: value });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  },
});

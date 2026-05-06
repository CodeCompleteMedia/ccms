#!/usr/bin/env node
/**
 * Pre-build step for apps/web. Copies the production overlay bundle from
 * packages/overlay/dist/client.<hash>.js into apps/web/public/_assets/ccms/
 * as overlay.js so SSR can serve it via Astro's static-asset path.
 *
 * Why a stable filename: cache-busting via hashed names (per spec §1.5) is
 * preferable but adds a manifest read-and-emit pipeline. Phase 1 polish
 * item; today the bundle is small (~3 KB gzipped) and CloudFront caches
 * for whatever the response Cache-Control says.
 */
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = dirname(here);
const overlayDist = join(webRoot, '../../packages/overlay/dist');
const targetDir = join(webRoot, 'public/_assets/ccms');

mkdirSync(targetDir, { recursive: true });

const matches = readdirSync(overlayDist).filter((f) => /^client\.[0-9a-f]{8}\.js$/.test(f));
if (matches.length === 0) {
  console.error(
    'sync-overlay: no client.<hash>.js found in packages/overlay/dist. Run `pnpm --filter @ccms/overlay build:prod` first.',
  );
  process.exit(1);
}
if (matches.length > 1) {
  console.warn(`sync-overlay: multiple hashed bundles found (${matches.join(', ')}); using ${matches[0]}.`);
}

const src = readFileSync(join(overlayDist, matches[0]));
writeFileSync(join(targetDir, 'overlay.js'), src);
console.log(`sync-overlay: ${matches[0]} → public/_assets/ccms/overlay.js (${src.length} bytes)`);

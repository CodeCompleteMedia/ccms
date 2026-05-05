#!/usr/bin/env node
/**
 * Phase 1 §1.5 — production overlay bundle.
 *
 * Bundles src/client-prod.ts into dist/client.<sha8>.js and emits a
 * manifest.json the SSR Lambda reads to know the hashed filename. Bails
 * if the gzip size exceeds the §1.5 budget (4 KB).
 */
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = dirname(here);
const dist = join(pkg, 'dist');
const entry = join(pkg, 'src/client-prod.ts');
const tmp = join(dist, 'client-prod.tmp.js');

mkdirSync(dist, { recursive: true });

// Step 1: bundle to a temp file (we don't know the hashed name yet).
await build({
  entryPoints: [entry],
  outfile: tmp,
  bundle: true,
  minify: true,
  format: 'esm',
  target: 'es2022',
  platform: 'browser',
  legalComments: 'none',
  treeShaking: true,
});

// Step 2: hash the bundle, rename.
const bytes = readFileSync(tmp);
const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 8);
const finalName = `client.${hash}.js`;
const finalPath = join(dist, finalName);

// Step 3: clean any stale hashed bundles from previous builds, then write the new one.
for (const f of readdirSync(dist)) {
  if (/^client\.[0-9a-f]{8}\.js$/.test(f)) unlinkSync(join(dist, f));
}
writeFileSync(finalPath, bytes);
unlinkSync(tmp);

// Step 4: write manifest.
const manifest = {
  filename: finalName,
  hash,
  bytes: bytes.length,
  gzipBytes: gzipSync(bytes).length,
  builtAt: new Date().toISOString(),
};
writeFileSync(join(dist, 'overlay-manifest.json'), JSON.stringify(manifest, null, 2));

// Step 5: budget check.
const BUDGET_GZIP = 4 * 1024;
const status = manifest.gzipBytes <= BUDGET_GZIP ? '✓' : '✗';
console.log(
  `${status} ${finalName} — ${manifest.bytes} bytes (${manifest.gzipBytes} gzipped, budget ${BUDGET_GZIP})`,
);
if (manifest.gzipBytes > BUDGET_GZIP) {
  console.error(`Bundle exceeds §1.5 gzip budget of ${BUDGET_GZIP} bytes.`);
  process.exit(1);
}

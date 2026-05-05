#!/usr/bin/env node
/**
 * Copies canonical element files from apps/playground/src/elements/<name>/
 * to registry/elements/<name>/ and rebuilds registry/index.json.
 *
 * Run via: pnpm build:registry
 */
import { readdirSync, statSync, readFileSync, writeFileSync, mkdirSync, rmSync, cpSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const SRC = join(ROOT, 'apps/playground/src/elements');
const DEST = join(ROOT, 'registry/elements');
const INDEX_PATH = join(ROOT, 'registry/index.json');

function listElements(srcDir) {
  if (!statSync(srcDir, { throwIfNoEntry: false })?.isDirectory()) return [];
  return readdirSync(srcDir).filter((name) => {
    const full = join(srcDir, name);
    return statSync(full).isDirectory();
  });
}

function build() {
  const elements = listElements(SRC);
  if (elements.length === 0) {
    console.error(`[build:registry] No elements found in ${SRC}`);
    process.exit(1);
  }

  // Wipe destination to keep it clean.
  rmSync(DEST, { recursive: true, force: true });
  mkdirSync(DEST, { recursive: true });

  const manifest = { version: 1, elements: [] };

  for (const name of elements) {
    const srcPath = join(SRC, name);
    const destPath = join(DEST, name);
    const metaPath = join(srcPath, 'meta.json');

    let meta;
    try {
      meta = JSON.parse(readFileSync(metaPath, 'utf8'));
    } catch (err) {
      console.error(`[build:registry] missing or invalid meta.json for "${name}":`, err.message);
      process.exit(1);
    }

    cpSync(srcPath, destPath, { recursive: true });

    manifest.elements.push({
      name: meta.name,
      version: meta.version,
      description: meta.description,
      category: meta.category,
      tokens: meta.tokens ?? [],
    });

    console.log(`[build:registry] ✓ ${name} v${meta.version}`);
  }

  writeFileSync(INDEX_PATH, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(`[build:registry] wrote ${INDEX_PATH} (${manifest.elements.length} element${manifest.elements.length === 1 ? '' : 's'})`);
}

build();

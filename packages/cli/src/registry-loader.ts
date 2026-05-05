import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RegistryEntry, RegistryIndex } from './types.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * Locate the registry directory.
 *
 * Lookup order:
 *  1. CCMS_REGISTRY environment variable (absolute path)
 *  2. Bundled registry inside the CLI package (./registry sibling of ./dist)
 *  3. Workspace registry (walk up from CLI to find /registry/index.json)
 */
export function findRegistryRoot(): string {
  if (process.env.CCMS_REGISTRY) {
    const env = resolve(process.env.CCMS_REGISTRY);
    if (existsSync(join(env, 'index.json'))) return env;
    throw new Error(`CCMS_REGISTRY=${env} but no index.json found there`);
  }

  const bundled = resolve(__dirname, '..', 'registry');
  if (existsSync(join(bundled, 'index.json'))) return bundled;

  let dir = __dirname;
  while (true) {
    const candidate = join(dir, 'registry', 'index.json');
    if (existsSync(candidate)) return dirname(candidate);
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }

  throw new Error('Could not locate ccms registry. Set CCMS_REGISTRY or reinstall @ccms/cli.');
}

export function loadRegistryIndex(): RegistryIndex {
  const root = findRegistryRoot();
  const path = join(root, 'index.json');
  return JSON.parse(readFileSync(path, 'utf8')) as RegistryIndex;
}

export function loadElement(name: string): { entry: RegistryEntry; root: string } {
  const registryRoot = findRegistryRoot();
  const elementRoot = join(registryRoot, 'elements', name);
  const metaPath = join(elementRoot, 'meta.json');
  if (!existsSync(metaPath) || !statSync(elementRoot).isDirectory()) {
    throw new Error(`Element "${name}" not found in registry.`);
  }
  const entry = JSON.parse(readFileSync(metaPath, 'utf8')) as RegistryEntry;
  return { entry, root: elementRoot };
}

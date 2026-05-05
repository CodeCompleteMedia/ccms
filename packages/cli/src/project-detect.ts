import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { ProjectContext, ProjectConfig } from './types.js';

const ASTRO_CONFIG_NAMES = ['astro.config.mjs', 'astro.config.js', 'astro.config.ts', 'astro.config.cjs'];

export function findProjectRoot(start: string = process.cwd()): string {
  let dir = resolve(start);
  while (true) {
    for (const name of ASTRO_CONFIG_NAMES) {
      if (existsSync(join(dir, name))) return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) {
      throw new Error(
        `Could not find Astro project (no astro.config.* in ${start} or any parent). Run \`ccms\` inside an Astro project.`,
      );
    }
    dir = parent;
  }
}

export function findAstroConfig(root: string): string {
  for (const name of ASTRO_CONFIG_NAMES) {
    const path = join(root, name);
    if (existsSync(path)) return path;
  }
  throw new Error(`Astro config not found in ${root}`);
}

export function detectPackageManager(root: string): ProjectContext['packageManager'] {
  if (existsSync(join(root, 'pnpm-lock.yaml'))) return 'pnpm';
  if (existsSync(join(root, 'bun.lockb')) || existsSync(join(root, 'bun.lock'))) return 'bun';
  if (existsSync(join(root, 'yarn.lock'))) return 'yarn';
  if (existsSync(join(root, 'package-lock.json'))) return 'npm';
  return 'npm';
}

const DEFAULT_CONFIG: ProjectConfig = {
  componentsPath: 'src/components/ccms',
  contentPath: 'src/content',
  islandFramework: 'solid',
};

export function loadProjectConfig(root: string): ProjectConfig {
  const path = join(root, 'ccms.json');
  if (!existsSync(path)) return DEFAULT_CONFIG;
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    return { ...DEFAULT_CONFIG, ...parsed };
  } catch (err) {
    throw new Error(`ccms.json is invalid JSON: ${(err as Error).message}`);
  }
}

export function detectProject(start?: string): ProjectContext {
  const root = findProjectRoot(start);
  const astroConfigPath = findAstroConfig(root);
  const config = loadProjectConfig(root);
  const packageManager = detectPackageManager(root);
  const packageJsonPath = join(root, 'package.json');
  if (!existsSync(packageJsonPath) || !statSync(packageJsonPath).isFile()) {
    throw new Error(`package.json not found at ${packageJsonPath}`);
  }
  return { root, astroConfigPath, config, packageManager, packageJsonPath };
}

import { readFileSync, writeFileSync } from 'node:fs';
import pc from 'picocolors';
import type { ProjectContext } from './types.js';

interface PkgJson {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  [key: string]: unknown;
}

/**
 * Adds requested deps to package.json. Does NOT run install — the caller prints
 * a one-liner the user runs themselves (we don't want to surprise users by spawning
 * pnpm/npm without consent).
 */
export function addDependencies(
  ctx: ProjectContext,
  deps: Record<string, string>,
): { added: string[]; alreadyPresent: string[] } {
  const raw = readFileSync(ctx.packageJsonPath, 'utf8');
  const pkg: PkgJson = JSON.parse(raw);
  pkg.dependencies ??= {};
  const added: string[] = [];
  const alreadyPresent: string[] = [];

  for (const [name, version] of Object.entries(deps)) {
    if (pkg.dependencies[name] || pkg.devDependencies?.[name]) {
      alreadyPresent.push(name);
      continue;
    }
    pkg.dependencies[name] = version;
    added.push(`${name}@${version}`);
  }

  if (added.length > 0) {
    // Preserve trailing newline if present.
    const trailing = raw.endsWith('\n') ? '\n' : '';
    writeFileSync(ctx.packageJsonPath, `${JSON.stringify(pkg, null, 2)}${trailing}`, 'utf8');
    console.log(`  ${pc.green('update')}  package.json ${pc.dim('+ ' + added.join(', '))}`);
  }

  return { added, alreadyPresent };
}

export function installCommand(ctx: ProjectContext): string {
  switch (ctx.packageManager) {
    case 'pnpm':
      return 'pnpm install';
    case 'yarn':
      return 'yarn';
    case 'bun':
      return 'bun install';
    case 'npm':
    default:
      return 'npm install';
  }
}

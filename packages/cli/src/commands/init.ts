import { writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import pc from 'picocolors';
import { detectProject } from '../project-detect.js';
import { addDependencies, installCommand } from '../package-deps.js';

const CCMS_JSON = `{
  "$schema": "https://ccms.dev/schema/project.json",
  "componentsPath": "src/components/ccms",
  "contentPath": "src/content",
  "islandFramework": "solid"
}
`;

const CCMS_TOKENS = `{
  "color": {
    "surface":      { "value": "#0a0a0c" },
    "text":         { "value": "#f5f5f7" },
    "text-muted":   { "value": "rgba(245, 245, 247, 0.62)" },
    "accent":       { "value": "#a78bfa" },
    "accent-glow":  { "value": "rgba(167, 139, 250, 0.45)" },
    "border":       { "value": "rgba(245, 245, 247, 0.08)" },
    "border-strong":{ "value": "rgba(245, 245, 247, 0.16)" }
  },
  "font": {
    "display": { "value": "system-ui, -apple-system, sans-serif" },
    "body":    { "value": "system-ui, -apple-system, sans-serif" }
  },
  "size": {
    "step--1": { "value": "clamp(0.79rem, 0.77rem + 0.10vw, 0.85rem)" },
    "step-0":  { "value": "clamp(1rem, 0.95rem + 0.20vw, 1.13rem)" },
    "step-1":  { "value": "clamp(1.25rem, 1.18rem + 0.32vw, 1.50rem)" },
    "step-6":  { "value": "clamp(3.81rem, 2.55rem + 6.32vw, 6.31rem)" }
  },
  "space": {
    "2":  { "value": "0.5rem" },
    "3":  { "value": "0.75rem" },
    "4":  { "value": "1rem" },
    "6":  { "value": "2rem" },
    "12": { "value": "6rem" }
  },
  "radius": {
    "pill": { "value": "999px" }
  },
  "motion": {
    "ease-out-expo":   { "value": "cubic-bezier(0.16, 1, 0.3, 1)" },
    "ease-out-quart":  { "value": "cubic-bezier(0.25, 1, 0.5, 1)" },
    "ease-in-out":     { "value": "cubic-bezier(0.65, 0, 0.35, 1)" },
    "duration-fast":   { "value": "180ms" },
    "duration-base":   { "value": "320ms" },
    "duration-slow":   { "value": "640ms" }
  }
}
`;

export interface InitOptions {
  force: boolean;
}

export async function runInit(opts: InitOptions): Promise<void> {
  const ctx = detectProject();
  console.log(`${pc.bold('ccms init')} ${pc.dim('→')} ${ctx.root}\n`);

  const ccmsJson = join(ctx.root, 'ccms.json');
  const tokensJson = join(ctx.root, 'ccms.tokens.json');

  for (const [path, contents] of [
    [ccmsJson, CCMS_JSON],
    [tokensJson, CCMS_TOKENS],
  ] as const) {
    if (existsSync(path) && !opts.force) {
      console.log(`  ${pc.yellow('skip')}    ${path} ${pc.dim('(exists, use --force)')}`);
      continue;
    }
    writeFileSync(path, contents, 'utf8');
    console.log(`  ${pc.green('write ')}  ${path}`);
  }

  console.log('');
  const result = addDependencies(ctx, {
    '@ccms/core': '^0.0.1',
    '@ccms/tokens': '^0.0.1',
    zod: '^3.24.0',
  });
  if (result.added.length > 0) {
    console.log(`\n  Run ${pc.cyan(installCommand(ctx))} to install the new dependencies.`);
  }

  console.log(`\n${pc.bold('Next:')} add the tokens integration to your astro.config.*:`);
  console.log(pc.dim(
    "  import { ccmsTokens } from '@ccms/tokens/integration';\n" +
    '  export default defineConfig({\n' +
    '    integrations: [ccmsTokens()],\n' +
    '  });',
  ));
  console.log(`\nThen install elements with ${pc.cyan('ccms add <name>')}.`);
}

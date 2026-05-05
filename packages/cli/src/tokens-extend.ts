import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import pc from 'picocolors';

/**
 * Default values for any token an element declares but the consumer's
 * ccms.tokens.json doesn't yet have. These are the canonical ccms tokens —
 * consumers can override individual values, but missing tokens get filled in
 * here so elements always render with sane defaults.
 */
const TOKEN_DEFAULTS: Record<string, Record<string, string>> = {
  color: {
    surface: '#0a0a0c',
    'surface-2': '#13131a',
    text: '#f5f5f7',
    'text-muted': 'rgba(245, 245, 247, 0.62)',
    'text-subtle': 'rgba(245, 245, 247, 0.38)',
    accent: '#a78bfa',
    'accent-glow': 'rgba(167, 139, 250, 0.45)',
    border: 'rgba(245, 245, 247, 0.08)',
    'border-strong': 'rgba(245, 245, 247, 0.16)',
  },
  font: {
    display: "system-ui, -apple-system, sans-serif",
    body: "system-ui, -apple-system, sans-serif",
    mono: 'ui-monospace, SFMono-Regular, monospace',
  },
  size: {
    'step--1': 'clamp(0.79rem, 0.77rem + 0.10vw, 0.85rem)',
    'step-0': 'clamp(1rem, 0.95rem + 0.20vw, 1.13rem)',
    'step-1': 'clamp(1.25rem, 1.18rem + 0.32vw, 1.50rem)',
    'step-2': 'clamp(1.56rem, 1.44rem + 0.59vw, 2.00rem)',
    'step-3': 'clamp(1.95rem, 1.74rem + 1.06vw, 2.66rem)',
    'step-4': 'clamp(2.44rem, 2.05rem + 1.95vw, 3.55rem)',
    'step-5': 'clamp(3.05rem, 2.34rem + 3.55vw, 4.73rem)',
    'step-6': 'clamp(3.81rem, 2.55rem + 6.32vw, 6.31rem)',
  },
  space: {
    '1': '0.25rem',
    '2': '0.5rem',
    '3': '0.75rem',
    '4': '1rem',
    '5': '1.5rem',
    '6': '2rem',
    '8': '3rem',
    '10': '4rem',
    '12': '6rem',
    '16': '8rem',
  },
  radius: {
    sm: '6px',
    md: '10px',
    lg: '16px',
    pill: '999px',
  },
  motion: {
    'ease-out-expo': 'cubic-bezier(0.16, 1, 0.3, 1)',
    'ease-out-quart': 'cubic-bezier(0.25, 1, 0.5, 1)',
    'ease-in-out': 'cubic-bezier(0.65, 0, 0.35, 1)',
    'duration-fast': '180ms',
    'duration-base': '320ms',
    'duration-slow': '640ms',
  },
};

interface TokenLeaf {
  value: string;
  description?: string;
}
type TokensFile = Record<string, Record<string, TokenLeaf>>;

/**
 * Parse a token reference like "color.accent" or "size.step--1" into [group, key].
 * The key may itself contain dots (rare) or hyphens; we split only on the first dot.
 */
function parseTokenRef(ref: string): [string, string] | null {
  const i = ref.indexOf('.');
  if (i < 0) return null;
  return [ref.slice(0, i), ref.slice(i + 1)];
}

/**
 * Ensures every token referenced in `requiredTokens` exists in the project's
 * ccms.tokens.json. Adds missing tokens using TOKEN_DEFAULTS values, never
 * overwrites existing ones.
 *
 * Returns the list of tokens that were added so the caller can report them.
 */
export function extendTokens(opts: {
  projectRoot: string;
  requiredTokens: string[];
  dryRun?: boolean;
}): { added: string[]; missingDefault: string[] } {
  const tokensPath = join(opts.projectRoot, 'ccms.tokens.json');
  if (!existsSync(tokensPath)) {
    return { added: [], missingDefault: [] };
  }

  const raw = readFileSync(tokensPath, 'utf8');
  const tokens = JSON.parse(raw) as TokensFile;

  const added: string[] = [];
  const missingDefault: string[] = [];

  for (const ref of opts.requiredTokens) {
    const parsed = parseTokenRef(ref);
    if (!parsed) continue;
    const [group, key] = parsed;

    if (tokens[group]?.[key]) continue; // consumer already has it; never overwrite.

    const defaultValue = TOKEN_DEFAULTS[group]?.[key];
    if (!defaultValue) {
      missingDefault.push(ref);
      continue;
    }

    tokens[group] = tokens[group] ?? {};
    tokens[group]![key] = { value: defaultValue };
    added.push(ref);
  }

  if (added.length === 0) return { added, missingDefault };

  if (!opts.dryRun) {
    const trailing = raw.endsWith('\n') ? '\n' : '';
    writeFileSync(tokensPath, `${JSON.stringify(tokens, null, 2)}${trailing}`, 'utf8');
    console.log(`  ${pc.green('update')}  ccms.tokens.json ${pc.dim('+ ' + added.join(', '))}`);
  } else {
    console.log(`  ${pc.cyan('would')}   add ${added.length} token(s) to ccms.tokens.json`);
  }

  return { added, missingDefault };
}

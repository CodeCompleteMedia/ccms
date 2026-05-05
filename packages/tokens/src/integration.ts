import { readFileSync, writeFileSync, mkdirSync, existsSync, watch } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { tokensToCss, tokensToTypeDeclaration } from './compile.js';
import type { TokensFile } from './types.js';

export interface CcmsTokensOptions {
  /** Path to tokens.json relative to project root. Default: ./ccms.tokens.json */
  tokensFile?: string;
  /** Optional .d.ts emit path for token name autocomplete. Default: ./.ccms/tokens.d.ts */
  typesFile?: string;
  /** CSS output path. Default: ./.ccms/tokens.css */
  cssFile?: string;
}

interface AstroIntegration {
  name: string;
  hooks: Record<string, (params: unknown) => void | Promise<void>>;
}

function loadTokens(absPath: string): TokensFile {
  if (!existsSync(absPath)) {
    throw new Error(`[ccms/tokens] tokens file not found: ${absPath}`);
  }
  const raw = readFileSync(absPath, 'utf8');
  return JSON.parse(raw) as TokensFile;
}

function emit(opts: { tokensPath: string; cssPath: string; typesPath: string }): void {
  const tokens = loadTokens(opts.tokensPath);
  const css = tokensToCss(tokens);
  const dts = tokensToTypeDeclaration(tokens);
  mkdirSync(dirname(opts.cssPath), { recursive: true });
  writeFileSync(opts.cssPath, css, 'utf8');
  mkdirSync(dirname(opts.typesPath), { recursive: true });
  writeFileSync(opts.typesPath, dts, 'utf8');
}

export function ccmsTokens(options: CcmsTokensOptions = {}): AstroIntegration {
  const tokensFile = options.tokensFile ?? 'ccms.tokens.json';
  const typesFile = options.typesFile ?? '.ccms/tokens.d.ts';
  const cssFile = options.cssFile ?? '.ccms/tokens.css';

  return {
    name: '@ccms/tokens',
    hooks: {
      'astro:config:setup': (params: unknown) => {
        const p = params as {
          config: { root: URL };
          command: 'dev' | 'build' | 'preview' | 'sync';
          injectScript: (stage: 'page' | 'page-ssr' | 'before-hydration', content: string) => void;
          addWatchFile?: (path: string | URL) => void;
        };

        const root = p.config.root.pathname;
        const tokensPath = resolve(root, tokensFile);
        const cssPath = resolve(root, cssFile);
        const typesPath = resolve(root, typesFile);

        emit({ tokensPath, cssPath, typesPath });

        // Re-emit on dev when tokens change. Astro's HMR will pick up the CSS file.
        if (p.command === 'dev') {
          watch(tokensPath, { persistent: false }, () => {
            try {
              emit({ tokensPath, cssPath, typesPath });
            } catch (err) {
              console.error('[ccms/tokens] re-emit failed:', err);
            }
          });
        }

        if (p.addWatchFile) {
          p.addWatchFile(tokensPath);
        }

        // SSR-only import — Astro pipes this through Vite's CSS pipeline so the rules
        // land in each page's CSS bundle as a static <link>. Zero client JS.
        p.injectScript('page-ssr', `import ${JSON.stringify(cssPath)};`);
      },
    },
  };
}

export default ccmsTokens;

import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

interface AstroIntegration {
  name: string;
  hooks: Record<string, (params: unknown) => void | Promise<void>>;
}

export interface CcmsOverlayOptions {
  /** Override the env var that gates the overlay. Default: CCMS_OVERLAY=1. */
  envVar?: string;
}

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * Astro integration for ccms inline editing.
 *
 * Activated only when `CCMS_OVERLAY=1` (or the configured env var) AND running
 * in `astro dev`. Injects:
 *   - a client script that mounts the overlay UI
 *   - server routes that write back to ContentSource
 */
export function ccmsOverlay(opts: CcmsOverlayOptions = {}): AstroIntegration {
  const envVar = opts.envVar ?? 'CCMS_OVERLAY';
  const enabled = process.env[envVar] === '1';

  return {
    name: '@ccms/overlay',
    hooks: {
      'astro:config:setup': (params: unknown) => {
        const p = params as {
          command: 'dev' | 'build' | 'preview' | 'sync';
          injectRoute: (route: { pattern: string; entrypoint: URL | string; prerender?: boolean }) => void;
          injectScript: (stage: 'page' | 'page-ssr' | 'before-hydration', content: string) => void;
        };

        if (!enabled || p.command !== 'dev') return;

        // Resolve entrypoints to absolute file URLs — Astro's injectRoute does not
        // re-resolve bare specifiers, so it would otherwise look for a file relative
        // to the consumer project root.
        const updatePath = resolve(__dirname, 'routes/update.js');
        const entryPath = resolve(__dirname, 'routes/entry.js');

        p.injectRoute({
          pattern: '/_ccms/api/update',
          entrypoint: updatePath,
          prerender: false,
        });

        p.injectRoute({
          pattern: '/_ccms/api/entry/[collection]/[id]',
          entrypoint: entryPath,
          prerender: false,
        });

        p.injectScript('page', `import '@ccms/overlay/client';`);
      },
    },
  };
}

export default ccmsOverlay;

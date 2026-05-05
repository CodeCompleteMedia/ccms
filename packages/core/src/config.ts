import { resolve } from 'node:path';
import type { ContentSource } from './content-source.js';
import { createCollectionsSource } from './sources/collections.js';

export interface CcmsConfig {
  componentsPath?: string;
  contentPath?: string;
  islandFramework?: 'solid' | 'svelte' | 'none';
  source: ContentSource;
}

let activeConfig: CcmsConfig | null = null;

export function defineConfig(config: CcmsConfig): CcmsConfig {
  activeConfig = config;
  return config;
}

export function getConfig(): CcmsConfig {
  if (activeConfig) return activeConfig;
  // Default: read MD/MDX from <cwd>/src/content. Writable when CCMS_OVERLAY=1.
  const writable = process.env.CCMS_OVERLAY === '1';
  activeConfig = {
    componentsPath: 'src/components/ccms',
    contentPath: 'src/content',
    islandFramework: 'solid',
    source: createCollectionsSource({
      contentRoot: resolve(process.cwd(), 'src/content'),
      writable,
    }),
  };
  return activeConfig;
}

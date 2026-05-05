export interface RegistryFile {
  path: string;
  type: 'component' | 'style' | 'script' | 'schema';
  mergeInto?: string;
  exportName?: string;
  /**
   * Override the collection name for this schema entry. When omitted, falls
   * back to the element's `content.collection`. Use when one schema file
   * exports multiple collections (e.g. featured-work + projects).
   */
  collection?: string;
}

export interface RegistryDependencies {
  npm: Record<string, string>;
  registry: string[];
  astroIntegrations: string[];
}

export interface RegistryContent {
  collection: string;
  sample: string;
  sampleId: string;
}

export interface RegistryEntry {
  name: string;
  version: string;
  description: string;
  category: string;
  framework: 'astro';
  islands: ('solid' | 'svelte')[];
  dependencies: RegistryDependencies;
  files: RegistryFile[];
  content?: RegistryContent;
  tokens: string[];
}

export interface RegistryIndex {
  version: number;
  elements: Array<Pick<RegistryEntry, 'name' | 'version' | 'description' | 'category' | 'tokens'>>;
}

export interface ProjectConfig {
  componentsPath: string;
  contentPath: string;
  islandFramework: 'solid' | 'svelte' | 'none';
}

export interface ProjectContext {
  root: string;
  config: ProjectConfig;
  packageJsonPath: string;
  packageManager: 'pnpm' | 'npm' | 'yarn' | 'bun';
  astroConfigPath: string;
}

import {
  readFileSync,
  writeFileSync,
  existsSync,
  readdirSync,
  statSync,
  mkdirSync,
  unlinkSync,
} from 'node:fs';
import { join, resolve, basename, extname } from 'node:path';
import matter from 'gray-matter';
import {
  ReadOnlySourceError,
  EntryAlreadyExistsError,
  EntryNotFoundError,
} from '../content-source.js';
import type { ContentSource, Entry, Query, SourceCapabilities } from '../content-source.js';

export interface CollectionsSourceOptions {
  /** Absolute path to the project's content directory. Default: <projectRoot>/src/content */
  contentRoot: string;
  /**
   * If true, expose update() that patches MD/MDX frontmatter+body on disk.
   * Should only be enabled in dev. Default: false.
   */
  writable?: boolean;
}

const VALID_EXTS = new Set(['.md', '.mdx']);

function findEntryFile(contentRoot: string, collection: string, id: string): string | null {
  const dir = join(contentRoot, collection);
  if (!existsSync(dir)) return null;
  for (const ext of VALID_EXTS) {
    const candidate = join(dir, `${id}${ext}`);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function readEntry<T>(filePath: string, collection: string, id: string): Entry<T> {
  const raw = readFileSync(filePath, 'utf8');
  const parsed = matter(raw);
  return {
    id,
    collection,
    data: parsed.data as T,
    body: parsed.content,
  };
}

export function createCollectionsSource(opts: CollectionsSourceOptions): ContentSource {
  const root = resolve(opts.contentRoot);
  const writable = opts.writable ?? false;

  const capabilities: SourceCapabilities = {
    write: writable,
    realtime: false,
  };

  return {
    id: 'collections',
    capabilities,

    async get<T>(collection: string, id: string): Promise<Entry<T>> {
      const file = findEntryFile(root, collection, id);
      if (!file) throw new EntryNotFoundError(collection, id);
      return readEntry<T>(file, collection, id);
    },

    async list<T>(collection: string, query?: Query): Promise<Entry<T>[]> {
      const dir = join(root, collection);
      if (!existsSync(dir)) return [];
      const entries: Entry<T>[] = [];
      for (const name of readdirSync(dir)) {
        if (name.startsWith('_')) continue;
        const full = join(dir, name);
        const ext = extname(name);
        if (!VALID_EXTS.has(ext)) continue;
        if (!statSync(full).isFile()) continue;
        const id = basename(name, ext);
        entries.push(readEntry<T>(full, collection, id));
      }
      const offset = query?.offset ?? 0;
      const limit = query?.limit ?? entries.length;
      return entries.slice(offset, offset + limit);
    },

    async update<T>(collection: string, id: string, patch: Partial<T>): Promise<void> {
      if (!writable) throw new ReadOnlySourceError('collections');
      const file = findEntryFile(root, collection, id);
      if (!file) throw new EntryNotFoundError(collection, id);
      const raw = readFileSync(file, 'utf8');
      const parsed = matter(raw);
      const nextData = { ...(parsed.data as object), ...patch } as Record<string, unknown>;
      const next = matter.stringify(parsed.content, nextData);
      writeFileSync(file, next, 'utf8');
    },

    async create<T>(collection: string, id: string, data: T): Promise<void> {
      if (!writable) throw new ReadOnlySourceError('collections');
      assertSafeId(id);
      if (findEntryFile(root, collection, id)) {
        throw new EntryAlreadyExistsError(collection, id);
      }
      const dir = join(root, collection);
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
      const file = join(dir, `${id}.md`);
      const contents = matter.stringify('', data as Record<string, unknown>);
      writeFileSync(file, contents, 'utf8');
    },

    async delete(collection: string, id: string): Promise<void> {
      if (!writable) throw new ReadOnlySourceError('collections');
      const file = findEntryFile(root, collection, id);
      if (!file) throw new EntryNotFoundError(collection, id);
      unlinkSync(file);
    },
  };
}

function assertSafeId(id: string): void {
  if (!id || id.includes('/') || id.includes('\\') || id === '.' || id === '..' || id.includes('\0')) {
    throw new Error(`Invalid entry id: ${JSON.stringify(id)}`);
  }
}

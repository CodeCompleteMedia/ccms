import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCollectionsSource } from './collections.js';
import {
  EntryAlreadyExistsError,
  EntryNotFoundError,
  ReadOnlySourceError,
} from '../content-source.js';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ccms-collections-test-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function seedEntry(collection: string, id: string, frontmatter: Record<string, unknown>, body = '') {
  const dir = join(root, collection);
  mkdirSync(dir, { recursive: true });
  const fm = Object.entries(frontmatter)
    .map(([k, v]) => `${k}: ${JSON.stringify(v)}`)
    .join('\n');
  writeFileSync(join(dir, `${id}.md`), `---\n${fm}\n---\n${body}`, 'utf8');
}

describe('createCollectionsSource — read', () => {
  it('get() returns parsed frontmatter and body', async () => {
    seedEntry('pages', 'home', { title: 'Home', published: true }, 'Hello body');
    const source = createCollectionsSource({ contentRoot: root });
    const entry = await source.get<{ title: string; published: boolean }>('pages', 'home');
    expect(entry.id).toBe('home');
    expect(entry.collection).toBe('pages');
    expect(entry.data.title).toBe('Home');
    expect(entry.data.published).toBe(true);
    expect(entry.body?.trim()).toBe('Hello body');
  });

  it('get() throws EntryNotFoundError for missing entry', async () => {
    const source = createCollectionsSource({ contentRoot: root });
    await expect(source.get('pages', 'nope')).rejects.toThrow(EntryNotFoundError);
  });

  it('list() returns all entries in a collection', async () => {
    seedEntry('pages', 'a', { title: 'A' });
    seedEntry('pages', 'b', { title: 'B' });
    seedEntry('pages', 'c', { title: 'C' });
    const source = createCollectionsSource({ contentRoot: root });
    const entries = await source.list<{ title: string }>('pages');
    expect(entries.map((e) => e.id).sort()).toEqual(['a', 'b', 'c']);
  });

  it('list() honors offset and limit', async () => {
    for (const id of ['a', 'b', 'c', 'd']) seedEntry('pages', id, { title: id });
    const source = createCollectionsSource({ contentRoot: root });
    const slice = await source.list('pages', { offset: 1, limit: 2 });
    expect(slice).toHaveLength(2);
  });
});

describe('createCollectionsSource — write (writable: true)', () => {
  it('update() patches frontmatter, preserves body', async () => {
    seedEntry('pages', 'home', { title: 'Old', published: false }, 'Body stays');
    const source = createCollectionsSource({ contentRoot: root, writable: true });
    await source.update<{ title: string; published: boolean }>('pages', 'home', {
      title: 'New',
      published: true,
    });
    const entry = await source.get<{ title: string; published: boolean }>('pages', 'home');
    expect(entry.data.title).toBe('New');
    expect(entry.data.published).toBe(true);
    expect(entry.body?.trim()).toBe('Body stays');
  });

  it('update() throws EntryNotFoundError for missing entry', async () => {
    const source = createCollectionsSource({ contentRoot: root, writable: true });
    await expect(source.update('pages', 'nope', { title: 'x' })).rejects.toThrow(EntryNotFoundError);
  });

  it('create() writes a new entry that get() can read back', async () => {
    const source = createCollectionsSource({ contentRoot: root, writable: true });
    await source.create<{ title: string; tags: string[] }>('posts', 'first-post', {
      title: 'Hello',
      tags: ['intro', 'meta'],
    });
    const entry = await source.get<{ title: string; tags: string[] }>('posts', 'first-post');
    expect(entry.data.title).toBe('Hello');
    expect(entry.data.tags).toEqual(['intro', 'meta']);
  });

  it('create() creates the collection directory if missing', async () => {
    const source = createCollectionsSource({ contentRoot: root, writable: true });
    expect(existsSync(join(root, 'fresh'))).toBe(false);
    await source.create('fresh', 'item', { name: 'a' });
    expect(existsSync(join(root, 'fresh', 'item.md'))).toBe(true);
  });

  it('create() throws EntryAlreadyExistsError when entry exists', async () => {
    seedEntry('pages', 'home', { title: 'Existing' });
    const source = createCollectionsSource({ contentRoot: root, writable: true });
    await expect(source.create('pages', 'home', { title: 'New' })).rejects.toThrow(
      EntryAlreadyExistsError,
    );
  });

  it.each([['..'], ['.'], ['nested/path'], ['back\\slash'], ['']])(
    'create() rejects invalid id %j',
    async (badId) => {
      const source = createCollectionsSource({ contentRoot: root, writable: true });
      await expect(source.create('pages', badId, { title: 'x' })).rejects.toThrow(
        /invalid entry id/i,
      );
    },
  );

  it('delete() removes the entry file', async () => {
    seedEntry('pages', 'home', { title: 'Bye' });
    const source = createCollectionsSource({ contentRoot: root, writable: true });
    await source.delete('pages', 'home');
    expect(existsSync(join(root, 'pages', 'home.md'))).toBe(false);
    await expect(source.get('pages', 'home')).rejects.toThrow(EntryNotFoundError);
  });

  it('delete() throws EntryNotFoundError for missing entry', async () => {
    const source = createCollectionsSource({ contentRoot: root, writable: true });
    await expect(source.delete('pages', 'gone')).rejects.toThrow(EntryNotFoundError);
  });
});

describe('createCollectionsSource — read-only enforcement', () => {
  it('update/create/delete all throw ReadOnlySourceError when writable is false', async () => {
    seedEntry('pages', 'home', { title: 'Read only' });
    const source = createCollectionsSource({ contentRoot: root });
    await expect(source.update('pages', 'home', { title: 'x' })).rejects.toThrow(
      ReadOnlySourceError,
    );
    await expect(source.create('pages', 'new', { title: 'x' })).rejects.toThrow(
      ReadOnlySourceError,
    );
    await expect(source.delete('pages', 'home')).rejects.toThrow(ReadOnlySourceError);
  });

  it('capabilities reflect the writable flag', () => {
    expect(createCollectionsSource({ contentRoot: root }).capabilities.write).toBe(false);
    expect(createCollectionsSource({ contentRoot: root, writable: true }).capabilities.write).toBe(
      true,
    );
  });
});

import type { APIRoute } from 'astro';
import { getConfig } from '@ccms/core';

interface UpdateBody {
  collection: string;
  id: string;
  field: string;
  value: unknown;
}

export const prerender = false;

// Serialize writes per (collection, id). Astro's content layer races on parallel
// renames of .astro/data-store.json.tmp → .json. A per-key chain keeps the
// read-mutate-write cycle atomic without blocking unrelated edits.
const writeChain = new Map<string, Promise<unknown>>();

function chain<T>(key: string, work: () => Promise<T>): Promise<T> {
  const prev = writeChain.get(key) ?? Promise.resolve();
  const next = prev.then(work, work);
  writeChain.set(
    key,
    next.finally(() => {
      if (writeChain.get(key) === next) writeChain.delete(key);
    }),
  );
  return next;
}

export const POST: APIRoute = async ({ request }) => {
  let body: UpdateBody;
  try {
    body = (await request.json()) as UpdateBody;
  } catch {
    return json({ error: 'invalid_json' }, 400);
  }

  if (!body || typeof body.collection !== 'string' || typeof body.id !== 'string' || typeof body.field !== 'string') {
    return json({ error: 'missing_fields' }, 400);
  }

  const config = getConfig();
  if (!config.source.capabilities.write) {
    return json({ error: 'source_readonly' }, 403);
  }

  const key = `${body.collection}:${body.id}`;
  try {
    await chain(key, async () => {
      const existing = await config.source.get(body.collection, body.id);
      const data = structuredClone(existing.data) as Record<string, unknown>;
      setPath(data, parsePath(body.field), body.value);
      await config.source.update(body.collection, body.id, data);
    });
  } catch (err) {
    return json({ error: (err as Error).message }, 500);
  }

  return json({ ok: true });
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

type PathSegment = { kind: 'key'; key: string } | { kind: 'index'; index: number };

export function parsePath(field: string): PathSegment[] {
  if (!field) throw new Error('empty_field');
  return field.split('.').map((seg, i) => {
    if (/^\d+$/.test(seg)) {
      // First segment can never be an array index — top-level data is an object.
      if (i === 0) return { kind: 'key', key: seg };
      return { kind: 'index', index: Number(seg) };
    }
    return { kind: 'key', key: seg };
  });
}

export function setPath(target: Record<string, unknown>, segments: PathSegment[], value: unknown): void {
  let cursor: unknown = target;
  for (let i = 0; i < segments.length - 1; i++) {
    const seg = segments[i]!;
    const next = segments[i + 1]!;
    if (seg.kind === 'key') {
      const obj = cursor as Record<string, unknown>;
      if (obj[seg.key] === undefined || obj[seg.key] === null) {
        obj[seg.key] = next.kind === 'index' ? [] : {};
      }
      cursor = obj[seg.key];
    } else {
      const arr = cursor as unknown[];
      if (arr[seg.index] === undefined || arr[seg.index] === null) {
        arr[seg.index] = next.kind === 'index' ? [] : {};
      }
      cursor = arr[seg.index];
    }
  }
  const last = segments[segments.length - 1]!;
  if (last.kind === 'key') {
    (cursor as Record<string, unknown>)[last.key] = value;
  } else {
    (cursor as unknown[])[last.index] = value;
  }
}

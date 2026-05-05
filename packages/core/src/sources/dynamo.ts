import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
} from '@aws-sdk/lib-dynamodb';
import {
  EntryAlreadyExistsError,
  EntryNotFoundError,
  ReadOnlySourceError,
} from '../content-source.js';
import type { ContentSource, Entry, Query, SourceCapabilities } from '../content-source.js';

export type DynamoSourceMode = 'readonly' | 'readwrite';

export interface DynamoSourceOptions {
  /** DynamoDB table name. From SST output, e.g. `ccms-dev-ccmsprodTable-xxx`. */
  tableName: string;
  /** Tenant id; prepended to every PK as `TENANT#<id>`. */
  tenantId: string;
  /**
   * `'readonly'` makes update/create/delete throw ReadOnlySourceError without
   * touching DDB. The actual security boundary is IAM (SSR Lambda has no
   * write actions per spec §6.3); this flag exists for fail-fast in app code
   * and to keep capabilities accurate for callers like the editor SPA.
   */
  mode: DynamoSourceMode;
  /** AWS region. Defaults to `process.env.AWS_REGION` then `us-west-2`. */
  region?: string;
  /**
   * Pre-constructed client. Tests pass a mocked DynamoDBDocumentClient;
   * production callers typically omit this and let dynamoSource construct
   * its own — which is the whole point of the §6.3 wrapper pattern, since
   * the alternative would force every caller to import the AWS SDK.
   */
  client?: DynamoDBDocumentClient;
}

export function createDynamoSource(opts: DynamoSourceOptions): ContentSource {
  const { tableName, tenantId, mode } = opts;
  const client = opts.client ?? createDdbClient(opts.region);
  const pk = `TENANT#${tenantId}`;
  const writable = mode === 'readwrite';
  const capabilities: SourceCapabilities = { write: writable, realtime: false };

  return {
    id: 'dynamo',
    capabilities,

    async get<T>(collection: string, id: string): Promise<Entry<T>> {
      const sk = makeSk(collection, id);
      const out = await client.send(
        new GetCommand({ TableName: tableName, Key: { pk, sk } }),
      );
      if (!out.Item) throw new EntryNotFoundError(collection, id);
      return itemToEntry<T>(out.Item, collection, id);
    },

    async list<T>(collection: string, query?: Query): Promise<Entry<T>[]> {
      const out = await client.send(
        new QueryCommand({
          TableName: tableName,
          KeyConditionExpression: 'pk = :pk AND begins_with(sk, :prefix)',
          ExpressionAttributeValues: {
            ':pk': pk,
            ':prefix': makeSkPrefix(collection),
          },
        }),
      );
      const all = (out.Items ?? []).map((it: Record<string, unknown>) => {
        const parsed = parseSk(it.sk as string);
        return itemToEntry<T>(it, parsed?.collection ?? collection, parsed?.id ?? '');
      });
      const offset = query?.offset ?? 0;
      const limit = query?.limit ?? all.length;
      return all.slice(offset, offset + limit);
    },

    async update<T>(collection: string, id: string, patch: Partial<T>): Promise<void> {
      if (!writable) throw new ReadOnlySourceError('dynamo');
      const sk = makeSk(collection, id);
      // Read-modify-write: simpler than building UpdateExpression for nested
      // partial patches. Concurrency: §0.7's collectionsSource accepted the
      // same race; addressing with conditional puts is a future polish.
      const current = await client.send(
        new GetCommand({ TableName: tableName, Key: { pk, sk } }),
      );
      if (!current.Item) throw new EntryNotFoundError(collection, id);
      const currentData = (current.Item.data as Record<string, unknown>) ?? {};
      const nextData = { ...currentData, ...patch };
      await client.send(
        new PutCommand({
          TableName: tableName,
          Item: {
            ...current.Item,
            pk,
            sk,
            collection,
            id,
            data: nextData,
          },
          ConditionExpression: 'attribute_exists(pk)',
        }),
      );
    },

    async create<T>(collection: string, id: string, data: T): Promise<void> {
      if (!writable) throw new ReadOnlySourceError('dynamo');
      const sk = makeSk(collection, id);
      try {
        await client.send(
          new PutCommand({
            TableName: tableName,
            Item: { pk, sk, collection, id, data: data as object },
            ConditionExpression: 'attribute_not_exists(pk)',
          }),
        );
      } catch (err) {
        if (isConditionalCheckFailed(err)) throw new EntryAlreadyExistsError(collection, id);
        throw err;
      }
    },

    async delete(collection: string, id: string): Promise<void> {
      if (!writable) throw new ReadOnlySourceError('dynamo');
      const sk = makeSk(collection, id);
      try {
        await client.send(
          new DeleteCommand({
            TableName: tableName,
            Key: { pk, sk },
            ConditionExpression: 'attribute_exists(pk)',
          }),
        );
      } catch (err) {
        if (isConditionalCheckFailed(err)) throw new EntryNotFoundError(collection, id);
        throw err;
      }
    },
  };
}

/**
 * Build a DDB document client.
 *
 * Why `new` instead of the documented `DynamoDBDocumentClient.from(...)`:
 * Astro's Vite SSR build dropped the `DynamoDBDocumentClient` class out of
 * the bundle when the only reference to it was a static method call
 * (`.from()`), making the call return `undefined` at runtime. Using `new`
 * forces the bundler to keep the class reachable.
 *
 * The constructor is marked `protected` in the SDK's `.d.ts` but is fully
 * public at runtime — `.from()` is just `return new this(...)` internally.
 */
export function createDdbClient(region?: string): DynamoDBDocumentClient {
  const ddb = new DynamoDBClient({
    region: region ?? process.env.AWS_REGION ?? 'us-west-2',
  });
  // @ts-expect-error: protected ctor in the .d.ts; public in JS. See above.
  return new DynamoDBDocumentClient(ddb);
}

// --- SK encoding ----------------------------------------------------------

/**
 * Map a (collection, id) to a sort key per spec §4.4. `pages` is the only
 * top-level entity type; everything else is treated as a collection item.
 */
export function makeSk(collection: string, id: string): string {
  if (collection === 'pages') return `PAGE#${id}`;
  return `COLLECTION#${collection}#${id}`;
}

export function makeSkPrefix(collection: string): string {
  if (collection === 'pages') return 'PAGE#';
  return `COLLECTION#${collection}#`;
}

export function parseSk(sk: string): { collection: string; id: string } | null {
  if (sk.startsWith('PAGE#')) return { collection: 'pages', id: sk.slice(5) };
  if (sk.startsWith('COLLECTION#')) {
    const rest = sk.slice('COLLECTION#'.length);
    const idx = rest.indexOf('#');
    if (idx < 0) return null;
    return { collection: rest.slice(0, idx), id: rest.slice(idx + 1) };
  }
  return null;
}

// --- Item shape -----------------------------------------------------------

function itemToEntry<T>(
  item: Record<string, unknown>,
  collection: string,
  id: string,
): Entry<T> {
  const entry: Entry<T> = {
    id,
    collection,
    data: (item.data as T) ?? ({} as T),
  };
  if (typeof item.body === 'string') entry.body = item.body;
  return entry;
}

// --- Error detection ------------------------------------------------------

function isConditionalCheckFailed(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const name = (err as { name?: string }).name;
  return name === 'ConditionalCheckFailedException';
}

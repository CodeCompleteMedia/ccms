import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
} from '@aws-sdk/lib-dynamodb';
import { mockClient } from 'aws-sdk-client-mock';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  EntryAlreadyExistsError,
  EntryNotFoundError,
  ReadOnlySourceError,
} from '../content-source.js';
import { createDynamoSource, makeSk, makeSkPrefix, parseSk } from './dynamo.js';

const TABLE = 'ccms-test';
const TENANT = 'default';

const ddbMock = mockClient(DynamoDBDocumentClient);

beforeEach(() => {
  ddbMock.reset();
});

function makeSource(mode: 'readonly' | 'readwrite' = 'readwrite') {
  const client = DynamoDBDocumentClient.from(new DynamoDBClient({ region: 'us-west-2' }));
  return createDynamoSource({ tableName: TABLE, tenantId: TENANT, mode, client });
}

describe('SK encoding', () => {
  it("`pages` collection uses PAGE#<id>", () => {
    expect(makeSk('pages', 'home')).toBe('PAGE#home');
    expect(makeSkPrefix('pages')).toBe('PAGE#');
  });

  it('other collections use COLLECTION#<name>#<id>', () => {
    expect(makeSk('blog', 'first-post')).toBe('COLLECTION#blog#first-post');
    expect(makeSkPrefix('blog')).toBe('COLLECTION#blog#');
  });

  it('parseSk reverses both forms', () => {
    expect(parseSk('PAGE#home')).toEqual({ collection: 'pages', id: 'home' });
    expect(parseSk('COLLECTION#blog#first-post')).toEqual({
      collection: 'blog',
      id: 'first-post',
    });
    expect(parseSk('AUDIT#whatever')).toBeNull();
  });
});

describe('createDynamoSource — get', () => {
  it('returns Entry when item exists', async () => {
    ddbMock.on(GetCommand).resolves({
      Item: {
        pk: 'TENANT#default',
        sk: 'PAGE#home',
        collection: 'pages',
        id: 'home',
        data: { title: 'Home' },
        body: 'Welcome',
      },
    });
    const source = makeSource();
    const entry = await source.get<{ title: string }>('pages', 'home');
    expect(entry.id).toBe('home');
    expect(entry.collection).toBe('pages');
    expect(entry.data.title).toBe('Home');
    expect(entry.body).toBe('Welcome');
  });

  it('throws EntryNotFoundError when item missing', async () => {
    ddbMock.on(GetCommand).resolves({});
    const source = makeSource();
    await expect(source.get('pages', 'nope')).rejects.toThrow(EntryNotFoundError);
  });

  it('uses the right key shape', async () => {
    ddbMock.on(GetCommand).resolves({
      Item: { pk: 'TENANT#default', sk: 'COLLECTION#blog#x', collection: 'blog', id: 'x', data: {} },
    });
    const source = makeSource();
    await source.get('blog', 'x');
    const call = ddbMock.commandCalls(GetCommand)[0];
    expect(call?.args[0].input).toMatchObject({
      TableName: TABLE,
      Key: { pk: 'TENANT#default', sk: 'COLLECTION#blog#x' },
    });
  });
});

describe('createDynamoSource — list', () => {
  it('queries with begins_with and parses items into entries', async () => {
    ddbMock.on(QueryCommand).resolves({
      Items: [
        { pk: 'TENANT#default', sk: 'COLLECTION#blog#a', collection: 'blog', id: 'a', data: { title: 'A' } },
        { pk: 'TENANT#default', sk: 'COLLECTION#blog#b', collection: 'blog', id: 'b', data: { title: 'B' } },
      ],
    });
    const source = makeSource();
    const entries = await source.list<{ title: string }>('blog');
    expect(entries.map((e) => e.id)).toEqual(['a', 'b']);
    expect(entries.every((e) => e.collection === 'blog')).toBe(true);
    const call = ddbMock.commandCalls(QueryCommand)[0];
    expect(call?.args[0].input.ExpressionAttributeValues).toEqual({
      ':pk': 'TENANT#default',
      ':prefix': 'COLLECTION#blog#',
    });
  });

  it('honors offset and limit', async () => {
    ddbMock.on(QueryCommand).resolves({
      Items: ['a', 'b', 'c', 'd'].map((id) => ({
        pk: 'TENANT#default',
        sk: `COLLECTION#blog#${id}`,
        collection: 'blog',
        id,
        data: {},
      })),
    });
    const source = makeSource();
    const slice = await source.list('blog', { offset: 1, limit: 2 });
    expect(slice.map((e) => e.id)).toEqual(['b', 'c']);
  });

  it('empty result returns empty array', async () => {
    ddbMock.on(QueryCommand).resolves({});
    const source = makeSource();
    const entries = await source.list('blog');
    expect(entries).toEqual([]);
  });
});

describe('createDynamoSource — update', () => {
  it('merges patch into existing data and writes back', async () => {
    ddbMock
      .on(GetCommand)
      .resolves({
        Item: {
          pk: 'TENANT#default',
          sk: 'PAGE#home',
          collection: 'pages',
          id: 'home',
          data: { title: 'Old', published: false },
        },
      })
      .on(PutCommand)
      .resolves({});
    const source = makeSource();
    await source.update<{ title: string; published: boolean }>('pages', 'home', {
      title: 'New',
    });
    const put = ddbMock.commandCalls(PutCommand)[0];
    expect(put?.args[0].input.Item).toMatchObject({
      pk: 'TENANT#default',
      sk: 'PAGE#home',
      data: { title: 'New', published: false },
    });
  });

  it('throws EntryNotFoundError when entry missing', async () => {
    ddbMock.on(GetCommand).resolves({});
    const source = makeSource();
    await expect(source.update('pages', 'nope', { title: 'x' })).rejects.toThrow(
      EntryNotFoundError,
    );
  });
});

describe('createDynamoSource — create', () => {
  it('puts a new item with attribute_not_exists guard', async () => {
    ddbMock.on(PutCommand).resolves({});
    const source = makeSource();
    await source.create<{ title: string }>('pages', 'about', { title: 'About' });
    const call = ddbMock.commandCalls(PutCommand)[0];
    expect(call?.args[0].input).toMatchObject({
      TableName: TABLE,
      ConditionExpression: 'attribute_not_exists(pk)',
      Item: {
        pk: 'TENANT#default',
        sk: 'PAGE#about',
        collection: 'pages',
        id: 'about',
        data: { title: 'About' },
      },
    });
  });

  it('translates ConditionalCheckFailedException to EntryAlreadyExistsError', async () => {
    const err = Object.assign(new Error('conflict'), { name: 'ConditionalCheckFailedException' });
    ddbMock.on(PutCommand).rejects(err);
    const source = makeSource();
    await expect(source.create('pages', 'home', { title: 'x' })).rejects.toThrow(
      EntryAlreadyExistsError,
    );
  });

  it('passes through other errors', async () => {
    ddbMock.on(PutCommand).rejects(new Error('throughput exceeded'));
    const source = makeSource();
    await expect(source.create('pages', 'home', { title: 'x' })).rejects.toThrow(
      'throughput exceeded',
    );
  });
});

describe('createDynamoSource — delete', () => {
  it('deletes with attribute_exists guard', async () => {
    ddbMock.on(DeleteCommand).resolves({});
    const source = makeSource();
    await source.delete('pages', 'home');
    const call = ddbMock.commandCalls(DeleteCommand)[0];
    expect(call?.args[0].input).toMatchObject({
      TableName: TABLE,
      Key: { pk: 'TENANT#default', sk: 'PAGE#home' },
      ConditionExpression: 'attribute_exists(pk)',
    });
  });

  it('translates ConditionalCheckFailedException to EntryNotFoundError', async () => {
    const err = Object.assign(new Error('missing'), { name: 'ConditionalCheckFailedException' });
    ddbMock.on(DeleteCommand).rejects(err);
    const source = makeSource();
    await expect(source.delete('pages', 'gone')).rejects.toThrow(EntryNotFoundError);
  });
});

describe('createDynamoSource — read-only enforcement', () => {
  it('update/create/delete throw ReadOnlySourceError before any DDB call', async () => {
    const source = makeSource('readonly');
    await expect(source.update('pages', 'home', { title: 'x' })).rejects.toThrow(
      ReadOnlySourceError,
    );
    await expect(source.create('pages', 'new', { title: 'x' })).rejects.toThrow(
      ReadOnlySourceError,
    );
    await expect(source.delete('pages', 'home')).rejects.toThrow(ReadOnlySourceError);
    expect(ddbMock.commandCalls(PutCommand)).toHaveLength(0);
    expect(ddbMock.commandCalls(DeleteCommand)).toHaveLength(0);
    expect(ddbMock.commandCalls(GetCommand)).toHaveLength(0);
  });

  it('capabilities reflect mode', () => {
    expect(makeSource('readonly').capabilities.write).toBe(false);
    expect(makeSource('readwrite').capabilities.write).toBe(true);
  });
});

describe('createDynamoSource — multi-tenant key isolation', () => {
  it('every command scopes pk to TENANT#<tenantId>', async () => {
    ddbMock
      .on(GetCommand)
      .resolves({ Item: { pk: 'TENANT#acme', sk: 'PAGE#x', collection: 'pages', id: 'x', data: {} } })
      .on(QueryCommand)
      .resolves({})
      .on(PutCommand)
      .resolves({})
      .on(DeleteCommand)
      .resolves({});

    const client = DynamoDBDocumentClient.from(new DynamoDBClient({ region: 'us-west-2' }));
    const source = createDynamoSource({
      tableName: TABLE,
      tenantId: 'acme',
      mode: 'readwrite',
      client,
    });

    await source.get('pages', 'x');
    await source.list('blog');
    await source.create('pages', 'new', { title: 'n' });
    await source.delete('pages', 'old');

    const getCall = ddbMock.commandCalls(GetCommand)[0]?.args[0].input;
    const queryCall = ddbMock.commandCalls(QueryCommand)[0]?.args[0].input;
    const putCall = ddbMock.commandCalls(PutCommand)[0]?.args[0].input;
    const delCall = ddbMock.commandCalls(DeleteCommand)[0]?.args[0].input;

    expect(getCall?.Key?.pk).toBe('TENANT#acme');
    expect(queryCall?.ExpressionAttributeValues?.[':pk']).toBe('TENANT#acme');
    expect(putCall?.Item?.pk).toBe('TENANT#acme');
    expect(delCall?.Key?.pk).toBe('TENANT#acme');
  });
});

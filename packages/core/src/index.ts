export type {
  ContentSource,
  Entry,
  Query,
  SourceCapabilities,
} from './content-source.js';
export {
  ReadOnlySourceError,
  EntryAlreadyExistsError,
  EntryNotFoundError,
} from './content-source.js';
export { defineConfig, getConfig } from './config.js';
export type { CcmsConfig } from './config.js';
export { useContent, useContentList } from './use-content.js';
export { editableId, parseEditableId, EDITABLE_ATTR } from './editable.js';
export type { EditableRef } from './editable.js';
export { z, defineElementSchema } from './schema.js';
export { createCollectionsSource } from './sources/collections.js';
export type { CollectionsSourceOptions } from './sources/collections.js';
// Note: dynamoSource is NOT re-exported here. Import from
// `@ccms/core/sources/dynamo` directly so consumers that don't use DDB
// don't pull the AWS SDK into their bundle (the SDK is an optional peer).

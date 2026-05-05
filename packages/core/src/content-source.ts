export interface Entry<T> {
  id: string;
  collection: string;
  data: T;
  body?: string;
}

export interface Query {
  filter?: Record<string, unknown>;
  limit?: number;
  offset?: number;
  orderBy?: string;
}

export interface SourceCapabilities {
  write: boolean;
  realtime: boolean;
}

export interface ContentSource {
  readonly id: string;
  readonly capabilities: SourceCapabilities;
  get<T>(collection: string, id: string): Promise<Entry<T>>;
  list<T>(collection: string, query?: Query): Promise<Entry<T>[]>;
  update<T>(collection: string, id: string, patch: Partial<T>): Promise<void>;
  create<T>(collection: string, id: string, data: T): Promise<void>;
  delete(collection: string, id: string): Promise<void>;
}

export class ReadOnlySourceError extends Error {
  constructor(sourceId: string) {
    super(`ContentSource "${sourceId}" does not support writes`);
    this.name = 'ReadOnlySourceError';
  }
}

export class EntryAlreadyExistsError extends Error {
  constructor(collection: string, id: string) {
    super(`Entry already exists: ${collection}/${id}`);
    this.name = 'EntryAlreadyExistsError';
  }
}

export class EntryNotFoundError extends Error {
  constructor(collection: string, id: string) {
    super(`Entry not found: ${collection}/${id}`);
    this.name = 'EntryNotFoundError';
  }
}

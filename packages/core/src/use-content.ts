import { getConfig } from './config.js';
import type { Entry, Query } from './content-source.js';

export async function useContent<T>(collection: string, id: string): Promise<Entry<T>> {
  return getConfig().source.get<T>(collection, id);
}

export async function useContentList<T>(
  collection: string,
  query?: Query,
): Promise<Entry<T>[]> {
  return getConfig().source.list<T>(collection, query);
}

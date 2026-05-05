export { z } from 'zod';
export type { ZodTypeAny, ZodObject, ZodRawShape } from 'zod';

export interface ElementSchema {
  collection: string;
  schema: unknown;
}

export function defineElementSchema<T>(spec: { collection: string; schema: T }): {
  collection: string;
  schema: T;
} {
  return spec;
}

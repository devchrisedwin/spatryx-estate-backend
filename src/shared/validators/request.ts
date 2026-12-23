import type { Request } from 'express';
import type { ZodType } from 'zod';

export function getValidated<T>(req: Request, key: 'body' | 'query' | 'params'): T {
  const value = req.validated?.[key];
  return value as T;
}

export function schemaRef<T extends ZodType>(schema: T): T {
  return schema;
}

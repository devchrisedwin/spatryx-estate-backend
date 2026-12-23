import type { RequestHandler } from 'express';
import { ZodError } from 'zod';
import type { ZodType } from 'zod';
import { BadRequestError } from '../errors/index.js';

export type ValidationSource = 'body' | 'query' | 'params';

export interface OpenApiValidationMetadata {
  source: ValidationSource;
  schema: ZodType;
}

export type DocumentedValidationHandler = RequestHandler & {
  __openapiValidation?: OpenApiValidationMetadata;
};

function formatIssues(error: ZodError): Array<{ path: string; message: string; code: string }> {
  return error.issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
    code: issue.code,
  }));
}

export function validate(schema: ZodType, source: ValidationSource = 'body'): RequestHandler {
  const handler: DocumentedValidationHandler = (req, _res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      next(new BadRequestError('Validation failed', formatIssues(result.error), 'VALIDATION_ERROR'));
      return;
    }

    req.validated = {
      ...(req.validated ?? {}),
      [source]: result.data,
    };
    next();
  };
  handler.__openapiValidation = { source, schema };
  return handler;
}

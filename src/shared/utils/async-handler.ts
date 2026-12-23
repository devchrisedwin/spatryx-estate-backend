import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { withDatabaseRetry } from './database-retry.js';

type AsyncRequestHandler = (
  req: Request,
  res: Response,
  next: NextFunction,
) => Promise<unknown> | unknown;

const READ_ONLY_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function asyncHandler(handler: AsyncRequestHandler): RequestHandler {
  return (req, res, next) => {
    const execute = () => Promise.resolve(handler(req, res, next));
    const operation = READ_ONLY_METHODS.has(req.method.toUpperCase())
      ? () => withDatabaseRetry(execute, { canRetry: () => !res.headersSent })
      : execute;

    operation().catch(next);
  };
}

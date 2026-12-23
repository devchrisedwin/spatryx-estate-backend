import type { ErrorRequestHandler, RequestHandler } from 'express';
import { Prisma } from '../../generated/prisma/client.js';
import { env } from '../../config/env.js';
import { ZodError } from 'zod';
import type { ApiErrorBody } from '../utils/api-response.js';
import { AppError, BadRequestError, NotFoundError, ServiceUnavailableError } from '../errors/index.js';
import { isTransientDatabaseError } from '../utils/database-retry.js';
import { logger } from '../services/logger.js';
import { reportIncident } from '../../modules/admin/admin-incident.service.js';

function mapPrismaError(error: Prisma.PrismaClientKnownRequestError): AppError | null {
  switch (error.code) {
    case 'P2002': {
      const target = error.meta?.['target'];
      const fields = Array.isArray(target) ? target.join(', ') : String(target ?? 'field');
      return new AppError(`A record with this ${fields} already exists`, 409, 'UNIQUE_CONSTRAINT', {
        fields,
      });
    }
    case 'P2003':
      return new BadRequestError('Related record does not exist', undefined, 'FOREIGN_KEY_CONSTRAINT');
    case 'P2025':
      return new NotFoundError('The requested record was not found');
    case 'P2014':
      return new BadRequestError('This change would violate a required relation', undefined, 'RELATION_VIOLATION');
    default:
      return null;
  }
}

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new NotFoundError(`Route ${req.method} ${req.originalUrl} not found`, undefined, 'ROUTE_NOT_FOUND'));
};

// Express requires exactly four parameters for error middleware; `_next` is unused by design.
export const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  let appError: AppError;

  if (error instanceof AppError) {
    appError = error;
  } else if (error instanceof ZodError) {
    appError = new BadRequestError(
      'Validation failed',
      error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
      'VALIDATION_ERROR',
    );
  } else if (isTransientDatabaseError(error)) {
    appError = new ServiceUnavailableError(
      'Database is temporarily unavailable. Please retry shortly.',
      { retryable: true },
      'DATABASE_UNAVAILABLE',
    );
  } else if (error instanceof Prisma.PrismaClientKnownRequestError) {
    appError =
      mapPrismaError(error) ??
      new AppError('Database request failed', 500, 'DATABASE_ERROR', undefined, false);
  } else if (error instanceof Prisma.PrismaClientValidationError) {
    appError = new AppError('Invalid database query', 500, 'DATABASE_VALIDATION_ERROR', undefined, false);
  } else if (error instanceof SyntaxError && 'body' in error) {
    appError = new BadRequestError('Malformed JSON request body', undefined, 'INVALID_JSON');
  } else {
    appError = new AppError(
      env.NODE_ENV === 'production' ? 'Internal server error' : String((error as Error)?.message ?? error),
      500,
      'INTERNAL_ERROR',
      undefined,
      false,
    );
  }

  if (appError.statusCode >= 500) {
    logger.error(
      {
        err: error,
        requestId: req.requestId,
        method: req.method,
        url: req.originalUrl,
      },
      'Unhandled request error',
    );
  } else {
    logger.warn(
      {
        code: appError.code,
        statusCode: appError.statusCode,
        requestId: req.requestId,
        method: req.method,
        url: req.originalUrl,
      },
      appError.message,
    );
  }

  reportIncident({ request: req, error, appError });

  const body: ApiErrorBody = {
    success: false,
    message: appError.message,
    error: {
      code: appError.code,
      ...(appError.details !== undefined ? { details: appError.details } : {}),
    },
    ...(req.requestId ? { requestId: req.requestId } : {}),
  };

  res.status(appError.statusCode).json(body);
};

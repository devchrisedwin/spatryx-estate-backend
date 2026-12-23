export type ErrorDetails = Record<string, unknown> | unknown[] | string | undefined;

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: ErrorDetails;
  public readonly isOperational: boolean;

  constructor(
    message: string,
    statusCode = 500,
    code = 'INTERNAL_ERROR',
    details?: ErrorDetails,
    isOperational = true,
  ) {
    super(message);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = isOperational;
    Error.captureStackTrace?.(this, new.target);
  }
}

export class BadRequestError extends AppError {
  constructor(message = 'Bad request', details?: ErrorDetails, code = 'BAD_REQUEST') {
    super(message, 400, code, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Authentication required', details?: ErrorDetails, code = 'UNAUTHORIZED') {
    super(message, 401, code, details);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'You do not have permission to perform this action', details?: ErrorDetails, code = 'FORBIDDEN') {
    super(message, 403, code, details);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Resource not found', details?: ErrorDetails, code = 'NOT_FOUND') {
    super(message, 404, code, details);
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Resource conflict', details?: ErrorDetails, code = 'CONFLICT') {
    super(message, 409, code, details);
  }
}

export class UnprocessableEntityError extends AppError {
  constructor(message = 'Unable to process request', details?: ErrorDetails, code = 'UNPROCESSABLE_ENTITY') {
    super(message, 422, code, details);
  }
}

export class TooManyRequestsError extends AppError {
  constructor(message = 'Too many requests', details?: ErrorDetails, code = 'TOO_MANY_REQUESTS') {
    super(message, 429, code, details);
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(message = 'Service temporarily unavailable', details?: ErrorDetails, code = 'SERVICE_UNAVAILABLE') {
    super(message, 503, code, details);
  }
}

export class InternalServerError extends AppError {
  constructor(message = 'Internal server error', details?: ErrorDetails, code = 'INTERNAL_ERROR') {
    super(message, 500, code, details, false);
  }
}

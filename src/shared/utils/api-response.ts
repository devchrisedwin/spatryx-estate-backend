import type { Response } from 'express';
import type { ErrorDetails } from '../errors/app-error.js';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface ApiSuccessBody<T> {
  success: true;
  message: string;
  data: T;
  meta?: PaginationMeta | Record<string, unknown>;
}

export interface ApiErrorBody {
  success: false;
  message: string;
  error: {
    code: string;
    details?: ErrorDetails;
  };
  requestId?: string;
}

interface SuccessOptions<T> {
  statusCode?: number;
  message?: string;
  data: T;
  meta?: PaginationMeta | Record<string, unknown>;
}

export function sendSuccess<T>(res: Response, options: SuccessOptions<T>): Response {
  const body: ApiSuccessBody<T> = {
    success: true,
    message: options.message ?? 'OK',
    data: options.data,
  };

  if (options.meta !== undefined) {
    body.meta = options.meta;
  }

  return res.status(options.statusCode ?? 200).json(body);
}

export function sendCreated<T>(res: Response, data: T, message = 'Created successfully'): Response {
  return sendSuccess(res, { statusCode: 201, message, data });
}

export function sendNoContent(res: Response): Response {
  return res.status(204).send();
}

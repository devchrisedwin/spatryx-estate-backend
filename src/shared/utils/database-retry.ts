import { logger } from '../services/logger.js';

const TRANSIENT_DATABASE_ERROR_CODES = new Set(['P1001', 'P1002', 'P1017', 'P2024', 'P1008', 'P1011']);
const TRANSIENT_DATABASE_MESSAGE =
  /can't reach database server|connection (?:closed|terminated|reset|refused|timeout)|server has closed the connection|connection pool timed out|econnrefused|etimedout|eai_again|enotfound|timeout exceeded when trying to connect/i;
const DEFAULT_RETRY_DELAYS_MS = [250, 750] as const;

interface DatabaseRetryOptions {
  delaysMs?: readonly number[];
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  canRetry?: () => boolean;
  operationName?: string;
}

function hasTransientCode(error: unknown, seen = new Set<unknown>()): boolean {
  if (!error || typeof error !== 'object' || seen.has(error)) return false;
  seen.add(error);

  const candidate = error as {
    code?: unknown;
    errorCode?: unknown;
    errno?: unknown;
    cause?: unknown;
    errors?: unknown;
    original?: unknown;
  };
  for (const value of [candidate.code, candidate.errorCode, candidate.errno]) {
    if (typeof value === 'string' && TRANSIENT_DATABASE_ERROR_CODES.has(value)) return true;
  }
  if (typeof candidate.code === 'string' && /ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|ECONNRESET/.test(candidate.code)) {
    return true;
  }
  if (hasTransientCode(candidate.cause, seen)) return true;
  if (hasTransientCode(candidate.original, seen)) return true;
  if (Array.isArray(candidate.errors)) {
    for (const nested of candidate.errors) {
      if (hasTransientCode(nested, seen)) return true;
    }
  }
  return false;
}

function hasTransientMessage(error: unknown, seen = new Set<unknown>()): boolean {
  if (!error || typeof error !== 'object' || seen.has(error)) return false;
  seen.add(error);
  if (error instanceof Error && TRANSIENT_DATABASE_MESSAGE.test(error.message)) return true;
  const candidate = error as { message?: unknown; cause?: unknown; errors?: unknown; original?: unknown };
  if (typeof candidate.message === 'string' && TRANSIENT_DATABASE_MESSAGE.test(candidate.message)) return true;
  if (hasTransientMessage(candidate.cause, seen)) return true;
  if (hasTransientMessage(candidate.original, seen)) return true;
  if (Array.isArray(candidate.errors)) {
    for (const nested of candidate.errors) {
      if (hasTransientMessage(nested, seen)) return true;
    }
  }
  return false;
}

export function isTransientDatabaseError(error: unknown): boolean {
  if (hasTransientCode(error)) return true;
  return hasTransientMessage(error);
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function computeBackoffDelayMs(attempt: number, baseDelayMs: number, maxDelayMs: number): number {
  const exp = Math.min(maxDelayMs, baseDelayMs * 2 ** Math.max(0, attempt - 1));
  const jitter = Math.floor(Math.random() * Math.max(1, Math.floor(exp * 0.25)));
  return Math.min(maxDelayMs, exp + jitter);
}

export async function withDatabaseRetry<T>(
  operation: () => Promise<T>,
  options: DatabaseRetryOptions = {},
): Promise<T> {
  const maxAttempts = Math.max(0, options.maxAttempts ?? options.delaysMs?.length ?? DEFAULT_RETRY_DELAYS_MS.length);
  const baseDelayMs = options.baseDelayMs ?? 250;
  const maxDelayMs = options.maxDelayMs ?? 5_000;
  let attempt = 0;

  while (true) {
    try {
      return await operation();
    } catch (error) {
      if (
        !isTransientDatabaseError(error) ||
        attempt >= maxAttempts ||
        options.canRetry?.() === false
      ) {
        throw error;
      }

      const delayMs = options.delaysMs?.[attempt] ?? computeBackoffDelayMs(attempt + 1, baseDelayMs, maxDelayMs);
      attempt += 1;
      logger.warn(
        { err: error, attempt, maxAttempts, delayMs, operation: options.operationName },
        'Retrying after transient database error',
      );
      await wait(delayMs);
    }
  }
}

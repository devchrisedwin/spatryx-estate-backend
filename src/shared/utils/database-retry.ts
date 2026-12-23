import { Prisma } from '../../generated/prisma/client.js';
import { logger } from '../services/logger.js';

const TRANSIENT_DATABASE_ERROR_CODES = new Set(['P1001', 'P1002', 'P1017', 'P2024']);
const TRANSIENT_DATABASE_MESSAGE =
  /can't reach database server|connection (?:closed|terminated|reset)|server has closed the connection|connection pool timed out/i;
const DEFAULT_RETRY_DELAYS_MS = [250, 750] as const;

interface DatabaseRetryOptions {
  delaysMs?: readonly number[];
  canRetry?: () => boolean;
}

function errorCode(error: unknown): string | undefined {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return error.code;
  }
  if (!error || typeof error !== 'object') {
    return undefined;
  }
  const candidate = error as { code?: unknown; errorCode?: unknown };
  if (typeof candidate.code === 'string') {
    return candidate.code;
  }
  if (typeof candidate.errorCode === 'string') {
    return candidate.errorCode;
  }
  return undefined;
}

export function isTransientDatabaseError(error: unknown): boolean {
  const code = errorCode(error);
  if (code && TRANSIENT_DATABASE_ERROR_CODES.has(code)) {
    return true;
  }
  return error instanceof Error && TRANSIENT_DATABASE_MESSAGE.test(error.message);
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export async function withDatabaseRetry<T>(
  operation: () => Promise<T>,
  options: DatabaseRetryOptions = {},
): Promise<T> {
  const delays = options.delaysMs ?? DEFAULT_RETRY_DELAYS_MS;
  let attempt = 0;

  while (true) {
    try {
      return await operation();
    } catch (error) {
      if (
        !isTransientDatabaseError(error) ||
        attempt >= delays.length ||
        options.canRetry?.() === false
      ) {
        throw error;
      }

      const delayMs = delays[attempt] ?? 0;
      attempt += 1;
      logger.warn({ err: error, attempt, delayMs }, 'Retrying request after transient database error');
      await wait(delayMs);
    }
  }
}

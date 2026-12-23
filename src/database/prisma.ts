import { PrismaPg } from '@prisma/adapter-pg';
import pg from 'pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { env } from '../config/env.js';
import { logger } from '../shared/services/logger.js';
import { isTransientDatabaseError } from '../shared/utils/database-retry.js';

type PrismaGlobal = {
  __spatryxPrisma?: PrismaClient;
  __spatryxPgPool?: pg.Pool;
};

const globalForPrisma = globalThis as unknown as PrismaGlobal;

function shouldUseSsl(connectionString: string): boolean {
  try {
    const url = new URL(connectionString);
    const sslmode = (url.searchParams.get('sslmode') ?? '').toLowerCase();
    if (['disable', 'allow', 'prefer'].includes(sslmode)) return false;
    if (sslmode) return true;
    const host = url.hostname.toLowerCase();
    return host.includes('supabase.co') || host.includes('supabase.com');
  } catch {
    return false;
  }
}

function sanitizeConnectionString(connectionString: string): string {
  try {
    const url = new URL(connectionString);
    url.search = '';
    url.username = url.username ? '***' : '';
    url.password = url.password ? '***' : '';
    return url.toString();
  } catch {
    return '[invalid-database-url]';
  }
}

function createPool(): pg.Pool {
  const pool = new pg.Pool({
    connectionString: env.DATABASE_URL,
    max: env.DB_POOL_MAX,
    idleTimeoutMillis: env.DB_POOL_IDLE_TIMEOUT_MS,
    connectionTimeoutMillis: env.DB_CONNECTION_TIMEOUT_MS,
    query_timeout: env.DB_QUERY_TIMEOUT_MS,
    allowExitOnIdle: false,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
    ...(shouldUseSsl(env.DATABASE_URL) ? { ssl: { rejectUnauthorized: false } } : {}),
  });

  pool.on('error', (error) => {
    logger.error({ err: error, database: sanitizeConnectionString(env.DATABASE_URL) }, 'Idle PostgreSQL pool client error');
  });

  pool.on('connect', () => {
    logger.debug('PostgreSQL pool client connected');
  });

  return pool;
}

function createPrismaClient(pool: pg.Pool): PrismaClient {
  const adapter = new PrismaPg(pool, {
    onPoolError: (error) => {
      logger.error({ err: error }, 'Prisma PostgreSQL adapter pool error');
    },
    onConnectionError: (error) => {
      logger.error({ err: error }, 'Prisma PostgreSQL adapter connection error');
    },
  });
  return new PrismaClient({
    adapter,
    log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['warn', 'error'],
  });
}

export const pgPool: pg.Pool = globalForPrisma.__spatryxPgPool ?? createPool();
export const prisma: PrismaClient = globalForPrisma.__spatryxPrisma ?? createPrismaClient(pgPool);

if (env.NODE_ENV !== 'production') {
  globalForPrisma.__spatryxPgPool = pgPool;
  globalForPrisma.__spatryxPrisma = prisma;
}

let lastDatabaseUp: boolean | null = null;

export async function checkDatabaseConnection(): Promise<boolean> {
  try {
    await prisma.$queryRaw`SELECT 1`;
    if (lastDatabaseUp !== true) {
      logger.info({ database: sanitizeConnectionString(env.DATABASE_URL) }, 'Database connectivity restored');
    }
    lastDatabaseUp = true;
    return true;
  } catch (error) {
    if (lastDatabaseUp !== false) {
      logger.error(
        {
          err: error,
          transient: isTransientDatabaseError(error),
          database: sanitizeConnectionString(env.DATABASE_URL),
        },
        'Database connectivity check failed',
      );
    } else {
      logger.warn(
        { err: error, transient: isTransientDatabaseError(error) },
        'Database connectivity still unavailable',
      );
    }
    lastDatabaseUp = false;
    return false;
  }
}

export function getDatabaseRuntimeInfo(): { host: string | null; port: number | null; ssl: boolean; maxPool: number } {
  try {
    const url = new URL(env.DATABASE_URL);
    return {
      host: url.hostname || null,
      port: url.port ? Number(url.port) : null,
      ssl: shouldUseSsl(env.DATABASE_URL),
      maxPool: env.DB_POOL_MAX,
    };
  } catch {
    return { host: null, port: null, ssl: false, maxPool: env.DB_POOL_MAX };
  }
}

export async function disconnectPrisma(): Promise<void> {
  await prisma.$disconnect().catch((error: unknown) => {
    logger.error({ err: error }, 'Error while disconnecting Prisma client');
  });
  if (!pgPool.ended) {
    await pgPool.end().catch((error: unknown) => {
      logger.error({ err: error }, 'Error while closing PostgreSQL pool');
    });
  }
}

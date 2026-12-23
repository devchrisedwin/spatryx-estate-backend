import { createServer } from 'node:http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './shared/services/logger.js';
import { disconnectPrisma, getDatabaseRuntimeInfo } from './database/prisma.js';
import { initSockets } from './sockets/index.js';
import { dispatchDueBroadcasts } from './modules/admin/admin-notifications.service.js';
import { loadRecoverableActions } from './modules/admin/admin-incident.service.js';
import { isTransientDatabaseError, withDatabaseRetry } from './shared/utils/database-retry.js';

const app = createApp();
const httpServer = createServer(app);

initSockets(httpServer);

async function runRecoverableActionLoad(signal: AbortSignal): Promise<void> {
  try {
    await withDatabaseRetry(() => loadRecoverableActions(), {
      maxAttempts: env.DB_RETRY_MAX_ATTEMPTS,
      baseDelayMs: env.DB_RETRY_BASE_DELAY_MS,
      maxDelayMs: env.DB_RETRY_MAX_DELAY_MS,
      canRetry: () => !signal.aborted,
      operationName: 'startup.loadRecoverableActions',
    });
  } catch (error) {
    if (!signal.aborted) {
      logger.error({ err: error, transient: isTransientDatabaseError(error) }, 'Failed to load recoverable incident actions');
    }
  }
}

let broadcastDispatchRunning = false;
async function runBroadcastDispatch(trigger: 'startup' | 'interval'): Promise<void> {
  if (broadcastDispatchRunning) {
    logger.warn({ trigger }, 'Skipping scheduled broadcast dispatch because a previous run is still active');
    return;
  }
  broadcastDispatchRunning = true;
  try {
    await withDatabaseRetry(() => dispatchDueBroadcasts(), {
      maxAttempts: env.DB_RETRY_MAX_ATTEMPTS,
      baseDelayMs: env.DB_RETRY_BASE_DELAY_MS,
      maxDelayMs: env.DB_RETRY_MAX_DELAY_MS,
      operationName: `scheduler.dispatchDueBroadcasts.${trigger}`,
    });
  } catch (error) {
    logger.error({ err: error, trigger, transient: isTransientDatabaseError(error) }, 'Failed to dispatch scheduled broadcasts');
  } finally {
    broadcastDispatchRunning = false;
  }
}

const schedulerAbort = new AbortController();
void runRecoverableActionLoad(schedulerAbort.signal);

const broadcastTimer = setInterval(() => {
  void runBroadcastDispatch('interval');
}, 60_000);
broadcastTimer.unref();
void runBroadcastDispatch('startup');

httpServer.listen(env.PORT, () => {
  const db = getDatabaseRuntimeInfo();
  logger.info(
    {
      port: env.PORT,
      environment: env.NODE_ENV,
      docs: env.SWAGGER_ENABLED ? `${env.APP_BASE_URL}/api-docs` : 'disabled',
      database: { host: db.host, port: db.port, ssl: db.ssl, maxPool: db.maxPool },
    },
    `${env.APP_NAME} backend started`,
  );
});

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  logger.info({ signal }, 'Shutting down gracefully');
  schedulerAbort.abort();
  clearInterval(broadcastTimer);

  httpServer.close(async (error) => {
    if (error) {
      logger.error({ err: error }, 'Error while closing HTTP server');
    }
    try {
      await disconnectPrisma();
    } catch (disconnectError) {
      logger.error({ err: disconnectError }, 'Error while disconnecting Prisma');
    }
    process.exit(error ? 1 : 0);
  });

  setTimeout(() => {
    logger.error('Forced shutdown after timeout');
    process.exit(1);
  }, 15_000).unref();
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});
process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'Unhandled promise rejection');
});
process.on('uncaughtException', (error) => {
  logger.error({ err: error }, 'Uncaught exception');
  void shutdown('uncaughtException');
});

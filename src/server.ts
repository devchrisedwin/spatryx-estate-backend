import { createServer } from 'node:http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './shared/services/logger.js';
import { disconnectPrisma } from './database/prisma.js';
import { initSockets } from './sockets/index.js';
import { dispatchDueBroadcasts } from './modules/admin/admin-notifications.service.js';
import { loadRecoverableActions } from './modules/admin/admin-incident.service.js';

const app = createApp();
const httpServer = createServer(app);

initSockets(httpServer);
void loadRecoverableActions();

const broadcastTimer = setInterval(() => {
  void dispatchDueBroadcasts().catch((error: unknown) => {
    logger.error({ err: error }, 'Failed to dispatch scheduled broadcasts');
  });
}, 60_000);
broadcastTimer.unref();
void dispatchDueBroadcasts().catch((error: unknown) => {
  logger.error({ err: error }, 'Failed to dispatch scheduled broadcasts');
});

httpServer.listen(env.PORT, () => {
  logger.info(
    {
      port: env.PORT,
      environment: env.NODE_ENV,
      docs: env.SWAGGER_ENABLED ? `${env.APP_BASE_URL}/api-docs` : 'disabled',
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

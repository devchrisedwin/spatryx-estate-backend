import './shared/utils/bigint.js';
import path from 'node:path';
import express from 'express';
import type { Express } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { pinoHttp } from 'pino-http';
import { env } from './config/env.js';
import { logger } from './shared/services/logger.js';
import { requestId } from './shared/middleware/request-id.js';
import { globalRateLimiter } from './shared/middleware/rate-limit.js';
import { errorHandler, notFoundHandler } from './shared/middleware/error-handler.js';
import { incidentRecovery } from './shared/middleware/incident-recovery.js';
import { mountSwagger } from './docs/swagger.js';
import { registerRoutes } from './routes/index.js';
import { ForbiddenError } from './shared/errors/index.js';

export function createApp(): Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || env.CORS_ORIGINS.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new ForbiddenError('Origin is not allowed by CORS', { origin }, 'CORS_ORIGIN_DENIED'));
      },
      credentials: true,
    }),
  );

  app.use(
    '/assets',
    express.static(path.resolve(process.cwd(), 'public'), {
      maxAge: '7d',
      fallthrough: true,
    }),
  );

  app.use(cookieParser());

  app.use(
    express.json({
      limit: '2mb',
      verify: (req, _res, buffer) => {
        (req as unknown as { rawBody?: Buffer }).rawBody = Buffer.from(buffer);
      },
    }),
  );
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  app.use(requestId);
  app.use(pinoHttp({ logger, autoLogging: env.NODE_ENV !== 'test' }));

  app.use(globalRateLimiter);
  app.use(incidentRecovery);

  registerRoutes(app);
  mountSwagger(app);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

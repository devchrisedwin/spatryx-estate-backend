import pino from 'pino';
import { env, isProduction } from '../../config/env.js';

const usePrettyTransport = env.LOG_PRETTY && !isProduction;

export const logger = pino({
  level: env.LOG_LEVEL,
  base: { service: 'spatryx-backend' },
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'res.headers["set-cookie"]',
      'password',
      'passwordHash',
      'token',
      'refreshToken',
      'accessToken',
      'authorizationCode',
      'secret',
      'apiKey',
    ],
    censor: '[REDACTED]',
  },
  ...(usePrettyTransport
    ? {
        transport: {
          target: 'pino-pretty',
          options: {
            colorize: true,
            translateTime: 'SYS:standard',
            singleLine: false,
            ignore: 'pid,hostname,service',
          },
        },
      }
    : {}),
});

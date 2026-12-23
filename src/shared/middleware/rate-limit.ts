import { rateLimit } from 'express-rate-limit';
import type { Options } from 'express-rate-limit';
import { env, isTest } from '../../config/env.js';
import type { ApiErrorBody } from '../utils/api-response.js';
import { reportRateLimitIncident } from '../../modules/admin/admin-incident.service.js';

function rateLimiter(options: Partial<Options>) {
  return rateLimit({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    limit: env.RATE_LIMIT_MAX,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: () => isTest,
    handler: (req, res) => {
      reportRateLimitIncident(req);
      const body: ApiErrorBody = {
        success: false,
        message: 'Too many requests, please try again later',
        error: { code: 'TOO_MANY_REQUESTS' },
      };
      res.status(429).json(body);
    },
    ...options,
  });
}

export const globalRateLimiter = rateLimiter({});

export const authRateLimiter = rateLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  skipSuccessfulRequests: true,
});

export const otpRateLimiter = rateLimiter({
  windowMs: 60 * 60 * 1000,
  limit: 10,
});

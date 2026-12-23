import type { RequestHandler } from 'express';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getLiveness, getReadiness } from './health.service.js';

export const livenessHandler: RequestHandler = (_req, res) => {
  sendSuccess(res, { message: 'Service is alive', data: getLiveness() });
};

export const readinessHandler: RequestHandler = asyncHandler(async (_req, res) => {
  const result = await getReadiness();
  sendSuccess(res, {
    statusCode: result.status === 'ok' ? 200 : 503,
    message: result.status === 'ok' ? 'Service is healthy' : 'Service is degraded',
    data: result,
  });
});

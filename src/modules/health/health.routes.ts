import { Router } from 'express';
import { registerPath, standardErrorResponses } from '../../docs/openapi.js';
import { livenessHandler, readinessHandler } from './health.controller.js';

export const healthRouter = Router();

healthRouter.get('/', readinessHandler);
healthRouter.get('/live', livenessHandler);
healthRouter.get('/ready', readinessHandler);

const okResponse = {
  description: 'Service is healthy',
  content: {
    'application/json': {
      schema: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          message: { type: 'string' },
          data: {
            type: 'object',
            properties: {
              status: { type: 'string', example: 'ok' },
              uptimeSeconds: { type: 'number' },
              timestamp: { type: 'string', format: 'date-time' },
              version: { type: 'string' },
              checks: {
                type: 'object',
                properties: { database: { type: 'string', example: 'up' } },
              },
            },
          },
        },
      },
    },
  },
};

registerPath('/health', {
  get: {
    tags: ['Health'],
    summary: 'Readiness check',
    description: 'Returns service readiness including database connectivity.',
    operationId: 'healthReadiness',
    responses: { '200': okResponse, ...standardErrorResponses() },
  },
});

registerPath('/health/live', {
  get: {
    tags: ['Health'],
    summary: 'Liveness check',
    description: 'Returns 200 without touching the database.',
    operationId: 'healthLiveness',
    responses: { '200': okResponse, ...standardErrorResponses() },
  },
});

registerPath('/health/ready', {
  get: {
    tags: ['Health'],
    summary: 'Readiness check (alias)',
    description: 'Returns service readiness including database connectivity.',
    operationId: 'healthReady',
    responses: { '200': okResponse, '503': { description: 'Degraded' }, ...standardErrorResponses() },
  },
});

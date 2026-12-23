import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';

const app = createApp();

describe('health endpoints', () => {
  it('returns liveness without touching the database', async () => {
    const response = await request(app).get('/health/live');
    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data.status).toBe('ok');
  });

  it('returns service metadata at the root', async () => {
    const response = await request(app).get('/');
    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data.docs).toBe('/api-docs');
  });
});

describe('swagger', () => {
  it('serves the OpenAPI document', async () => {
    const response = await request(app).get('/api-docs.json');
    expect(response.status).toBe(200);
    expect(response.body.openapi).toBe('3.0.3');
    expect(response.body.paths['/health/live']).toBeDefined();
    expect(response.body.components.securitySchemes.bearerAuth).toBeDefined();
    expect(response.body.components.securitySchemes.adminBearerAuth).toBeDefined();
    expect(response.body.paths['/admin/banks/sync'].post).toBeDefined();
    expect(response.body.paths['/admin/monitoring/incidents'].get).toBeDefined();
    expect(response.body.paths['/admin/monitoring/incidents/{id}'].get).toBeDefined();
    expect(response.body.paths['/admin/monitoring/incidents/{id}/resolve'].patch).toBeDefined();
    expect(response.body.components.schemas.PaginationMeta).toBeDefined();
    expect(response.body.components.schemas.PaginatedSuccessResponse).toBeDefined();
    expect(Object.keys(response.body.paths).length).toBeGreaterThan(100);
  });

  it('documents pagination for the paginated admin collection endpoints', async () => {
    const response = await request(app).get('/api-docs.json');
    const paths = [
      '/admin/listing-categories',
      '/admin/amenities',
      '/admin/article-categories',
      '/admin/support/canned-responses',
      '/admin/notification-templates',
      '/admin/listings/pending-review',
    ];

    for (const path of paths) {
      const operation = response.body.paths[path].get;
      const page = operation.parameters.find((parameter: { name: string }) => parameter.name === 'page');
      const limit = operation.parameters.find((parameter: { name: string }) => parameter.name === 'limit');
      expect(page.schema.default).toBe(1);
      expect(limit.schema.default).toBe(20);
      expect(operation.description).toContain('?page=1&limit=20');
      expect(operation.responses['200'].content['application/json'].schema.$ref).toBe(
        '#/components/schemas/PaginatedSuccessResponse',
      );
      expect(operation.responses['503']).toBeDefined();
    }
  });
});

describe('error handling', () => {
  it('returns a structured 404 for unknown routes', async () => {
    const response = await request(app).get('/definitely-not-a-route');
    expect(response.status).toBe(404);
    expect(response.body.success).toBe(false);
    expect(response.body.error.code).toBe('ROUTE_NOT_FOUND');
  });
});

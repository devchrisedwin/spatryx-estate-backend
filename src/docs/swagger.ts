import type { Express } from 'express';
import swaggerUi from 'swagger-ui-express';
import { env } from '../config/env.js';
import { buildOpenApiDocument } from './openapi.js';

export function mountSwagger(app: Express): void {
  if (!env.SWAGGER_ENABLED) {
    return;
  }

  const document = buildOpenApiDocument(app);

  app.get('/api-docs.json', (_req, res) => {
    res.json(document);
  });

  app.use(
    '/api-docs',
    swaggerUi.serve,
    swaggerUi.setup(document, {
      customSiteTitle: 'Spatryx API Docs',
      swaggerOptions: {
        persistAuthorization: true,
        displayRequestDuration: true,
      },
    }),
  );
}

import { Router } from 'express';
import type { Express } from 'express';
import { env } from '../config/env.js';
import { registerPath, standardErrorResponses } from '../docs/openapi.js';
import { sendSuccess } from '../shared/utils/api-response.js';
import { healthRouter } from '../modules/health/health.routes.js';
import { configRouter } from '../modules/config/config.routes.js';
import { locationsRouter } from '../modules/locations/locations.routes.js';
import { catalogRouter } from '../modules/catalog/catalog.routes.js';
import { listingsRouter, homeRouter } from '../modules/listings/listings.routes.js';
import { agentsRouter } from '../modules/agents/agents.routes.js';
import { articlesRouter, faqsRouter, legalRouter } from '../modules/content/content.routes.js';
import { authRouter } from '../modules/auth/auth.routes.js';
import { usersRouter } from '../modules/users/users.routes.js';
import { banksRouter } from '../modules/banks/banks.routes.js';
import { filesRouter } from '../modules/files/files.routes.js';
import { conversationsRouter, supportRouter } from '../modules/chat/chat.routes.js';
import { notificationsRouter } from '../modules/notifications/notifications.routes.js';
import { paymentMethodsRouter, paymentsRouter, webhooksRouter } from '../modules/payments/payments.routes.js';
import { billingRouter } from '../modules/billing/billing.routes.js';
import { walletRouter } from '../modules/wallet/wallet.routes.js';
import { serviceRequestsRouter, servicesRouter } from '../modules/services/services.routes.js';
import { dealsRouter } from '../modules/deals/deals.routes.js';
import { adminRouter } from '../modules/admin/admin.routes.js';

const version = process.env['npm_package_version'] ?? '0.1.0';

function buildRootRouter(): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    sendSuccess(res, {
      message: `${env.APP_NAME} API`,
      data: {
        name: env.APP_NAME,
        version,
        docs: '/api-docs',
        openapi: '/api-docs.json',
        health: '/health',
      },
    });
  });

  return router;
}

registerPath('/', {
  get: {
    tags: ['Health'],
    summary: 'Service metadata',
    operationId: 'serviceRoot',
    responses: { '200': { description: 'Service metadata' }, ...standardErrorResponses() },
  },
});

/**
 * Central route registry. Each business domain is mounted at its documented
 * root path (e.g. /auth, /users, /listings, /agents, /payments, /admin).
 */
export function registerRoutes(app: Express): void {
  app.use('/health', healthRouter);

  // Public configuration, reference data and content
  app.use('/config', configRouter);
  app.use('/legal', legalRouter);
  app.use('/help/faqs', faqsRouter);
  app.use('/locations', locationsRouter);
  // Catalog (categories/amenities/form-schema) is mounted first so its static
  // paths win over the listing detail `/:id` route.
  app.use('/listings', catalogRouter);
  app.use('/listings', listingsRouter);
  app.use('/home', homeRouter);
  app.use('/agents', agentsRouter);
  app.use('/articles', articlesRouter);

  // Authentication and customer account
  app.use('/auth', authRouter);
  app.use('/users', usersRouter);
  app.use('/banks', banksRouter);

  // Chat, support and notifications
  app.use('/conversations', conversationsRouter);
  app.use('/support', supportRouter);
  app.use('/notifications', notificationsRouter);

  // Payments, billing and agent wallet
  app.use('/payments', paymentsRouter);
  app.use('/billing', billingRouter);
  app.use('/billing', paymentMethodsRouter);
  app.use('/wallet', walletRouter);
  app.use('/webhooks', webhooksRouter);

  // Services marketplace and escrow-tracked service requests
  app.use('/services', servicesRouter);
  app.use('/service-requests', serviceRequestsRouter);

  // Buyer and agent deal flow (agency fee escrow + commission hold)
  app.use('/deals', dealsRouter);

  // Admin back office (auth, staff, dashboard, users, verification review)
  app.use('/admin', adminRouter);

  // File serving (local storage driver) and root metadata
  app.use('/files', filesRouter);
  app.use('/', buildRootRouter());
}

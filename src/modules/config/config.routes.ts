import { Router } from 'express';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getAppConfig, getPricingConfig, getSearchFiltersConfig } from '../../shared/services/settings.service.js';

export const configRouter = Router();

configRouter.get(
  '/app',
  asyncHandler(async (_req, res) => {
    const data = await getAppConfig();
    sendSuccess(res, { message: 'App configuration retrieved', data });
  }),
);

configRouter.get(
  '/pricing',
  asyncHandler(async (_req, res) => {
    const data = await getPricingConfig();
    sendSuccess(res, { message: 'Pricing configuration retrieved', data });
  }),
);

configRouter.get(
  '/search-filters',
  asyncHandler(async (_req, res) => {
    const data = await getSearchFiltersConfig();
    sendSuccess(res, { message: 'Search filter configuration retrieved', data });
  }),
);

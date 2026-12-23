import { Router } from 'express';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getValidated } from '../../shared/validators/request.js';
import { validate } from '../../shared/middleware/validate.js';
import { authenticateAdmin, requireAdminRole } from '../../shared/middleware/auth.js';
import { adminContext } from './admin.helpers.js';
import * as dealsService from './admin-deals.service.js';
import {
  adminAdjustCommissionSchema,
  adminClawbackCommissionSchema,
  adminCommissionSettingsSchema,
  adminDealsQuerySchema,
  adminEntityIdParamsSchema,
  adminRejectDealSchema,
} from './admin.validation.js';
import type {
  AdminAdjustCommissionInput,
  AdminClawbackCommissionInput,
  AdminCommissionSettingsInput,
  AdminDealsQuery,
  AdminRejectDealInput,
} from './admin.validation.js';

export const adminDealsRouter = Router();

adminDealsRouter.use(authenticateAdmin);

adminDealsRouter.get(
  '/deals',
  requireAdminRole('SUPER_ADMIN', 'OPERATIONS', 'FINANCE', 'SUPPORT_AGENT'),
  validate(adminDealsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminDealsQuery>(req, 'query');
    const { items, meta } = await dealsService.listDeals(query);
    sendSuccess(res, { message: 'Deals retrieved', data: items, meta });
  }),
);

adminDealsRouter.get(
  '/deals/:id',
  requireAdminRole('SUPER_ADMIN', 'OPERATIONS', 'FINANCE', 'SUPPORT_AGENT'),
  validate(adminEntityIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await dealsService.getDealDetail(id);
    sendSuccess(res, { message: 'Deal retrieved', data });
  }),
);

adminDealsRouter.post(
  '/deals/:id/approve-evidence',
  requireAdminRole('SUPER_ADMIN', 'OPERATIONS'),
  validate(adminEntityIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await dealsService.approveDealEvidence(adminContext(req), id);
    sendSuccess(res, { message: 'Deal evidence approved', data });
  }),
);

adminDealsRouter.post(
  '/deals/:id/reject',
  requireAdminRole('SUPER_ADMIN', 'OPERATIONS'),
  validate(adminEntityIdParamsSchema, 'params'),
  validate(adminRejectDealSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<AdminRejectDealInput>(req, 'body');
    const data = await dealsService.rejectDeal(adminContext(req), id, body);
    sendSuccess(res, { message: 'Deal rejected', data });
  }),
);

adminDealsRouter.patch(
  '/commissions/:id',
  requireAdminRole('SUPER_ADMIN', 'FINANCE'),
  validate(adminEntityIdParamsSchema, 'params'),
  validate(adminAdjustCommissionSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<AdminAdjustCommissionInput>(req, 'body');
    const data = await dealsService.adjustCommission(adminContext(req), id, body);
    sendSuccess(res, { message: 'Commission adjusted', data });
  }),
);

adminDealsRouter.post(
  '/commissions/:id/release',
  requireAdminRole('SUPER_ADMIN', 'FINANCE'),
  validate(adminEntityIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await dealsService.releaseCommission(adminContext(req), id);
    sendSuccess(res, { message: 'Commission released', data });
  }),
);

adminDealsRouter.post(
  '/commissions/:id/clawback',
  requireAdminRole('SUPER_ADMIN', 'FINANCE'),
  validate(adminEntityIdParamsSchema, 'params'),
  validate(adminClawbackCommissionSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<AdminClawbackCommissionInput>(req, 'body');
    const data = await dealsService.clawbackCommission(adminContext(req), id, body);
    sendSuccess(res, { message: 'Commission clawed back', data });
  }),
);

adminDealsRouter.get(
  '/settings/commission',
  requireAdminRole('SUPER_ADMIN', 'FINANCE', 'OPERATIONS'),
  asyncHandler(async (_req, res) => {
    const data = await dealsService.getCommissionSettings();
    sendSuccess(res, { message: 'Commission settings retrieved', data });
  }),
);

adminDealsRouter.put(
  '/settings/commission',
  requireAdminRole('SUPER_ADMIN'),
  validate(adminCommissionSettingsSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<AdminCommissionSettingsInput>(req, 'body');
    const data = await dealsService.updateCommissionSettings(adminContext(req), body);
    sendSuccess(res, { message: 'Commission settings updated', data });
  }),
);

import { Router } from 'express';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getValidated } from '../../shared/validators/request.js';
import { validate } from '../../shared/middleware/validate.js';
import { authenticateAdmin, requireAdminRole } from '../../shared/middleware/auth.js';
import { adminContext } from './admin.helpers.js';
import * as billingService from './admin-billing.service.js';
import {
  adminCancelSubscriptionSchema,
  adminEntityIdParamsSchema,
  adminGrantCreditsSchema,
  adminGrantSubscriptionSchema,
  adminPlansQuerySchema,
  adminPromoCodesQuerySchema,
  adminSubscriptionsQuerySchema,
  createPlanSchema,
  createPromoCodeSchema,
  updatePlanSchema,
  updatePromoCodeSchema,
} from './admin.validation.js';
import type {
  AdminCancelSubscriptionInput,
  AdminGrantCreditsInput,
  AdminGrantSubscriptionInput,
  AdminPlansQuery,
  AdminPromoCodesQuery,
  AdminSubscriptionsQuery,
  CreatePlanInput,
  CreatePromoCodeInput,
  UpdatePlanInput,
  UpdatePromoCodeInput,
} from './admin.validation.js';

export const adminBillingRouter = Router();

adminBillingRouter.use(authenticateAdmin);

adminBillingRouter.get(
  '/plans',
  requireAdminRole('SUPER_ADMIN', 'FINANCE', 'OPERATIONS'),
  validate(adminPlansQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminPlansQuery>(req, 'query');
    const { items, meta } = await billingService.listPlans(query);
    sendSuccess(res, { message: 'Plans retrieved', data: items, meta });
  }),
);

adminBillingRouter.post(
  '/plans',
  requireAdminRole('SUPER_ADMIN', 'FINANCE'),
  validate(createPlanSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<CreatePlanInput>(req, 'body');
    const data = await billingService.createPlan(adminContext(req), body);
    sendSuccess(res, { statusCode: 201, message: 'Plan created', data });
  }),
);

adminBillingRouter.patch(
  '/plans/:id',
  requireAdminRole('SUPER_ADMIN', 'FINANCE'),
  validate(adminEntityIdParamsSchema, 'params'),
  validate(updatePlanSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<UpdatePlanInput>(req, 'body');
    const data = await billingService.updatePlan(adminContext(req), id, body);
    sendSuccess(res, { message: 'Plan updated', data });
  }),
);

adminBillingRouter.get(
  '/subscriptions',
  requireAdminRole('SUPER_ADMIN', 'FINANCE', 'SUPPORT_AGENT'),
  validate(adminSubscriptionsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminSubscriptionsQuery>(req, 'query');
    const { items, meta } = await billingService.listSubscriptions(query);
    sendSuccess(res, { message: 'Subscriptions retrieved', data: items, meta });
  }),
);

adminBillingRouter.post(
  '/subscriptions/:id/grant',
  requireAdminRole('SUPER_ADMIN', 'FINANCE', 'SUPPORT_AGENT'),
  validate(adminEntityIdParamsSchema, 'params'),
  validate(adminGrantSubscriptionSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<AdminGrantSubscriptionInput>(req, 'body');
    const data = await billingService.grantSubscription(adminContext(req), id, body);
    sendSuccess(res, { message: 'Subscription extended', data });
  }),
);

adminBillingRouter.post(
  '/subscriptions/:id/cancel',
  requireAdminRole('SUPER_ADMIN', 'FINANCE', 'SUPPORT_AGENT'),
  validate(adminEntityIdParamsSchema, 'params'),
  validate(adminCancelSubscriptionSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<AdminCancelSubscriptionInput>(req, 'body');
    const data = await billingService.cancelSubscription(adminContext(req), id, body);
    sendSuccess(res, { message: 'Subscription cancelled', data });
  }),
);

adminBillingRouter.post(
  '/listing-credits/grant',
  requireAdminRole('SUPER_ADMIN', 'FINANCE', 'OPERATIONS'),
  validate(adminGrantCreditsSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<AdminGrantCreditsInput>(req, 'body');
    const data = await billingService.grantListingCredits(adminContext(req), body);
    sendSuccess(res, { statusCode: 201, message: 'Listing credits granted', data });
  }),
);

adminBillingRouter.get(
  '/promo-codes',
  requireAdminRole('SUPER_ADMIN', 'FINANCE', 'OPERATIONS'),
  validate(adminPromoCodesQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminPromoCodesQuery>(req, 'query');
    const { items, meta } = await billingService.listPromoCodes(query);
    sendSuccess(res, { message: 'Promo codes retrieved', data: items, meta });
  }),
);

adminBillingRouter.post(
  '/promo-codes',
  requireAdminRole('SUPER_ADMIN', 'FINANCE', 'OPERATIONS'),
  validate(createPromoCodeSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<CreatePromoCodeInput>(req, 'body');
    const data = await billingService.createPromoCode(adminContext(req), body);
    sendSuccess(res, { statusCode: 201, message: 'Promo code created', data });
  }),
);

adminBillingRouter.patch(
  '/promo-codes/:id',
  requireAdminRole('SUPER_ADMIN', 'FINANCE', 'OPERATIONS'),
  validate(adminEntityIdParamsSchema, 'params'),
  validate(updatePromoCodeSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<UpdatePromoCodeInput>(req, 'body');
    const data = await billingService.updatePromoCode(adminContext(req), id, body);
    sendSuccess(res, { message: 'Promo code updated', data });
  }),
);

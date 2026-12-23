import { Router } from 'express';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getValidated } from '../../shared/validators/request.js';
import { validate } from '../../shared/middleware/validate.js';
import { authenticate, requireCustomer, requireRole } from '../../shared/middleware/auth.js';
import * as billingService from './billing.service.js';
import {
  creditCheckoutSchema,
  creditHistoryQuerySchema,
  subscriptionCheckoutSchema,
  updateSubscriptionSchema,
} from './billing.validation.js';
import type {
  CreditCheckoutInput,
  CreditHistoryQuery,
  SubscriptionCheckoutInput,
  UpdateSubscriptionInput,
} from './billing.validation.js';

export const billingRouter = Router();

billingRouter.use(authenticate, requireRole('AGENT'));

billingRouter.get(
  '/plans',
  asyncHandler(async (_req, res) => {
    const data = await billingService.listBillingPlans();
    sendSuccess(res, { message: 'Billing plans retrieved', data });
  }),
);

billingRouter.get(
  '/subscription',
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const data = await billingService.getSubscription(auth.userId);
    sendSuccess(res, { message: 'Subscription retrieved', data });
  }),
);

billingRouter.post(
  '/subscription/checkout',
  validate(subscriptionCheckoutSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { planId } = getValidated<SubscriptionCheckoutInput>(req, 'body');
    const data = await billingService.checkoutSubscription(auth.userId, planId);
    sendSuccess(res, { statusCode: 201, message: 'Subscription checkout initialised', data });
  }),
);

billingRouter.patch(
  '/subscription',
  validate(updateSubscriptionSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { autoRenew } = getValidated<UpdateSubscriptionInput>(req, 'body');
    const data = await billingService.updateAutoRenew(auth.userId, autoRenew);
    sendSuccess(res, { message: 'Subscription updated', data });
  }),
);

billingRouter.delete(
  '/subscription',
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const data = await billingService.cancelSubscription(auth.userId);
    sendSuccess(res, { message: 'Subscription scheduled for cancellation', data });
  }),
);

billingRouter.post(
  '/listing-credits/checkout',
  validate(creditCheckoutSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const body = getValidated<CreditCheckoutInput>(req, 'body');
    const data = await billingService.checkoutListingCredits(auth.userId, body.packageId, body.listingId);
    sendSuccess(res, { statusCode: 201, message: 'Listing credit checkout initialised', data });
  }),
);

billingRouter.get(
  '/listing-credits',
  validate(creditHistoryQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const query = getValidated<CreditHistoryQuery>(req, 'query');
    const { balance, history, meta } = await billingService.getListingCredits(auth.userId, query);
    sendSuccess(res, { message: 'Listing credits retrieved', data: { balance, history }, meta });
  }),
);

import { Router } from 'express';
import type { Request } from 'express';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getValidated } from '../../shared/validators/request.js';
import { validate } from '../../shared/middleware/validate.js';
import { authenticate, requireCustomer } from '../../shared/middleware/auth.js';
import * as paymentsService from './payments.service.js';
import {
  initializePaymentSchema,
  paymentIdParamsSchema,
  paymentListQuerySchema,
  paymentMethodIdParamsSchema,
  paymentReferenceParamsSchema,
} from './payments.validation.js';
import type { InitializePaymentInput, PaymentListQuery } from './payments.validation.js';

export const paymentsRouter = Router();
export const paymentMethodsRouter = Router();
export const webhooksRouter = Router();

paymentsRouter.use(authenticate);

paymentsRouter.post(
  '/initialize',
  validate(initializePaymentSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const body = getValidated<InitializePaymentInput>(req, 'body');
    const data = await paymentsService.initializePayment(auth.userId, body);
    sendSuccess(res, { statusCode: 201, message: 'Payment initialised', data });
  }),
);

paymentsRouter.get(
  '/verify/:reference',
  validate(paymentReferenceParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { reference } = getValidated<{ reference: string }>(req, 'params');
    const data = await paymentsService.verifyPayment(auth.userId, reference);
    sendSuccess(res, { message: 'Payment verified', data });
  }),
);

paymentsRouter.get(
  '/',
  validate(paymentListQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const query = getValidated<PaymentListQuery>(req, 'query');
    const { items, meta } = await paymentsService.listPayments(auth.userId, query);
    sendSuccess(res, { message: 'Payments retrieved', data: items, meta });
  }),
);

paymentsRouter.get(
  '/:id',
  validate(paymentIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await paymentsService.getPayment(auth.userId, id);
    sendSuccess(res, { message: 'Payment retrieved', data });
  }),
);

paymentMethodsRouter.use('/payment-methods', authenticate);

paymentMethodsRouter.get(
  '/payment-methods',
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const data = await paymentsService.listPaymentMethods(auth.userId);
    sendSuccess(res, { message: 'Payment methods retrieved', data });
  }),
);

paymentMethodsRouter.post(
  '/payment-methods/setup',
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const data = await paymentsService.initializeCardSetup(auth.userId);
    sendSuccess(res, { statusCode: 201, message: 'Card setup initialised', data });
  }),
);

paymentMethodsRouter.patch(
  '/payment-methods/:id/default',
  validate(paymentMethodIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await paymentsService.setDefaultPaymentMethod(auth.userId, id);
    sendSuccess(res, { message: 'Default payment method updated', data });
  }),
);

paymentMethodsRouter.delete(
  '/payment-methods/:id',
  validate(paymentMethodIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await paymentsService.removePaymentMethod(auth.userId, id);
    sendSuccess(res, { message: 'Payment method removed', data });
  }),
);

webhooksRouter.post(
  '/paystack',
  asyncHandler(async (req: Request, res) => {
    const signatureHeader = req.headers['x-paystack-signature'];
    const signature = Array.isArray(signatureHeader) ? signatureHeader[0] : signatureHeader;
    const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body));
    const result = await paymentsService.handlePaystackWebhook(rawBody, signature);
    res.status(200).json(result);
  }),
);

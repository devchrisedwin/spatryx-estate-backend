import { Router } from 'express';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getValidated } from '../../shared/validators/request.js';
import { validate } from '../../shared/middleware/validate.js';
import { documentUpload } from '../../shared/middleware/upload.js';
import { authenticate, requireCustomer, requireRole } from '../../shared/middleware/auth.js';
import * as dealsService from './deals.service.js';
import {
  createDealSchema,
  dealIdParamsSchema,
  dealListQuerySchema,
  declineDealSchema,
  disputeDealSchema,
} from './deals.validation.js';
import type {
  CreateDealInput,
  DealListQuery,
  DeclineDealInput,
  DisputeDealInput,
} from './deals.validation.js';

export const dealsRouter = Router();

dealsRouter.use(authenticate);

dealsRouter.get(
  '/incoming',
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const data = await dealsService.listIncomingDeals(auth.userId);
    sendSuccess(res, { message: 'Incoming deals retrieved', data });
  }),
);

dealsRouter.get(
  '/',
  requireRole('AGENT'),
  validate(dealListQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const query = getValidated<DealListQuery>(req, 'query');
    const { items, meta } = await dealsService.listAgentDeals(auth.userId, query);
    sendSuccess(res, { message: 'Deals retrieved', data: items, meta });
  }),
);

dealsRouter.post(
  '/',
  requireRole('AGENT'),
  validate(createDealSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const body = getValidated<CreateDealInput>(req, 'body');
    const data = await dealsService.createDeal(auth.userId, body);
    sendSuccess(res, { statusCode: 201, message: 'Deal created', data });
  }),
);

dealsRouter.get(
  '/:id',
  validate(dealIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await dealsService.getDeal(auth.userId, id);
    sendSuccess(res, { message: 'Deal retrieved', data });
  }),
);

dealsRouter.post(
  '/:id/confirm',
  validate(dealIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await dealsService.confirmDeal(auth.userId, id);
    sendSuccess(res, { message: 'Deal confirmed', data });
  }),
);

dealsRouter.post(
  '/:id/decline',
  validate(dealIdParamsSchema, 'params'),
  validate(declineDealSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<DeclineDealInput>(req, 'body');
    const data = await dealsService.declineDeal(auth.userId, id, body);
    sendSuccess(res, { message: 'Deal declined', data });
  }),
);

dealsRouter.post(
  '/:id/pay',
  validate(dealIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await dealsService.payDeal(auth.userId, id);
    sendSuccess(res, { statusCode: 201, message: 'Deal payment initialised', data });
  }),
);

dealsRouter.post(
  '/:id/confirm-handover',
  validate(dealIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await dealsService.confirmHandover(auth.userId, id);
    sendSuccess(res, { message: 'Handover confirmed', data });
  }),
);

dealsRouter.post(
  '/:id/dispute',
  validate(dealIdParamsSchema, 'params'),
  validate(disputeDealSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<DisputeDealInput>(req, 'body');
    const data = await dealsService.disputeDeal(auth.userId, id, body);
    sendSuccess(res, { statusCode: 201, message: 'Dispute opened', data });
  }),
);

dealsRouter.post(
  '/:id/cancel',
  requireRole('AGENT'),
  validate(dealIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await dealsService.cancelDeal(auth.userId, id);
    sendSuccess(res, { message: 'Deal cancelled', data });
  }),
);

dealsRouter.post(
  '/:id/evidence',
  requireRole('AGENT'),
  documentUpload,
  validate(dealIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const files = (req.files ?? []) as Express.Multer.File[];
    const data = await dealsService.addDealEvidence(auth.userId, id, files);
    sendSuccess(res, { statusCode: 201, message: 'Deal evidence uploaded', data });
  }),
);

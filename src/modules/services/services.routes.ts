import { Router } from 'express';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getValidated } from '../../shared/validators/request.js';
import { validate } from '../../shared/middleware/validate.js';
import { authenticate, requireCustomer } from '../../shared/middleware/auth.js';
import * as servicesService from './services.service.js';
import {
  createServiceRequestSchema,
  disputeServiceRequestSchema,
  reviewServiceRequestSchema,
  serviceRefParamsSchema,
  serviceRequestIdParamsSchema,
  serviceRequestListQuerySchema,
} from './services.validation.js';
import type {
  CreateServiceRequestInput,
  DisputeServiceRequestInput,
  ReviewServiceRequestInput,
  ServiceRequestListQuery,
} from './services.validation.js';

export const servicesRouter = Router();
export const serviceRequestsRouter = Router();

servicesRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const data = await servicesService.listServices();
    sendSuccess(res, { message: 'Services retrieved', data });
  }),
);

servicesRouter.get(
  '/:id',
  validate(serviceRefParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await servicesService.getService(id);
    sendSuccess(res, { message: 'Service retrieved', data });
  }),
);

servicesRouter.post(
  '/:id/requests',
  authenticate,
  validate(serviceRefParamsSchema, 'params'),
  validate(createServiceRequestSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<CreateServiceRequestInput>(req, 'body');
    const data = await servicesService.createServiceRequest(auth.userId, id, body);
    sendSuccess(res, { statusCode: 201, message: 'Service request created', data });
  }),
);

serviceRequestsRouter.use(authenticate);

serviceRequestsRouter.get(
  '/',
  validate(serviceRequestListQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const query = getValidated<ServiceRequestListQuery>(req, 'query');
    const { items, meta } = await servicesService.listServiceRequests(auth.userId, query);
    sendSuccess(res, { message: 'Service requests retrieved', data: items, meta });
  }),
);

serviceRequestsRouter.get(
  '/:id',
  validate(serviceRequestIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await servicesService.getServiceRequest(auth.userId, id);
    sendSuccess(res, { message: 'Service request retrieved', data });
  }),
);

serviceRequestsRouter.post(
  '/:id/pay',
  validate(serviceRequestIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await servicesService.payServiceRequest(auth.userId, id);
    sendSuccess(res, { statusCode: 201, message: 'Service request payment initialised', data });
  }),
);

serviceRequestsRouter.get(
  '/:id/deliverables',
  validate(serviceRequestIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await servicesService.getServiceRequestDeliverables(auth.userId, id);
    sendSuccess(res, { message: 'Deliverables retrieved', data });
  }),
);

serviceRequestsRouter.post(
  '/:id/approve',
  validate(serviceRequestIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await servicesService.approveServiceRequest(auth.userId, id);
    sendSuccess(res, { message: 'Service request approved', data });
  }),
);

serviceRequestsRouter.post(
  '/:id/dispute',
  validate(serviceRequestIdParamsSchema, 'params'),
  validate(disputeServiceRequestSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<DisputeServiceRequestInput>(req, 'body');
    const data = await servicesService.disputeServiceRequest(auth.userId, id, body);
    sendSuccess(res, { statusCode: 201, message: 'Dispute opened', data });
  }),
);

serviceRequestsRouter.post(
  '/:id/cancel',
  validate(serviceRequestIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await servicesService.cancelServiceRequest(auth.userId, id);
    sendSuccess(res, { message: 'Service request cancelled', data });
  }),
);

serviceRequestsRouter.post(
  '/:id/review',
  validate(serviceRequestIdParamsSchema, 'params'),
  validate(reviewServiceRequestSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<ReviewServiceRequestInput>(req, 'body');
    const data = await servicesService.reviewServiceRequest(auth.userId, id, body);
    sendSuccess(res, { statusCode: 201, message: 'Review submitted', data });
  }),
);

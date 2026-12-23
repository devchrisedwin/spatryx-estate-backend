import { Router } from 'express';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getValidated } from '../../shared/validators/request.js';
import { validate } from '../../shared/middleware/validate.js';
import { authenticateAdmin, requireAdminRole } from '../../shared/middleware/auth.js';
import { documentUpload, getUploadedFile } from '../../shared/middleware/upload.js';
import { adminContext } from './admin.helpers.js';
import * as serviceService from './admin-services.service.js';
import {
  adminAssignProviderSchema,
  adminCreateProviderSchema,
  adminDeliverableSchema,
  adminDisputesQuerySchema,
  adminEntityIdParamsSchema,
  adminEscrowRefundSchema,
  adminEscrowReleaseSchema,
  adminResolveDisputeSchema,
  adminServicePriceSchema,
  adminServiceProvidersQuerySchema,
  adminServiceRequestPriceSchema,
  adminServiceRequestsQuerySchema,
  adminServiceRequestStatusSchema,
  adminServicesQuerySchema,
  adminUpdateProviderSchema,
  createServiceSchema,
  updateServiceSchema,
} from './admin.validation.js';
import type {
  AdminAssignProviderInput,
  AdminCreateProviderInput,
  AdminDeliverableInput,
  AdminDisputesQuery,
  AdminEscrowRefundInput,
  AdminEscrowReleaseInput,
  AdminResolveDisputeInput,
  AdminServicePriceInput,
  AdminServiceProvidersQuery,
  AdminServiceRequestPriceInput,
  AdminServiceRequestsQuery,
  AdminServiceRequestStatusInput,
  AdminServicesQuery,
  AdminUpdateProviderInput,
  CreateServiceInput,
  UpdateServiceInput,
} from './admin.validation.js';

export const adminServicesRouter = Router();

adminServicesRouter.use(authenticateAdmin);

adminServicesRouter.get(
  '/services',
  requireAdminRole('SUPER_ADMIN', 'OPERATIONS', 'CONTENT_MANAGER'),
  validate(adminServicesQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminServicesQuery>(req, 'query');
    const { items, meta } = await serviceService.listServices(query);
    sendSuccess(res, { message: 'Services retrieved', data: items, meta });
  }),
);

adminServicesRouter.post(
  '/services',
  requireAdminRole('SUPER_ADMIN', 'OPERATIONS'),
  validate(createServiceSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<CreateServiceInput>(req, 'body');
    const data = await serviceService.createService(adminContext(req), body);
    sendSuccess(res, { statusCode: 201, message: 'Service created', data });
  }),
);

adminServicesRouter.patch(
  '/services/:id',
  requireAdminRole('SUPER_ADMIN', 'OPERATIONS'),
  validate(adminEntityIdParamsSchema, 'params'),
  validate(updateServiceSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<UpdateServiceInput>(req, 'body');
    const data = await serviceService.updateService(adminContext(req), id, body);
    sendSuccess(res, { message: 'Service updated', data });
  }),
);

adminServicesRouter.put(
  '/services/:id/price',
  requireAdminRole('SUPER_ADMIN', 'OPERATIONS', 'FINANCE'),
  validate(adminEntityIdParamsSchema, 'params'),
  validate(adminServicePriceSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<AdminServicePriceInput>(req, 'body');
    const data = await serviceService.updateServicePrice(adminContext(req), id, body);
    sendSuccess(res, { message: 'Service price updated', data });
  }),
);

adminServicesRouter.delete(
  '/services/:id',
  requireAdminRole('SUPER_ADMIN', 'OPERATIONS'),
  validate(adminEntityIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await serviceService.deactivateService(adminContext(req), id);
    sendSuccess(res, { message: 'Service deactivated', data });
  }),
);

adminServicesRouter.get(
  '/service-requests',
  requireAdminRole('SUPER_ADMIN', 'OPERATIONS', 'SUPPORT_AGENT'),
  validate(adminServiceRequestsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminServiceRequestsQuery>(req, 'query');
    const { items, meta } = await serviceService.listServiceRequests(query);
    sendSuccess(res, { message: 'Service requests retrieved', data: items, meta });
  }),
);

adminServicesRouter.get(
  '/service-requests/:id',
  requireAdminRole('SUPER_ADMIN', 'OPERATIONS', 'SUPPORT_AGENT'),
  validate(adminEntityIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await serviceService.getServiceRequest(id);
    sendSuccess(res, { message: 'Service request retrieved', data });
  }),
);

adminServicesRouter.patch(
  '/service-requests/:id/price',
  requireAdminRole('SUPER_ADMIN', 'OPERATIONS', 'FINANCE'),
  validate(adminEntityIdParamsSchema, 'params'),
  validate(adminServiceRequestPriceSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<AdminServiceRequestPriceInput>(req, 'body');
    const data = await serviceService.overrideRequestPrice(adminContext(req), id, body);
    sendSuccess(res, { message: 'Service request price updated', data });
  }),
);

adminServicesRouter.post(
  '/service-requests/:id/assign',
  requireAdminRole('SUPER_ADMIN', 'OPERATIONS'),
  validate(adminEntityIdParamsSchema, 'params'),
  validate(adminAssignProviderSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<AdminAssignProviderInput>(req, 'body');
    const data = await serviceService.assignProvider(adminContext(req), id, body);
    sendSuccess(res, { message: 'Provider assigned', data });
  }),
);

adminServicesRouter.patch(
  '/service-requests/:id/status',
  requireAdminRole('SUPER_ADMIN', 'OPERATIONS', 'SUPPORT_AGENT'),
  validate(adminEntityIdParamsSchema, 'params'),
  validate(adminServiceRequestStatusSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<AdminServiceRequestStatusInput>(req, 'body');
    const data = await serviceService.updateRequestStatus(adminContext(req), id, body);
    sendSuccess(res, { message: 'Service request status updated', data });
  }),
);

adminServicesRouter.post(
  '/service-requests/:id/deliverables',
  requireAdminRole('SUPER_ADMIN', 'OPERATIONS'),
  documentUpload,
  validate(adminEntityIdParamsSchema, 'params'),
  validate(adminDeliverableSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<AdminDeliverableInput>(req, 'body');
    const file = getUploadedFile((req.files ?? []) as Express.Multer.File[], 'file');
    const files = file ? [file] : ((req.files ?? []) as Express.Multer.File[]);
    const data = await serviceService.uploadDeliverable(adminContext(req), id, files, body);
    sendSuccess(res, { statusCode: 201, message: 'Deliverable uploaded', data });
  }),
);

adminServicesRouter.post(
  '/service-requests/:id/release-escrow',
  requireAdminRole('SUPER_ADMIN', 'FINANCE', 'OPERATIONS'),
  validate(adminEntityIdParamsSchema, 'params'),
  validate(adminEscrowReleaseSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<AdminEscrowReleaseInput>(req, 'body');
    const data = await serviceService.releaseEscrow(adminContext(req), id, body.notes);
    sendSuccess(res, { message: 'Escrow released', data });
  }),
);

adminServicesRouter.post(
  '/service-requests/:id/refund',
  requireAdminRole('SUPER_ADMIN', 'FINANCE'),
  validate(adminEntityIdParamsSchema, 'params'),
  validate(adminEscrowRefundSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<AdminEscrowRefundInput>(req, 'body');
    const data = await serviceService.refundEscrow(adminContext(req), id, body);
    sendSuccess(res, { message: 'Escrow refund recorded', data });
  }),
);

adminServicesRouter.get(
  '/disputes',
  requireAdminRole('SUPER_ADMIN', 'SUPPORT_AGENT', 'FINANCE', 'OPERATIONS'),
  validate(adminDisputesQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminDisputesQuery>(req, 'query');
    const { items, meta } = await serviceService.listDisputes(query);
    sendSuccess(res, { message: 'Disputes retrieved', data: items, meta });
  }),
);

adminServicesRouter.post(
  '/disputes/:id/resolve',
  requireAdminRole('SUPER_ADMIN', 'SUPPORT_AGENT', 'FINANCE'),
  validate(adminEntityIdParamsSchema, 'params'),
  validate(adminResolveDisputeSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<AdminResolveDisputeInput>(req, 'body');
    const data = await serviceService.resolveDispute(adminContext(req), id, body);
    sendSuccess(res, { message: 'Dispute resolved', data });
  }),
);

adminServicesRouter.get(
  '/service-providers',
  requireAdminRole('SUPER_ADMIN', 'OPERATIONS', 'SUPPORT_AGENT'),
  validate(adminServiceProvidersQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminServiceProvidersQuery>(req, 'query');
    const { items, meta } = await serviceService.listProviders(query);
    sendSuccess(res, { message: 'Service providers retrieved', data: items, meta });
  }),
);

adminServicesRouter.post(
  '/service-providers',
  requireAdminRole('SUPER_ADMIN', 'OPERATIONS'),
  validate(adminCreateProviderSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<AdminCreateProviderInput>(req, 'body');
    const data = await serviceService.createProvider(adminContext(req), body);
    sendSuccess(res, { statusCode: 201, message: 'Service provider created', data });
  }),
);

adminServicesRouter.patch(
  '/service-providers/:id',
  requireAdminRole('SUPER_ADMIN', 'OPERATIONS'),
  validate(adminEntityIdParamsSchema, 'params'),
  validate(adminUpdateProviderSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<AdminUpdateProviderInput>(req, 'body');
    const data = await serviceService.updateProvider(adminContext(req), id, body);
    sendSuccess(res, { message: 'Service provider updated', data });
  }),
);


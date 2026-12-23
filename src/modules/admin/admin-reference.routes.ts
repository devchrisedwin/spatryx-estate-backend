import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getValidated } from '../../shared/validators/request.js';
import { validate } from '../../shared/middleware/validate.js';
import { authenticateAdmin, requireAdminRole } from '../../shared/middleware/auth.js';
import { adminContext } from './admin.helpers.js';
import * as referenceService from './admin-reference.service.js';
import {
  adminEntityIdParamsSchema,
  adminPaginationQuerySchema,
  createAmenitySchema,
  createLgaSchema,
  createListingCategorySchema,
  updateAmenitySchema,
  updateLgaSchema,
  updateListingCategorySchema,
  updateStateAvailabilitySchema,
} from './admin.validation.js';
import type {
  AdminPaginationQuery,
  CreateAmenityInput,
  CreateLgaInput,
  CreateListingCategoryInput,
  UpdateAmenityInput,
  UpdateLgaInput,
  UpdateListingCategoryInput,
  UpdateStateAvailabilityInput,
} from './admin.validation.js';

export const adminReferenceRouter = Router();

adminReferenceRouter.use(authenticateAdmin, requireAdminRole('SUPER_ADMIN', 'OPERATIONS'));

adminReferenceRouter.get(
  '/listing-categories',
  validate(adminPaginationQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminPaginationQuery>(req, 'query');
    const { items, meta } = await referenceService.listListingCategories(query);
    sendSuccess(res, { message: 'Listing categories retrieved', data: items, meta });
  }),
);

adminReferenceRouter.post(
  '/listing-categories',
  validate(createListingCategorySchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<CreateListingCategoryInput>(req, 'body');
    const data = await referenceService.createListingCategory(adminContext(req), body);
    sendSuccess(res, { statusCode: 201, message: 'Listing category created', data });
  }),
);

adminReferenceRouter.patch(
  '/listing-categories/:id',
  validate(adminEntityIdParamsSchema, 'params'),
  validate(updateListingCategorySchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<UpdateListingCategoryInput>(req, 'body');
    const data = await referenceService.updateListingCategory(adminContext(req), id, body);
    sendSuccess(res, { message: 'Listing category updated', data });
  }),
);

adminReferenceRouter.delete(
  '/listing-categories/:id',
  validate(adminEntityIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await referenceService.deleteListingCategory(adminContext(req), id);
    sendSuccess(res, { message: 'Listing category deleted', data });
  }),
);

adminReferenceRouter.get(
  '/amenities',
  validate(adminPaginationQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminPaginationQuery>(req, 'query');
    const { items, meta } = await referenceService.listAmenities(query);
    sendSuccess(res, { message: 'Amenities retrieved', data: items, meta });
  }),
);

adminReferenceRouter.post(
  '/amenities',
  validate(createAmenitySchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<CreateAmenityInput>(req, 'body');
    const data = await referenceService.createAmenity(adminContext(req), body);
    sendSuccess(res, { statusCode: 201, message: 'Amenity created', data });
  }),
);

adminReferenceRouter.patch(
  '/amenities/:id',
  validate(adminEntityIdParamsSchema, 'params'),
  validate(updateAmenitySchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<UpdateAmenityInput>(req, 'body');
    const data = await referenceService.updateAmenity(adminContext(req), id, body);
    sendSuccess(res, { message: 'Amenity updated', data });
  }),
);

adminReferenceRouter.delete(
  '/amenities/:id',
  validate(adminEntityIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await referenceService.deleteAmenity(adminContext(req), id);
    sendSuccess(res, { message: 'Amenity deleted', data });
  }),
);

adminReferenceRouter.patch(
  '/locations/states/:id',
  validate(adminEntityIdParamsSchema, 'params'),
  validate(updateStateAvailabilitySchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<UpdateStateAvailabilityInput>(req, 'body');
    const data = await referenceService.updateStateAvailability(adminContext(req), id, body);
    sendSuccess(res, { message: 'State updated', data });
  }),
);

adminReferenceRouter.post(
  '/locations/states/:stateId/lgas',
  validate(z.object({ stateId: z.uuid() }), 'params'),
  validate(createLgaSchema),
  asyncHandler(async (req, res) => {
    const { stateId } = getValidated<{ stateId: string }>(req, 'params');
    const body = getValidated<CreateLgaInput>(req, 'body');
    const data = await referenceService.createLga(adminContext(req), stateId, body);
    sendSuccess(res, { statusCode: 201, message: 'LGA created', data });
  }),
);

adminReferenceRouter.patch(
  '/locations/lgas/:id',
  validate(adminEntityIdParamsSchema, 'params'),
  validate(updateLgaSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<UpdateLgaInput>(req, 'body');
    const data = await referenceService.updateLga(adminContext(req), id, body);
    sendSuccess(res, { message: 'LGA updated', data });
  }),
);

adminReferenceRouter.post(
  '/banks/sync',
  asyncHandler(async (req, res) => {
    const data = await referenceService.syncBankDirectory(adminContext(req));
    sendSuccess(res, { message: 'Banks synced', data });
  }),
);

import { Router } from 'express';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getValidated } from '../../shared/validators/request.js';
import { validate } from '../../shared/middleware/validate.js';
import { authenticateAdmin, requireAdminRole } from '../../shared/middleware/auth.js';
import { adminContext } from './admin.helpers.js';
import * as listingService from './admin-listings.service.js';
import {
  adminConversationReportResolveSchema,
  adminEntityIdParamsSchema,
  adminListingFeatureSchema,
  adminListingRejectSchema,
  adminListingReportResolveSchema,
  adminListingStatusSchema,
  adminListingVerifySchema,
  adminListingsQuerySchema,
  adminPaginationQuerySchema,
  adminReportListQuerySchema,
} from './admin.validation.js';
import type {
  AdminConversationReportResolveInput,
  AdminListingFeatureInput,
  AdminListingRejectInput,
  AdminListingReportResolveInput,
  AdminListingStatusInput,
  AdminListingVerifyInput,
  AdminListingsQuery,
  AdminPaginationQuery,
  AdminReportListQuery,
} from './admin.validation.js';

export const adminListingsRouter = Router();

adminListingsRouter.use(authenticateAdmin, requireAdminRole('SUPER_ADMIN', 'OPERATIONS', 'CONTENT_MANAGER'));

adminListingsRouter.get(
  '/listings',
  validate(adminListingsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminListingsQuery>(req, 'query');
    const { items, meta } = await listingService.listListings(query);
    sendSuccess(res, { message: 'Listings retrieved', data: items, meta });
  }),
);

adminListingsRouter.get(
  '/listings/pending-review',
  validate(adminPaginationQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminPaginationQuery>(req, 'query');
    const { items, meta } = await listingService.pendingReviewListings(query);
    sendSuccess(res, { message: 'Pending listings retrieved', data: items, meta });
  }),
);

adminListingsRouter.get(
  '/listings/:id',
  validate(adminEntityIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await listingService.getListingDetail(id);
    sendSuccess(res, { message: 'Listing retrieved', data });
  }),
);

adminListingsRouter.post(
  '/listings/:id/approve',
  validate(adminEntityIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await listingService.approveListing(adminContext(req), id);
    sendSuccess(res, { message: 'Listing approved', data });
  }),
);

adminListingsRouter.post(
  '/listings/:id/reject',
  validate(adminEntityIdParamsSchema, 'params'),
  validate(adminListingRejectSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<AdminListingRejectInput>(req, 'body');
    const data = await listingService.rejectListing(adminContext(req), id, body);
    sendSuccess(res, { message: 'Listing rejected', data });
  }),
);

adminListingsRouter.post(
  '/listings/:id/verify',
  validate(adminEntityIdParamsSchema, 'params'),
  validate(adminListingVerifySchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<AdminListingVerifyInput>(req, 'body');
    const data = await listingService.verifyListing(adminContext(req), id, body);
    sendSuccess(res, { message: 'Listing verified', data });
  }),
);

adminListingsRouter.delete(
  '/listings/:id/verify',
  validate(adminEntityIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await listingService.revokeListingVerification(adminContext(req), id);
    sendSuccess(res, { message: 'Listing verification revoked', data });
  }),
);

adminListingsRouter.patch(
  '/listings/:id/feature',
  validate(adminEntityIdParamsSchema, 'params'),
  validate(adminListingFeatureSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<AdminListingFeatureInput>(req, 'body');
    const data = await listingService.featureListing(adminContext(req), id, body);
    sendSuccess(res, { message: 'Listing feature flag updated', data });
  }),
);

adminListingsRouter.patch(
  '/listings/:id/status',
  validate(adminEntityIdParamsSchema, 'params'),
  validate(adminListingStatusSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<AdminListingStatusInput>(req, 'body');
    const data = await listingService.setListingStatus(adminContext(req), id, body);
    sendSuccess(res, { message: 'Listing status updated', data });
  }),
);

adminListingsRouter.delete(
  '/listings/:id',
  validate(adminEntityIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await listingService.removeListing(adminContext(req), id);
    sendSuccess(res, { message: 'Listing removed', data });
  }),
);

adminListingsRouter.get(
  '/reports/listing-reports',
  validate(adminReportListQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminReportListQuery>(req, 'query');
    const { items, meta } = await listingService.listListingReports(query);
    sendSuccess(res, { message: 'Listing reports retrieved', data: items, meta });
  }),
);

adminListingsRouter.patch(
  '/reports/listing-reports/:id',
  validate(adminEntityIdParamsSchema, 'params'),
  validate(adminListingReportResolveSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<AdminListingReportResolveInput>(req, 'body');
    const data = await listingService.resolveListingReport(adminContext(req), id, body);
    sendSuccess(res, { message: 'Listing report updated', data });
  }),
);

adminListingsRouter.get(
  '/reports/conversation-reports',
  validate(adminReportListQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminReportListQuery>(req, 'query');
    const { items, meta } = await listingService.listConversationReports(query);
    sendSuccess(res, { message: 'Conversation reports retrieved', data: items, meta });
  }),
);

adminListingsRouter.patch(
  '/reports/conversation-reports/:id',
  validate(adminEntityIdParamsSchema, 'params'),
  validate(adminConversationReportResolveSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<AdminConversationReportResolveInput>(req, 'body');
    const data = await listingService.resolveConversationReport(adminContext(req), id, body);
    sendSuccess(res, { message: 'Conversation report updated', data });
  }),
);


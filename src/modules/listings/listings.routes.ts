import { Router } from 'express';
import type { Request } from 'express';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getValidated } from '../../shared/validators/request.js';
import { validate } from '../../shared/middleware/validate.js';
import { authenticate, requireCustomer, requireRole } from '../../shared/middleware/auth.js';
import { imageUpload } from '../../shared/middleware/upload.js';
import * as listingsService from './listings.service.js';
import type { ListingStatusAction } from './listings.service.js';
import {
  coverPhotoSchema,
  createListingSchema,
  listingIdParamsSchema,
  listingRefParamsSchema,
  listingStatusSchema,
  listingsQuerySchema,
  mapQuerySchema,
  myListingsQuerySchema,
  photoIdParamsSchema,
  reorderPhotosSchema,
  reportListingSchema,
  updateListingSchema,
  updateLocationSchema,
} from './listings.validation.js';
import type {
  CreateListingInput,
  ListingStatusInput,
  ListingsQuery,
  MapQuery,
  MyListingsQuery,
  ReportListingInput,
  UpdateListingInput,
  UpdateLocationInput,
} from './listings.validation.js';

export const listingsRouter = Router();

function ipOf(req: Request): string | undefined {
  return req.ip ?? undefined;
}

function userAgentOf(req: Request): string | undefined {
  const value = req.headers['user-agent'];
  return typeof value === 'string' ? value : undefined;
}

listingsRouter.get(
  '/',
  authenticate,
  validate(listingsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<ListingsQuery>(req, 'query');
    const { items, meta } = await listingsService.listListings(query);
    sendSuccess(res, { message: 'Listings retrieved', data: items, meta });
  }),
);

listingsRouter.get(
  '/featured',
  authenticate,
  asyncHandler(async (req, res) => {
    const limitRaw = typeof req.query.limit === 'string' ? Number(req.query.limit) : 10;
    const limit = Number.isFinite(limitRaw) ? limitRaw : 10;
    const data = await listingsService.listFeaturedListings(limit);
    sendSuccess(res, { message: 'Featured listings retrieved', data });
  }),
);

listingsRouter.get(
  '/new',
  authenticate,
  validate(listingsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<ListingsQuery>(req, 'query');
    const { items, meta } = await listingsService.listNewListings(query);
    sendSuccess(res, { message: 'New listings retrieved', data: items, meta });
  }),
);

listingsRouter.get(
  '/map',
  authenticate,
  validate(mapQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<MapQuery>(req, 'query');
    const data = await listingsService.getMapPins(query);
    sendSuccess(res, { message: 'Map listings retrieved', data });
  }),
);

listingsRouter.get(
  '/map/preview/:id',
  authenticate,
  validate(listingIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await listingsService.getMapPreview(id);
    sendSuccess(res, { message: 'Map preview retrieved', data });
  }),
);

listingsRouter.get(
  '/mine',
  authenticate,
  validate(myListingsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const query = getValidated<MyListingsQuery>(req, 'query');
    const { items, meta } = await listingsService.listMyListings(auth.userId, query);
    sendSuccess(res, { message: 'Your listings retrieved', data: items, meta });
  }),
);

listingsRouter.get(
  '/mine/:id',
  authenticate,
  validate(listingIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await listingsService.getMyListing(auth.userId, id);
    sendSuccess(res, { message: 'Listing retrieved', data });
  }),
);

listingsRouter.post(
  '/',
  authenticate,
  requireRole('AGENT'),
  validate(createListingSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const body = getValidated<CreateListingInput>(req, 'body');
    const data = await listingsService.createListing(auth.userId, body);
    sendSuccess(res, { statusCode: 201, message: 'Listing created as draft', data });
  }),
);

listingsRouter.patch(
  '/:id',
  authenticate,
  validate(listingIdParamsSchema, 'params'),
  validate(updateListingSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<UpdateListingInput>(req, 'body');
    const data = await listingsService.updateListing(auth.userId, id, body);
    sendSuccess(res, { message: 'Listing updated', data });
  }),
);

listingsRouter.put(
  '/:id/location',
  authenticate,
  validate(listingIdParamsSchema, 'params'),
  validate(updateLocationSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<UpdateLocationInput>(req, 'body');
    const data = await listingsService.updateListingLocation(auth.userId, id, body);
    sendSuccess(res, { message: 'Listing location updated', data });
  }),
);

listingsRouter.delete(
  '/:id',
  authenticate,
  validate(listingIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await listingsService.deleteListing(auth.userId, id);
    sendSuccess(res, { message: 'Listing removed', data });
  }),
);

listingsRouter.post(
  '/:id/publish',
  authenticate,
  validate(listingIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await listingsService.publishListing(auth.userId, id);
    sendSuccess(res, { message: 'Listing submitted for publishing', data });
  }),
);

listingsRouter.post(
  '/:id/renew',
  authenticate,
  validate(listingIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await listingsService.renewListing(auth.userId, id);
    sendSuccess(res, { message: 'Listing renewed', data });
  }),
);

listingsRouter.patch(
  '/:id/status',
  authenticate,
  validate(listingIdParamsSchema, 'params'),
  validate(listingStatusSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<ListingStatusInput>(req, 'body');
    const data = await listingsService.setSpecListingStatus(auth.userId, id, body);
    sendSuccess(res, { message: 'Listing status updated', data });
  }),
);

function statusActionHandler(action: ListingStatusAction) {
  return asyncHandler(async (req: Request, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await listingsService.applyListingStatusAction(auth.userId, id, action);
    sendSuccess(res, { message: 'Listing status updated', data });
  });
}

listingsRouter.post(
  '/:id/archive',
  authenticate,
  validate(listingIdParamsSchema, 'params'),
  statusActionHandler('archive'),
);
listingsRouter.post(
  '/:id/delist',
  authenticate,
  validate(listingIdParamsSchema, 'params'),
  statusActionHandler('delist'),
);
listingsRouter.post(
  '/:id/sold',
  authenticate,
  validate(listingIdParamsSchema, 'params'),
  statusActionHandler('sold'),
);
listingsRouter.post(
  '/:id/rented',
  authenticate,
  validate(listingIdParamsSchema, 'params'),
  statusActionHandler('rented'),
);

listingsRouter.get(
  '/:id/preview',
  authenticate,
  validate(listingIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await listingsService.getListingPreview(auth.userId, id);
    sendSuccess(res, { message: 'Listing preview retrieved', data });
  }),
);

listingsRouter.get(
  '/:id/analytics',
  authenticate,
  validate(listingIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await listingsService.getListingAnalytics(auth.userId, id);
    sendSuccess(res, { message: 'Listing analytics retrieved', data });
  }),
);

listingsRouter.get(
  '/:id/stats',
  authenticate,
  validate(listingIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await listingsService.getListingStats(auth.userId, id);
    sendSuccess(res, { message: 'Listing statistics retrieved', data });
  }),
);

listingsRouter.post(
  '/:id/photos',
  authenticate,
  validate(listingIdParamsSchema, 'params'),
  imageUpload,
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const files = (req.files ?? []) as Express.Multer.File[];
    const data = await listingsService.addListingPhotos(auth.userId, id, files);
    sendSuccess(res, { statusCode: 201, message: 'Photos uploaded', data });
  }),
);

listingsRouter.patch(
  '/:id/photos/reorder',
  authenticate,
  validate(listingIdParamsSchema, 'params'),
  validate(reorderPhotosSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const { photoIds } = getValidated<{ photoIds: string[] }>(req, 'body');
    const data = await listingsService.reorderListingPhotos(auth.userId, id, photoIds);
    sendSuccess(res, { message: 'Photos reordered', data });
  }),
);

listingsRouter.put(
  '/:id/cover-photo',
  authenticate,
  validate(listingIdParamsSchema, 'params'),
  validate(coverPhotoSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const { photoId } = getValidated<{ photoId: string }>(req, 'body');
    const data = await listingsService.setListingCoverPhoto(auth.userId, id, photoId);
    sendSuccess(res, { message: 'Cover photo updated', data });
  }),
);

listingsRouter.patch(
  '/:id/photos/:photoId/cover',
  authenticate,
  validate(photoIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id, photoId } = getValidated<{ id: string; photoId: string }>(req, 'params');
    const data = await listingsService.setListingCoverPhoto(auth.userId, id, photoId);
    sendSuccess(res, { message: 'Cover photo updated', data });
  }),
);

listingsRouter.delete(
  '/:id/photos/:photoId',
  authenticate,
  validate(photoIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id, photoId } = getValidated<{ id: string; photoId: string }>(req, 'params');
    const data = await listingsService.deleteListingPhoto(auth.userId, id, photoId);
    sendSuccess(res, { message: 'Photo deleted', data });
  }),
);

listingsRouter.post(
  '/:id/save',
  authenticate,
  validate(listingIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await listingsService.setListingSaved(auth.userId, id, true);
    sendSuccess(res, { message: 'Listing saved', data });
  }),
);

listingsRouter.delete(
  '/:id/save',
  authenticate,
  validate(listingIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await listingsService.setListingSaved(auth.userId, id, false);
    sendSuccess(res, { message: 'Listing removed from saved items', data });
  }),
);

listingsRouter.get(
  '/:id/share-link',
  authenticate,
  validate(listingIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await listingsService.getShareLink(id);
    sendSuccess(res, { message: 'Share link generated', data });
  }),
);

listingsRouter.get(
  '/:id/similar',
  authenticate,
  validate(listingIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const limitRaw = typeof req.query.limit === 'string' ? Number(req.query.limit) : 8;
    const limit = Number.isFinite(limitRaw) ? limitRaw : 8;
    const data = await listingsService.getSimilarListings(id, limit);
    sendSuccess(res, { message: 'Similar listings retrieved', data });
  }),
);

listingsRouter.post(
  '/:id/report',
  authenticate,
  validate(listingIdParamsSchema, 'params'),
  validate(reportListingSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<ReportListingInput>(req, 'body');
    const data = await listingsService.reportListing(auth.userId, id, body);
    sendSuccess(res, { statusCode: 201, message: 'Listing reported', data });
  }),
);

listingsRouter.get(
  '/:id',
  authenticate,
  validate(listingRefParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await listingsService.getListingDetail(id, {
      userId: auth.userId,
      ...(ipOf(req) ? { ipAddress: ipOf(req) } : {}),
      ...(userAgentOf(req) ? { userAgent: userAgentOf(req) } : {}),
    });
    sendSuccess(res, { message: 'Listing retrieved', data });
  }),
);

export const homeRouter = Router();

homeRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const listingType = typeof req.query.listingType === 'string' ? req.query.listingType : undefined;
    const data = await listingsService.getHomeFeed(listingType);
    sendSuccess(res, { message: 'Home feed retrieved', data });
  }),
);

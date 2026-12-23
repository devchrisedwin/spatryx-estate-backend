import { Router } from 'express';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getValidated } from '../../shared/validators/request.js';
import { validate } from '../../shared/middleware/validate.js';
import { authenticate, requireCustomer, requireRole } from '../../shared/middleware/auth.js';
import { imageUpload, getUploadedFile } from '../../shared/middleware/upload.js';
import { z } from 'zod';
import * as usersService from './users.service.js';
import * as listingsService from '../listings/listings.service.js';
import { userListingsQuerySchema } from '../listings/listings.validation.js';
import type { UserListingsQuery } from '../listings/listings.validation.js';
import {
  changePasswordSchema,
  deleteAccountSchema,
  notificationSettingsSchema,
  registerDeviceSchema,
  savedListingsQuerySchema,
  updateMeSchema,
} from './users.validation.js';
import type {
  ChangePasswordInput,
  DeleteAccountInput,
  NotificationSettingsInput,
  RegisterDeviceInput,
  SavedListingsQuery,
  UpdateMeInput,
} from './users.validation.js';

const deviceParamsSchema = z.object({ deviceId: z.string().trim().min(1) });

export const usersRouter = Router();

usersRouter.use(authenticate);

usersRouter.get(
  '/me',
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const data = await usersService.getMe(auth.userId);
    sendSuccess(res, { message: 'Profile retrieved', data });
  }),
);

usersRouter.patch(
  '/me',
  validate(updateMeSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const body = getValidated<UpdateMeInput>(req, 'body');
    const data = await usersService.updateMe(auth.userId, body);
    sendSuccess(res, { message: 'Profile updated', data });
  }),
);

usersRouter.post(
  '/me/avatar',
  imageUpload,
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const files = (req.files ?? []) as Express.Multer.File[];
    const file = getUploadedFile(files, 'avatar');
    const data = await usersService.updateAvatar(auth.userId, file);
    sendSuccess(res, { message: 'Profile photo updated', data });
  }),
);

usersRouter.patch(
  '/me/password',
  validate(changePasswordSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const body = getValidated<ChangePasswordInput>(req, 'body');
    const data = await usersService.changePassword(auth.userId, body);
    sendSuccess(res, { message: 'Password updated successfully', data });
  }),
);

usersRouter.delete(
  '/me',
  validate(deleteAccountSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const body = getValidated<DeleteAccountInput>(req, 'body');
    const data = await usersService.deleteAccount(auth.userId, body);
    sendSuccess(res, { message: 'Account deleted', data });
  }),
);

usersRouter.get(
  '/me/notification-settings',
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const data = await usersService.getNotificationSettings(auth.userId);
    sendSuccess(res, { message: 'Notification settings retrieved', data });
  }),
);

usersRouter.patch(
  '/me/notification-settings',
  validate(notificationSettingsSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const body = getValidated<NotificationSettingsInput>(req, 'body');
    const data = await usersService.updateNotificationSettings(auth.userId, body);
    sendSuccess(res, { message: 'Notification settings updated', data });
  }),
);

usersRouter.post(
  '/me/devices',
  validate(registerDeviceSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const body = getValidated<RegisterDeviceInput>(req, 'body');
    const data = await usersService.registerDevice(auth.userId, body);
    sendSuccess(res, { statusCode: 201, message: 'Device registered', data });
  }),
);

usersRouter.delete(
  '/me/devices/:deviceId',
  validate(deviceParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { deviceId } = getValidated<{ deviceId: string }>(req, 'params');
    const data = await usersService.removeDevice(auth.userId, deviceId);
    sendSuccess(res, { message: 'Device unregistered', data });
  }),
);

usersRouter.get(
  '/me/saved-listings',
  validate(savedListingsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const query = getValidated<SavedListingsQuery>(req, 'query');
    const data = await usersService.listSavedListings(auth.userId, query);
    const { items, meta } = data as { items: unknown[]; meta: Record<string, unknown> };
    sendSuccess(res, { message: 'Saved listings retrieved', data: items, meta });
  }),
);

usersRouter.get(
  '/me/referral',
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const data = await usersService.getReferral(auth.userId);
    sendSuccess(res, { message: 'Referral information retrieved', data });
  }),
);

usersRouter.get(
  '/me/listings',
  requireRole('AGENT'),
  validate(userListingsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const query = getValidated<UserListingsQuery>(req, 'query');
    const { items, meta } = await listingsService.listUserListings(auth.userId, query);
    sendSuccess(res, { message: 'Your listings retrieved', data: items, meta });
  }),
);

usersRouter.get(
  '/me/analytics',
  requireRole('AGENT'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const data = await listingsService.getUserAnalytics(auth.userId);
    sendSuccess(res, { message: 'Analytics retrieved', data });
  }),
);

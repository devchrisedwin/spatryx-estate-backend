import { Router } from 'express';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getValidated } from '../../shared/validators/request.js';
import { validate } from '../../shared/middleware/validate.js';
import { authenticateAdmin, requireAdminRole } from '../../shared/middleware/auth.js';
import { adminContext } from './admin.helpers.js';
import * as settingsService from './admin-settings.service.js';
import {
  adminAppSettingsSchema,
  adminListingSettingsSchema,
  adminPaymentSettingsSchema,
  adminSmsSettingsSchema,
  adminVerificationSettingsSchema,
} from './admin.validation.js';
import type {
  AdminAppSettingsInput,
  AdminListingSettingsInput,
  AdminPaymentSettingsInput,
  AdminSmsSettingsInput,
  AdminVerificationSettingsInput,
} from './admin.validation.js';

export const adminSettingsRouter = Router();

adminSettingsRouter.use(authenticateAdmin, requireAdminRole('SUPER_ADMIN'));

adminSettingsRouter.get(
  '/settings/app',
  asyncHandler(async (_req, res) => {
    const data = await settingsService.getAppSettings();
    sendSuccess(res, { message: 'App settings retrieved', data });
  }),
);

adminSettingsRouter.put(
  '/settings/app',
  validate(adminAppSettingsSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<AdminAppSettingsInput>(req, 'body');
    const data = await settingsService.updateAppSettings(adminContext(req), body);
    sendSuccess(res, { message: 'App settings updated', data });
  }),
);

adminSettingsRouter.get(
  '/settings/listings',
  asyncHandler(async (_req, res) => {
    const data = await settingsService.getListingSettings();
    sendSuccess(res, { message: 'Listing settings retrieved', data });
  }),
);

adminSettingsRouter.put(
  '/settings/listings',
  validate(adminListingSettingsSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<AdminListingSettingsInput>(req, 'body');
    const data = await settingsService.updateListingSettings(adminContext(req), body);
    sendSuccess(res, { message: 'Listing settings updated', data });
  }),
);

adminSettingsRouter.get(
  '/settings/payments',
  asyncHandler(async (_req, res) => {
    const data = await settingsService.getPaymentSettings();
    sendSuccess(res, { message: 'Payment settings retrieved', data });
  }),
);

adminSettingsRouter.put(
  '/settings/payments',
  validate(adminPaymentSettingsSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<AdminPaymentSettingsInput>(req, 'body');
    const data = await settingsService.updatePaymentSettings(adminContext(req), body);
    sendSuccess(res, { message: 'Payment settings updated', data });
  }),
);

adminSettingsRouter.get(
  '/settings/verification',
  asyncHandler(async (_req, res) => {
    const data = await settingsService.getVerificationSettings();
    sendSuccess(res, { message: 'Verification settings retrieved', data });
  }),
);

adminSettingsRouter.put(
  '/settings/verification',
  validate(adminVerificationSettingsSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<AdminVerificationSettingsInput>(req, 'body');
    const data = await settingsService.updateVerificationSettings(adminContext(req), body);
    sendSuccess(res, { message: 'Verification settings updated', data });
  }),
);

adminSettingsRouter.get(
  '/settings/sms',
  asyncHandler(async (_req, res) => {
    const data = await settingsService.getSmsSettings();
    sendSuccess(res, { message: 'SMS settings retrieved', data });
  }),
);

adminSettingsRouter.put(
  '/settings/sms',
  validate(adminSmsSettingsSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<AdminSmsSettingsInput>(req, 'body');
    const data = await settingsService.updateSmsSettings(adminContext(req), body);
    sendSuccess(res, { message: 'SMS settings updated', data });
  }),
);

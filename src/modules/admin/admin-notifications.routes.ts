import { Router } from 'express';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getValidated } from '../../shared/validators/request.js';
import { validate } from '../../shared/middleware/validate.js';
import { authenticateAdmin, requireAdminRole } from '../../shared/middleware/auth.js';
import { adminContext } from './admin.helpers.js';
import * as notificationsService from './admin-notifications.service.js';
import {
  adminBroadcastSchema,
  adminEntityIdParamsSchema,
  adminNotificationHistoryQuerySchema,
  adminNotificationTemplateKeyParamsSchema,
  adminPaginationQuerySchema,
  adminSendNotificationSchema,
  updateNotificationTemplateSchema,
} from './admin.validation.js';
import type {
  AdminBroadcastInput,
  AdminNotificationHistoryQuery,
  AdminPaginationQuery,
  AdminSendNotificationInput,
  UpdateNotificationTemplateInput,
} from './admin.validation.js';

export const adminNotificationsRouter = Router();

adminNotificationsRouter.use(
  authenticateAdmin,
  requireAdminRole('SUPER_ADMIN', 'OPERATIONS', 'CONTENT_MANAGER'),
);

adminNotificationsRouter.post(
  '/notifications/broadcast',
  validate(adminBroadcastSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<AdminBroadcastInput>(req, 'body');
    const data = await notificationsService.createBroadcast(adminContext(req), body);
    sendSuccess(res, {
      statusCode: data.status === 'SCHEDULED' ? 202 : 201,
      message: data.status === 'SCHEDULED' ? 'Broadcast scheduled' : 'Broadcast sent',
      data,
    });
  }),
);

adminNotificationsRouter.post(
  '/notifications/send',
  validate(adminSendNotificationSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<AdminSendNotificationInput>(req, 'body');
    const data = await notificationsService.sendNotification(adminContext(req), body);
    sendSuccess(res, { statusCode: 201, message: 'Notification sent', data });
  }),
);

adminNotificationsRouter.get(
  '/notifications/history',
  validate(adminNotificationHistoryQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminNotificationHistoryQuery>(req, 'query');
    const { items, meta } = await notificationsService.listBroadcastHistory(query);
    sendSuccess(res, { message: 'Notification history retrieved', data: items, meta });
  }),
);

adminNotificationsRouter.delete(
  '/notifications/scheduled/:id',
  validate(adminEntityIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await notificationsService.cancelScheduledBroadcast(adminContext(req), id);
    sendSuccess(res, { message: 'Scheduled broadcast cancelled', data });
  }),
);

adminNotificationsRouter.get(
  '/notification-templates',
  validate(adminPaginationQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminPaginationQuery>(req, 'query');
    const { items, meta } = await notificationsService.listNotificationTemplates(query);
    sendSuccess(res, { message: 'Notification templates retrieved', data: items, meta });
  }),
);

adminNotificationsRouter.patch(
  '/notification-templates/:key',
  validate(adminNotificationTemplateKeyParamsSchema, 'params'),
  validate(updateNotificationTemplateSchema),
  asyncHandler(async (req, res) => {
    const { key } = getValidated<{ key: string }>(req, 'params');
    const body = getValidated<UpdateNotificationTemplateInput>(req, 'body');
    const data = await notificationsService.updateNotificationTemplate(adminContext(req), key, body);
    sendSuccess(res, { message: 'Notification template updated', data });
  }),
);

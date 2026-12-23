import { Router } from 'express';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getValidated } from '../../shared/validators/request.js';
import { validate } from '../../shared/middleware/validate.js';
import { authenticate, requireCustomer } from '../../shared/middleware/auth.js';
import * as notificationsService from './notifications.service.js';
import {
  notificationIdParamsSchema,
  notificationListQuerySchema,
} from './notifications.validation.js';
import type { NotificationListQuery } from './notifications.validation.js';

export const notificationsRouter = Router();

notificationsRouter.use(authenticate);

notificationsRouter.get(
  '/',
  validate(notificationListQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const query = getValidated<NotificationListQuery>(req, 'query');
    const { items, meta } = await notificationsService.listNotifications(auth.userId, query);
    sendSuccess(res, { message: 'Notifications retrieved', data: items, meta });
  }),
);

notificationsRouter.get(
  '/unread-count',
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const data = await notificationsService.getUnreadNotificationCount(auth.userId);
    sendSuccess(res, { message: 'Unread count retrieved', data });
  }),
);

notificationsRouter.post(
  '/read-all',
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const data = await notificationsService.markAllNotificationsRead(auth.userId);
    sendSuccess(res, { message: 'All notifications marked as read', data });
  }),
);

notificationsRouter.patch(
  '/:id/read',
  validate(notificationIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await notificationsService.markNotificationRead(auth.userId, id);
    sendSuccess(res, { message: 'Notification marked as read', data });
  }),
);

notificationsRouter.delete(
  '/:id',
  validate(notificationIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await notificationsService.dismissNotification(auth.userId, id);
    sendSuccess(res, { message: 'Notification dismissed', data });
  }),
);

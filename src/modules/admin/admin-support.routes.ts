import { Router } from 'express';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getValidated } from '../../shared/validators/request.js';
import { validate } from '../../shared/middleware/validate.js';
import { authenticateAdmin, requireAdminRole } from '../../shared/middleware/auth.js';
import { adminContext } from './admin.helpers.js';
import * as supportService from './admin-support.service.js';
import {
  adminEntityIdParamsSchema,
  adminPaginationQuerySchema,
  adminSupportAssignSchema,
  adminSupportConversationsQuerySchema,
  adminSupportMessagesQuerySchema,
  adminSupportMessageSchema,
  adminSupportStatusSchema,
  createCannedResponseSchema,
  updateCannedResponseSchema,
} from './admin.validation.js';
import type {
  AdminPaginationQuery,
  AdminSupportAssignInput,
  AdminSupportConversationsQuery,
  AdminSupportMessagesQuery,
  AdminSupportMessageInput,
  AdminSupportStatusInput,
  CreateCannedResponseInput,
  UpdateCannedResponseInput,
} from './admin.validation.js';

export const adminSupportRouter = Router();

adminSupportRouter.use(authenticateAdmin, requireAdminRole('SUPER_ADMIN', 'SUPPORT_AGENT'));

adminSupportRouter.get(
  '/support/conversations',
  validate(adminSupportConversationsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminSupportConversationsQuery>(req, 'query');
    const { items, meta } = await supportService.listSupportConversations(adminContext(req), query);
    sendSuccess(res, { message: 'Support conversations retrieved', data: items, meta });
  }),
);

adminSupportRouter.get(
  '/support/conversations/:id',
  validate(adminEntityIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await supportService.getSupportConversation(id);
    sendSuccess(res, { message: 'Support conversation retrieved', data });
  }),
);

adminSupportRouter.get(
  '/support/conversations/:id/messages',
  validate(adminEntityIdParamsSchema, 'params'),
  validate(adminSupportMessagesQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const query = getValidated<AdminSupportMessagesQuery>(req, 'query');
    const { items, meta } = await supportService.listSupportMessages(id, query);
    sendSuccess(res, { message: 'Support messages retrieved', data: items, meta });
  }),
);

adminSupportRouter.post(
  '/support/conversations/:id/messages',
  validate(adminEntityIdParamsSchema, 'params'),
  validate(adminSupportMessageSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<AdminSupportMessageInput>(req, 'body');
    const data = await supportService.replyToSupportConversation(adminContext(req), id, body);
    sendSuccess(res, { statusCode: 201, message: 'Support reply sent', data });
  }),
);

adminSupportRouter.post(
  '/support/conversations/:id/assign',
  validate(adminEntityIdParamsSchema, 'params'),
  validate(adminSupportAssignSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<AdminSupportAssignInput>(req, 'body');
    const data = await supportService.assignSupportConversation(adminContext(req), id, body);
    sendSuccess(res, { message: 'Support conversation assigned', data });
  }),
);

adminSupportRouter.patch(
  '/support/conversations/:id/status',
  validate(adminEntityIdParamsSchema, 'params'),
  validate(adminSupportStatusSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<AdminSupportStatusInput>(req, 'body');
    const data = await supportService.updateSupportConversationStatus(adminContext(req), id, body);
    sendSuccess(res, { message: 'Support conversation status updated', data });
  }),
);

adminSupportRouter.get(
  '/support/canned-responses',
  validate(adminPaginationQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminPaginationQuery>(req, 'query');
    const { items, meta } = await supportService.listCannedResponses(query);
    sendSuccess(res, { message: 'Canned responses retrieved', data: items, meta });
  }),
);

adminSupportRouter.post(
  '/support/canned-responses',
  validate(createCannedResponseSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<CreateCannedResponseInput>(req, 'body');
    const data = await supportService.createCannedResponse(adminContext(req), body);
    sendSuccess(res, { statusCode: 201, message: 'Canned response created', data });
  }),
);

adminSupportRouter.patch(
  '/support/canned-responses/:id',
  validate(adminEntityIdParamsSchema, 'params'),
  validate(updateCannedResponseSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<UpdateCannedResponseInput>(req, 'body');
    const data = await supportService.updateCannedResponse(adminContext(req), id, body);
    sendSuccess(res, { message: 'Canned response updated', data });
  }),
);

adminSupportRouter.get(
  '/chats/:id',
  validate(adminEntityIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await supportService.readReportedPropertyChat(adminContext(req), id);
    sendSuccess(res, { message: 'Reported chat retrieved', data });
  }),
);

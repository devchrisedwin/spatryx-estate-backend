import { Router } from 'express';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getValidated } from '../../shared/validators/request.js';
import { validate } from '../../shared/middleware/validate.js';
import { authenticate, requireCustomer } from '../../shared/middleware/auth.js';
import { documentUpload, getUploadedFile } from '../../shared/middleware/upload.js';
import * as chatService from './chat.service.js';
import {
  conversationIdParamsSchema,
  conversationListQuerySchema,
  createConversationSchema,
  createSupportConversationSchema,
  messagesQuerySchema,
  reportConversationSchema,
  sendAttachmentSchema,
  sendMessageSchema,
} from './chat.validation.js';
import type {
  ConversationListQuery,
  CreateSupportConversationInput,
  MessagesQuery,
  ReportConversationInput,
  SendAttachmentInput,
  SendMessageInput,
} from './chat.validation.js';

export const conversationsRouter = Router();
export const supportRouter = Router();

conversationsRouter.get(
  '/',
  authenticate,
  validate(conversationListQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const query = getValidated<ConversationListQuery>(req, 'query');
    const { items, meta } = await chatService.listConversations(auth.userId, query);
    sendSuccess(res, { message: 'Conversations retrieved', data: items, meta });
  }),
);

conversationsRouter.post(
  '/',
  authenticate,
  validate(createConversationSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { listingId } = getValidated<{ listingId: string }>(req, 'body');
    const data = await chatService.createPropertyConversation(auth.userId, listingId);
    sendSuccess(res, { statusCode: 201, message: 'Conversation ready', data });
  }),
);

conversationsRouter.get(
  '/unread-count',
  authenticate,
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const data = await chatService.getUnreadCount(auth.userId);
    sendSuccess(res, { message: 'Unread count retrieved', data });
  }),
);

conversationsRouter.get(
  '/:id',
  authenticate,
  validate(conversationIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await chatService.getConversation(auth.userId, id);
    sendSuccess(res, { message: 'Conversation retrieved', data });
  }),
);

conversationsRouter.get(
  '/:id/messages',
  authenticate,
  validate(conversationIdParamsSchema, 'params'),
  validate(messagesQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const query = getValidated<MessagesQuery>(req, 'query');
    const data = await chatService.listMessages(auth.userId, id, query);
    sendSuccess(res, { message: 'Messages retrieved', data });
  }),
);

conversationsRouter.post(
  '/:id/messages',
  authenticate,
  validate(conversationIdParamsSchema, 'params'),
  validate(sendMessageSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<SendMessageInput>(req, 'body');
    const data = await chatService.sendMessage(auth.userId, id, body);
    sendSuccess(res, { statusCode: 201, message: 'Message sent', data });
  }),
);

conversationsRouter.post(
  '/:id/attachments',
  authenticate,
  validate(conversationIdParamsSchema, 'params'),
  documentUpload,
  validate(sendAttachmentSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<SendAttachmentInput>(req, 'body');
    const file = getUploadedFile((req.files ?? []) as Express.Multer.File[], 'file');
    const data = await chatService.sendAttachment(auth.userId, id, file, body);
    sendSuccess(res, { statusCode: 201, message: 'Attachment sent', data });
  }),
);

conversationsRouter.patch(
  '/:id/read',
  authenticate,
  validate(conversationIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await chatService.markConversationRead(auth.userId, id);
    sendSuccess(res, { message: 'Conversation marked as read', data });
  }),
);

conversationsRouter.post(
  '/:id/block',
  authenticate,
  validate(conversationIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await chatService.blockConversation(auth.userId, id);
    sendSuccess(res, { message: 'User blocked', data });
  }),
);

conversationsRouter.delete(
  '/:id/block',
  authenticate,
  validate(conversationIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await chatService.unblockConversation(auth.userId, id);
    sendSuccess(res, { message: 'User unblocked', data });
  }),
);

conversationsRouter.post(
  '/:id/report',
  authenticate,
  validate(conversationIdParamsSchema, 'params'),
  validate(reportConversationSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<ReportConversationInput>(req, 'body');
    const data = await chatService.reportConversation(auth.userId, id, body);
    sendSuccess(res, { statusCode: 201, message: 'Conversation reported', data });
  }),
);

supportRouter.post(
  '/conversations',
  authenticate,
  validate(createSupportConversationSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const body = getValidated<CreateSupportConversationInput>(req, 'body');
    const data = await chatService.openSupportConversation(auth.userId, body);
    sendSuccess(res, { statusCode: 201, message: 'Support conversation ready', data });
  }),
);

import { z } from 'zod';

export const conversationListQuerySchema = z.object({
  type: z.enum(['property', 'support']).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const conversationIdParamsSchema = z.object({ id: z.uuid() });

export const createConversationSchema = z.object({
  listingId: z.uuid(),
});

export const messagesQuerySchema = z.object({
  cursor: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const sendMessageSchema = z.object({
  body: z.string().trim().min(1).max(4000),
  clientMessageId: z.string().trim().max(100).optional(),
  replyToId: z.uuid().optional(),
});

export const sendAttachmentSchema = z.object({
  caption: z.string().trim().max(2000).optional(),
  clientMessageId: z.string().trim().max(100).optional(),
});

export const reportConversationSchema = z.object({
  reason: z.string().trim().min(2).max(80),
  note: z.string().trim().max(1000).optional(),
});

export const createSupportConversationSchema = z.object({
  subject: z.string().trim().max(200).optional(),
  serviceRequestId: z.uuid().optional(),
  dealId: z.uuid().optional(),
});

export type ConversationListQuery = z.infer<typeof conversationListQuerySchema>;
export type MessagesQuery = z.infer<typeof messagesQuerySchema>;
export type SendMessageInput = z.infer<typeof sendMessageSchema>;
export type SendAttachmentInput = z.infer<typeof sendAttachmentSchema>;
export type ReportConversationInput = z.infer<typeof reportConversationSchema>;
export type CreateSupportConversationInput = z.infer<typeof createSupportConversationSchema>;

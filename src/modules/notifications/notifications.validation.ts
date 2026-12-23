import { z } from 'zod';

const NOTIFICATION_TYPES = [
  'SYSTEM',
  'LISTING',
  'PAYMENT',
  'SUBSCRIPTION',
  'SERVICE',
  'DEAL',
  'WALLET',
  'CHAT',
  'DISPUTE',
  'ACCOUNT',
] as const;

const booleanQuery = z.preprocess((value) => {
  if (typeof value === 'string') {
    if (value.toLowerCase() === 'true') return true;
    if (value.toLowerCase() === 'false') return false;
  }
  return value;
}, z.boolean().optional());

export const notificationListQuerySchema = z.object({
  type: z.enum(NOTIFICATION_TYPES).optional(),
  isRead: booleanQuery,
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const notificationIdParamsSchema = z.object({ id: z.uuid() });

export type NotificationListQuery = z.infer<typeof notificationListQuerySchema>;

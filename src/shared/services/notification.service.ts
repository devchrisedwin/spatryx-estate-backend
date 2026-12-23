import type { Prisma } from '../../generated/prisma/client.js';
import type { NotificationType } from '../../generated/prisma/enums.js';
import { prisma } from '../../database/prisma.js';
import { logger } from './logger.js';

export interface CreateNotificationInput {
  userId?: string;
  adminId?: string;
  type?: NotificationType;
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

export interface NotificationDispatcher {
  emitToUser(userId: string, payload: { id: string; type: string; title: string; body: string }): void;
  emitToAdmin(adminId: string, payload: { id: string; type: string; title: string; body: string }): void;
}

let dispatcher: NotificationDispatcher | null = null;

export function registerNotificationDispatcher(next: NotificationDispatcher): void {
  dispatcher = next;
}

export async function createNotification(input: CreateNotificationInput): Promise<{ id: string }> {
  const data: Prisma.NotificationUncheckedCreateInput = {
    type: input.type ?? 'SYSTEM',
    title: input.title,
    body: input.body,
    ...(input.userId ? { userId: input.userId } : {}),
    ...(input.adminId ? { adminId: input.adminId } : {}),
    ...(input.data ? { data: input.data as Prisma.InputJsonValue } : {}),
  };

  const notification = await prisma.notification.create({
    data,
    select: { id: true, type: true, title: true, body: true },
  });

  const payload = {
    id: notification.id,
    type: notification.type,
    title: notification.title,
    body: notification.body,
  };

  try {
    if (input.userId && dispatcher) {
      dispatcher.emitToUser(input.userId, payload);
    }
    if (input.adminId && dispatcher) {
      dispatcher.emitToAdmin(input.adminId, payload);
    }
  } catch (error) {
    logger.warn({ err: error }, 'Failed to dispatch realtime notification');
  }

  return { id: notification.id };
}

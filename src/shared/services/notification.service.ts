import type { Prisma } from '../../generated/prisma/client.js';
import type { NotificationType } from '../../generated/prisma/enums.js';
import { prisma } from '../../database/prisma.js';
import { logger } from './logger.js';

export interface CreateNotificationInput {
  id?: string;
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

export async function createNotification(input: CreateNotificationInput): Promise<{ id: string; created: boolean }> {
  const data: Prisma.NotificationUncheckedCreateInput = {
    ...(input.id ? { id: input.id } : {}),
    type: input.type ?? 'SYSTEM',
    title: input.title,
    body: input.body,
    ...(input.userId ? { userId: input.userId } : {}),
    ...(input.adminId ? { adminId: input.adminId } : {}),
    ...(input.data ? { data: input.data as Prisma.InputJsonValue } : {}),
  };

  let notification: { id: string; type: string; title: string; body: string };
  let created = true;

  if (input.id) {
    try {
      notification = await prisma.notification.create({
        data,
        select: { id: true, type: true, title: true, body: true },
      });
    } catch (error) {
      const code = (error as { code?: unknown })?.code;
      if (code === 'P2002') {
        const existing = await prisma.notification.findUnique({
          where: { id: input.id },
          select: { id: true, type: true, title: true, body: true },
        });
        if (!existing) throw error;
        notification = existing;
        created = false;
      } else {
        throw error;
      }
    }
  } else {
    notification = await prisma.notification.create({
      data,
      select: { id: true, type: true, title: true, body: true },
    });
  }

  const payload = {
    id: notification.id,
    type: notification.type,
    title: notification.title,
    body: notification.body,
  };

  // Realtime dispatch is best-effort; skip when an idempotent row already existed.
  if (created) {
    try {
      if (input.userId && dispatcher) {
        dispatcher.emitToUser(input.userId, payload);
      }
      if (input.adminId && dispatcher) {
        dispatcher.emitToAdmin(input.adminId, payload);
      }
    } catch (error) {
      logger.warn({ err: error, notificationId: notification.id }, 'Failed to dispatch realtime notification');
    }
  }

  return { id: notification.id, created };
}

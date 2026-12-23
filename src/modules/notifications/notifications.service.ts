import type { Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../database/prisma.js';
import { NotFoundError } from '../../shared/errors/index.js';
import { buildPaginationMeta, resolvePagination, toPrismaPagination } from '../../shared/utils/pagination.js';
import type { NotificationListQuery } from './notifications.validation.js';

type NotificationGroup = 'today' | 'this_week' | 'earlier';

function groupFor(createdAt: Date): NotificationGroup {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const weekAgo = now.getTime() - 7 * 24 * 60 * 60 * 1000;
  const time = createdAt.getTime();
  if (time >= startOfToday) return 'today';
  if (time >= weekAgo) return 'this_week';
  return 'earlier';
}

export async function listNotifications(userId: string, query: NotificationListQuery) {
  const pagination = resolvePagination(query);
  const { skip, take } = toPrismaPagination(pagination);

  const where: Prisma.NotificationWhereInput = {
    userId,
    ...(query.type ? { type: query.type } : {}),
    ...(query.isRead !== undefined ? { isRead: query.isRead } : {}),
  };

  const [total, notifications] = await prisma.$transaction([
    prisma.notification.count({ where }),
    prisma.notification.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take,
      select: {
        id: true,
        type: true,
        title: true,
        body: true,
        data: true,
        isRead: true,
        readAt: true,
        createdAt: true,
      },
    }),
  ]);

  const items = notifications.map((notification) => ({
    ...notification,
    group: groupFor(notification.createdAt),
  }));

  return { items, meta: buildPaginationMeta(pagination, total) };
}

export async function getUnreadNotificationCount(userId: string) {
  const unreadCount = await prisma.notification.count({ where: { userId, isRead: false } });
  return { unreadCount };
}

export async function markNotificationRead(userId: string, notificationId: string) {
  const readAt = new Date();
  const result = await prisma.notification.updateMany({
    where: { id: notificationId, userId },
    data: { isRead: true, readAt },
  });
  if (result.count === 0) {
    throw new NotFoundError('Notification was not found', undefined, 'NOTIFICATION_NOT_FOUND');
  }
  return { id: notificationId, isRead: true, readAt };
}

export async function markAllNotificationsRead(userId: string) {
  const readAt = new Date();
  const result = await prisma.notification.updateMany({
    where: { userId, isRead: false },
    data: { isRead: true, readAt },
  });
  return { updatedCount: result.count, readAt };
}

export async function dismissNotification(userId: string, notificationId: string) {
  const result = await prisma.notification.deleteMany({ where: { id: notificationId, userId } });
  if (result.count === 0) {
    throw new NotFoundError('Notification was not found', undefined, 'NOTIFICATION_NOT_FOUND');
  }
  return { id: notificationId };
}

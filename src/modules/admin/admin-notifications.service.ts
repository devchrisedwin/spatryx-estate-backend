import type { Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../database/prisma.js';
import { BadRequestError, NotFoundError } from '../../shared/errors/index.js';
import { createNotification } from '../../shared/services/notification.service.js';
import { recordAuditLog } from '../../shared/services/audit.service.js';
import { buildPaginationMeta, resolvePagination, toPrismaPagination } from '../../shared/utils/pagination.js';
import type {
  AdminBroadcastInput,
  AdminNotificationHistoryQuery,
  AdminPaginationQuery,
  AdminSendNotificationInput,
  UpdateNotificationTemplateInput,
} from './admin.validation.js';
import type { AdminContext } from './admin.helpers.js';

function buildAudienceWhere(input: AdminBroadcastInput): Prisma.UserWhereInput {
  const where: Prisma.UserWhereInput = {
    deletedAt: null,
    status: 'ACTIVE',
  };
  const audience = input.audience ?? 'ALL';
  if (audience === 'AGENTS') where.role = 'AGENT';
  if (audience === 'BUYERS') where.role = 'BUYER';
  if (audience === 'SEGMENT' && input.segment) {
    if (input.segment.role) where.role = input.segment.role;
    if (input.segment.verified) {
      where.OR = [{ emailVerified: true }, { phoneVerified: true }];
    }
    if (input.segment.isPremium !== undefined) where.isPremium = input.segment.isPremium;
    if (input.segment.stateId) {
      where.listings = { some: { stateId: input.segment.stateId } };
    }
  }
  return where;
}

export async function createBroadcast(actor: AdminContext, input: AdminBroadcastInput) {
  const scheduledAt = input.scheduledAt ?? null;
  const isScheduled = Boolean(scheduledAt && scheduledAt.getTime() > Date.now());
  const broadcast = await prisma.notificationBroadcast.create({
    data: {
      title: input.title,
      body: input.body,
      type: input.type ?? 'SYSTEM',
      audience: input.audience ?? 'ALL',
      segment: (input.segment ?? undefined) as Prisma.InputJsonValue | undefined,
      scheduledAt,
      status: isScheduled ? 'SCHEDULED' : 'SENT',
      sentAt: isScheduled ? null : new Date(),
      createdByAdminId: actor.adminId,
    },
  });

  if (isScheduled) {
    await recordAuditLog({
      adminId: actor.adminId,
      action: 'admin.notification.broadcast.schedule',
      entityType: 'NotificationBroadcast',
      entityId: broadcast.id,
      metadata: { audience: broadcast.audience, scheduledAt: scheduledAt?.toISOString() },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
    return { ...broadcast, recipientCount: 0, deliveredCount: 0 };
  }

  const recipients = await prisma.user.findMany({
    where: buildAudienceWhere(input),
    select: { id: true },
  });
  let delivered = 0;
  for (const recipient of recipients) {
    try {
      await createNotification({
        userId: recipient.id,
        type: input.type ?? 'SYSTEM',
        title: input.title,
        body: input.body,
        data: { broadcastId: broadcast.id, audience: broadcast.audience },
      });
      delivered += 1;
    } catch {
      // Continue delivering to remaining recipients.
    }
  }
  const updated = await prisma.notificationBroadcast.update({
    where: { id: broadcast.id },
    data: { recipientCount: recipients.length, deliveredCount: delivered },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.notification.broadcast.send',
    entityType: 'NotificationBroadcast',
    entityId: broadcast.id,
    metadata: { audience: broadcast.audience, recipientCount: recipients.length, delivered },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function sendNotification(actor: AdminContext, input: AdminSendNotificationInput) {
  const user = await prisma.user.findUnique({ where: { id: input.userId }, select: { id: true } });
  if (!user) {
    throw new NotFoundError('User was not found', undefined, 'USER_NOT_FOUND');
  }
  const notification = await createNotification({
    userId: user.id,
    type: input.type ?? 'SYSTEM',
    title: input.title,
    body: input.body,
    data: { ...(input.data ?? {}), sentByAdminId: actor.adminId },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.notification.send',
    entityType: 'User',
    entityId: user.id,
    metadata: { notificationId: notification.id, title: input.title },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return { notificationId: notification.id, userId: user.id };
}

export async function listBroadcastHistory(query: AdminNotificationHistoryQuery) {
  const { page, limit } = resolvePagination(query);
  const where: Prisma.NotificationBroadcastWhereInput = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.audience ? { audience: query.audience } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.notificationBroadcast.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      ...toPrismaPagination({ page, limit }),
      include: { createdByAdmin: { select: { id: true, email: true, firstName: true, lastName: true } } },
    }),
    prisma.notificationBroadcast.count({ where }),
  ]);
  return { items, meta: buildPaginationMeta({ page, limit }, total) };
}

export async function cancelScheduledBroadcast(actor: AdminContext, broadcastId: string) {
  const broadcast = await prisma.notificationBroadcast.findUnique({
    where: { id: broadcastId },
    select: { id: true, status: true },
  });
  if (!broadcast) {
    throw new NotFoundError('Broadcast was not found', undefined, 'BROADCAST_NOT_FOUND');
  }
  if (broadcast.status !== 'SCHEDULED') {
    throw new BadRequestError(
      'Only scheduled broadcasts can be cancelled',
      undefined,
      'BROADCAST_NOT_SCHEDULED',
    );
  }
  const updated = await prisma.notificationBroadcast.update({
    where: { id: broadcast.id },
    data: { status: 'CANCELLED' },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.notification.broadcast.cancel',
    entityType: 'NotificationBroadcast',
    entityId: broadcast.id,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function listNotificationTemplates(query: AdminPaginationQuery) {
  const { page, limit } = resolvePagination(query);
  const [items, total] = await Promise.all([
    prisma.notificationTemplate.findMany({
      orderBy: { key: 'asc' },
      ...toPrismaPagination({ page, limit }),
    }),
    prisma.notificationTemplate.count(),
  ]);
  return { items, meta: buildPaginationMeta({ page, limit }, total) };
}

export async function updateNotificationTemplate(
  actor: AdminContext,
  key: string,
  input: UpdateNotificationTemplateInput,
) {
  const template = await prisma.notificationTemplate.findUnique({ where: { key }, select: { id: true } });
  if (!template) {
    throw new NotFoundError('Notification template was not found', undefined, 'TEMPLATE_NOT_FOUND');
  }
  const updated = await prisma.notificationTemplate.update({
    where: { id: template.id },
    data: {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.body !== undefined ? { body: input.body } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.notification_template.update',
    entityType: 'NotificationTemplate',
    entityId: template.id,
    metadata: { key, ...input } as Record<string, unknown>,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function dispatchDueBroadcasts(): Promise<{ dispatched: number }> {
  const now = new Date();
  const due = await prisma.notificationBroadcast.findMany({
    where: { status: 'SCHEDULED', scheduledAt: { lte: now } },
    select: { id: true, title: true, body: true, type: true, audience: true, segment: true },
  });
  let dispatched = 0;
  for (const broadcast of due) {
    const segment =
      broadcast.segment && typeof broadcast.segment === 'object' && !Array.isArray(broadcast.segment)
        ? (broadcast.segment as Record<string, unknown>)
        : undefined;
    const recipients = await prisma.user.findMany({
      where: buildAudienceWhere({
        title: broadcast.title,
        body: broadcast.body,
        type: broadcast.type,
        audience: broadcast.audience as AdminBroadcastInput['audience'],
        ...(segment
          ? {
              segment: {
                ...(typeof segment.role === 'string' ? { role: segment.role as 'BUYER' | 'AGENT' } : {}),
                ...(typeof segment.stateId === 'string' ? { stateId: segment.stateId } : {}),
                ...(typeof segment.verified === 'boolean' ? { verified: segment.verified } : {}),
                ...(typeof segment.isPremium === 'boolean' ? { isPremium: segment.isPremium } : {}),
              },
            }
          : {}),
      }),
      select: { id: true },
    });
    let delivered = 0;
    for (const recipient of recipients) {
      try {
        await createNotification({
          userId: recipient.id,
          type: broadcast.type,
          title: broadcast.title,
          body: broadcast.body,
          data: { broadcastId: broadcast.id, audience: broadcast.audience },
        });
        delivered += 1;
      } catch {
        // Continue delivering to remaining recipients.
      }
    }
    await prisma.notificationBroadcast.update({
      where: { id: broadcast.id },
      data: {
        status: 'SENT',
        sentAt: now,
        recipientCount: recipients.length,
        deliveredCount: delivered,
      },
    });
    dispatched += 1;
  }
  return { dispatched };
}

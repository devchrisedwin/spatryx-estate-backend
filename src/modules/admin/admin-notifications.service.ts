import type { Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../database/prisma.js';
import { BadRequestError, NotFoundError } from '../../shared/errors/index.js';
import { createNotification } from '../../shared/services/notification.service.js';
import { createHash } from 'node:crypto';
import { recordAuditLog } from '../../shared/services/audit.service.js';
import { buildPaginationMeta, resolvePagination, toPrismaPagination } from '../../shared/utils/pagination.js';
import { logger } from '../../shared/services/logger.js';
import { withDatabaseRetry } from '../../shared/utils/database-retry.js';
import type {
  AdminBroadcastInput,
  AdminNotificationHistoryQuery,
  AdminPaginationQuery,
  AdminSendNotificationInput,
  UpdateNotificationTemplateInput,
} from './admin.validation.js';
import type { AdminContext } from './admin.helpers.js';

let broadcastDispatchInFlight: Promise<{ dispatched: number; skipped: number }> | null = null;
const BROADCAST_DB_RETRY = { maxAttempts: 3, baseDelayMs: 500, maxDelayMs: 5_000 } as const;
const BROADCAST_STALE_MS = 10 * 60 * 1000;
const BROADCAST_CLAIM_LIMIT = 25;
const BROADCAST_RECIPIENT_BATCH = 200;

function broadcastRecipientNotificationId(broadcastId: string, userId: string): string {
  const hex = createHash('sha256').update(`broadcast:${broadcastId}:recipient:${userId}`).digest('hex').slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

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

async function deliverBroadcast(
  broadcast: { id: string; title: string; body: string; type: ClaimedBroadcast['type']; audience: string },
  input: AdminBroadcastInput,
): Promise<{ recipientCount: number; deliveredCount: number }> {
  const where = buildAudienceWhere(input);
  let recipientCount = 0;
  let deliveredCount = 0;
  let cursor: string | undefined;

  while (true) {
    const recipients = await withDatabaseRetry(
      () =>
        prisma.user.findMany({
          where,
          select: { id: true },
          orderBy: { id: 'asc' },
          take: BROADCAST_RECIPIENT_BATCH,
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        }),
      { ...BROADCAST_DB_RETRY, operationName: 'admin.broadcasts.loadRecipients' },
    );
    if (recipients.length === 0) break;

    for (const recipient of recipients) {
      recipientCount += 1;
      const notification = await withDatabaseRetry(
        () =>
          createNotification({
            id: broadcastRecipientNotificationId(broadcast.id, recipient.id),
            userId: recipient.id,
            type: broadcast.type,
            title: broadcast.title,
            body: broadcast.body,
            data: { broadcastId: broadcast.id, audience: broadcast.audience },
          }),
        { ...BROADCAST_DB_RETRY, operationName: 'admin.broadcasts.createRecipientNotification' },
      );
      // createNotification is idempotent by deterministic ID; count existing rows as delivered.
      if (notification.id) deliveredCount += 1;
    }

    cursor = recipients[recipients.length - 1]?.id;
    if (!cursor) break;
  }

  return { recipientCount, deliveredCount };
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
      status: isScheduled ? 'SCHEDULED' : 'SENDING',
      sentAt: null,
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

  try {
    const { recipientCount, deliveredCount } = await deliverBroadcast(
      {
        id: broadcast.id,
        title: broadcast.title,
        body: broadcast.body,
        type: broadcast.type,
        audience: broadcast.audience,
      },
      input,
    );
    const updated = await prisma.notificationBroadcast.update({
      where: { id: broadcast.id },
      data: { status: 'SENT', sentAt: new Date(), recipientCount, deliveredCount },
    });
    await recordAuditLog({
      adminId: actor.adminId,
      action: 'admin.notification.broadcast.send',
      entityType: 'NotificationBroadcast',
      entityId: broadcast.id,
      metadata: { audience: broadcast.audience, recipientCount, deliveredCount },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
    return updated;
  } catch (error) {
    logger.error({ err: error, broadcastId: broadcast.id }, 'Immediate broadcast delivery failed; leaving broadcast recoverable');
    try {
      await prisma.notificationBroadcast.updateMany({
        where: { id: broadcast.id, status: 'SENDING' },
        data: { status: 'SCHEDULED', scheduledAt: new Date() },
      });
    } catch (releaseError) {
      logger.error({ err: releaseError, broadcastId: broadcast.id }, 'Failed to mark interrupted immediate broadcast for retry');
    }
    throw error;
  }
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

type ClaimedBroadcast = {
  id: string;
  title: string;
  body: string;
  type: Prisma.NotificationBroadcastGetPayload<{ select: { type: true } }>['type'];
  audience: string;
  segment: unknown;
};

async function claimDueBroadcasts(limit: number): Promise<ClaimedBroadcast[]> {
  const staleBefore = new Date(Date.now() - BROADCAST_STALE_MS);
  return withDatabaseRetry(
    async () =>
      prisma.$transaction(async (tx) => {
        const due = await tx.notificationBroadcast.findMany({
          where: {
            scheduledAt: { lte: new Date() },
            OR: [
              { status: 'SCHEDULED' },
              { status: 'SENDING', updatedAt: { lt: staleBefore } },
            ],
          },
          orderBy: [{ scheduledAt: 'asc' }, { createdAt: 'asc' }],
          take: limit,
          select: { id: true, title: true, body: true, type: true, audience: true, segment: true },
        });
        const claimed: ClaimedBroadcast[] = [];
        for (const broadcast of due) {
          const claim = await tx.notificationBroadcast.updateMany({
            where: {
              id: broadcast.id,
              OR: [{ status: 'SCHEDULED' }, { status: 'SENDING', updatedAt: { lt: staleBefore } }],
            },
            data: { status: 'SENDING' },
          });
          if (claim.count === 1) {
            claimed.push(broadcast);
          }
        }
        return claimed;
      }),
    { ...BROADCAST_DB_RETRY, operationName: 'admin.broadcasts.claimDue' },
  );
}

export async function dispatchDueBroadcasts(): Promise<{ dispatched: number; skipped: number }> {
  if (broadcastDispatchInFlight) {
    return broadcastDispatchInFlight;
  }

  broadcastDispatchInFlight = (async () => {
    const claimed = await claimDueBroadcasts(BROADCAST_CLAIM_LIMIT);
    let dispatched = 0;
    let skipped = 0;

    for (const broadcast of claimed) {
      try {
        const segment =
          broadcast.segment && typeof broadcast.segment === 'object' && !Array.isArray(broadcast.segment)
            ? (broadcast.segment as Record<string, unknown>)
            : undefined;
        const { recipientCount, deliveredCount } = await deliverBroadcast(
          {
            id: broadcast.id,
            title: broadcast.title,
            body: broadcast.body,
            type: broadcast.type,
            audience: broadcast.audience,
          },
          {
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
          },
        );

        await withDatabaseRetry(
          () =>
            prisma.notificationBroadcast.updateMany({
              where: { id: broadcast.id, status: 'SENDING' },
              data: {
                status: 'SENT',
                sentAt: new Date(),
                recipientCount,
                deliveredCount,
              },
            }),
          { ...BROADCAST_DB_RETRY, operationName: 'admin.broadcasts.markSent' },
        );
        dispatched += 1;
      } catch (error) {
        skipped += 1;
        logger.error({ err: error, broadcastId: broadcast.id }, 'Failed to dispatch scheduled broadcast');
        try {
          await prisma.notificationBroadcast.updateMany({
            where: { id: broadcast.id, status: 'SENDING' },
            data: { status: 'SCHEDULED' },
          });
        } catch (releaseError) {
          logger.error(
            { err: releaseError, broadcastId: broadcast.id },
            'Failed to release broadcast claim after dispatch error',
          );
        }
      }
    }

    if (dispatched > 0 || skipped > 0) {
      logger.info({ dispatched, skipped }, 'Processed scheduled notification broadcasts');
    }
    return { dispatched, skipped };
  })();

  try {
    return await broadcastDispatchInFlight;
  } finally {
    broadcastDispatchInFlight = null;
  }
}

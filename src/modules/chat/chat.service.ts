import { randomUUID } from 'node:crypto';
import type { Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../database/prisma.js';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../shared/errors/index.js';
import { createNotification } from '../../shared/services/notification.service.js';
import { storageService } from '../../shared/services/storage.service.js';
import { extensionForMime } from '../../shared/middleware/upload.js';
import { buildPaginationMeta, resolvePagination, toPrismaPagination } from '../../shared/utils/pagination.js';
import { isOnline } from './presence.js';
import type {
  ConversationListQuery,
  CreateSupportConversationInput,
  MessagesQuery,
  ReportConversationInput,
  SendAttachmentInput,
  SendMessageInput,
} from './chat.validation.js';

const USER_SUMMARY_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  displayName: true,
  avatarUrl: true,
} satisfies Prisma.UserSelect;

const ADMIN_SUMMARY_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  avatarUrl: true,
} satisfies Prisma.AdminUserSelect;

const LISTING_SUMMARY_SELECT = {
  id: true,
  title: true,
  slug: true,
  listingType: true,
  priceKobo: true,
  photos: { orderBy: { sortOrder: 'asc' }, take: 1, select: { id: true, url: true, isCover: true } },
} satisfies Prisma.ListingSelect;

const LAST_MESSAGE_SELECT = {
  id: true,
  type: true,
  body: true,
  createdAt: true,
  senderUserId: true,
  senderAdminId: true,
} satisfies Prisma.MessageSelect;

const CONVERSATION_SELECT = {
  id: true,
  type: true,
  status: true,
  listingId: true,
  buyerId: true,
  agentId: true,
  assignedAdminId: true,
  subject: true,
  lastMessageAt: true,
  createdAt: true,
  listing: { select: LISTING_SUMMARY_SELECT },
  buyer: { select: USER_SUMMARY_SELECT },
  agent: { select: USER_SUMMARY_SELECT },
  assignedAdmin: { select: ADMIN_SUMMARY_SELECT },
  messages: { orderBy: { createdAt: 'desc' }, take: 1, select: LAST_MESSAGE_SELECT },
} satisfies Prisma.ConversationSelect;

const MESSAGE_SELECT = {
  id: true,
  conversationId: true,
  senderUserId: true,
  senderAdminId: true,
  type: true,
  body: true,
  attachmentUrl: true,
  attachmentKey: true,
  attachmentMimeType: true,
  attachmentSizeBytes: true,
  clientId: true,
  replyToId: true,
  deliveredAt: true,
  readAt: true,
  createdAt: true,
} satisfies Prisma.MessageSelect;

type ConversationRecord = Prisma.ConversationGetPayload<{ select: typeof CONVERSATION_SELECT }>;

function otherUserId(conversation: { buyerId: string | null; agentId: string | null }, userId: string): string | null {
  if (conversation.buyerId === userId) return conversation.agentId;
  if (conversation.agentId === userId) return conversation.buyerId;
  return null;
}

function summarizeConversation(
  conversation: ConversationRecord,
  userId: string,
  unreadCount: number,
): Record<string, unknown> {
  const other = conversation.buyerId === userId ? conversation.agent : conversation.buyer;
  const otherUser = conversation.type === 'SUPPORT' ? conversation.assignedAdmin : other;
  const lastMessage = conversation.messages[0] ?? null;

  return {
    id: conversation.id,
    type: conversation.type,
    status: conversation.status,
    subject: conversation.subject,
    listing: conversation.listing,
    otherUser,
    lastMessage,
    lastMessageAt: conversation.lastMessageAt,
    unreadCount,
    isOnline: otherUser ? isOnline(otherUser.id) : false,
    createdAt: conversation.createdAt,
  };
}

async function getConversationForUser(userId: string, conversationId: string) {
  const conversation = await prisma.conversation.findFirst({
    where: { id: conversationId, OR: [{ buyerId: userId }, { agentId: userId }] },
    select: CONVERSATION_SELECT,
  });
  if (!conversation) {
    throw new NotFoundError('Conversation was not found', undefined, 'CONVERSATION_NOT_FOUND');
  }
  return conversation;
}

async function unreadCountsFor(conversationIds: string[], userId: string): Promise<Map<string, number>> {
  if (conversationIds.length === 0) return new Map();
  const groups = await prisma.message.groupBy({
    by: ['conversationId'],
    where: {
      conversationId: { in: conversationIds },
      readAt: null,
      OR: [{ senderUserId: { not: userId } }, { senderUserId: null }],
    },
    _count: { _all: true },
  });
  return new Map(groups.map((group) => [group.conversationId, group._count._all]));
}

async function assertConversationNotBlocked(conversationId: string) {
  const block = await prisma.conversationBlock.findFirst({
    where: { conversationId },
    select: { id: true },
  });
  if (block) {
    throw new ForbiddenError(
      'Messaging is disabled for this conversation because a user is blocked',
      undefined,
      'CHAT_BLOCKED',
    );
  }
}

function previewOf(type: string, body: string | null): string {
  if (body && body.trim().length > 0) {
    return body.length > 80 ? `${body.slice(0, 77)}...` : body;
  }
  return type === 'IMAGE' ? 'Sent an image' : 'Sent an attachment';
}

async function notifyNewMessage(
  conversation: ConversationRecord,
  userId: string,
  type: string,
  body: string | null,
): Promise<void> {
  const recipientId = otherUserId(conversation, userId);
  if (!recipientId) return;
  try {
    await createNotification({
      userId: recipientId,
      type: 'CHAT',
      title: 'New message',
      body: previewOf(type, body),
      data: { conversationId: conversation.id, listingId: conversation.listingId },
    });
  } catch {
    // notifications must never block message delivery
  }
}

export async function listConversations(userId: string, query: ConversationListQuery) {
  const pagination = resolvePagination(query);
  const { skip, take } = toPrismaPagination(pagination);
  const typeFilter = query.type === 'support' ? 'SUPPORT' : query.type === 'property' ? 'BUYER_AGENT' : undefined;

  const where: Prisma.ConversationWhereInput = {
    OR: [{ buyerId: userId }, { agentId: userId }],
    status: { not: 'ARCHIVED' },
    ...(typeFilter ? { type: typeFilter } : {}),
  };

  const [total, conversations] = await prisma.$transaction([
    prisma.conversation.count({ where }),
    prisma.conversation.findMany({
      where,
      orderBy: [{ lastMessageAt: 'desc' }, { createdAt: 'desc' }],
      skip,
      take,
      select: CONVERSATION_SELECT,
    }),
  ]);

  const unread = await unreadCountsFor(
    conversations.map((conversation) => conversation.id),
    userId,
  );

  return {
    items: conversations.map((conversation) =>
      summarizeConversation(conversation, userId, unread.get(conversation.id) ?? 0),
    ),
    meta: buildPaginationMeta(pagination, total),
  };
}

export async function createPropertyConversation(userId: string, listingId: string) {
  const listing = await prisma.listing.findFirst({
    where: { id: listingId, status: 'PUBLISHED', deletedAt: null },
    select: { id: true, agentId: true },
  });
  if (!listing) {
    throw new NotFoundError('Listing was not found', undefined, 'LISTING_NOT_FOUND');
  }
  if (!listing.agentId || listing.agentId === userId) {
    throw new BadRequestError(
      'You cannot start a conversation on your own listing',
      undefined,
      'CANNOT_MESSAGE_SELF',
    );
  }

  const existing = await prisma.conversation.findFirst({
    where: { type: 'BUYER_AGENT', listingId, buyerId: userId, agentId: listing.agentId },
    orderBy: { createdAt: 'desc' },
    select: { id: true, status: true },
  });

  let conversationId: string;
  if (existing) {
    conversationId = existing.id;
    if (existing.status !== 'OPEN') {
      await prisma.conversation.update({ where: { id: existing.id }, data: { status: 'OPEN' } });
    }
  } else {
    const created = await prisma.conversation.create({
      data: {
        type: 'BUYER_AGENT',
        listingId: listing.id,
        buyerId: userId,
        agentId: listing.agentId,
        participants: {
          create: [
            { userId, role: 'buyer' },
            { userId: listing.agentId, role: 'agent' },
          ],
        },
      },
      select: { id: true },
    });
    conversationId = created.id;
  }

  return getConversation(userId, conversationId);
}

export async function getConversation(userId: string, conversationId: string) {
  const conversation = await getConversationForUser(userId, conversationId);
  const unread = await unreadCountsFor([conversation.id], userId);
  return summarizeConversation(conversation, userId, unread.get(conversation.id) ?? 0);
}

export async function listMessages(userId: string, conversationId: string, query: MessagesQuery) {
  await getConversationForUser(userId, conversationId);

  const limit = Math.min(100, Math.max(1, query.limit ?? 30));
  const where: Prisma.MessageWhereInput = { conversationId };

  if (query.cursor) {
    const cursor = await prisma.message.findFirst({
      where: { id: query.cursor, conversationId },
      select: { createdAt: true },
    });
    if (cursor) where.createdAt = { lt: cursor.createdAt };
  }

  const rows = await prisma.message.findMany({
    where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    select: MESSAGE_SELECT,
  });

  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore ? (items[items.length - 1]?.id ?? null) : null;

  return { items, nextCursor };
}

export async function sendMessage(userId: string, conversationId: string, input: SendMessageInput) {
  const conversation = await getConversationForUser(userId, conversationId);
  await assertConversationNotBlocked(conversationId);

  if (input.replyToId) {
    const parent = await prisma.message.findFirst({
      where: { id: input.replyToId, conversationId },
      select: { id: true },
    });
    if (!parent) {
      throw new BadRequestError('The message being replied to was not found', undefined, 'REPLY_TARGET_NOT_FOUND');
    }
  }

  try {
    const message = await prisma.message.create({
      data: {
        conversationId,
        senderUserId: userId,
        type: 'TEXT',
        body: input.body,
        ...(input.clientMessageId ? { clientId: input.clientMessageId } : {}),
        ...(input.replyToId ? { replyToId: input.replyToId } : {}),
      },
      select: MESSAGE_SELECT,
    });

    await prisma.conversation.update({
      where: { id: conversationId },
      data: { lastMessageAt: message.createdAt },
    });
    await notifyNewMessage(conversation, userId, message.type, message.body);

    return message;
  } catch (error) {
    if (input.clientMessageId && (error as { code?: string }).code === 'P2002') {
      const existing = await prisma.message.findUnique({
        where: { conversationId_clientId: { conversationId, clientId: input.clientMessageId } },
        select: MESSAGE_SELECT,
      });
      if (existing) return existing;
    }
    throw error;
  }
}

export async function sendAttachment(
  userId: string,
  conversationId: string,
  file: Express.Multer.File,
  input: SendAttachmentInput,
) {
  const conversation = await getConversationForUser(userId, conversationId);
  await assertConversationNotBlocked(conversationId);

  const key = `chat-attachments/${conversationId}/${randomUUID()}${extensionForMime(file.mimetype)}`;
  const stored = await storageService.save({ key, buffer: file.buffer, contentType: file.mimetype });
  const type = file.mimetype.startsWith('image/') ? 'IMAGE' : 'FILE';

  const message = await prisma.message.create({
    data: {
      conversationId,
      senderUserId: userId,
      type,
      body: input.caption ?? null,
      attachmentUrl: stored.url,
      attachmentKey: stored.key,
      attachmentMimeType: file.mimetype,
      attachmentSizeBytes: stored.size,
      ...(input.clientMessageId ? { clientId: input.clientMessageId } : {}),
    },
    select: MESSAGE_SELECT,
  });

  await prisma.conversation.update({
    where: { id: conversationId },
    data: { lastMessageAt: message.createdAt },
  });
  await notifyNewMessage(conversation, userId, message.type, message.body);

  return message;
}

export async function markConversationRead(userId: string, conversationId: string) {
  await getConversationForUser(userId, conversationId);
  const readAt = new Date();

  await prisma.$transaction([
    prisma.conversationParticipant.upsert({
      where: { conversationId_userId: { conversationId, userId } },
      create: { conversationId, userId, lastReadAt: readAt },
      update: { lastReadAt: readAt },
    }),
    prisma.message.updateMany({
      where: {
        conversationId,
        readAt: null,
        OR: [{ senderUserId: { not: userId } }, { senderUserId: null }],
      },
      data: { readAt },
    }),
  ]);

  return { conversationId, readAt };
}

export async function getUnreadCount(userId: string) {
  const count = await prisma.message.count({
    where: {
      readAt: null,
      OR: [{ senderUserId: { not: userId } }, { senderUserId: null }],
      conversation: { OR: [{ buyerId: userId }, { agentId: userId }] },
    },
  });
  return { unreadCount: count };
}

export async function blockConversation(userId: string, conversationId: string) {
  const conversation = await getConversationForUser(userId, conversationId);
  const blockedId = otherUserId(conversation, userId);
  if (!blockedId) {
    throw new BadRequestError('This conversation cannot be blocked', undefined, 'CANNOT_BLOCK_CONVERSATION');
  }

  await prisma.conversationBlock.upsert({
    where: { conversationId_blockerId: { conversationId, blockerId: userId } },
    create: { conversationId, blockerId: userId, blockedId },
    update: { blockedId },
  });

  return { conversationId, blockedUserId: blockedId };
}

export async function unblockConversation(userId: string, conversationId: string) {
  await getConversationForUser(userId, conversationId);
  await prisma.conversationBlock.deleteMany({ where: { conversationId, blockerId: userId } });
  return { conversationId, blocked: false };
}

export async function reportConversation(
  userId: string,
  conversationId: string,
  input: ReportConversationInput,
) {
  await getConversationForUser(userId, conversationId);
  const report = await prisma.conversationReport.create({
    data: {
      conversationId,
      reporterId: userId,
      reason: input.reason,
      note: input.note ?? null,
    },
    select: { id: true, status: true, createdAt: true },
  });
  return report;
}

export async function openSupportConversation(userId: string, input: CreateSupportConversationInput) {
  const existing = await prisma.conversation.findFirst({
    where: { type: 'SUPPORT', buyerId: userId, status: { not: 'ARCHIVED' } },
    orderBy: { createdAt: 'desc' },
    select: CONVERSATION_SELECT,
  });

  if (existing) {
    const unread = await unreadCountsFor([existing.id], userId);
    return summarizeConversation(existing, userId, unread.get(existing.id) ?? 0);
  }

  const subjectParts = [input.subject ?? 'Support request'];
  if (input.serviceRequestId) subjectParts.push(`serviceRequestId:${input.serviceRequestId}`);
  if (input.dealId) subjectParts.push(`dealId:${input.dealId}`);

  const created = await prisma.conversation.create({
    data: {
      type: 'SUPPORT',
      buyerId: userId,
      subject: subjectParts.join(' | '),
      participants: { create: [{ userId, role: 'buyer' }] },
    },
    select: { id: true },
  });

  return getConversation(userId, created.id);
}

import type { Prisma } from '../../generated/prisma/client.js';
import type { ConversationStatus } from '../../generated/prisma/enums.js';
import { prisma } from '../../database/prisma.js';
import { ForbiddenError, NotFoundError } from '../../shared/errors/index.js';
import { recordAuditLog } from '../../shared/services/audit.service.js';
import { createNotification } from '../../shared/services/notification.service.js';
import { buildPaginationMeta, resolvePagination, toPrismaPagination } from '../../shared/utils/pagination.js';
import type {
  AdminPaginationQuery,
  AdminSupportAssignInput,
  AdminSupportConversationsQuery,
  AdminSupportMessageInput,
  AdminSupportMessagesQuery,
  AdminSupportStatusInput,
  CreateCannedResponseInput,
  UpdateCannedResponseInput,
} from './admin.validation.js';
import type { AdminContext } from './admin.helpers.js';

const STATUS_MAP: Record<string, ConversationStatus> = {
  open: 'OPEN',
  pending: 'PENDING',
  resolved: 'RESOLVED',
  closed: 'CLOSED',
  archived: 'ARCHIVED',
};

const USER_BRIEF = {
  id: true,
  email: true,
  phone: true,
  firstName: true,
  lastName: true,
  avatarUrl: true,
} as const;

const CONVERSATION_INCLUDE = {
  buyer: { select: USER_BRIEF },
  agent: { select: USER_BRIEF },
  assignedAdmin: { select: { id: true, email: true, firstName: true, lastName: true } },
  participants: {
    include: {
      user: { select: USER_BRIEF },
      admin: { select: { id: true, email: true, firstName: true, lastName: true } },
    },
  },
  _count: { select: { messages: true } },
} as const;

async function notifyConversation(
  conversationId: string,
  title: string,
  body: string,
  extraUserIds: string[] = [],
) {
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: {
      buyerId: true,
      agentId: true,
      participants: { select: { userId: true } },
    },
  });
  if (!conversation) return;
  const ids = new Set<string>();
  if (conversation.buyerId) ids.add(conversation.buyerId);
  if (conversation.agentId) ids.add(conversation.agentId);
  for (const participant of conversation.participants) {
    if (participant.userId) ids.add(participant.userId);
  }
  for (const id of extraUserIds) ids.add(id);
  await Promise.all(
    [...ids].map((userId) =>
      createNotification({
        userId,
        type: 'CHAT',
        title,
        body,
        data: { conversationId },
      }),
    ),
  );
}

export async function listSupportConversations(actor: AdminContext, query: AdminSupportConversationsQuery) {
  const { page, limit } = resolvePagination(query);
  const where: Prisma.ConversationWhereInput = {
    type: 'SUPPORT',
    ...(query.status ? { status: STATUS_MAP[query.status] } : {}),
    ...(query.assignee
      ? query.assignee === 'unassigned'
        ? { assignedAdminId: null }
        : query.assignee === 'me'
          ? { assignedAdminId: actor.adminId }
          : { assignedAdminId: query.assignee }
      : {}),
  };
  const [items, total] = await Promise.all([
    prisma.conversation.findMany({
      where,
      orderBy: { lastMessageAt: 'desc' },
      ...toPrismaPagination({ page, limit }),
      include: CONVERSATION_INCLUDE,
    }),
    prisma.conversation.count({ where }),
  ]);
  return { items, meta: buildPaginationMeta({ page, limit }, total) };
}

export async function getSupportConversation(conversationId: string) {
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: {
      ...CONVERSATION_INCLUDE,
      listing: { select: { id: true, title: true, slug: true, priceKobo: true, status: true } },
      reports: { orderBy: { createdAt: 'desc' } },
      messages: {
        orderBy: { createdAt: 'desc' },
        take: 100,
        include: {
          senderUser: { select: USER_BRIEF },
          senderAdmin: { select: { id: true, email: true, firstName: true, lastName: true } },
        },
      },
    },
  });
  if (!conversation) {
    throw new NotFoundError('Conversation was not found', undefined, 'CONVERSATION_NOT_FOUND');
  }
  return { ...conversation, messages: [...conversation.messages].reverse() };
}

export async function listSupportMessages(conversationId: string, query: AdminSupportMessagesQuery) {
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { id: true },
  });
  if (!conversation) {
    throw new NotFoundError('Conversation was not found', undefined, 'CONVERSATION_NOT_FOUND');
  }
  const { page, limit } = resolvePagination(query);
  const [items, total] = await Promise.all([
    prisma.message.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'desc' },
      ...toPrismaPagination({ page, limit }),
      include: {
        senderUser: { select: USER_BRIEF },
        senderAdmin: { select: { id: true, email: true, firstName: true, lastName: true } },
      },
    }),
    prisma.message.count({ where: { conversationId } }),
  ]);
  return { items: [...items].reverse(), meta: buildPaginationMeta({ page, limit }, total) };
}

export async function replyToSupportConversation(
  actor: AdminContext,
  conversationId: string,
  input: AdminSupportMessageInput,
) {
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { id: true, status: true },
  });
  if (!conversation) {
    throw new NotFoundError('Conversation was not found', undefined, 'CONVERSATION_NOT_FOUND');
  }
  const now = new Date();
  const message = await prisma.$transaction(async (tx) => {
    const created = await tx.message.create({
      data: {
        conversationId: conversation.id,
        senderAdminId: actor.adminId,
        type: 'TEXT',
        body: input.body,
        clientId: input.clientId ?? null,
        deliveredAt: now,
      },
      include: {
        senderAdmin: { select: { id: true, email: true, firstName: true, lastName: true } },
      },
    });
    await tx.conversation.update({
      where: { id: conversation.id },
      data: { lastMessageAt: now, ...(conversation.status === 'CLOSED' ? { status: 'OPEN' } : {}) },
    });
    return created;
  });
  await notifyConversation(
    conversation.id,
    'New support reply',
    'A support agent replied to your conversation.',
  );
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.support.reply',
    entityType: 'Conversation',
    entityId: conversation.id,
    metadata: { messageId: message.id },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return message;
}

export async function assignSupportConversation(
  actor: AdminContext,
  conversationId: string,
  input: AdminSupportAssignInput,
) {
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { id: true },
  });
  if (!conversation) {
    throw new NotFoundError('Conversation was not found', undefined, 'CONVERSATION_NOT_FOUND');
  }
  const adminId = input.adminId ?? actor.adminId;
  const admin = await prisma.adminUser.findUnique({ where: { id: adminId }, select: { id: true } });
  if (!admin) {
    throw new NotFoundError('Admin was not found', undefined, 'ADMIN_NOT_FOUND');
  }
  const updated = await prisma.conversation.update({
    where: { id: conversation.id },
    data: {
      assignedAdminId: admin.id,
      participants: {
        connectOrCreate: {
          where: { conversationId_adminId: { conversationId: conversation.id, adminId: admin.id } },
          create: { adminId: admin.id, role: 'support' },
        },
      },
    },
    include: CONVERSATION_INCLUDE,
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.support.assign',
    entityType: 'Conversation',
    entityId: conversation.id,
    metadata: { assignedAdminId: admin.id },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function updateSupportConversationStatus(
  actor: AdminContext,
  conversationId: string,
  input: AdminSupportStatusInput,
) {
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { id: true },
  });
  if (!conversation) {
    throw new NotFoundError('Conversation was not found', undefined, 'CONVERSATION_NOT_FOUND');
  }
  const updated = await prisma.conversation.update({
    where: { id: conversation.id },
    data: { status: STATUS_MAP[input.status] },
    include: CONVERSATION_INCLUDE,
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.support.status',
    entityType: 'Conversation',
    entityId: conversation.id,
    metadata: { ...input },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function listCannedResponses(query: AdminPaginationQuery) {
  const { page, limit } = resolvePagination(query);
  const [items, total] = await Promise.all([
    prisma.supportCannedResponse.findMany({
      orderBy: [{ category: 'asc' }, { createdAt: 'desc' }],
      ...toPrismaPagination({ page, limit }),
    }),
    prisma.supportCannedResponse.count(),
  ]);
  return { items, meta: buildPaginationMeta({ page, limit }, total) };
}

export async function createCannedResponse(actor: AdminContext, input: CreateCannedResponseInput) {
  const response = await prisma.supportCannedResponse.create({
    data: {
      title: input.title,
      body: input.body,
      category: input.category ?? null,
      isActive: input.isActive ?? true,
    },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.support.canned.create',
    entityType: 'SupportCannedResponse',
    entityId: response.id,
    metadata: { ...input } as Record<string, unknown>,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return response;
}

export async function updateCannedResponse(
  actor: AdminContext,
  responseId: string,
  input: UpdateCannedResponseInput,
) {
  const response = await prisma.supportCannedResponse.findUnique({
    where: { id: responseId },
    select: { id: true },
  });
  if (!response) {
    throw new NotFoundError('Canned response was not found', undefined, 'CANNED_RESPONSE_NOT_FOUND');
  }
  const updated = await prisma.supportCannedResponse.update({
    where: { id: response.id },
    data: {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.body !== undefined ? { body: input.body } : {}),
      ...(input.category !== undefined ? { category: input.category } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.support.canned.update',
    entityType: 'SupportCannedResponse',
    entityId: response.id,
    metadata: { ...input } as Record<string, unknown>,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function readReportedPropertyChat(actor: AdminContext, conversationId: string) {
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: {
      ...CONVERSATION_INCLUDE,
      listing: { select: { id: true, title: true, slug: true } },
      reports: { orderBy: { createdAt: 'desc' } },
      messages: {
        orderBy: { createdAt: 'asc' },
        take: 500,
        include: {
          senderUser: { select: USER_BRIEF },
          senderAdmin: { select: { id: true, email: true } },
        },
      },
    },
  });
  if (!conversation) {
    throw new NotFoundError('Conversation was not found', undefined, 'CONVERSATION_NOT_FOUND');
  }
  if (conversation.reports.length === 0) {
    throw new ForbiddenError('Only reported conversations can be accessed', undefined, 'CHAT_NOT_REPORTED');
  }
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.chat.read',
    entityType: 'Conversation',
    entityId: conversation.id,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return conversation;
}

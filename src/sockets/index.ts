import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import type { Socket } from 'socket.io';
import type { MessageType } from '../generated/prisma/enums.js';
import { env } from '../config/env.js';
import { prisma } from '../database/prisma.js';
import { logger } from '../shared/services/logger.js';
import { registerNotificationDispatcher } from '../shared/services/notification.service.js';
import { verifyAdminAccessToken, verifyCustomerAccessToken } from '../shared/utils/jwt.js';
import { isOnline, markOffline, markOnline } from '../modules/chat/presence.js';

interface ChatSocketData {
  userId?: string;
  adminId?: string;
  role?: string;
}

interface MessagePayload {
  conversationId?: unknown;
  body?: unknown;
  clientId?: unknown;
  type?: unknown;
  messageId?: unknown;
}

function conversationRoom(conversationId: string): string {
  return `conversation:${conversationId}`;
}

function extractToken(socket: Socket): string | null {
  const auth = socket.handshake.auth as { token?: unknown } | undefined;
  if (auth && typeof auth.token === 'string' && auth.token.length > 0) {
    return auth.token;
  }
  const header = socket.handshake.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    return header.slice('Bearer '.length).trim();
  }
  return null;
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function readConversationId(payload: MessagePayload | undefined): string | null {
  return readString(payload?.conversationId);
}

async function userCanAccessConversation(conversationId: string, userId: string): Promise<boolean> {
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { buyerId: true, agentId: true },
  });
  if (!conversation) {
    return false;
  }
  if (conversation.buyerId === userId || conversation.agentId === userId) {
    return true;
  }
  const participant = await prisma.conversationParticipant.findFirst({
    where: { conversationId, userId },
    select: { id: true },
  });
  return Boolean(participant);
}

async function adminCanAccessConversation(conversationId: string): Promise<boolean> {
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { id: true },
  });
  return Boolean(conversation);
}

async function conversationIsBlocked(conversationId: string): Promise<boolean> {
  const block = await prisma.conversationBlock.findFirst({
    where: { conversationId },
    select: { id: true },
  });
  return Boolean(block);
}

function normalizeMessageType(value: unknown): MessageType {
  if (value === 'IMAGE' || value === 'FILE' || value === 'SYSTEM') {
    return value;
  }
  return 'TEXT';
}

export function initSockets(httpServer: HttpServer): Server {
  const io = new Server(httpServer, {
    serveClient: false,
    cors: {
      origin: env.CORS_ORIGINS,
      credentials: true,
    },
  });

  const chatNamespace = io.of('/chat');
  const adminChatNamespace = io.of('/admin-chat');

  registerNotificationDispatcher({
    emitToUser(userId, payload) {
      chatNamespace.to(`user:${userId}`).emit('notification:new', payload);
    },
    emitToAdmin(adminId, payload) {
      adminChatNamespace.to(`admin:${adminId}`).emit('notification:new', payload);
    },
  });

  chatNamespace.use((socket, next) => {
    const token = extractToken(socket);
    if (!token) {
      next(new Error('Unauthorized'));
      return;
    }
    try {
      const payload = verifyCustomerAccessToken(token);
      const data = socket.data as ChatSocketData;
      data.userId = payload.sub;
      data.role = payload.role;
      next();
    } catch {
      next(new Error('Unauthorized'));
    }
  });

  adminChatNamespace.use((socket, next) => {
    const token = extractToken(socket);
    if (!token) {
      next(new Error('Unauthorized'));
      return;
    }
    try {
      const payload = verifyAdminAccessToken(token);
      const data = socket.data as ChatSocketData;
      data.adminId = payload.sub;
      data.role = payload.role;
      next();
    } catch {
      next(new Error('Unauthorized'));
    }
  });

  chatNamespace.on('connection', (socket) => {
    const data = socket.data as ChatSocketData;
    const userId = data.userId;
    if (!userId) {
      socket.disconnect(true);
      return;
    }

    void socket.join(`user:${userId}`);
    markOnline(userId);
    socket.broadcast.emit('presence:update', { userId, status: 'online' });
    socket.emit('presence:update', { userId, status: 'online' });

    socket.on('conversation:join', (payload: MessagePayload) => {
      void (async () => {
        const conversationId = readConversationId(payload);
        if (!conversationId || !(await userCanAccessConversation(conversationId, userId))) {
          socket.emit('error', { code: 'CONVERSATION_ACCESS_DENIED', conversationId });
          return;
        }
        await socket.join(conversationRoom(conversationId));
        socket.emit('conversation:joined', { conversationId });
      })().catch((error: unknown) => {
        logger.error({ err: error }, 'conversation:join failed');
      });
    });

    socket.on('conversation:leave', (payload: MessagePayload) => {
      const conversationId = readConversationId(payload);
      if (conversationId) {
        void socket.leave(conversationRoom(conversationId));
        socket.emit('conversation:left', { conversationId });
      }
    });

    socket.on('message:send', (payload: MessagePayload) => {
      void (async () => {
        const conversationId = readConversationId(payload);
        const body = readString(payload?.body);
        if (!conversationId || !body) {
          socket.emit('error', { code: 'INVALID_MESSAGE' });
          return;
        }
        if (!(await userCanAccessConversation(conversationId, userId))) {
          socket.emit('error', { code: 'CONVERSATION_ACCESS_DENIED', conversationId });
          return;
        }
        if (await conversationIsBlocked(conversationId)) {
          socket.emit('error', { code: 'CHAT_BLOCKED', conversationId });
          return;
        }

        const clientId = readString(payload.clientId) ?? undefined;
        const message = await prisma.message.create({
          data: {
            conversationId,
            senderUserId: userId,
            type: normalizeMessageType(payload.type),
            body,
            ...(clientId ? { clientId } : {}),
          },
        });
        await prisma.conversation.update({
          where: { id: conversationId },
          data: { lastMessageAt: message.createdAt },
        });

        chatNamespace.to(conversationRoom(conversationId)).emit('message:new', message);
        socket.emit('message:delivered', {
          conversationId,
          messageId: message.id,
          ...(clientId ? { clientId } : {}),
        });
      })().catch((error: unknown) => {
        logger.error({ err: error }, 'message:send failed');
        socket.emit('error', { code: 'MESSAGE_SEND_FAILED' });
      });
    });

    socket.on('message:read', (payload: MessagePayload) => {
      void (async () => {
        const conversationId = readConversationId(payload);
        if (!conversationId) {
          return;
        }
        const readAt = new Date();
        await prisma.conversationParticipant.updateMany({
          where: { conversationId, userId },
          data: { lastReadAt: readAt },
        });
        await prisma.message.updateMany({
          where: {
            conversationId,
            readAt: null,
            OR: [{ senderUserId: { not: userId } }, { senderUserId: null }],
          },
          data: { readAt },
        });
        chatNamespace.to(conversationRoom(conversationId)).emit('message:read', {
          conversationId,
          userId,
          readAt: readAt.toISOString(),
        });
      })().catch((error: unknown) => {
        logger.error({ err: error }, 'message:read failed');
      });
    });

    socket.on('typing:start', (payload: MessagePayload) => {
      const conversationId = readConversationId(payload);
      if (conversationId) {
        socket.to(conversationRoom(conversationId)).emit('typing:start', { conversationId, userId });
      }
    });

    socket.on('typing:stop', (payload: MessagePayload) => {
      const conversationId = readConversationId(payload);
      if (conversationId) {
        socket.to(conversationRoom(conversationId)).emit('typing:stop', { conversationId, userId });
      }
    });

    socket.on('disconnect', () => {
      markOffline(userId);
      if (!isOnline(userId)) {
        socket.broadcast.emit('presence:update', { userId, status: 'offline' });
      }
    });
  });

  adminChatNamespace.on('connection', (socket) => {
    const data = socket.data as ChatSocketData;
    const adminId = data.adminId;
    if (!adminId) {
      socket.disconnect(true);
      return;
    }

    void socket.join(`admin:${adminId}`);
    void socket.join('admins');

    socket.on('conversation:join', (payload: MessagePayload) => {
      void (async () => {
        const conversationId = readConversationId(payload);
        if (!conversationId || !(await adminCanAccessConversation(conversationId))) {
          socket.emit('error', { code: 'CONVERSATION_ACCESS_DENIED', conversationId });
          return;
        }
        await socket.join(conversationRoom(conversationId));
        socket.emit('conversation:joined', { conversationId });
      })().catch((error: unknown) => {
        logger.error({ err: error }, 'admin conversation:join failed');
      });
    });

    socket.on('conversation:leave', (payload: MessagePayload) => {
      const conversationId = readConversationId(payload);
      if (conversationId) {
        void socket.leave(conversationRoom(conversationId));
        socket.emit('conversation:left', { conversationId });
      }
    });

    socket.on('conversation:assign', (payload: MessagePayload) => {
      void (async () => {
        const conversationId = readConversationId(payload);
        if (!conversationId) {
          return;
        }
        const conversation = await prisma.conversation.update({
          where: { id: conversationId },
          data: { assignedAdminId: adminId },
          select: { id: true, assignedAdminId: true },
        });
        await socket.join(conversationRoom(conversationId));
        adminChatNamespace.to('admins').emit('conversation:assigned', conversation);
      })().catch((error: unknown) => {
        logger.error({ err: error }, 'admin conversation:assign failed');
      });
    });

    socket.on('message:send', (payload: MessagePayload) => {
      void (async () => {
        const conversationId = readConversationId(payload);
        const body = readString(payload?.body);
        if (!conversationId || !body) {
          socket.emit('error', { code: 'INVALID_MESSAGE' });
          return;
        }
        if (!(await adminCanAccessConversation(conversationId))) {
          socket.emit('error', { code: 'CONVERSATION_ACCESS_DENIED', conversationId });
          return;
        }

        const clientId = readString(payload.clientId) ?? undefined;
        const message = await prisma.message.create({
          data: {
            conversationId,
            senderAdminId: adminId,
            type: normalizeMessageType(payload.type),
            body,
            ...(clientId ? { clientId } : {}),
          },
        });
        await prisma.conversation.update({
          where: { id: conversationId },
          data: { lastMessageAt: message.createdAt },
        });

        adminChatNamespace.to(conversationRoom(conversationId)).emit('message:new', message);
        chatNamespace.to(conversationRoom(conversationId)).emit('message:new', message);
        socket.emit('message:delivered', { conversationId, messageId: message.id });
      })().catch((error: unknown) => {
        logger.error({ err: error }, 'admin message:send failed');
        socket.emit('error', { code: 'MESSAGE_SEND_FAILED' });
      });
    });

    socket.on('typing:start', (payload: MessagePayload) => {
      const conversationId = readConversationId(payload);
      if (conversationId) {
        const room = conversationRoom(conversationId);
        socket.to(room).emit('typing:start', { conversationId, adminId });
        chatNamespace.to(room).emit('typing:start', { conversationId, adminId });
      }
    });

    socket.on('typing:stop', (payload: MessagePayload) => {
      const conversationId = readConversationId(payload);
      if (conversationId) {
        const room = conversationRoom(conversationId);
        socket.to(room).emit('typing:stop', { conversationId, adminId });
        chatNamespace.to(room).emit('typing:stop', { conversationId, adminId });
      }
    });
  });

  logger.info('Socket.IO namespaces /chat and /admin-chat initialised');

  return io;
}

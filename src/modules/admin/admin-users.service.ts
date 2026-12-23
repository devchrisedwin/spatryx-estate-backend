import { env } from '../../config/env.js';
import { prisma } from '../../database/prisma.js';
import { NotFoundError } from '../../shared/errors/index.js';
import { recordAuditLog } from '../../shared/services/audit.service.js';
import { sendEmail } from '../../shared/services/email.service.js';
import { buildActionEmail } from '../../shared/services/email-templates.js';
import { createNotification } from '../../shared/services/notification.service.js';
import { signResetToken } from '../../shared/utils/jwt.js';
import { buildPaginationMeta, resolvePagination, toPrismaPagination } from '../../shared/utils/pagination.js';
import type {
  AdminAgentBadgesInput,
  AdminAgentsQuery,
  AdminUsersQuery,
  AdminUserStatusInput,
} from './admin.validation.js';
import type { AdminContext } from './admin.helpers.js';

const USER_LIST_SELECT = {
  id: true,
  email: true,
  phone: true,
  role: true,
  status: true,
  isPremium: true,
  firstName: true,
  lastName: true,
  displayName: true,
  avatarUrl: true,
  emailVerified: true,
  phoneVerified: true,
  lastLoginAt: true,
  createdAt: true,
} as const;

export async function listUsers(query: AdminUsersQuery) {
  const { page, limit } = resolvePagination(query);
  const where = {
    ...(query.role ? { role: query.role } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.q
      ? {
          OR: [
            { email: { contains: query.q, mode: 'insensitive' as const } },
            { phone: { contains: query.q } },
            { firstName: { contains: query.q, mode: 'insensitive' as const } },
            { lastName: { contains: query.q, mode: 'insensitive' as const } },
          ],
        }
      : {}),
  };
  const [items, total] = await Promise.all([
    prisma.user.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      ...toPrismaPagination({ page, limit }),
      select: USER_LIST_SELECT,
    }),
    prisma.user.count({ where }),
  ]);
  return { items, meta: buildPaginationMeta({ page, limit }, total) };
}

export async function getUserDetail(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      ...USER_LIST_SELECT,
      bio: true,
      referralCode: true,
      googleId: true,
      deletedAt: true,
      anonymizedAt: true,
      updatedAt: true,
      agentVerification: true,
      agentWallet: true,
      listings: {
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: { id: true, title: true, slug: true, status: true, listingType: true, priceKobo: true, createdAt: true },
      },
      payments: {
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: { id: true, reference: true, purpose: true, status: true, amountKobo: true, createdAt: true },
      },
      subscriptions: {
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: { id: true, status: true, currentPeriodEnd: true, plan: { select: { name: true } } },
      },
      devices: {
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: { id: true, platform: true, createdAt: true, lastActiveAt: true },
      },
      auditLogs: {
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: { id: true, action: true, entityType: true, entityId: true, createdAt: true },
      },
      _count: {
        select: {
          listings: true,
          payments: true,
          serviceRequests: true,
          dealsAsBuyer: true,
          dealsAsAgent: true,
          devices: true,
        },
      },
    },
  });
  if (!user) {
    throw new NotFoundError('User was not found', undefined, 'USER_NOT_FOUND');
  }
  return user;
}

export async function updateUserStatus(actor: AdminContext, userId: string, input: AdminUserStatusInput) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, status: true } });
  if (!user) {
    throw new NotFoundError('User was not found', undefined, 'USER_NOT_FOUND');
  }
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: {
      status: input.status,
      ...(input.status === 'DELETED' ? { deletedAt: new Date() } : {}),
    },
    select: USER_LIST_SELECT,
  });
  if (input.status !== 'ACTIVE') {
    await prisma.refreshToken.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.user.status',
    entityType: 'User',
    entityId: user.id,
    metadata: { from: user.status, to: input.status, reason: input.reason ?? null },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function forceLogoutUser(actor: AdminContext, userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!user) {
    throw new NotFoundError('User was not found', undefined, 'USER_NOT_FOUND');
  }
  const result = await prisma.refreshToken.updateMany({
    where: { userId: user.id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.user.force_logout',
    entityType: 'User',
    entityId: user.id,
    metadata: { revoked: result.count },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return { userId: user.id, sessionsRevoked: result.count };
}

export async function triggerPasswordReset(actor: AdminContext, userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, firstName: true },
  });
  if (!user) {
    throw new NotFoundError('User was not found', undefined, 'USER_NOT_FOUND');
  }
  let sent = false;
  if (user.email) {
    const token = signResetToken(user.id);
    const link = `${env.APP_DEEP_LINK_BASE}/reset-password?token=${token}`;
    const email = buildActionEmail({
      appName: env.APP_NAME,
      title: 'Reset your password',
      intro: `Hi${user.firstName ? ` ${user.firstName}` : ''}, we received a request to reset your password. Choose a new password using the button below.`,
      actionLabel: 'Reset password',
      actionUrl: link,
      footnote: 'This link expires shortly for your security. If you did not request a reset, you can ignore this email.',
      preheader: 'Reset your Spatryx password',
    });
    const result = await sendEmail({
      to: user.email,
      subject: `Reset your ${env.APP_NAME} password`,
      text: email.text,
      html: email.html,
    });
    sent = result.sent;
  }
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.user.reset_password',
    entityType: 'User',
    entityId: user.id,
    metadata: { emailSent: sent },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return { userId: user.id, emailSent: sent, hasEmail: Boolean(user.email) };
}

export async function listAgents(query: AdminAgentsQuery) {
  const { page, limit } = resolvePagination(query);
  const where = {
    role: 'AGENT' as const,
    ...(query.premium ? { isPremium: query.premium === 'true' } : {}),
    ...(query.verification ? { agentVerification: { status: query.verification } } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.user.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      ...toPrismaPagination({ page, limit }),
      select: {
        ...USER_LIST_SELECT,
        agentVerification: {
          select: { id: true, status: true, legalName: true, submittedAt: true, reviewedAt: true },
        },
        _count: { select: { listings: true, dealsAsAgent: true } },
      },
    }),
    prisma.user.count({ where }),
  ]);
  return { items, meta: buildPaginationMeta({ page, limit }, total) };
}

export async function updateAgentBadges(actor: AdminContext, agentId: string, input: AdminAgentBadgesInput) {
  const agent = await prisma.user.findFirst({
    where: { id: agentId, role: 'AGENT' },
    select: { id: true, isPremium: true, agentVerification: { select: { id: true, status: true } } },
  });
  if (!agent) {
    throw new NotFoundError('Agent was not found', undefined, 'AGENT_NOT_FOUND');
  }

  if (input.premium !== undefined) {
    await prisma.user.update({ where: { id: agent.id }, data: { isPremium: input.premium } });
  }
  if (input.verified !== undefined) {
    const status = input.verified ? 'APPROVED' : 'UNVERIFIED';
    if (agent.agentVerification) {
      await prisma.agentVerification.update({
        where: { id: agent.agentVerification.id },
        data: { status, reviewedAt: new Date(), reviewedById: actor.adminId },
      });
    } else {
      await prisma.agentVerification.create({
        data: {
          userId: agent.id,
          status,
          reviewedAt: new Date(),
          reviewedById: actor.adminId,
        },
      });
    }
  }

  await createNotification({
    userId: agent.id,
    type: 'ACCOUNT',
    title: 'Agent badge updated',
    body: 'Your agent badges were updated by the Spatryx team.',
    data: {
      verified: input.verified ?? null,
      premium: input.premium ?? null,
      notes: input.notes ?? null,
    },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.agent.badges',
    entityType: 'User',
    entityId: agent.id,
    metadata: { ...input },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return prisma.user.findUnique({ where: { id: agent.id }, select: USER_LIST_SELECT });
}

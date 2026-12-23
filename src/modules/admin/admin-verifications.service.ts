import { prisma } from '../../database/prisma.js';
import { ConflictError, NotFoundError } from '../../shared/errors/index.js';
import { recordAuditLog } from '../../shared/services/audit.service.js';
import { createNotification } from '../../shared/services/notification.service.js';
import { sendEmail } from '../../shared/services/email.service.js';
import { renderEmailShell } from '../../shared/services/email-templates.js';
import { storageService } from '../../shared/services/storage.service.js';
import { buildPaginationMeta, resolvePagination, toPrismaPagination } from '../../shared/utils/pagination.js';
import type {
  AdminVerificationInfoInput,
  AdminVerificationQuery,
  AdminVerificationRejectInput,
} from './admin.validation.js';
import type { AdminContext } from './admin.helpers.js';

const USER_SUMMARY_SELECT = {
  id: true,
  email: true,
  phone: true,
  firstName: true,
  lastName: true,
  avatarUrl: true,
  status: true,
} as const;

function slaHours(submittedAt: Date | null, createdAt: Date): number {
  const start = (submittedAt ?? createdAt).getTime();
  return Math.round(((Date.now() - start) / (60 * 60 * 1000)) * 10) / 10;
}

export async function listVerifications(query: AdminVerificationQuery) {
  const { page, limit } = resolvePagination(query);
  const where = { status: query.status };
  const [items, total] = await Promise.all([
    prisma.agentVerification.findMany({
      where,
      orderBy: [{ submittedAt: 'asc' }, { createdAt: 'asc' }],
      ...toPrismaPagination({ page, limit }),
      include: {
        user: { select: USER_SUMMARY_SELECT },
        _count: { select: { documents: true } },
      },
    }),
    prisma.agentVerification.count({ where }),
  ]);
  return {
    items: items.map((item) => ({ ...item, slaHours: slaHours(item.submittedAt, item.createdAt) })),
    meta: buildPaginationMeta({ page, limit }, total),
  };
}

export async function getVerification(verificationId: string) {
  const verification = await prisma.agentVerification.findUnique({
    where: { id: verificationId },
    include: {
      user: { select: USER_SUMMARY_SELECT },
      reviewedBy: { select: { id: true, email: true, firstName: true, lastName: true } },
      documents: { orderBy: { createdAt: 'asc' } },
    },
  });
  if (!verification) {
    throw new NotFoundError('Verification was not found', undefined, 'VERIFICATION_NOT_FOUND');
  }
  const documents = await Promise.all(
    verification.documents.map(async (document) => ({
      ...document,
      previewUrl: await storageService.getSignedUrl(document.storageKey),
    })),
  );
  return {
    ...verification,
    documents,
    slaHours: slaHours(verification.submittedAt, verification.createdAt),
  };
}

export async function claimVerification(actor: AdminContext, verificationId: string) {
  const verification = await prisma.agentVerification.findUnique({
    where: { id: verificationId },
    select: { id: true, status: true, reviewedById: true },
  });
  if (!verification) {
    throw new NotFoundError('Verification was not found', undefined, 'VERIFICATION_NOT_FOUND');
  }
  if (verification.status !== 'PENDING') {
    throw new ConflictError('Only pending verifications can be claimed', undefined, 'VERIFICATION_NOT_CLAIMABLE');
  }
  if (verification.reviewedById && verification.reviewedById !== actor.adminId) {
    throw new ConflictError('Verification is already claimed by another officer', undefined, 'VERIFICATION_CLAIMED');
  }
  const updated = await prisma.agentVerification.update({
    where: { id: verification.id },
    data: { reviewedById: actor.adminId },
    select: { id: true, reviewedById: true },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.verification.claim',
    entityType: 'AgentVerification',
    entityId: verification.id,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

async function notifyAgent(userId: string, title: string, body: string, data?: Record<string, unknown>) {
  await createNotification({ userId, type: 'ACCOUNT', title, body, ...(data ? { data } : {}) });
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (user?.email) {
    await sendEmail({
      to: user.email,
      subject: title,
      text: body,
      html: renderEmailShell({
        appName: 'Spatryx',
        preheader: body,
        eyebrow: 'Verification update',
        title,
        bodyHtml: `<p style="margin:0;">${body}</p>`,
        footerNote: 'You are receiving this because of an update to your Spatryx verification.',
      }),
    });
  }
}

export async function approveVerification(actor: AdminContext, verificationId: string) {
  const verification = await prisma.agentVerification.findUnique({
    where: { id: verificationId },
    select: { id: true, userId: true, status: true },
  });
  if (!verification) {
    throw new NotFoundError('Verification was not found', undefined, 'VERIFICATION_NOT_FOUND');
  }
  const updated = await prisma.$transaction(async (tx) => {
    await tx.agentVerificationDocument.updateMany({
      where: { verificationId: verification.id },
      data: { status: 'APPROVED' },
    });
    return tx.agentVerification.update({
      where: { id: verification.id },
      data: {
        status: 'APPROVED',
        reviewedAt: new Date(),
        reviewedById: actor.adminId,
        rejectionReason: null,
        infoRequested: null,
      },
      select: { id: true, status: true, reviewedAt: true },
    });
  });
  await notifyAgent(
    verification.userId,
    'Your agent verification was approved',
    'Congratulations! Your Spatryx agent account is now verified.',
    { verificationId: verification.id },
  );
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.verification.approve',
    entityType: 'AgentVerification',
    entityId: verification.id,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function rejectVerification(
  actor: AdminContext,
  verificationId: string,
  input: AdminVerificationRejectInput,
) {
  const verification = await prisma.agentVerification.findUnique({
    where: { id: verificationId },
    select: { id: true, userId: true },
  });
  if (!verification) {
    throw new NotFoundError('Verification was not found', undefined, 'VERIFICATION_NOT_FOUND');
  }
  const updated = await prisma.$transaction(async (tx) => {
    if (input.documentIds?.length) {
      await tx.agentVerificationDocument.updateMany({
        where: { verificationId: verification.id, id: { in: input.documentIds } },
        data: { status: 'NEEDS_MORE_INFO' },
      });
    } else {
      await tx.agentVerificationDocument.updateMany({
        where: { verificationId: verification.id },
        data: { status: 'REJECTED' },
      });
    }
    return tx.agentVerification.update({
      where: { id: verification.id },
      data: {
        status: 'REJECTED',
        reviewedAt: new Date(),
        reviewedById: actor.adminId,
        rejectionReason: input.reason,
      },
      select: { id: true, status: true, rejectionReason: true },
    });
  });
  await notifyAgent(
    verification.userId,
    'Your agent verification needs attention',
    `We could not approve your verification: ${input.reason}`,
    { verificationId: verification.id },
  );
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.verification.reject',
    entityType: 'AgentVerification',
    entityId: verification.id,
    metadata: { reason: input.reason, documentIds: input.documentIds ?? [] },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function requestVerificationInfo(
  actor: AdminContext,
  verificationId: string,
  input: AdminVerificationInfoInput,
) {
  const verification = await prisma.agentVerification.findUnique({
    where: { id: verificationId },
    select: { id: true, userId: true },
  });
  if (!verification) {
    throw new NotFoundError('Verification was not found', undefined, 'VERIFICATION_NOT_FOUND');
  }
  const updated = await prisma.$transaction(async (tx) => {
    if (input.documentIds?.length) {
      await tx.agentVerificationDocument.updateMany({
        where: { verificationId: verification.id, id: { in: input.documentIds } },
        data: { status: 'NEEDS_MORE_INFO' },
      });
    }
    return tx.agentVerification.update({
      where: { id: verification.id },
      data: {
        status: 'NEEDS_MORE_INFO',
        reviewedById: actor.adminId,
        infoRequested: input.message,
      },
      select: { id: true, status: true, infoRequested: true },
    });
  });
  await notifyAgent(
    verification.userId,
    'More information required for your verification',
    input.message,
    { verificationId: verification.id },
  );
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.verification.request_info',
    entityType: 'AgentVerification',
    entityId: verification.id,
    metadata: { message: input.message, documentIds: input.documentIds ?? [] },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

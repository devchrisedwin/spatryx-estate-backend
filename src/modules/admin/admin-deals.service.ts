import { randomBytes } from 'node:crypto';
import type { Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../database/prisma.js';
import { BadRequestError, NotFoundError } from '../../shared/errors/index.js';
import { recordAuditLog } from '../../shared/services/audit.service.js';
import { createNotification } from '../../shared/services/notification.service.js';
import { getCommissionConfig, setSetting } from '../../shared/services/settings.service.js';
import { buildPaginationMeta, resolvePagination, toPrismaPagination } from '../../shared/utils/pagination.js';
import type {
  AdminAdjustCommissionInput,
  AdminClawbackCommissionInput,
  AdminCommissionSettingsInput,
  AdminDealsQuery,
  AdminRejectDealInput,
} from './admin.validation.js';
import type { AdminContext } from './admin.helpers.js';

const USER_BRIEF = {
  id: true,
  email: true,
  phone: true,
  firstName: true,
  lastName: true,
} as const;

const DEAL_INCLUDE = {
  buyer: { select: USER_BRIEF },
  agent: { select: USER_BRIEF },
  listing: { select: { id: true, title: true, slug: true } },
  payment: { select: { id: true, reference: true, status: true, amountKobo: true, paidAt: true } },
  escrow: true,
  commission: true,
} as const;

function asEvidenceList(value: Prisma.JsonValue | null): Record<string, unknown>[] {
  if (Array.isArray(value)) {
    return value.filter(
      (entry) => typeof entry === 'object' && entry !== null,
    ) as Record<string, unknown>[];
  }
  return [];
}

export async function listDeals(query: AdminDealsQuery) {
  const { page, limit } = resolvePagination(query);
  const where: Prisma.DealWhereInput = {
    ...(query.status ? { status: query.status } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.deal.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      ...toPrismaPagination({ page, limit }),
      include: DEAL_INCLUDE,
    }),
    prisma.deal.count({ where }),
  ]);
  return { items, meta: buildPaginationMeta({ page, limit }, total) };
}

export async function getDealDetail(dealId: string) {
  const deal = await prisma.deal.findUnique({
    where: { id: dealId },
    include: {
      ...DEAL_INCLUDE,
      disputes: {
        orderBy: { createdAt: 'desc' },
        include: { raisedBy: { select: USER_BRIEF }, against: { select: USER_BRIEF } },
      },
      commission: { include: { walletTransactions: true } },
    },
  });
  if (!deal) {
    throw new NotFoundError('Deal was not found', undefined, 'DEAL_NOT_FOUND');
  }
  return deal;
}

export async function approveDealEvidence(actor: AdminContext, dealId: string) {
  const deal = await prisma.deal.findUnique({
    where: { id: dealId },
    include: { escrow: true, commission: true },
  });
  if (!deal) {
    throw new NotFoundError('Deal was not found', undefined, 'DEAL_NOT_FOUND');
  }
  if (['DECLINED', 'CANCELLED', 'REFUNDED', 'COMMISSION_RELEASED'].includes(deal.status)) {
    throw new BadRequestError('Deal can no longer be approved', undefined, 'INVALID_DEAL_STATUS');
  }
  const now = new Date();
  const config = await getCommissionConfig();
  const agentAmountKobo = (deal.agencyFeeKobo * BigInt(10_000 - config.platformCutBps)) / 10_000n;
  const heldUntil = new Date(now.getTime() + config.holdDays * 24 * 60 * 60 * 1000);
  const evidence = [
    ...asEvidenceList(deal.evidence),
    { type: 'ADMIN_EVIDENCE_APPROVED', at: now.toISOString(), adminId: actor.adminId },
  ];
  const updated = await prisma.$transaction(async (tx) => {
    if (deal.escrow) {
      await tx.escrow.update({ where: { id: deal.escrow.id }, data: { status: 'RELEASED', releasedAt: now } });
    }
    await tx.commission.upsert({
      where: { dealId: deal.id },
      create: {
        dealId: deal.id,
        agentId: deal.agentId,
        amountKobo: agentAmountKobo,
        status: 'HELD',
        heldUntil,
      },
      update: { amountKobo: agentAmountKobo, status: 'HELD', heldUntil },
    });
    await tx.agentWallet.upsert({
      where: { agentId: deal.agentId },
      create: { agentId: deal.agentId, pendingBalanceKobo: agentAmountKobo },
      update: { pendingBalanceKobo: { increment: agentAmountKobo } },
    });
    return tx.deal.update({
      where: { id: deal.id },
      data: {
        status: 'COMMISSION_PENDING',
        completedAt: deal.completedAt ?? now,
        evidence: evidence as Prisma.InputJsonValue,
      },
      include: DEAL_INCLUDE,
    });
  });
  await createNotification({
    userId: deal.agentId,
    type: 'DEAL',
    title: 'Deal evidence approved',
    body: `Evidence for ${deal.reference} was approved. Your commission is on a ${config.holdDays}-day hold.`,
    data: { dealId: deal.id },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.deal.approve_evidence',
    entityType: 'Deal',
    entityId: deal.id,
    metadata: { commissionKobo: agentAmountKobo.toString(), heldUntil: heldUntil.toISOString() },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function rejectDeal(actor: AdminContext, dealId: string, input: AdminRejectDealInput) {
  const deal = await prisma.deal.findUnique({
    where: { id: dealId },
    select: { id: true, reference: true, status: true, buyerId: true, agentId: true },
  });
  if (!deal) {
    throw new NotFoundError('Deal was not found', undefined, 'DEAL_NOT_FOUND');
  }
  const updated = await prisma.deal.update({
    where: { id: deal.id },
    data: { status: 'DECLINED', declineReason: input.reason, declinedAt: new Date() },
    include: DEAL_INCLUDE,
  });
  await Promise.all(
    [deal.buyerId, deal.agentId].map((userId) =>
      createNotification({
        userId,
        type: 'DEAL',
        title: 'Deal rejected',
        body: `Deal ${deal.reference} was rejected: ${input.reason}`,
        data: { dealId: deal.id },
      }),
    ),
  );
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.deal.reject',
    entityType: 'Deal',
    entityId: deal.id,
    metadata: { ...input },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function adjustCommission(
  actor: AdminContext,
  commissionId: string,
  input: AdminAdjustCommissionInput,
) {
  const commission = await prisma.commission.findUnique({
    where: { id: commissionId },
    include: { deal: { select: { id: true, reference: true } } },
  });
  if (!commission) {
    throw new NotFoundError('Commission was not found', undefined, 'COMMISSION_NOT_FOUND');
  }
  if (commission.status !== 'HELD' && commission.status !== 'PENDING') {
    throw new BadRequestError('Only held commissions can be adjusted', undefined, 'INVALID_COMMISSION_STATUS');
  }
  const delta = input.amountKobo - commission.amountKobo;
  const wallet = await prisma.agentWallet.findUnique({ where: { agentId: commission.agentId } });
  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.commission.update({
      where: { id: commission.id },
      data: { amountKobo: input.amountKobo },
    });
    if (wallet && delta !== 0n) {
      await tx.agentWallet.update({
        where: { id: wallet.id },
        data: { pendingBalanceKobo: { increment: delta } },
      });
    }
    return result;
  });
  await createNotification({
    userId: commission.agentId,
    type: 'DEAL',
    title: 'Commission adjusted',
    body: `Your commission for ${commission.deal.reference} was adjusted to ${input.amountKobo.toString()} kobo.`,
    data: { commissionId: commission.id, dealId: commission.deal.id },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.commission.adjust',
    entityType: 'Commission',
    entityId: commission.id,
    metadata: {
      previousAmountKobo: commission.amountKobo.toString(),
      amountKobo: input.amountKobo.toString(),
      reason: input.reason,
    },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function releaseCommission(actor: AdminContext, commissionId: string) {
  const commission = await prisma.commission.findUnique({
    where: { id: commissionId },
    include: { deal: { select: { id: true, reference: true } } },
  });
  if (!commission) {
    throw new NotFoundError('Commission was not found', undefined, 'COMMISSION_NOT_FOUND');
  }
  if (commission.status === 'AVAILABLE' || commission.status === 'WITHDRAWN') {
    throw new BadRequestError('Commission was already released', undefined, 'COMMISSION_ALREADY_RELEASED');
  }
  if (commission.status !== 'HELD' && commission.status !== 'PENDING') {
    throw new BadRequestError('Commission cannot be released', undefined, 'INVALID_COMMISSION_STATUS');
  }
  const now = new Date();
  const wallet = await prisma.agentWallet.upsert({
    where: { agentId: commission.agentId },
    update: {},
    create: { agentId: commission.agentId },
  });
  const balanceAfter = wallet.availableBalanceKobo + commission.amountKobo;
  const reference = `SPX-CMS-${Date.now()}-${randomBytes(3).toString('hex').toUpperCase()}`;
  const updated = await prisma.$transaction(async (tx) => {
    await tx.agentWallet.update({
      where: { id: wallet.id },
      data: {
        pendingBalanceKobo: { decrement: commission.amountKobo },
        availableBalanceKobo: { increment: commission.amountKobo },
        totalEarnedKobo: { increment: commission.amountKobo },
      },
    });
    await tx.walletTransaction.create({
      data: {
        walletId: wallet.id,
        type: 'COMMISSION',
        direction: 'CREDIT',
        amountKobo: commission.amountKobo,
        balanceAfterKobo: balanceAfter,
        reference,
        description: `Commission released for ${commission.deal.reference}`,
        commissionId: commission.id,
      },
    });
    await tx.deal.update({ where: { id: commission.deal.id }, data: { status: 'COMMISSION_RELEASED' } });
    return tx.commission.update({
      where: { id: commission.id },
      data: { status: 'AVAILABLE', releasedAt: now, availableAt: now },
    });
  });
  await createNotification({
    userId: commission.agentId,
    type: 'DEAL',
    title: 'Commission released',
    body: `Commission for ${commission.deal.reference} is now available in your wallet.`,
    data: { commissionId: commission.id, dealId: commission.deal.id },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.commission.release',
    entityType: 'Commission',
    entityId: commission.id,
    metadata: { amountKobo: commission.amountKobo.toString() },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function clawbackCommission(
  actor: AdminContext,
  commissionId: string,
  input: AdminClawbackCommissionInput,
) {
  const commission = await prisma.commission.findUnique({
    where: { id: commissionId },
    include: { deal: { select: { id: true, reference: true } } },
  });
  if (!commission) {
    throw new NotFoundError('Commission was not found', undefined, 'COMMISSION_NOT_FOUND');
  }
  if (commission.status === 'CANCELLED' || commission.status === 'WITHDRAWN') {
    throw new BadRequestError('Commission cannot be clawed back', undefined, 'INVALID_COMMISSION_STATUS');
  }
  const wallet = await prisma.agentWallet.findUnique({ where: { agentId: commission.agentId } });
  if (!wallet) {
    throw new NotFoundError('Agent wallet was not found', undefined, 'WALLET_NOT_FOUND');
  }
  const held = commission.status === 'HELD' || commission.status === 'PENDING';
  if (!held && wallet.availableBalanceKobo < commission.amountKobo) {
    throw new BadRequestError('Agent balance is insufficient for a clawback', undefined, 'INSUFFICIENT_BALANCE');
  }
  const balanceAfter = held
    ? wallet.availableBalanceKobo
    : wallet.availableBalanceKobo - commission.amountKobo;
  const reference = `SPX-CLB-${Date.now()}-${randomBytes(3).toString('hex').toUpperCase()}`;
  const updated = await prisma.$transaction(async (tx) => {
    await tx.agentWallet.update({
      where: { id: wallet.id },
      data: held
        ? { pendingBalanceKobo: { decrement: commission.amountKobo } }
        : {
            availableBalanceKobo: { decrement: commission.amountKobo },
            totalEarnedKobo: { decrement: commission.amountKobo },
          },
    });
    await tx.walletTransaction.create({
      data: {
        walletId: wallet.id,
        type: 'COMMISSION',
        direction: 'DEBIT',
        amountKobo: commission.amountKobo,
        balanceAfterKobo: balanceAfter,
        reference,
        description: `Commission clawback for ${commission.deal.reference}: ${input.reason}`,
        commissionId: commission.id,
      },
    });
    await tx.deal.update({ where: { id: commission.deal.id }, data: { status: 'DISPUTED' } });
    return tx.commission.update({
      where: { id: commission.id },
      data: { status: 'CANCELLED' },
    });
  });
  await createNotification({
    userId: commission.agentId,
    type: 'DEAL',
    title: 'Commission clawed back',
    body: `Commission for ${commission.deal.reference} was reversed: ${input.reason}`,
    data: { commissionId: commission.id, dealId: commission.deal.id },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.commission.clawback',
    entityType: 'Commission',
    entityId: commission.id,
    metadata: { ...input, amountKobo: commission.amountKobo.toString() },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function getCommissionSettings() {
  return getCommissionConfig();
}

export async function updateCommissionSettings(
  actor: AdminContext,
  input: AdminCommissionSettingsInput,
) {
  await setSetting(
    'commission',
    {
      saleRateBps: input.saleRateBps,
      rentRateBps: input.rentRateBps,
      platformCutBps: input.platformCutBps,
      holdDays: input.holdDays,
      referralBonusKobo: Number(input.referralBonusKobo),
    },
    'commission',
  );
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.settings.commission.update',
    entityType: 'PlatformSetting',
    entityId: 'commission',
    metadata: { ...input, referralBonusKobo: input.referralBonusKobo.toString() },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return getCommissionConfig();
}

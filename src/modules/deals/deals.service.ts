import { randomBytes, randomUUID } from 'node:crypto';
import type { Prisma } from '../../generated/prisma/client.js';
import type { DealStatus } from '../../generated/prisma/enums.js';
import { prisma } from '../../database/prisma.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../shared/errors/index.js';
import { extensionForMime } from '../../shared/middleware/upload.js';
import { createNotification } from '../../shared/services/notification.service.js';
import { getCommissionConfig } from '../../shared/services/settings.service.js';
import { storageService, validateUpload } from '../../shared/services/storage.service.js';
import { buildPaginationMeta, resolvePagination, toPrismaPagination } from '../../shared/utils/pagination.js';
import { initializePayment } from '../payments/payments.service.js';
import type {
  CreateDealInput,
  DealListQuery,
  DeclineDealInput,
  DisputeDealInput,
} from './deals.validation.js';

const STATUS_LABELS: Record<DealStatus, string> = {
  SUBMITTED: 'submitted',
  BUYER_CONFIRMED: 'buyer_confirmed',
  PAID_ESCROW: 'paid_escrow',
  HANDOVER_CONFIRMED: 'handover_confirmed',
  COMMISSION_PENDING: 'commission_pending',
  COMMISSION_RELEASED: 'commission_released',
  DECLINED: 'declined',
  CANCELLED: 'cancelled',
  DISPUTED: 'disputed',
  REFUNDED: 'refunded',
};

const QUERY_STATUS_MAP: Record<DealListQuery['status'] & string, DealStatus> = {
  submitted: 'SUBMITTED',
  buyer_confirmed: 'BUYER_CONFIRMED',
  paid_escrow: 'PAID_ESCROW',
  handover_confirmed: 'HANDOVER_CONFIRMED',
  commission_pending: 'COMMISSION_PENDING',
  commission_released: 'COMMISSION_RELEASED',
  declined: 'DECLINED',
  cancelled: 'CANCELLED',
  disputed: 'DISPUTED',
  refunded: 'REFUNDED',
};

const PARTY_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  phone: true,
  avatarUrl: true,
} as const;

const DEAL_CARD_SELECT = {
  id: true,
  reference: true,
  status: true,
  agreedPriceKobo: true,
  agencyFeeKobo: true,
  commissionRateBps: true,
  notes: true,
  declineReason: true,
  confirmedAt: true,
  declinedAt: true,
  completedAt: true,
  createdAt: true,
  updatedAt: true,
  listing: {
    select: {
      id: true,
      title: true,
      slug: true,
      listingType: true,
      priceKobo: true,
      photos: { where: { isCover: true }, take: 1, select: { url: true } },
    },
  },
  agent: { select: PARTY_SELECT },
  buyer: { select: PARTY_SELECT },
} as const;

function dealReference(): string {
  return `SPX-DL-${Date.now()}-${randomBytes(4).toString('hex').toUpperCase()}`;
}

function disputeReference(): string {
  return `SPX-DSP-${Date.now()}-${randomBytes(4).toString('hex').toUpperCase()}`;
}

function asEvidenceList(value: Prisma.JsonValue | null | undefined): Record<string, unknown>[] {
  return Array.isArray(value) ? (value as Record<string, unknown>[]) : [];
}

export async function createDeal(agentId: string, input: CreateDealInput) {
  if (input.listingId) {
    const listing = await prisma.listing.findFirst({
      where: { id: input.listingId, agentId },
      select: { id: true },
    });
    if (!listing) {
      throw new NotFoundError('Listing was not found', undefined, 'LISTING_NOT_FOUND');
    }
  }

  if (input.buyerUserId === agentId) {
    throw new BadRequestError('You cannot create a deal with yourself', undefined, 'INVALID_BUYER');
  }
  const buyer = await prisma.user.findFirst({
    where: { id: input.buyerUserId, deletedAt: null },
    select: { id: true },
  });
  if (!buyer) {
    throw new NotFoundError('Buyer account was not found', undefined, 'BUYER_NOT_FOUND');
  }

  const commission = await getCommissionConfig();
  const rateBps = input.dealType === 'sale' ? commission.saleRateBps : commission.rentRateBps;
  const agencyFeeKobo = (input.finalPriceKobo * BigInt(rateBps)) / 10_000n;

  return prisma.deal.create({
    data: {
      reference: dealReference(),
      buyerId: buyer.id,
      agentId,
      listingId: input.listingId ?? null,
      status: 'SUBMITTED',
      agreedPriceKobo: input.finalPriceKobo,
      agencyFeeKobo,
      commissionRateBps: rateBps,
      notes: input.notes ?? null,
    },
    select: DEAL_CARD_SELECT,
  });
}

export async function listIncomingDeals(buyerId: string) {
  const deals = await prisma.deal.findMany({
    where: { buyerId, status: 'SUBMITTED' },
    orderBy: { createdAt: 'desc' },
    select: DEAL_CARD_SELECT,
  });
  return deals.map((deal) => ({ ...deal, statusLabel: STATUS_LABELS[deal.status] }));
}

export async function listAgentDeals(agentId: string, query: DealListQuery) {
  const { page, limit } = resolvePagination(query);
  const where = {
    agentId,
    ...(query.status ? { status: QUERY_STATUS_MAP[query.status] } : {}),
  };

  const [items, total] = await Promise.all([
    prisma.deal.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      ...toPrismaPagination({ page, limit }),
      select: DEAL_CARD_SELECT,
    }),
    prisma.deal.count({ where }),
  ]);

  return {
    items: items.map((deal) => ({ ...deal, statusLabel: STATUS_LABELS[deal.status] })),
    meta: buildPaginationMeta({ page, limit }, total),
  };
}

function buildStatusTimeline(deal: {
  status: DealStatus;
  createdAt: Date;
  confirmedAt: Date | null;
  completedAt: Date | null;
}) {
  const steps: { status: DealStatus; label: string; title: string }[] = [
    { status: 'SUBMITTED', label: 'submitted', title: 'Deal submitted' },
    { status: 'BUYER_CONFIRMED', label: 'buyer_confirmed', title: 'Buyer confirmed' },
    { status: 'PAID_ESCROW', label: 'paid_escrow', title: 'Agency fee paid' },
    { status: 'COMMISSION_PENDING', label: 'commission_pending', title: 'Handover confirmed' },
    { status: 'COMMISSION_RELEASED', label: 'commission_released', title: 'Commission released' },
  ];

  const order = steps.map((step) => step.status);
  const currentIndex = order.indexOf(deal.status);
  const completedIndex =
    deal.status === 'DECLINED' || deal.status === 'CANCELLED' || deal.status === 'DISPUTED'
      ? currentIndex === -1
        ? 0
        : 0
      : currentIndex === -1
        ? 0
        : currentIndex;

  const timeline = steps.map((step, index) => ({
    status: step.label,
    title: step.title,
    completed: index <= completedIndex,
    current: step.status === deal.status,
    at:
      index === 0
        ? deal.createdAt
        : step.status === 'BUYER_CONFIRMED'
          ? deal.confirmedAt
          : step.status === 'COMMISSION_PENDING'
            ? deal.completedAt
            : null,
  }));

  if (['DECLINED', 'CANCELLED', 'DISPUTED', 'REFUNDED'].includes(deal.status)) {
    timeline.push({
      status: STATUS_LABELS[deal.status],
      title: deal.status === 'DECLINED' ? 'Declined' : deal.status === 'CANCELLED' ? 'Cancelled' : deal.status === 'DISPUTED' ? 'Disputed' : 'Refunded',
      completed: true,
      current: true,
      at: deal.completedAt,
    });
  }
  return timeline;
}

async function findAccessibleDeal(userId: string, id: string) {
  const deal = await prisma.deal.findFirst({
    where: { id, OR: [{ buyerId: userId }, { agentId: userId }] },
    include: {
      listing: {
        select: {
          id: true,
          title: true,
          slug: true,
          listingType: true,
          priceKobo: true,
          photos: { where: { isCover: true }, take: 1, select: { url: true } },
        },
      },
      buyer: { select: PARTY_SELECT },
      agent: { select: PARTY_SELECT },
      payment: { select: { id: true, reference: true, status: true, amountKobo: true, paidAt: true } },
      escrow: true,
      commission: true,
      disputes: {
        orderBy: { createdAt: 'desc' },
        select: { id: true, reference: true, status: true, subject: true, createdAt: true, resolvedAt: true },
      },
    },
  });
  if (!deal) {
    throw new NotFoundError('Deal was not found', undefined, 'DEAL_NOT_FOUND');
  }
  return deal;
}

export async function getDeal(userId: string, id: string) {
  const deal = await findAccessibleDeal(userId, id);
  return {
    ...deal,
    statusLabel: STATUS_LABELS[deal.status],
    timeline: buildStatusTimeline(deal),
  };
}

export async function confirmDeal(buyerId: string, id: string) {
  const deal = await prisma.deal.findFirst({ where: { id, buyerId }, select: { id: true, status: true } });
  if (!deal) {
    throw new NotFoundError('Deal was not found', undefined, 'DEAL_NOT_FOUND');
  }
  if (deal.status !== 'SUBMITTED') {
    throw new ConflictError('Deal is not awaiting confirmation', undefined, 'DEAL_NOT_CONFIRMABLE');
  }
  const updated = await prisma.deal.update({
    where: { id: deal.id },
    data: { status: 'BUYER_CONFIRMED', confirmedAt: new Date() },
    select: DEAL_CARD_SELECT,
  });
  return { ...updated, statusLabel: STATUS_LABELS[updated.status] };
}

export async function declineDeal(buyerId: string, id: string, input: DeclineDealInput) {
  const deal = await prisma.deal.findFirst({ where: { id, buyerId }, select: { id: true, status: true } });
  if (!deal) {
    throw new NotFoundError('Deal was not found', undefined, 'DEAL_NOT_FOUND');
  }
  if (!['SUBMITTED', 'BUYER_CONFIRMED'].includes(deal.status)) {
    throw new ConflictError('Deal can no longer be declined', undefined, 'DEAL_NOT_DECLINABLE');
  }
  const updated = await prisma.deal.update({
    where: { id: deal.id },
    data: { status: 'DECLINED', declinedAt: new Date(), declineReason: input.reason },
    select: DEAL_CARD_SELECT,
  });
  return { ...updated, statusLabel: STATUS_LABELS[updated.status] };
}

export async function payDeal(buyerId: string, id: string) {
  const deal = await prisma.deal.findFirst({
    where: { id, buyerId },
    select: { id: true, status: true, paymentId: true },
  });
  if (!deal) {
    throw new NotFoundError('Deal was not found', undefined, 'DEAL_NOT_FOUND');
  }
  if (deal.status !== 'BUYER_CONFIRMED' || deal.paymentId) {
    throw new ConflictError('Deal is not awaiting payment', undefined, 'DEAL_NOT_PAYABLE');
  }
  return initializePayment(buyerId, { purpose: 'deal_commission', targetId: deal.id });
}

export async function confirmHandover(buyerId: string, id: string) {
  const deal = await prisma.deal.findFirst({
    where: { id, buyerId },
    include: { escrow: true, commission: true },
  });
  if (!deal) {
    throw new NotFoundError('Deal was not found', undefined, 'DEAL_NOT_FOUND');
  }
  if (deal.status !== 'PAID_ESCROW') {
    throw new ConflictError('Deal is not awaiting handover confirmation', undefined, 'DEAL_NOT_COMPLETABLE');
  }

  const commission = await getCommissionConfig();
  const agentAmountKobo = (deal.agencyFeeKobo * BigInt(10_000 - commission.platformCutBps)) / 10_000n;
  const now = new Date();
  const heldUntil = new Date(now.getTime() + commission.holdDays * 24 * 60 * 60 * 1000);

  const result = await prisma.$transaction(async (tx) => {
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
        availableAt: heldUntil,
      },
      update: { amountKobo: agentAmountKobo, status: 'HELD', heldUntil, availableAt: heldUntil },
    });
    await tx.agentWallet.upsert({
      where: { agentId: deal.agentId },
      create: { agentId: deal.agentId, pendingBalanceKobo: agentAmountKobo },
      update: { pendingBalanceKobo: { increment: agentAmountKobo } },
    });
    const updated = await tx.deal.update({
      where: { id: deal.id },
      data: { status: 'COMMISSION_PENDING', completedAt: now },
      select: DEAL_CARD_SELECT,
    });
    return updated;
  });

  await createNotification({
    userId: deal.agentId,
    type: 'DEAL',
    title: 'Handover confirmed',
    body: `The buyer confirmed handover for ${deal.reference}. Your commission is on a ${commission.holdDays}-day hold.`,
    data: { dealId: deal.id },
  });

  return { ...result, statusLabel: STATUS_LABELS[result.status], commissionHeldUntil: heldUntil };
}

export async function disputeDeal(buyerId: string, id: string, input: DisputeDealInput) {
  const deal = await prisma.deal.findFirst({
    where: { id, buyerId },
    include: { escrow: true },
  });
  if (!deal) {
    throw new NotFoundError('Deal was not found', undefined, 'DEAL_NOT_FOUND');
  }
  if (['COMMISSION_RELEASED', 'DECLINED', 'CANCELLED', 'REFUNDED', 'DISPUTED'].includes(deal.status)) {
    throw new ConflictError('Deal cannot be disputed', undefined, 'DEAL_NOT_DISPUTABLE');
  }

  const dispute = await prisma.$transaction(async (tx) => {
    await tx.deal.update({ where: { id: deal.id }, data: { status: 'DISPUTED' } });
    if (deal.escrow) {
      await tx.escrow.update({ where: { id: deal.escrow.id }, data: { status: 'DISPUTED' } });
    }
    return tx.dispute.create({
      data: {
        reference: disputeReference(),
        type: 'DEAL',
        status: 'OPEN',
        raisedByUserId: buyerId,
        againstUserId: deal.agentId,
        dealId: deal.id,
        escrowId: deal.escrow?.id ?? null,
        subject: input.reason,
        description: input.evidence ?? input.reason,
        evidence: input.evidenceUrls ? { urls: input.evidenceUrls } : undefined,
      },
      select: { id: true, reference: true, status: true, subject: true, createdAt: true },
    });
  });

  await createNotification({
    userId: deal.agentId,
    type: 'DISPUTE',
    title: 'Deal disputed',
    body: `A dispute was opened on ${deal.reference}.`,
    data: { dealId: deal.id, disputeId: dispute.id },
  });

  return dispute;
}

export async function cancelDeal(agentId: string, id: string) {
  const deal = await prisma.deal.findFirst({
    where: { id, agentId },
    select: { id: true, status: true, paymentId: true },
  });
  if (!deal) {
    throw new NotFoundError('Deal was not found', undefined, 'DEAL_NOT_FOUND');
  }
  if (deal.paymentId || !['SUBMITTED', 'BUYER_CONFIRMED'].includes(deal.status)) {
    throw new ConflictError('Deal can no longer be cancelled', undefined, 'DEAL_NOT_CANCELLABLE');
  }
  const updated = await prisma.deal.update({
    where: { id: deal.id },
    data: { status: 'CANCELLED', cancelledAt: new Date() },
    select: DEAL_CARD_SELECT,
  });
  return { ...updated, statusLabel: STATUS_LABELS[updated.status] };
}

export async function addDealEvidence(agentId: string, id: string, files: Express.Multer.File[]) {
  const deal = await prisma.deal.findFirst({
    where: { id, agentId },
    select: { id: true, evidence: true },
  });
  if (!deal) {
    throw new NotFoundError('Deal was not found', undefined, 'DEAL_NOT_FOUND');
  }
  if (files.length === 0) {
    throw new BadRequestError('At least one file is required', undefined, 'FILE_REQUIRED');
  }

  const uploaded = await Promise.all(
    files.map(async (file) => {
      validateUpload(file, {
        maxSizeBytes: 10 * 1024 * 1024,
        allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'],
      });
      const key = `deal-evidence/${deal.id}/${randomUUID()}${extensionForMime(file.mimetype)}`;
      const stored = await storageService.save({ key, buffer: file.buffer, contentType: file.mimetype });
      return {
        fileName: file.originalname,
        storageKey: stored.key,
        url: stored.url,
        mimeType: file.mimetype,
        sizeBytes: file.size,
        uploadedAt: new Date().toISOString(),
      };
    }),
  );

  const evidence = [...asEvidenceList(deal.evidence), ...uploaded];
  await prisma.deal.update({
    where: { id: deal.id },
    data: { evidence: evidence as Prisma.InputJsonValue },
  });
  return { dealId: deal.id, evidence };
}

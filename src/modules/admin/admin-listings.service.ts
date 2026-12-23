import type { ListingStatus } from '../../generated/prisma/enums.js';
import { prisma } from '../../database/prisma.js';
import { NotFoundError } from '../../shared/errors/index.js';
import { recordAuditLog } from '../../shared/services/audit.service.js';
import { createNotification } from '../../shared/services/notification.service.js';
import { buildPaginationMeta, resolvePagination, toPrismaPagination } from '../../shared/utils/pagination.js';
import type {
  AdminConversationReportResolveInput,
  AdminListingFeatureInput,
  AdminListingRejectInput,
  AdminListingReportResolveInput,
  AdminListingStatusInput,
  AdminListingVerifyInput,
  AdminListingsQuery,
  AdminPaginationQuery,
  AdminReportListQuery,
} from './admin.validation.js';
import type { AdminContext } from './admin.helpers.js';

const LISTING_STATUS_MAP: Record<string, ListingStatus> = {
  draft: 'DRAFT',
  pending_review: 'PENDING_REVIEW',
  published: 'PUBLISHED',
  rejected: 'REJECTED',
  expired: 'EXPIRED',
  archived: 'ARCHIVED',
  sold: 'SOLD',
  rented: 'RENTED',
  delisted: 'DELISTED',
};

const AGENT_SELECT = {
  id: true,
  email: true,
  phone: true,
  firstName: true,
  lastName: true,
  avatarUrl: true,
} as const;

const LISTING_CARD_SELECT = {
  id: true,
  title: true,
  slug: true,
  status: true,
  listingType: true,
  priceKobo: true,
  isFeatured: true,
  isVerified: true,
  verificationLevel: true,
  requiresManualReview: true,
  publishedAt: true,
  expiresAt: true,
  rejectionReason: true,
  createdAt: true,
  updatedAt: true,
  agent: { select: AGENT_SELECT },
  state: { select: { id: true, name: true } },
  photos: { where: { isCover: true }, take: 1, select: { url: true } },
} as const;

export async function listListings(query: AdminListingsQuery) {
  const { page, limit } = resolvePagination(query);
  const where = {
    deletedAt: null,
    ...(query.status ? { status: LISTING_STATUS_MAP[query.status] } : {}),
    ...(query.agentId ? { agentId: query.agentId } : {}),
    ...(query.state
      ? { state: { name: { contains: query.state, mode: 'insensitive' as const } } }
      : {}),
    ...(query.q
      ? {
          OR: [
            { title: { contains: query.q, mode: 'insensitive' as const } },
            { slug: { contains: query.q, mode: 'insensitive' as const } },
            { description: { contains: query.q, mode: 'insensitive' as const } },
          ],
        }
      : {}),
  };
  const [items, total] = await Promise.all([
    prisma.listing.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      ...toPrismaPagination({ page, limit }),
      select: LISTING_CARD_SELECT,
    }),
    prisma.listing.count({ where }),
  ]);
  return { items, meta: buildPaginationMeta({ page, limit }, total) };
}

export async function pendingReviewListings(query: AdminPaginationQuery) {
  const { page, limit } = resolvePagination(query);
  const where = { status: 'PENDING_REVIEW' as const, deletedAt: null };
  const [items, total] = await Promise.all([
    prisma.listing.findMany({
      where,
      orderBy: { createdAt: 'asc' },
      ...toPrismaPagination({ page, limit }),
      select: LISTING_CARD_SELECT,
    }),
    prisma.listing.count({ where }),
  ]);
  return { items, meta: buildPaginationMeta({ page, limit }, total) };
}

export async function getListingDetail(listingId: string) {
  const listing = await prisma.listing.findUnique({
    where: { id: listingId },
    include: {
      agent: { select: AGENT_SELECT },
      category: { select: { id: true, name: true, slug: true } },
      state: { select: { id: true, name: true } },
      lga: { select: { id: true, name: true } },
      reviewedBy: { select: { id: true, email: true, firstName: true, lastName: true } },
      photos: { orderBy: { sortOrder: 'asc' } },
      amenities: { include: { amenity: true } },
      reports: { orderBy: { createdAt: 'desc' }, take: 20 },
      _count: { select: { deals: true, conversations: true, savedBy: true, views: true } },
    },
  });
  if (!listing) {
    throw new NotFoundError('Listing was not found', undefined, 'LISTING_NOT_FOUND');
  }
  return listing;
}

async function notifyAgent(agentId: string, title: string, body: string, listingId: string) {
  await createNotification({
    userId: agentId,
    type: 'LISTING',
    title,
    body,
    data: { listingId },
  });
}

export async function approveListing(actor: AdminContext, listingId: string) {
  const listing = await prisma.listing.findUnique({
    where: { id: listingId },
    select: { id: true, agentId: true, expiresAt: true },
  });
  if (!listing) {
    throw new NotFoundError('Listing was not found', undefined, 'LISTING_NOT_FOUND');
  }
  const now = new Date();
  const updated = await prisma.listing.update({
    where: { id: listing.id },
    data: {
      status: 'PUBLISHED',
      publishedAt: now,
      expiresAt: listing.expiresAt ?? new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
      requiresManualReview: false,
      reviewedAt: now,
      reviewedById: actor.adminId,
      rejectionReason: null,
    },
    select: LISTING_CARD_SELECT,
  });
  await notifyAgent(listing.agentId, 'Listing approved', 'Your listing is now live on Spatryx.', listing.id);
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.listing.approve',
    entityType: 'Listing',
    entityId: listing.id,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function rejectListing(
  actor: AdminContext,
  listingId: string,
  input: AdminListingRejectInput,
) {
  const listing = await prisma.listing.findUnique({
    where: { id: listingId },
    select: { id: true, agentId: true },
  });
  if (!listing) {
    throw new NotFoundError('Listing was not found', undefined, 'LISTING_NOT_FOUND');
  }
  const updated = await prisma.listing.update({
    where: { id: listing.id },
    data: {
      status: 'REJECTED',
      rejectionReason: input.reason,
      reviewedAt: new Date(),
      reviewedById: actor.adminId,
    },
    select: LISTING_CARD_SELECT,
  });
  await notifyAgent(listing.agentId, 'Listing rejected', input.reason, listing.id);
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.listing.reject',
    entityType: 'Listing',
    entityId: listing.id,
    metadata: { reason: input.reason },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function verifyListing(
  actor: AdminContext,
  listingId: string,
  input: AdminListingVerifyInput,
) {
  const listing = await prisma.listing.findUnique({
    where: { id: listingId },
    select: { id: true, agentId: true },
  });
  if (!listing) {
    throw new NotFoundError('Listing was not found', undefined, 'LISTING_NOT_FOUND');
  }
  const updated = await prisma.listing.update({
    where: { id: listing.id },
    data: {
      isVerified: true,
      verificationLevel: input.level,
      reviewedAt: new Date(),
      reviewedById: actor.adminId,
    },
    select: LISTING_CARD_SELECT,
  });
  await notifyAgent(listing.agentId, 'Listing verified', 'Your listing now carries a verification badge.', listing.id);
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.listing.verify',
    entityType: 'Listing',
    entityId: listing.id,
    metadata: { ...input },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function revokeListingVerification(actor: AdminContext, listingId: string) {
  const listing = await prisma.listing.findUnique({ where: { id: listingId }, select: { id: true } });
  if (!listing) {
    throw new NotFoundError('Listing was not found', undefined, 'LISTING_NOT_FOUND');
  }
  const updated = await prisma.listing.update({
    where: { id: listing.id },
    data: { isVerified: false, verificationLevel: null },
    select: LISTING_CARD_SELECT,
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.listing.revoke_verification',
    entityType: 'Listing',
    entityId: listing.id,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function featureListing(
  actor: AdminContext,
  listingId: string,
  input: AdminListingFeatureInput,
) {
  const listing = await prisma.listing.findUnique({ where: { id: listingId }, select: { id: true } });
  if (!listing) {
    throw new NotFoundError('Listing was not found', undefined, 'LISTING_NOT_FOUND');
  }
  const updated = await prisma.listing.update({
    where: { id: listing.id },
    data: {
      isFeatured: input.featured,
      featuredUntil: input.featured ? (input.until ?? null) : null,
    },
    select: LISTING_CARD_SELECT,
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.listing.feature',
    entityType: 'Listing',
    entityId: listing.id,
    metadata: { ...input },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

const MODERATION_STATUS_MAP: Record<AdminListingStatusInput['status'], ListingStatus> = {
  active: 'PUBLISHED',
  inactive: 'DELISTED',
  suspended: 'ARCHIVED',
  expired: 'EXPIRED',
};

export async function setListingStatus(
  actor: AdminContext,
  listingId: string,
  input: AdminListingStatusInput,
) {
  const listing = await prisma.listing.findUnique({
    where: { id: listingId },
    select: { id: true, agentId: true },
  });
  if (!listing) {
    throw new NotFoundError('Listing was not found', undefined, 'LISTING_NOT_FOUND');
  }
  const updated = await prisma.listing.update({
    where: { id: listing.id },
    data: { status: MODERATION_STATUS_MAP[input.status], reviewedAt: new Date(), reviewedById: actor.adminId },
    select: LISTING_CARD_SELECT,
  });
  await notifyAgent(
    listing.agentId,
    'Listing status updated',
    `Your listing status was changed to ${input.status}${input.reason ? `: ${input.reason}` : ''}.`,
    listing.id,
  );
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.listing.status',
    entityType: 'Listing',
    entityId: listing.id,
    metadata: { ...input },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function removeListing(actor: AdminContext, listingId: string) {
  const listing = await prisma.listing.findUnique({ where: { id: listingId }, select: { id: true } });
  if (!listing) {
    throw new NotFoundError('Listing was not found', undefined, 'LISTING_NOT_FOUND');
  }
  await prisma.listing.update({
    where: { id: listing.id },
    data: { deletedAt: new Date(), status: 'ARCHIVED' },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.listing.remove',
    entityType: 'Listing',
    entityId: listing.id,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return { id: listing.id, deleted: true };
}

export async function listListingReports(query: AdminReportListQuery) {
  const { page, limit } = resolvePagination(query);
  const where = query.status ? { status: query.status } : {};
  const [reports, total] = await Promise.all([
    prisma.listingReport.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      ...toPrismaPagination({ page, limit }),
      include: {
        listing: { select: { id: true, title: true, slug: true, status: true } },
      },
    }),
    prisma.listingReport.count({ where }),
  ]);
  const reporterIds = [...new Set(reports.map((report) => report.reporterId))];
  const reporters = await prisma.user.findMany({
    where: { id: { in: reporterIds } },
    select: AGENT_SELECT,
  });
  const reporterMap = new Map(reporters.map((reporter) => [reporter.id, reporter]));
  return {
    items: reports.map((report) => ({ ...report, reporter: reporterMap.get(report.reporterId) ?? null })),
    meta: buildPaginationMeta({ page, limit }, total),
  };
}

export async function resolveListingReport(
  actor: AdminContext,
  reportId: string,
  input: AdminListingReportResolveInput,
) {
  const report = await prisma.listingReport.findUnique({ where: { id: reportId } });
  if (!report) {
    throw new NotFoundError('Listing report was not found', undefined, 'REPORT_NOT_FOUND');
  }
  const updated = await prisma.listingReport.update({
    where: { id: report.id },
    data: {
      status: input.action === 'resolve' ? 'RESOLVED' : 'DISMISSED',
      reviewedById: actor.adminId,
      reviewedAt: new Date(),
    },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.report.listing',
    entityType: 'ListingReport',
    entityId: report.id,
    metadata: { ...input },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function listConversationReports(query: AdminReportListQuery) {
  const { page, limit } = resolvePagination(query);
  const where = query.status ? { status: query.status } : {};
  const [items, total] = await Promise.all([
    prisma.conversationReport.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      ...toPrismaPagination({ page, limit }),
      include: {
        conversation: {
          select: { id: true, type: true, buyerId: true, agentId: true },
        },
        reporter: { select: AGENT_SELECT },
        reviewedBy: { select: { id: true, email: true } },
      },
    }),
    prisma.conversationReport.count({ where }),
  ]);
  return { items, meta: buildPaginationMeta({ page, limit }, total) };
}

const CONVERSATION_REPORT_STATUS: Record<AdminConversationReportResolveInput['action'], string> = {
  resolve: 'RESOLVED',
  dismiss: 'DISMISSED',
  warn: 'WARNED',
  ban: 'BANNED',
};

export async function resolveConversationReport(
  actor: AdminContext,
  reportId: string,
  input: AdminConversationReportResolveInput,
) {
  const report = await prisma.conversationReport.findUnique({
    where: { id: reportId },
    include: { conversation: { select: { buyerId: true, agentId: true } } },
  });
  if (!report) {
    throw new NotFoundError('Conversation report was not found', undefined, 'REPORT_NOT_FOUND');
  }
  const updated = await prisma.conversationReport.update({
    where: { id: report.id },
    data: {
      status: CONVERSATION_REPORT_STATUS[input.action],
      reviewedById: actor.adminId,
      reviewedAt: new Date(),
    },
  });
  if (input.action === 'ban') {
    const targetId =
      report.conversation.buyerId === report.reporterId
        ? report.conversation.agentId
        : report.conversation.buyerId;
    if (!targetId) {
      throw new NotFoundError('Reported user was not found', undefined, 'USER_NOT_FOUND');
    }
    await prisma.user.update({ where: { id: targetId }, data: { status: 'SUSPENDED' } });
    await prisma.refreshToken.updateMany({
      where: { userId: targetId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.report.conversation',
    entityType: 'ConversationReport',
    entityId: report.id,
    metadata: { ...input },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

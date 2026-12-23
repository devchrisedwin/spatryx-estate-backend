import { randomBytes } from 'node:crypto';
import type { ServiceRequestStatus } from '../../generated/prisma/enums.js';
import { prisma } from '../../database/prisma.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../shared/errors/index.js';
import { createNotification } from '../../shared/services/notification.service.js';
import { storageService } from '../../shared/services/storage.service.js';
import { buildPaginationMeta, resolvePagination, toPrismaPagination } from '../../shared/utils/pagination.js';
import { initializePayment } from '../payments/payments.service.js';
import type {
  CreateServiceRequestInput,
  DisputeServiceRequestInput,
  ReviewServiceRequestInput,
  ServiceRequestListQuery,
} from './services.validation.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STATUS_LABELS: Record<ServiceRequestStatus, string> = {
  AWAITING_PAYMENT: 'awaiting_payment',
  PAID: 'paid',
  CONSULTATION: 'consultation',
  FIELD_WORK: 'field_work',
  REPORT_DELIVERED: 'report_delivered',
  COMPLETED: 'completed',
  DISPUTED: 'disputed',
  CANCELLED: 'cancelled',
  REFUNDED: 'refunded',
};

const QUERY_STATUS_MAP: Record<ServiceRequestListQuery['status'] & string, ServiceRequestStatus> = {
  awaiting_payment: 'AWAITING_PAYMENT',
  paid: 'PAID',
  consultation: 'CONSULTATION',
  field_work: 'FIELD_WORK',
  report_delivered: 'REPORT_DELIVERED',
  completed: 'COMPLETED',
  disputed: 'DISPUTED',
  cancelled: 'CANCELLED',
  refunded: 'REFUNDED',
};

const TIMELINE_STEPS: { status: ServiceRequestStatus; title: string }[] = [
  { status: 'AWAITING_PAYMENT', title: 'Request created' },
  { status: 'PAID', title: 'Payment received' },
  { status: 'CONSULTATION', title: 'Consultation' },
  { status: 'FIELD_WORK', title: 'Field work' },
  { status: 'REPORT_DELIVERED', title: 'Report delivered' },
  { status: 'COMPLETED', title: 'Completed' },
];

function serviceReference(): string {
  return `SPX-SR-${Date.now()}-${randomBytes(4).toString('hex').toUpperCase()}`;
}

function disputeReference(): string {
  return `SPX-DSP-${Date.now()}-${randomBytes(4).toString('hex').toUpperCase()}`;
}

const SERVICE_SUMMARY_SELECT = {
  id: true,
  name: true,
  slug: true,
  summary: true,
  iconUrl: true,
  basePriceKobo: true,
  currency: true,
  unit: true,
} as const;

export async function listServices() {
  const services = await prisma.service.findMany({
    where: { isActive: true },
    orderBy: { name: 'asc' },
    select: {
      ...SERVICE_SUMMARY_SELECT,
      description: true,
      inclusions: true,
      processSteps: true,
      category: { select: { id: true, name: true, slug: true } },
    },
  });
  return services;
}

export async function getService(idOrSlug: string) {
  const service = await prisma.service.findFirst({
    where: UUID_PATTERN.test(idOrSlug) ? { id: idOrSlug } : { slug: idOrSlug },
    include: {
      category: { select: { id: true, name: true, slug: true } },
      providerServices: {
        select: {
          customPriceKobo: true,
          provider: {
            select: { id: true, businessName: true, ratingAvg: true, ratingCount: true, completedJobs: true },
          },
        },
      },
    },
  });
  if (!service || !service.isActive) {
    throw new NotFoundError('Service was not found', undefined, 'SERVICE_NOT_FOUND');
  }
  return service;
}

export async function createServiceRequest(userId: string, serviceIdOrSlug: string, input: CreateServiceRequestInput) {
  const service = await prisma.service.findFirst({
    where: UUID_PATTERN.test(serviceIdOrSlug) ? { id: serviceIdOrSlug } : { slug: serviceIdOrSlug },
    select: { id: true, basePriceKobo: true, isActive: true },
  });
  if (!service || !service.isActive) {
    throw new NotFoundError('Service was not found', undefined, 'SERVICE_NOT_FOUND');
  }

  if (input.listingId) {
    const listing = await prisma.listing.findUnique({
      where: { id: input.listingId },
      select: { id: true, status: true },
    });
    if (!listing) {
      throw new NotFoundError('Listing was not found', undefined, 'LISTING_NOT_FOUND');
    }
    if (listing.status !== 'PUBLISHED') {
      throw new BadRequestError('Listing is not available', undefined, 'LISTING_NOT_PUBLISHED');
    }
  }

  return prisma.serviceRequest.create({
    data: {
      reference: serviceReference(),
      serviceId: service.id,
      buyerId: userId,
      status: 'AWAITING_PAYMENT',
      description: input.notes ?? null,
      addressLine: input.propertyAddress ?? null,
      contactPhone: input.contactPhone,
      stateId: input.stateId ?? null,
      lgaId: input.lgaId ?? null,
      scheduledAt: input.preferredDate ?? null,
      agreedPriceKobo: service.basePriceKobo,
    },
    select: {
      id: true,
      reference: true,
      status: true,
      agreedPriceKobo: true,
      scheduledAt: true,
      createdAt: true,
      service: { select: SERVICE_SUMMARY_SELECT },
    },
  });
}

export async function payServiceRequest(userId: string, id: string) {
  const request = await prisma.serviceRequest.findFirst({
    where: { id, buyerId: userId },
    select: { id: true, status: true },
  });
  if (!request) {
    throw new NotFoundError('Service request was not found', undefined, 'SERVICE_REQUEST_NOT_FOUND');
  }
  if (request.status !== 'AWAITING_PAYMENT') {
    throw new ConflictError('Service request is not awaiting payment', undefined, 'SERVICE_REQUEST_NOT_PAYABLE');
  }
  return initializePayment(userId, { purpose: 'service', targetId: request.id });
}

export async function listServiceRequests(userId: string, query: ServiceRequestListQuery) {
  const { page, limit } = resolvePagination(query);
  const where = {
    buyerId: userId,
    ...(query.status ? { status: QUERY_STATUS_MAP[query.status] } : {}),
  };

  const [items, total] = await Promise.all([
    prisma.serviceRequest.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      ...toPrismaPagination({ page, limit }),
      select: {
        id: true,
        reference: true,
        status: true,
        agreedPriceKobo: true,
        scheduledAt: true,
        createdAt: true,
        updatedAt: true,
        service: { select: SERVICE_SUMMARY_SELECT },
        escrow: { select: { status: true } },
        provider: { select: { id: true, businessName: true } },
      },
    }),
    prisma.serviceRequest.count({ where }),
  ]);

  return {
    items: items.map((item) => ({ ...item, statusLabel: STATUS_LABELS[item.status] })),
    meta: buildPaginationMeta({ page, limit }, total),
  };
}

async function findOwnedRequest(userId: string, id: string) {
  const request = await prisma.serviceRequest.findFirst({
    where: { id, buyerId: userId },
    include: {
      service: { select: SERVICE_SUMMARY_SELECT },
      provider: {
        select: { id: true, userId: true, businessName: true, ratingAvg: true, ratingCount: true, completedJobs: true },
      },
      escrow: true,
      payment: { select: { id: true, reference: true, status: true, amountKobo: true, paidAt: true } },
      deliverables: {
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          fileName: true,
          mimeType: true,
          sizeBytes: true,
          note: true,
          status: true,
          url: true,
          storageKey: true,
          createdAt: true,
        },
      },
      review: true,
      disputes: {
        orderBy: { createdAt: 'desc' },
        select: { id: true, reference: true, status: true, subject: true, createdAt: true, resolvedAt: true },
      },
    },
  });
  if (!request) {
    throw new NotFoundError('Service request was not found', undefined, 'SERVICE_REQUEST_NOT_FOUND');
  }
  return request;
}

function buildTimeline(request: {
  status: ServiceRequestStatus;
  createdAt: Date;
  updatedAt: Date;
  completedAt: Date | null;
}) {
  const stepIndex = TIMELINE_STEPS.findIndex((step) => step.status === request.status);
  const completedIndex =
    request.status === 'COMPLETED' ? TIMELINE_STEPS.length - 1 : stepIndex === -1 ? 0 : stepIndex;

  const timeline = TIMELINE_STEPS.map((step, index) => ({
    status: STATUS_LABELS[step.status],
    title: step.title,
    completed: index <= completedIndex,
    current: index === completedIndex && request.status !== 'COMPLETED',
    at: index === 0 ? request.createdAt : index === completedIndex ? request.updatedAt : null,
  }));

  if (request.status === 'COMPLETED') {
    return timeline.map((step) => ({ ...step, current: false, at: step.at ?? request.completedAt }));
  }
  if (request.status === 'DISPUTED' || request.status === 'CANCELLED' || request.status === 'REFUNDED') {
    timeline.push({
      status: STATUS_LABELS[request.status],
      title: request.status === 'DISPUTED' ? 'Disputed' : request.status === 'CANCELLED' ? 'Cancelled' : 'Refunded',
      completed: true,
      current: true,
      at: request.completedAt,
    });
  }
  return timeline;
}

export async function getServiceRequest(userId: string, id: string) {
  const request = await findOwnedRequest(userId, id);
  const { deliverables, ...rest } = request;
  return {
    ...rest,
    statusLabel: STATUS_LABELS[request.status],
    timeline: buildTimeline(request),
    deliverables: await Promise.all(
      deliverables.map(async ({ storageKey, ...deliverable }) => ({
        ...deliverable,
        downloadUrl: storageKey ? await storageService.getSignedUrl(storageKey) : deliverable.url,
      })),
    ),
  };
}

export async function getServiceRequestDeliverables(userId: string, id: string) {
  const request = await prisma.serviceRequest.findFirst({
    where: { id, buyerId: userId },
    select: { id: true, status: true },
  });
  if (!request) {
    throw new NotFoundError('Service request was not found', undefined, 'SERVICE_REQUEST_NOT_FOUND');
  }

  const deliverables = await prisma.serviceDeliverable.findMany({
    where: { serviceRequestId: request.id },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      fileName: true,
      mimeType: true,
      sizeBytes: true,
      note: true,
      status: true,
      url: true,
      storageKey: true,
      createdAt: true,
    },
  });

  return {
    requestId: request.id,
    status: STATUS_LABELS[request.status],
    items: await Promise.all(
      deliverables.map(async ({ storageKey, ...deliverable }) => ({
        ...deliverable,
        downloadUrl: storageKey ? await storageService.getSignedUrl(storageKey) : deliverable.url,
      })),
    ),
  };
}

export async function approveServiceRequest(userId: string, id: string) {
  const request = await findOwnedRequest(userId, id);
  if (request.status !== 'REPORT_DELIVERED') {
    throw new ConflictError(
      'Only a delivered report can be approved',
      undefined,
      'SERVICE_REQUEST_NOT_APPROVABLE',
    );
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    await tx.serviceRequest.update({
      where: { id: request.id },
      data: { status: 'COMPLETED', completedAt: now },
    });
    if (request.escrow) {
      await tx.escrow.update({
        where: { id: request.escrow.id },
        data: { status: 'RELEASED', releasedAt: now },
      });
    }
    await tx.serviceDeliverable.updateMany({
      where: { serviceRequestId: request.id },
      data: { status: 'APPROVED' },
    });
    if (request.providerId) {
      await tx.serviceProvider.update({
        where: { id: request.providerId },
        data: { completedJobs: { increment: 1 } },
      });
    }
    return { id: request.id, status: 'COMPLETED' as const, completedAt: now };
  });

  if (request.provider?.userId) {
    await createNotification({
      userId: request.provider.userId,
      type: 'SERVICE',
      title: 'Service request approved',
      body: `Your work on ${request.reference} was approved and payment released.`,
      data: { serviceRequestId: request.id },
    });
  }

  return { ...updated, statusLabel: STATUS_LABELS.COMPLETED };
}

export async function disputeServiceRequest(userId: string, id: string, input: DisputeServiceRequestInput) {
  const request = await findOwnedRequest(userId, id);
  if (['COMPLETED', 'CANCELLED', 'REFUNDED', 'DISPUTED'].includes(request.status)) {
    throw new ConflictError(
      'This service request cannot be disputed',
      undefined,
      'SERVICE_REQUEST_NOT_DISPUTABLE',
    );
  }

  const dispute = await prisma.$transaction(async (tx) => {
    await tx.serviceRequest.update({ where: { id: request.id }, data: { status: 'DISPUTED' } });
    if (request.escrow) {
      await tx.escrow.update({ where: { id: request.escrow.id }, data: { status: 'DISPUTED' } });
    }
    return tx.dispute.create({
      data: {
        reference: disputeReference(),
        type: 'SERVICE',
        status: 'OPEN',
        raisedByUserId: userId,
        againstUserId: request.provider?.userId ?? null,
        serviceRequestId: request.id,
        escrowId: request.escrow?.id ?? null,
        subject: input.reason,
        description: input.evidence ?? input.reason,
        evidence: input.evidenceUrls ? { urls: input.evidenceUrls } : undefined,
      },
      select: {
        id: true,
        reference: true,
        status: true,
        subject: true,
        createdAt: true,
      },
    });
  });

  if (request.provider?.userId) {
    await createNotification({
      userId: request.provider.userId,
      type: 'DISPUTE',
      title: 'Service request disputed',
      body: `A dispute was opened on ${request.reference}.`,
      data: { serviceRequestId: request.id, disputeId: dispute.id },
    });
  }

  return dispute;
}

export async function cancelServiceRequest(userId: string, id: string) {
  const request = await findOwnedRequest(userId, id);
  if (!['AWAITING_PAYMENT', 'PAID', 'CONSULTATION'].includes(request.status)) {
    throw new ConflictError(
      'This service request can no longer be cancelled',
      undefined,
      'SERVICE_REQUEST_NOT_CANCELLABLE',
    );
  }

  const now = new Date();
  const wasPaid = request.status !== 'AWAITING_PAYMENT';
  return prisma.$transaction(async (tx) => {
    const updated = await tx.serviceRequest.update({
      where: { id: request.id },
      data: { status: 'CANCELLED', cancelledAt: now },
      select: { id: true, status: true, cancelledAt: true },
    });
    if (request.escrow && wasPaid) {
      await tx.escrow.update({
        where: { id: request.escrow.id },
        data: { status: 'REFUNDED', refundedAt: now },
      });
    }
    return {
      ...updated,
      statusLabel: STATUS_LABELS.CANCELLED,
      refundInitiated: Boolean(request.escrow && wasPaid),
    };
  });
}

export async function reviewServiceRequest(userId: string, id: string, input: ReviewServiceRequestInput) {
  const request = await findOwnedRequest(userId, id);
  if (request.status !== 'COMPLETED') {
    throw new ConflictError(
      'Only completed service requests can be reviewed',
      undefined,
      'SERVICE_REQUEST_NOT_REVIEWABLE',
    );
  }
  if (request.review) {
    throw new ConflictError('This service request has already been reviewed', undefined, 'SERVICE_REQUEST_ALREADY_REVIEWED');
  }

  const review = await prisma.serviceReview.create({
    data: {
      serviceRequestId: request.id,
      buyerId: userId,
      providerId: request.providerId,
      rating: input.rating,
      comment: input.comment ?? null,
    },
    select: { id: true, rating: true, comment: true, createdAt: true },
  });

  if (request.providerId) {
    const aggregate = await prisma.serviceReview.aggregate({
      where: { providerId: request.providerId },
      _avg: { rating: true },
      _count: { _all: true },
    });
    const avg = aggregate._avg.rating ?? 0;
    await prisma.serviceProvider.update({
      where: { id: request.providerId },
      data: { ratingAvg: Math.round(avg * 100) / 100, ratingCount: aggregate._count._all },
    });
  }

  return review;
}

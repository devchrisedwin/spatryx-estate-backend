import { randomBytes, randomUUID } from 'node:crypto';
import type { Prisma } from '../../generated/prisma/client.js';
import type { ServiceRequestStatus } from '../../generated/prisma/enums.js';
import { prisma } from '../../database/prisma.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../shared/errors/index.js';
import { extensionForMime } from '../../shared/middleware/upload.js';
import { recordAuditLog } from '../../shared/services/audit.service.js';
import { createNotification } from '../../shared/services/notification.service.js';
import { storageService, validateUpload } from '../../shared/services/storage.service.js';
import { buildPaginationMeta, resolvePagination, toPrismaPagination } from '../../shared/utils/pagination.js';
import type {
  AdminAssignProviderInput,
  AdminCreateProviderInput,
  AdminDeliverableInput,
  AdminDisputesQuery,
  AdminEscrowRefundInput,
  AdminResolveDisputeInput,
  AdminServicePriceInput,
  AdminServiceProvidersQuery,
  AdminServiceRequestPriceInput,
  AdminServiceRequestsQuery,
  AdminServiceRequestStatusInput,
  AdminServicesQuery,
  AdminUpdateProviderInput,
  CreateServiceInput,
  UpdateServiceInput,
} from './admin.validation.js';
import type { AdminContext } from './admin.helpers.js';

const STATUS_MAP: Record<string, ServiceRequestStatus> = {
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

const STATUS_LABELS: Record<ServiceRequestStatus, string> = {
  AWAITING_PAYMENT: 'awaiting payment',
  PAID: 'paid',
  CONSULTATION: 'consultation',
  FIELD_WORK: 'field work',
  REPORT_DELIVERED: 'report delivered',
  COMPLETED: 'completed',
  DISPUTED: 'disputed',
  CANCELLED: 'cancelled',
  REFUNDED: 'refunded',
};

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

async function notifyUser(userId: string, title: string, body: string, data: Record<string, unknown>) {
  await createNotification({ userId, type: 'SERVICE', title, body, data });
}

const SERVICE_INCLUDE = {
  category: { select: { id: true, name: true, slug: true } },
  _count: { select: { requests: true, providerServices: true } },
} as const;

export async function listServices(query: AdminServicesQuery) {
  const { page, limit } = resolvePagination(query);
  const where: Prisma.ServiceWhereInput = {
    ...(query.categoryId ? { categoryId: query.categoryId } : {}),
    ...(query.isActive ? { isActive: query.isActive === 'true' } : {}),
    ...(query.q
      ? {
          OR: [
            { name: { contains: query.q, mode: 'insensitive' as const } },
            { slug: { contains: query.q, mode: 'insensitive' as const } },
          ],
        }
      : {}),
  };
  const [items, total] = await Promise.all([
    prisma.service.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      ...toPrismaPagination({ page, limit }),
      include: SERVICE_INCLUDE,
    }),
    prisma.service.count({ where }),
  ]);
  return { items, meta: buildPaginationMeta({ page, limit }, total) };
}

export async function createService(actor: AdminContext, input: CreateServiceInput) {
  const baseSlug = input.slug ?? slugify(input.name);
  if (!baseSlug) {
    throw new BadRequestError('Unable to derive a slug from the service name', undefined, 'INVALID_SLUG');
  }
  let slug = baseSlug;
  const existing = await prisma.service.findUnique({ where: { slug }, select: { id: true } });
  if (existing) {
    if (input.slug) {
      throw new ConflictError('Service slug already exists', undefined, 'SERVICE_SLUG_TAKEN');
    }
    slug = `${baseSlug}-${randomBytes(3).toString('hex')}`;
  }
  const service = await prisma.service.create({
    data: {
      name: input.name,
      slug,
      summary: input.summary ?? null,
      description: input.description ?? null,
      iconUrl: input.iconUrl ?? null,
      inclusions: (input.inclusions ?? undefined) as Prisma.InputJsonValue | undefined,
      processSteps: (input.processSteps ?? undefined) as Prisma.InputJsonValue | undefined,
      basePriceKobo: input.basePriceKobo,
      currency: input.currency ?? 'NGN',
      unit: input.unit ?? null,
      categoryId: input.categoryId ?? null,
      isActive: input.isActive ?? true,
    },
    include: SERVICE_INCLUDE,
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.service.create',
    entityType: 'Service',
    entityId: service.id,
    metadata: { name: service.name, slug: service.slug },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return service;
}

export async function updateService(actor: AdminContext, serviceId: string, input: UpdateServiceInput) {
  const service = await prisma.service.findUnique({ where: { id: serviceId }, select: { id: true } });
  if (!service) {
    throw new NotFoundError('Service was not found', undefined, 'SERVICE_NOT_FOUND');
  }
  const updated = await prisma.service.update({
    where: { id: service.id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.summary !== undefined ? { summary: input.summary } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.iconUrl !== undefined ? { iconUrl: input.iconUrl } : {}),
      ...(input.inclusions !== undefined
        ? { inclusions: input.inclusions as Prisma.InputJsonValue | null }
        : {}),
      ...(input.processSteps !== undefined
        ? { processSteps: input.processSteps as Prisma.InputJsonValue | null }
        : {}),
      ...(input.basePriceKobo !== undefined ? { basePriceKobo: input.basePriceKobo } : {}),
      ...(input.currency !== undefined ? { currency: input.currency } : {}),
      ...(input.unit !== undefined ? { unit: input.unit } : {}),
      ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    } as Prisma.ServiceUncheckedUpdateInput,
    include: SERVICE_INCLUDE,
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.service.update',
    entityType: 'Service',
    entityId: service.id,
    metadata: { ...input, basePriceKobo: input.basePriceKobo?.toString() ?? null } as Record<string, unknown>,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function updateServicePrice(
  actor: AdminContext,
  serviceId: string,
  input: AdminServicePriceInput,
) {
  const service = await prisma.service.findUnique({
    where: { id: serviceId },
    select: { id: true, basePriceKobo: true },
  });
  if (!service) {
    throw new NotFoundError('Service was not found', undefined, 'SERVICE_NOT_FOUND');
  }
  const updated = await prisma.service.update({
    where: { id: service.id },
    data: { basePriceKobo: input.priceKobo },
    include: SERVICE_INCLUDE,
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.service.price',
    entityType: 'Service',
    entityId: service.id,
    metadata: {
      previousPriceKobo: service.basePriceKobo.toString(),
      priceKobo: input.priceKobo.toString(),
      reason: input.reason,
      effectiveFrom: input.effectiveFrom?.toISOString(),
    } as Record<string, unknown>,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function deactivateService(actor: AdminContext, serviceId: string) {
  const service = await prisma.service.findUnique({ where: { id: serviceId }, select: { id: true } });
  if (!service) {
    throw new NotFoundError('Service was not found', undefined, 'SERVICE_NOT_FOUND');
  }
  const updated = await prisma.service.update({
    where: { id: service.id },
    data: { isActive: false },
    include: SERVICE_INCLUDE,
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.service.deactivate',
    entityType: 'Service',
    entityId: service.id,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

const REQUEST_INCLUDE = {
  service: { select: { id: true, name: true, slug: true } },
  buyer: {
    select: { id: true, email: true, phone: true, firstName: true, lastName: true, avatarUrl: true },
  },
  provider: { select: { id: true, businessName: true, verificationStatus: true } },
  state: { select: { id: true, name: true } },
  lga: { select: { id: true, name: true } },
  escrow: true,
} as const;

export async function listServiceRequests(query: AdminServiceRequestsQuery) {
  const { page, limit } = resolvePagination(query);
  const where: Prisma.ServiceRequestWhereInput = {
    ...(query.status ? { status: STATUS_MAP[query.status] } : {}),
    ...(query.serviceId ? { serviceId: query.serviceId } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.serviceRequest.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      ...toPrismaPagination({ page, limit }),
      include: REQUEST_INCLUDE,
    }),
    prisma.serviceRequest.count({ where }),
  ]);
  return { items, meta: buildPaginationMeta({ page, limit }, total) };
}

export async function getServiceRequest(requestId: string) {
  const request = await prisma.serviceRequest.findUnique({
    where: { id: requestId },
    include: {
      ...REQUEST_INCLUDE,
      deliverables: { orderBy: { createdAt: 'desc' }, include: { uploadedByAdmin: { select: { id: true, email: true } } } },
      review: true,
      payment: true,
      disputes: { orderBy: { createdAt: 'desc' } },
    },
  });
  if (!request) {
    throw new NotFoundError('Service request was not found', undefined, 'SERVICE_REQUEST_NOT_FOUND');
  }
  return request;
}

export async function overrideRequestPrice(
  actor: AdminContext,
  requestId: string,
  input: AdminServiceRequestPriceInput,
) {
  const request = await prisma.serviceRequest.findUnique({
    where: { id: requestId },
    select: { id: true, buyerId: true, status: true, agreedPriceKobo: true },
  });
  if (!request) {
    throw new NotFoundError('Service request was not found', undefined, 'SERVICE_REQUEST_NOT_FOUND');
  }
  if (request.status !== 'AWAITING_PAYMENT') {
    throw new BadRequestError(
      'Price can only be adjusted before payment',
      undefined,
      'INVALID_REQUEST_STATUS',
    );
  }
  const updated = await prisma.serviceRequest.update({
    where: { id: request.id },
    data: { agreedPriceKobo: input.agreedPriceKobo },
    include: REQUEST_INCLUDE,
  });
  await notifyUser(
    request.buyerId,
    'Service request price updated',
    `The agreed price for your service request was updated to ${input.agreedPriceKobo.toString()} kobo.`,
    { serviceRequestId: request.id },
  );
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.service_request.price',
    entityType: 'ServiceRequest',
    entityId: request.id,
    metadata: {
      previousPriceKobo: request.agreedPriceKobo?.toString() ?? null,
      agreedPriceKobo: input.agreedPriceKobo.toString(),
      reason: input.reason,
    } as Record<string, unknown>,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function assignProvider(
  actor: AdminContext,
  requestId: string,
  input: AdminAssignProviderInput,
) {
  const [request, provider] = await Promise.all([
    prisma.serviceRequest.findUnique({
      where: { id: requestId },
      select: { id: true, buyerId: true, status: true },
    }),
    prisma.serviceProvider.findUnique({
      where: { id: input.providerId },
      select: { id: true, userId: true, businessName: true, isActive: true },
    }),
  ]);
  if (!request) {
    throw new NotFoundError('Service request was not found', undefined, 'SERVICE_REQUEST_NOT_FOUND');
  }
  if (!provider || !provider.isActive) {
    throw new NotFoundError('Service provider was not found', undefined, 'PROVIDER_NOT_FOUND');
  }
  const updated = await prisma.serviceRequest.update({
    where: { id: request.id },
    data: {
      providerId: provider.id,
      ...(request.status === 'PAID' ? { status: 'CONSULTATION' } : {}),
    },
    include: REQUEST_INCLUDE,
  });
  await notifyUser(
    request.buyerId,
    'Service provider assigned',
    `${provider.businessName} has been assigned to your service request.`,
    { serviceRequestId: request.id, providerId: provider.id },
  );
  if (provider.userId) {
    await notifyUser(
      provider.userId,
      'New service request assigned',
      'A service request has been assigned to you.',
      { serviceRequestId: request.id },
    );
  }
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.service_request.assign',
    entityType: 'ServiceRequest',
    entityId: request.id,
    metadata: { providerId: provider.id },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function updateRequestStatus(
  actor: AdminContext,
  requestId: string,
  input: AdminServiceRequestStatusInput,
) {
  const request = await prisma.serviceRequest.findUnique({
    where: { id: requestId },
    select: { id: true, buyerId: true, providerId: true, status: true },
  });
  if (!request) {
    throw new NotFoundError('Service request was not found', undefined, 'SERVICE_REQUEST_NOT_FOUND');
  }
  const nextStatus = STATUS_MAP[input.status]!;
  const updated = await prisma.serviceRequest.update({
    where: { id: request.id },
    data: {
      status: nextStatus,
      ...(nextStatus === 'COMPLETED' ? { completedAt: new Date() } : {}),
      ...(nextStatus === 'CANCELLED' ? { cancelledAt: new Date() } : {}),
    },
    include: REQUEST_INCLUDE,
  });
  if (nextStatus === 'COMPLETED' && request.providerId) {
    await prisma.serviceProvider.update({
      where: { id: request.providerId },
      data: { completedJobs: { increment: 1 } },
    });
  }
  await notifyUser(
    request.buyerId,
    'Service request updated',
    `Your service request is now ${STATUS_LABELS[nextStatus]}${input.note ? `: ${input.note}` : ''}.`,
    { serviceRequestId: request.id, status: nextStatus },
  );
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.service_request.status',
    entityType: 'ServiceRequest',
    entityId: request.id,
    metadata: { ...input, from: request.status, to: nextStatus } as Record<string, unknown>,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function uploadDeliverable(
  actor: AdminContext,
  requestId: string,
  files: Express.Multer.File[],
  input: AdminDeliverableInput,
) {
  const request = await prisma.serviceRequest.findUnique({
    where: { id: requestId },
    select: { id: true, buyerId: true, status: true },
  });
  if (!request) {
    throw new NotFoundError('Service request was not found', undefined, 'SERVICE_REQUEST_NOT_FOUND');
  }
  if (files.length === 0) {
    throw new BadRequestError('At least one file is required', undefined, 'FILE_REQUIRED');
  }
  const created = await Promise.all(
    files.map(async (file) => {
      validateUpload(file, {
        maxSizeBytes: 15 * 1024 * 1024,
        allowedMimeTypes: [
          'image/jpeg',
          'image/png',
          'image/webp',
          'application/pdf',
          'application/msword',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        ],
      });
      const key = `service-deliverables/${request.id}/${randomUUID()}${extensionForMime(file.mimetype)}`;
      const stored = await storageService.save({ key, buffer: file.buffer, contentType: file.mimetype });
      return prisma.serviceDeliverable.create({
        data: {
          serviceRequestId: request.id,
          uploadedByAdminId: actor.adminId,
          url: stored.url,
          storageKey: stored.key,
          fileName: file.originalname,
          mimeType: file.mimetype,
          sizeBytes: file.size,
          note: input.note ?? null,
        },
      });
    }),
  );
  if (['PAID', 'CONSULTATION', 'FIELD_WORK'].includes(request.status)) {
    await prisma.serviceRequest.update({ where: { id: request.id }, data: { status: 'REPORT_DELIVERED' } });
  }
  await notifyUser(
    request.buyerId,
    'Report delivered',
    'A new deliverable has been uploaded to your service request.',
    { serviceRequestId: request.id },
  );
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.service_request.deliverable',
    entityType: 'ServiceRequest',
    entityId: request.id,
    metadata: { count: created.length, note: input.note ?? null },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return created;
}

export async function releaseEscrow(actor: AdminContext, requestId: string, notes?: string) {
  const request = await prisma.serviceRequest.findUnique({
    where: { id: requestId },
    select: { id: true, buyerId: true, providerId: true, escrow: { select: { id: true, status: true } } },
  });
  if (!request) {
    throw new NotFoundError('Service request was not found', undefined, 'SERVICE_REQUEST_NOT_FOUND');
  }
  if (!request.escrow) {
    throw new BadRequestError('Service request has no escrow to release', undefined, 'ESCROW_NOT_FOUND');
  }
  const now = new Date();
  await prisma.$transaction([
    prisma.escrow.update({
      where: { id: request.escrow.id },
      data: { status: 'RELEASED', releasedAt: now },
    }),
    prisma.serviceRequest.update({
      where: { id: request.id },
      data: { status: 'COMPLETED', completedAt: now },
    }),
    ...(request.providerId
      ? [
          prisma.serviceProvider.update({
            where: { id: request.providerId },
            data: { completedJobs: { increment: 1 } },
          }),
        ]
      : []),
  ]);
  await notifyUser(
    request.buyerId,
    'Service completed',
    'The escrow funds for your service request have been released.',
    { serviceRequestId: request.id },
  );
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.service_request.release_escrow',
    entityType: 'ServiceRequest',
    entityId: request.id,
    metadata: { escrowId: request.escrow.id, notes: notes ?? null },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return { serviceRequestId: request.id, escrowId: request.escrow.id, status: 'RELEASED' };
}

export async function refundEscrow(
  actor: AdminContext,
  requestId: string,
  input: AdminEscrowRefundInput,
) {
  const request = await prisma.serviceRequest.findUnique({
    where: { id: requestId },
    select: { id: true, buyerId: true, status: true, escrow: true },
  });
  if (!request) {
    throw new NotFoundError('Service request was not found', undefined, 'SERVICE_REQUEST_NOT_FOUND');
  }
  if (!request.escrow) {
    throw new BadRequestError('Service request has no escrow to refund', undefined, 'ESCROW_NOT_FOUND');
  }
  const refundAmount = input.amountKobo ?? request.escrow.amountKobo;
  if (refundAmount > request.escrow.amountKobo) {
    throw new BadRequestError('Refund amount exceeds escrow balance', undefined, 'INVALID_REFUND_AMOUNT');
  }
  const fullRefund = refundAmount === request.escrow.amountKobo;
  const now = new Date();
  const metadata = {
    ...(typeof request.escrow.metadata === 'object' && request.escrow.metadata !== null
      ? (request.escrow.metadata as Record<string, unknown>)
      : {}),
    refundRequestedAt: now.toISOString(),
    refundAmountKobo: refundAmount.toString(),
    refundReason: input.reason,
    refundedByAdminId: actor.adminId,
  };
  await prisma.$transaction([
    prisma.escrow.update({
      where: { id: request.escrow.id },
      data: {
        status: fullRefund ? 'REFUNDED' : request.escrow.status,
        refundedAt: now,
        metadata: metadata as Prisma.InputJsonValue,
      },
    }),
    prisma.serviceRequest.update({
      where: { id: request.id },
      data: { status: fullRefund ? 'REFUNDED' : request.status },
    }),
  ]);
  await notifyUser(
    request.buyerId,
    'Service refund processed',
    `A refund of ${refundAmount.toString()} kobo has been recorded for your service request.`,
    { serviceRequestId: request.id },
  );
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.service_request.refund',
    entityType: 'ServiceRequest',
    entityId: request.id,
    metadata: { ...input, amountKobo: refundAmount.toString(), fullRefund },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return { serviceRequestId: request.id, escrowId: request.escrow.id, refundedKobo: refundAmount, fullRefund };
}

export async function listDisputes(query: AdminDisputesQuery) {
  const { page, limit } = resolvePagination(query);
  const where: Prisma.DisputeWhereInput = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.type === 'service' ? { type: 'SERVICE' } : {}),
    ...(query.type === 'deal' ? { type: 'DEAL' } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.dispute.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      ...toPrismaPagination({ page, limit }),
      include: {
        raisedBy: { select: { id: true, email: true, phone: true, firstName: true, lastName: true } },
        against: { select: { id: true, email: true, phone: true, firstName: true, lastName: true } },
        serviceRequest: {
          select: { id: true, reference: true, status: true, service: { select: { id: true, name: true } } },
        },
        deal: { select: { id: true, reference: true, status: true } },
        escrow: { select: { id: true, reference: true, amountKobo: true, status: true } },
        resolvedByAdmin: { select: { id: true, email: true } },
      },
    }),
    prisma.dispute.count({ where }),
  ]);
  return { items, meta: buildPaginationMeta({ page, limit }, total) };
}

export async function resolveDispute(
  actor: AdminContext,
  disputeId: string,
  input: AdminResolveDisputeInput,
) {
  const dispute = await prisma.dispute.findUnique({
    where: { id: disputeId },
    include: {
      escrow: true,
      serviceRequest: { select: { id: true, buyerId: true } },
      deal: { select: { id: true, buyerId: true, agentId: true } },
    },
  });
  if (!dispute) {
    throw new NotFoundError('Dispute was not found', undefined, 'DISPUTE_NOT_FOUND');
  }
  const now = new Date();
  const resolution = `${input.action}: ${input.notes}`;
  await prisma.dispute.update({
    where: { id: dispute.id },
    data: {
      status: 'RESOLVED',
      resolution,
      resolvedByAdminId: actor.adminId,
      resolvedAt: now,
    },
  });

  if (dispute.escrow) {
    if (input.action === 'release') {
      await prisma.escrow.update({
        where: { id: dispute.escrow.id },
        data: { status: 'RELEASED', releasedAt: now },
      });
      if (dispute.serviceRequest) {
        await prisma.serviceRequest.update({
          where: { id: dispute.serviceRequest.id },
          data: { status: 'COMPLETED', completedAt: now },
        });
      }
      if (dispute.deal) {
        await prisma.deal.update({ where: { id: dispute.deal.id }, data: { status: 'COMMISSION_PENDING' } });
      }
    } else if (input.action === 'refund') {
      const refundAmount = input.amountKobo ?? dispute.escrow.amountKobo;
      const metadata = {
        ...(typeof dispute.escrow.metadata === 'object' && dispute.escrow.metadata !== null
          ? (dispute.escrow.metadata as Record<string, unknown>)
          : {}),
        disputeRefundAt: now.toISOString(),
        refundAmountKobo: refundAmount.toString(),
        resolvedByAdminId: actor.adminId,
      };
      await prisma.escrow.update({
        where: { id: dispute.escrow.id },
        data: { status: 'REFUNDED', refundedAt: now, metadata: metadata as Prisma.InputJsonValue },
      });
      if (dispute.serviceRequest) {
        await prisma.serviceRequest.update({ where: { id: dispute.serviceRequest.id }, data: { status: 'REFUNDED' } });
      }
      if (dispute.deal) {
        await prisma.deal.update({ where: { id: dispute.deal.id }, data: { status: 'REFUNDED' } });
      }
    } else {
      if (input.amountKobo === undefined) {
        throw new BadRequestError('amountKobo is required for a partial resolution', undefined, 'AMOUNT_REQUIRED');
      }
      const metadata = {
        ...(typeof dispute.escrow.metadata === 'object' && dispute.escrow.metadata !== null
          ? (dispute.escrow.metadata as Record<string, unknown>)
          : {}),
        partialReleaseKobo: input.amountKobo.toString(),
        partialResolutionAt: now.toISOString(),
        resolvedByAdminId: actor.adminId,
      };
      await prisma.escrow.update({
        where: { id: dispute.escrow.id },
        data: { metadata: metadata as Prisma.InputJsonValue },
      });
    }
  }

  const notifyIds = new Set<string>();
  if (dispute.serviceRequest) notifyIds.add(dispute.serviceRequest.buyerId);
  if (dispute.deal) {
    notifyIds.add(dispute.deal.buyerId);
    notifyIds.add(dispute.deal.agentId);
  }
  notifyIds.add(dispute.raisedByUserId);
  await Promise.all(
    [...notifyIds].map((userId) =>
      createNotification({
        userId,
        type: 'DISPUTE',
        title: 'Dispute resolved',
        body: `Dispute ${dispute.reference} has been resolved.`,
        data: { disputeId: dispute.id, action: input.action },
      }),
    ),
  );
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.dispute.resolve',
    entityType: 'Dispute',
    entityId: dispute.id,
    metadata: { ...input, amountKobo: input.amountKobo?.toString() ?? null } as Record<string, unknown>,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return { id: dispute.id, status: 'RESOLVED', action: input.action };
}

const PROVIDER_INCLUDE = {
  user: {
    select: { id: true, email: true, phone: true, firstName: true, lastName: true, avatarUrl: true },
  },
  _count: { select: { services: true, requests: true, reviews: true } },
} as const;

export async function listProviders(query: AdminServiceProvidersQuery) {
  const { page, limit } = resolvePagination(query);
  const where: Prisma.ServiceProviderWhereInput = {
    ...(query.isActive ? { isActive: query.isActive === 'true' } : {}),
    ...(query.q
      ? {
          OR: [
            { businessName: { contains: query.q, mode: 'insensitive' as const } },
            { user: { email: { contains: query.q, mode: 'insensitive' as const } } },
          ],
        }
      : {}),
  };
  const [items, total] = await Promise.all([
    prisma.serviceProvider.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      ...toPrismaPagination({ page, limit }),
      include: PROVIDER_INCLUDE,
    }),
    prisma.serviceProvider.count({ where }),
  ]);
  return { items, meta: buildPaginationMeta({ page, limit }, total) };
}

export async function createProvider(actor: AdminContext, input: AdminCreateProviderInput) {
  if (input.userId) {
    const user = await prisma.user.findUnique({ where: { id: input.userId }, select: { id: true } });
    if (!user) {
      throw new NotFoundError('User was not found', undefined, 'USER_NOT_FOUND');
    }
    const existing = await prisma.serviceProvider.findUnique({ where: { userId: input.userId } });
    if (existing) {
      throw new ConflictError('User is already a service provider', undefined, 'PROVIDER_EXISTS');
    }
  }
  const provider = await prisma.serviceProvider.create({
    data: {
      userId: input.userId ?? null,
      businessName: input.businessName,
      description: input.description ?? null,
      verificationStatus: input.verificationStatus ?? 'PENDING',
    },
    include: PROVIDER_INCLUDE,
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.provider.create',
    entityType: 'ServiceProvider',
    entityId: provider.id,
    metadata: { ...input },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return provider;
}

export async function updateProvider(
  actor: AdminContext,
  providerId: string,
  input: AdminUpdateProviderInput,
) {
  const provider = await prisma.serviceProvider.findUnique({ where: { id: providerId }, select: { id: true } });
  if (!provider) {
    throw new NotFoundError('Service provider was not found', undefined, 'PROVIDER_NOT_FOUND');
  }
  const updated = await prisma.serviceProvider.update({
    where: { id: provider.id },
    data: {
      ...(input.businessName !== undefined ? { businessName: input.businessName } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      ...(input.verificationStatus !== undefined ? { verificationStatus: input.verificationStatus } : {}),
    },
    include: PROVIDER_INCLUDE,
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.provider.update',
    entityType: 'ServiceProvider',
    entityId: provider.id,
    metadata: { ...input },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}


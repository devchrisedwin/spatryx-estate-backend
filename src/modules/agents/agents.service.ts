import { randomUUID } from 'node:crypto';
import type { Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../database/prisma.js';
import { BadRequestError, NotFoundError } from '../../shared/errors/index.js';
import { storageService } from '../../shared/services/storage.service.js';
import { extensionForMime } from '../../shared/middleware/upload.js';
import { buildPaginationMeta, resolvePagination, toPrismaPagination } from '../../shared/utils/pagination.js';
import type {
  AgentListingsQuery,
  AgentsQuery,
  PersonalDetailsInput,
  UpdateAgentProfileInput,
} from './agents.validation.js';

const AGENT_CARD_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  displayName: true,
  avatarUrl: true,
  bio: true,
  createdAt: true,
  agentVerification: {
    select: { status: true, agencyName: true, licenseNumber: true, yearsOfExperience: true },
  },
  _count: { select: { listings: { where: { status: 'PUBLISHED', deletedAt: null } } } },
} satisfies Prisma.UserSelect;

const AGENT_LISTING_SELECT = {
  id: true,
  title: true,
  slug: true,
  listingType: true,
  priceKobo: true,
  bedrooms: true,
  bathrooms: true,
  isFeatured: true,
  publishedAt: true,
  photos: { orderBy: { sortOrder: 'asc' }, take: 1, select: { id: true, url: true, isCover: true } },
  state: { select: { id: true, name: true, code: true } },
  lga: { select: { id: true, name: true } },
} satisfies Prisma.ListingSelect;

export async function listAgents(query: AgentsQuery) {
  const pagination = resolvePagination(query);
  const { skip, take } = toPrismaPagination(pagination);

  const where: Prisma.UserWhereInput = {
    role: 'AGENT',
    status: 'ACTIVE',
    deletedAt: null,
    ...(query.q
      ? {
          OR: [
            { firstName: { contains: query.q, mode: 'insensitive' } },
            { lastName: { contains: query.q, mode: 'insensitive' } },
            { displayName: { contains: query.q, mode: 'insensitive' } },
            { agentVerification: { agencyName: { contains: query.q, mode: 'insensitive' } } },
          ],
        }
      : {}),
  };

  const [total, items] = await prisma.$transaction([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      orderBy: [{ agentVerification: { status: 'asc' } }, { createdAt: 'desc' }],
      skip,
      take,
      select: AGENT_CARD_SELECT,
    }),
  ]);

  return {
    items: items.map((agent) => {
      const { _count, ...rest } = agent;
      return { ...rest, publishedListings: _count.listings };
    }),
    meta: buildPaginationMeta(pagination, total),
  };
}

export async function getAgentProfile(id: string) {
  const agent = await prisma.user.findFirst({
    where: { id, role: 'AGENT', status: 'ACTIVE', deletedAt: null },
    select: AGENT_CARD_SELECT,
  });
  if (!agent) {
    throw new NotFoundError('Agent was not found', undefined, 'AGENT_NOT_FOUND');
  }

  const listings = await prisma.listing.findMany({
    where: { agentId: id, status: 'PUBLISHED', deletedAt: null },
    orderBy: { publishedAt: 'desc' },
    take: 12,
    select: AGENT_LISTING_SELECT,
  });

  const { _count, ...rest } = agent;
  return { ...rest, publishedListings: _count.listings, listings };
}

export async function getMyAgentProfile(userId: string) {
  const agent = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      ...AGENT_CARD_SELECT,
      email: true,
      phone: true,
      status: true,
      emailVerified: true,
      phoneVerified: true,
      agentVerification: {
        select: {
          id: true,
          status: true,
          agencyName: true,
          licenseNumber: true,
          yearsOfExperience: true,
          bio: true,
          submittedAt: true,
          reviewedAt: true,
          rejectionReason: true,
        },
      },
      _count: { select: { listings: true } },
    },
  });
  if (!agent) {
    throw new NotFoundError('Profile was not found', undefined, 'AGENT_NOT_FOUND');
  }
  return agent;
}

export async function updateMyAgentProfile(userId: string, input: UpdateAgentProfileInput) {
  const userData: Prisma.UserUpdateInput = {};
  if (input.firstName !== undefined) userData.firstName = input.firstName;
  if (input.lastName !== undefined) userData.lastName = input.lastName;
  if (input.displayName !== undefined) userData.displayName = input.displayName;
  if (input.bio !== undefined) userData.bio = input.bio;

  const verificationData = {
    ...(input.agencyName !== undefined ? { agencyName: input.agencyName } : {}),
    ...(input.licenseNumber !== undefined ? { licenseNumber: input.licenseNumber } : {}),
    ...(input.yearsOfExperience !== undefined ? { yearsOfExperience: input.yearsOfExperience } : {}),
  };
  const hasVerificationFields = Object.keys(verificationData).length > 0;

  await prisma.$transaction(async (tx) => {
    if (Object.keys(userData).length > 0) {
      await tx.user.update({ where: { id: userId }, data: userData });
    }
    if (hasVerificationFields) {
      await tx.agentVerification.upsert({
        where: { userId },
        create: { userId, ...verificationData },
        update: verificationData,
      });
    }
  });

  return getMyAgentProfile(userId);
}

const REQUIRED_DOCUMENT_TYPES = ['government_id', 'proof_of_address', 'selfie'] as const;

function isUnderReview(status: string, submittedAt: Date | null): boolean {
  return status === 'PENDING' && submittedAt !== null;
}

function mapVerificationStatus(status: string, submittedAt: Date | null): string {
  if (status === 'APPROVED') return 'approved';
  if (status === 'REJECTED') return 'rejected';
  if (status === 'NEEDS_MORE_INFO') return 'info_requested';
  if (isUnderReview(status, submittedAt)) return 'pending';
  return 'in_progress';
}

async function loadVerification(userId: string) {
  return prisma.agentVerification.findUnique({
    where: { userId },
    include: { documents: { orderBy: { createdAt: 'desc' } } },
  });
}

async function serializeVerification(userId: string) {
  const verification = await loadVerification(userId);
  if (!verification) {
    return {
      status: 'not_started',
      legalName: null,
      phone: null,
      residentialAddress: null,
      officeAddress: null,
      idType: null,
      idNumber: null,
      agencyName: null,
      licenseNumber: null,
      yearsOfExperience: null,
      infoRequested: null,
      rejectionReason: null,
      submittedAt: null,
      reviewedAt: null,
      documents: [] as Array<Record<string, unknown>>,
    };
  }

  const documents = await Promise.all(
    verification.documents.map(async (doc) => ({
      id: doc.id,
      type: doc.documentType,
      fileName: doc.fileName,
      mimeType: doc.mimeType,
      sizeBytes: doc.sizeBytes,
      status: doc.status,
      uploadedAt: doc.createdAt,
      previewUrl: await storageService.getSignedUrl(doc.storageKey, 900),
    })),
  );

  return {
    status: mapVerificationStatus(verification.status, verification.submittedAt),
    legalName: verification.legalName,
    phone: verification.phone,
    residentialAddress: verification.residentialAddress,
    officeAddress: verification.officeAddress,
    idType: verification.idType,
    idNumber: verification.idNumber,
    agencyName: verification.agencyName,
    licenseNumber: verification.licenseNumber,
    yearsOfExperience: verification.yearsOfExperience,
    infoRequested: verification.infoRequested,
    rejectionReason: verification.rejectionReason,
    submittedAt: verification.submittedAt,
    reviewedAt: verification.reviewedAt,
    documents,
  };
}

export async function getMyVerification(userId: string) {
  return serializeVerification(userId);
}

export async function savePersonalDetails(userId: string, input: PersonalDetailsInput) {
  const existing = await prisma.agentVerification.findUnique({
    where: { userId },
    select: { status: true, submittedAt: true },
  });

  if (existing) {
    if (existing.status === 'APPROVED') {
      throw new BadRequestError('Your verification is already approved', undefined, 'ALREADY_VERIFIED');
    }
    if (isUnderReview(existing.status, existing.submittedAt)) {
      throw new BadRequestError(
        'Your verification is under review and cannot be edited',
        undefined,
        'VERIFICATION_UNDER_REVIEW',
      );
    }
  }

  const data = {
    legalName: input.legalName,
    phone: input.phone,
    residentialAddress: input.residentialAddress,
    officeAddress: input.officeAddress ?? null,
    idType: input.idType ?? null,
    idNumber: input.idNumber ?? null,
    agencyName: input.agencyName ?? null,
    licenseNumber: input.licenseNumber ?? null,
    yearsOfExperience: input.yearsOfExperience ?? null,
  };

  await prisma.agentVerification.upsert({
    where: { userId },
    create: { userId, ...data },
    update: data,
  });

  return serializeVerification(userId);
}

export async function addVerificationDocument(
  userId: string,
  documentType: string,
  file: Express.Multer.File,
) {
  let verification = await prisma.agentVerification.findUnique({
    where: { userId },
    select: { id: true, status: true, submittedAt: true },
  });

  if (verification) {
    if (verification.status === 'APPROVED') {
      throw new BadRequestError('Your verification is already approved', undefined, 'ALREADY_VERIFIED');
    }
    if (isUnderReview(verification.status, verification.submittedAt)) {
      throw new BadRequestError(
        'Your verification is under review and cannot be edited',
        undefined,
        'VERIFICATION_UNDER_REVIEW',
      );
    }
  } else {
    verification = await prisma.agentVerification.create({
      data: { userId },
      select: { id: true, status: true, submittedAt: true },
    });
  }

  const existing = await prisma.agentVerificationDocument.findFirst({
    where: { verificationId: verification.id, documentType },
    select: { id: true, storageKey: true },
  });
  if (existing) {
    await storageService.delete(existing.storageKey);
    await prisma.agentVerificationDocument.delete({ where: { id: existing.id } });
  }

  const key = `agent-documents/${userId}/${randomUUID()}${extensionForMime(file.mimetype)}`;
  const stored = await storageService.save({ key, buffer: file.buffer, contentType: file.mimetype });

  const document = await prisma.agentVerificationDocument.create({
    data: {
      verificationId: verification.id,
      documentType,
      fileName: file.originalname,
      storageKey: stored.key,
      mimeType: file.mimetype,
      sizeBytes: stored.size,
    },
  });

  return {
    id: document.id,
    type: document.documentType,
    fileName: document.fileName,
    status: document.status,
    previewUrl: await storageService.getSignedUrl(document.storageKey, 900),
  };
}

export async function deleteVerificationDocument(userId: string, documentId: string) {
  const document = await prisma.agentVerificationDocument.findFirst({
    where: { id: documentId, verification: { userId } },
    select: { id: true, storageKey: true, verification: { select: { status: true, submittedAt: true } } },
  });
  if (!document) {
    throw new NotFoundError('Document was not found', undefined, 'DOCUMENT_NOT_FOUND');
  }
  if (
    document.verification.status === 'APPROVED' ||
    isUnderReview(document.verification.status, document.verification.submittedAt)
  ) {
    throw new BadRequestError(
      'Documents cannot be removed while verification is under review or approved',
      undefined,
      'VERIFICATION_LOCKED',
    );
  }

  await storageService.delete(document.storageKey);
  await prisma.agentVerificationDocument.delete({ where: { id: document.id } });
  return { id: document.id };
}

async function performSubmission(userId: string) {
  const verification = await loadVerification(userId);
  if (!verification) {
    throw new BadRequestError('Verification has not been started', undefined, 'VERIFICATION_NOT_STARTED');
  }
  if (verification.status === 'APPROVED') {
    throw new BadRequestError('Your verification is already approved', undefined, 'ALREADY_VERIFIED');
  }
  if (isUnderReview(verification.status, verification.submittedAt)) {
    throw new BadRequestError('Verification already submitted', undefined, 'ALREADY_SUBMITTED');
  }

  const missingFields: string[] = [];
  if (!verification.legalName) missingFields.push('legalName');
  if (!verification.phone) missingFields.push('phone');
  if (!verification.residentialAddress) missingFields.push('residentialAddress');
  if (!verification.idType) missingFields.push('idType');
  if (!verification.idNumber) missingFields.push('idNumber');
  if (missingFields.length > 0) {
    throw new BadRequestError('Complete your personal details before submitting', { missing: missingFields }, 'INCOMPLETE_DETAILS');
  }

  const presentTypes = new Set(verification.documents.map((doc) => doc.documentType));
  const missingDocuments = REQUIRED_DOCUMENT_TYPES.filter((type) => !presentTypes.has(type));
  if (missingDocuments.length > 0) {
    throw new BadRequestError('Upload all required documents before submitting', { missing: missingDocuments }, 'MISSING_DOCUMENTS');
  }

  await prisma.agentVerification.update({
    where: { userId },
    data: {
      status: 'PENDING',
      submittedAt: new Date(),
      infoRequested: null,
      rejectionReason: null,
      reviewedAt: null,
      reviewedById: null,
    },
  });

  return serializeVerification(userId);
}

export async function submitVerification(userId: string) {
  return performSubmission(userId);
}

export async function resubmitVerification(userId: string) {
  const verification = await prisma.agentVerification.findUnique({
    where: { userId },
    select: { status: true },
  });
  if (!verification) {
    throw new BadRequestError('Verification has not been started', undefined, 'VERIFICATION_NOT_STARTED');
  }
  if (!['REJECTED', 'NEEDS_MORE_INFO'].includes(verification.status)) {
    throw new BadRequestError('Verification is not eligible for resubmission', { status: verification.status }, 'NOT_ELIGIBLE_FOR_RESUBMIT');
  }
  return performSubmission(userId);
}

export async function getAgentListings(agentId: string, query: AgentListingsQuery) {
  const agent = await prisma.user.findFirst({
    where: { id: agentId, role: 'AGENT', status: 'ACTIVE', deletedAt: null },
    select: { id: true },
  });
  if (!agent) {
    throw new NotFoundError('Agent was not found', undefined, 'AGENT_NOT_FOUND');
  }

  const pagination = resolvePagination(query);
  const { skip, take } = toPrismaPagination(pagination);
  const where: Prisma.ListingWhereInput = { agentId, status: 'PUBLISHED', deletedAt: null };

  const [total, items] = await prisma.$transaction([
    prisma.listing.count({ where }),
    prisma.listing.findMany({
      where,
      orderBy: { publishedAt: 'desc' },
      skip,
      take,
      select: AGENT_LISTING_SELECT,
    }),
  ]);

  return { items, meta: buildPaginationMeta(pagination, total) };
}

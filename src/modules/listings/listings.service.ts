import { randomBytes, randomUUID } from 'node:crypto';
import type { Prisma } from '../../generated/prisma/client.js';
import type { ListingStatus, ListingType } from '../../generated/prisma/enums.js';
import { env } from '../../config/env.js';
import { prisma } from '../../database/prisma.js';
import { AppError, BadRequestError, ForbiddenError, NotFoundError } from '../../shared/errors/index.js';
import { buildPaginationMeta, resolvePagination, toPrismaPagination } from '../../shared/utils/pagination.js';
import { storageService, validateUpload } from '../../shared/services/storage.service.js';
import { getPricingConfig } from '../../shared/services/settings.service.js';
import { extensionForMime } from '../../shared/middleware/upload.js';
import type {
  CreateListingInput,
  ListingStatusInput,
  ListingsQuery,
  MapQuery,
  MyListingsQuery,
  ReportListingInput,
  UpdateListingInput,
  UpdateLocationInput,
  UserListingsQuery,
} from './listings.validation.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
const MAX_PHOTOS = 20;
const PUBLISHABLE_STATUSES: ListingStatus[] = ['DRAFT', 'REJECTED', 'EXPIRED', 'ARCHIVED', 'DELISTED'];

const LISTING_CARD_SELECT = {
  id: true,
  title: true,
  slug: true,
  listingType: true,
  priceKobo: true,
  priceNegotiable: true,
  bedrooms: true,
  bathrooms: true,
  toilets: true,
  sizeSqm: true,
  isFeatured: true,
  viewCount: true,
  stateId: true,
  lgaId: true,
  publishedAt: true,
  createdAt: true,
  photos: { orderBy: { sortOrder: 'asc' }, take: 1, select: { id: true, url: true, isCover: true } },
  category: { select: { id: true, name: true, slug: true } },
  state: { select: { id: true, name: true, code: true } },
  lga: { select: { id: true, name: true } },
  agent: { select: { id: true, firstName: true, lastName: true, displayName: true, avatarUrl: true } },
} satisfies Prisma.ListingSelect;

const LISTING_DETAIL_INCLUDE = {
  photos: { orderBy: { sortOrder: 'asc' } },
  amenities: { include: { amenity: { select: { id: true, name: true, slug: true, iconUrl: true } } } },
  category: { select: { id: true, name: true, slug: true } },
  state: { select: { id: true, name: true, code: true } },
  lga: { select: { id: true, name: true } },
  agent: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      displayName: true,
      avatarUrl: true,
      bio: true,
      createdAt: true,
      agentVerification: {
        select: { status: true, agencyName: true, licenseNumber: true, yearsOfExperience: true, bio: true },
      },
    },
  },
} satisfies Prisma.ListingInclude;

function slugify(title: string): string {
  const base = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
  return base || 'listing';
}

async function uniqueSlug(title: string): Promise<string> {
  const base = slugify(title);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = `${base}-${randomBytes(3).toString('hex')}`;
    const existing = await prisma.listing.findUnique({ where: { slug: candidate }, select: { id: true } });
    if (!existing) {
      return candidate;
    }
  }
  return `${base}-${Date.now().toString(36)}`;
}

function orderFor(sort: ListingsQuery['sort']): Prisma.ListingOrderByWithRelationInput[] {
  switch (sort) {
    case 'price_asc':
      return [{ priceKobo: 'asc' }, { publishedAt: 'desc' }];
    case 'price_desc':
      return [{ priceKobo: 'desc' }, { publishedAt: 'desc' }];
    case 'popular':
      return [{ viewCount: 'desc' }, { publishedAt: 'desc' }];
    case 'newest':
    case 'relevance':
    default:
      return [{ publishedAt: 'desc' }, { createdAt: 'desc' }];
  }
}

function buildPublicWhere(query: ListingsQuery): Prisma.ListingWhereInput {
  const where: Prisma.ListingWhereInput = { status: 'PUBLISHED', deletedAt: null };

  if (query.q) {
    where.OR = [
      { title: { contains: query.q, mode: 'insensitive' } },
      { description: { contains: query.q, mode: 'insensitive' } },
      { landmark: { contains: query.q, mode: 'insensitive' } },
    ];
  }
  if (query.listingType) {
    where.listingType = query.listingType.toUpperCase() as ListingType;
  }
  if (query.category) {
    where.category = UUID_PATTERN.test(query.category) ? { id: query.category } : { slug: query.category };
  }
  if (query.categoryId) {
    where.categoryId = query.categoryId;
  }
  if (query.stateId) {
    where.stateId = query.stateId;
  }
  if (query.lgaId) {
    where.lgaId = query.lgaId;
  }
  const minPrice = query.minPrice ?? query.minPriceKobo;
  const maxPrice = query.maxPrice ?? query.maxPriceKobo;
  if (minPrice !== undefined || maxPrice !== undefined) {
    where.priceKobo = {
      ...(minPrice !== undefined ? { gte: BigInt(minPrice) } : {}),
      ...(maxPrice !== undefined ? { lte: BigInt(maxPrice) } : {}),
    };
  }
  const beds = query.beds ?? query.bedrooms;
  const baths = query.baths ?? query.bathrooms;
  if (beds !== undefined) {
    where.bedrooms = { gte: beds };
  }
  if (baths !== undefined) {
    where.bathrooms = { gte: baths };
  }
  if (query.furnishing) {
    where.furnishing = query.furnishing;
  }
  if (query.titleDocument) {
    where.titleDocument = query.titleDocument;
  }
  if (query.amenityIds && query.amenityIds.length > 0) {
    where.AND = query.amenityIds.map((amenityId) => ({ amenities: { some: { amenityId } } }));
  }
  if (query.verifiedOnly) {
    where.isVerified = true;
  }
  if (query.isFeatured !== undefined) {
    where.isFeatured = query.isFeatured;
  }

  return where;
}

export async function listListings(query: ListingsQuery) {
  const pagination = resolvePagination(query);
  const { skip, take } = toPrismaPagination(pagination);
  const where = buildPublicWhere(query);

  const [total, items] = await prisma.$transaction([
    prisma.listing.count({ where }),
    prisma.listing.findMany({ where, orderBy: orderFor(query.sort), skip, take, select: LISTING_CARD_SELECT }),
  ]);

  return { items, meta: buildPaginationMeta(pagination, total) };
}

export async function listFeaturedListings(limit = 10) {
  return prisma.listing.findMany({
    where: { status: 'PUBLISHED', deletedAt: null, isFeatured: true },
    orderBy: [{ publishedAt: 'desc' }],
    take: Math.min(50, Math.max(1, limit)),
    select: LISTING_CARD_SELECT,
  });
}

interface ViewContext {
  userId?: string;
  ipAddress?: string;
  userAgent?: string;
}

export async function getListingDetail(ref: string, viewer?: ViewContext) {
  const where: Prisma.ListingWhereInput = {
    status: 'PUBLISHED',
    deletedAt: null,
    ...(UUID_PATTERN.test(ref) ? { id: ref } : { slug: ref }),
  };

  const listing = await prisma.listing.findFirst({ where, include: LISTING_DETAIL_INCLUDE });
  if (!listing) {
    throw new NotFoundError('Listing was not found', undefined, 'LISTING_NOT_FOUND');
  }

  await prisma.listing.update({ where: { id: listing.id }, data: { viewCount: { increment: 1 } } });
  await prisma.listingView.create({
    data: {
      listingId: listing.id,
      userId: viewer?.userId ?? null,
      ipAddress: viewer?.ipAddress ?? null,
      userAgent: viewer?.userAgent ?? null,
    },
  });

  const isSaved = viewer?.userId
    ? Boolean(
        await prisma.savedListing.findUnique({
          where: { userId_listingId: { userId: viewer.userId, listingId: listing.id } },
          select: { id: true },
        }),
      )
    : false;

  return {
    ...listing,
    viewCount: listing.viewCount + 1,
    isSaved,
    amenities: listing.amenities.map((entry) => entry.amenity),
  };
}

async function getOwnedListing(userId: string, id: string) {
  const listing = await prisma.listing.findFirst({
    where: { id, deletedAt: null },
    select: { id: true, agentId: true, status: true, publishedAt: true },
  });
  if (!listing) {
    throw new NotFoundError('Listing was not found', undefined, 'LISTING_NOT_FOUND');
  }
  if (listing.agentId !== userId) {
    throw new ForbiddenError('You do not have permission to manage this listing', undefined, 'LISTING_FORBIDDEN');
  }
  return listing;
}

function nullableBigInt(value: number | undefined): bigint | null {
  return value === undefined ? null : BigInt(value);
}

export async function createListing(userId: string, input: CreateListingInput) {
  const slug = await uniqueSlug(input.title);
  const data: Prisma.ListingUncheckedCreateInput = {
    agentId: userId,
    slug,
    title: input.title,
    description: input.description,
    listingType: input.listingType.toUpperCase() as ListingType,
    priceKobo: BigInt(input.priceKobo),
    priceNegotiable: input.priceNegotiable ?? false,
    categoryId: input.categoryId ?? null,
    stateId: input.stateId ?? null,
    lgaId: input.lgaId ?? null,
    addressLine: input.addressLine ?? null,
    landmark: input.landmark ?? null,
    latitude: input.latitude ?? null,
    longitude: input.longitude ?? null,
    bedrooms: input.bedrooms ?? null,
    bathrooms: input.bathrooms ?? null,
    toilets: input.toilets ?? null,
    sizeSqm: input.sizeSqm ?? null,
    furnishing: input.furnishing ?? null,
    titleDocument: input.titleDocument ?? null,
    neighborhood: input.neighborhood ?? null,
    serviceChargeKobo: nullableBigInt(input.serviceChargeKobo),
    agencyFeeKobo: nullableBigInt(input.agencyFeeKobo),
    cautionFeeKobo: nullableBigInt(input.cautionFeeKobo),
    availableFrom: input.availableFrom ?? null,
  };

  const listing = await prisma.listing.create({
    data,
    select: { id: true, slug: true, status: true, listingType: true, title: true },
  });

  if (input.amenityIds && input.amenityIds.length > 0) {
    await prisma.listingAmenity.createMany({
      data: input.amenityIds.map((amenityId) => ({ listingId: listing.id, amenityId })),
      skipDuplicates: true,
    });
  }

  return listing;
}

export async function listMyListings(userId: string, query: MyListingsQuery) {
  const pagination = resolvePagination(query);
  const { skip, take } = toPrismaPagination(pagination);
  const where: Prisma.ListingWhereInput = {
    agentId: userId,
    deletedAt: null,
    ...(query.status ? { status: query.status } : {}),
  };

  const [total, items] = await prisma.$transaction([
    prisma.listing.count({ where }),
    prisma.listing.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      skip,
      take,
      select: {
        ...LISTING_CARD_SELECT,
        status: true,
        expiresAt: true,
        rejectionReason: true,
        updatedAt: true,
      },
    }),
  ]);

  return { items, meta: buildPaginationMeta(pagination, total) };
}

export async function getMyListing(userId: string, id: string) {
  await getOwnedListing(userId, id);
  const listing = await prisma.listing.findUnique({
    where: { id },
    include: {
      ...LISTING_DETAIL_INCLUDE,
      reviewedBy: { select: { id: true, firstName: true, lastName: true } },
    },
  });
  if (!listing) {
    throw new NotFoundError('Listing was not found', undefined, 'LISTING_NOT_FOUND');
  }
  return {
    ...listing,
    amenities: listing.amenities.map((entry) => entry.amenity),
  };
}

export async function updateListing(userId: string, id: string, input: UpdateListingInput) {
  await getOwnedListing(userId, id);

  const data: Prisma.ListingUncheckedUpdateInput = {};
  if (input.title !== undefined) data.title = input.title;
  if (input.description !== undefined) data.description = input.description;
  if (input.listingType !== undefined) data.listingType = input.listingType.toUpperCase() as ListingType;
  if (input.priceKobo !== undefined) data.priceKobo = BigInt(input.priceKobo);
  if (input.priceNegotiable !== undefined) data.priceNegotiable = input.priceNegotiable;
  if (input.categoryId !== undefined) data.categoryId = input.categoryId;
  if (input.stateId !== undefined) data.stateId = input.stateId;
  if (input.lgaId !== undefined) data.lgaId = input.lgaId;
  if (input.addressLine !== undefined) data.addressLine = input.addressLine;
  if (input.landmark !== undefined) data.landmark = input.landmark;
  if (input.latitude !== undefined) data.latitude = input.latitude;
  if (input.longitude !== undefined) data.longitude = input.longitude;
  if (input.bedrooms !== undefined) data.bedrooms = input.bedrooms;
  if (input.bathrooms !== undefined) data.bathrooms = input.bathrooms;
  if (input.toilets !== undefined) data.toilets = input.toilets;
  if (input.sizeSqm !== undefined) data.sizeSqm = input.sizeSqm;
  if (input.furnishing !== undefined) data.furnishing = input.furnishing;
  if (input.titleDocument !== undefined) data.titleDocument = input.titleDocument;
  if (input.neighborhood !== undefined) data.neighborhood = input.neighborhood;
  if (input.serviceChargeKobo !== undefined) data.serviceChargeKobo = BigInt(input.serviceChargeKobo);
  if (input.agencyFeeKobo !== undefined) data.agencyFeeKobo = BigInt(input.agencyFeeKobo);
  if (input.cautionFeeKobo !== undefined) data.cautionFeeKobo = BigInt(input.cautionFeeKobo);
  if (input.availableFrom !== undefined) data.availableFrom = input.availableFrom;

  await prisma.$transaction(async (tx) => {
    await tx.listing.update({ where: { id }, data });
    if (input.amenityIds !== undefined) {
      await tx.listingAmenity.deleteMany({ where: { listingId: id } });
      if (input.amenityIds.length > 0) {
        await tx.listingAmenity.createMany({
          data: input.amenityIds.map((amenityId) => ({ listingId: id, amenityId })),
          skipDuplicates: true,
        });
      }
    }
  });

  return getMyListing(userId, id);
}

export async function deleteListing(userId: string, id: string) {
  await getOwnedListing(userId, id);
  await prisma.listing.update({
    where: { id },
    data: { status: 'ARCHIVED', deletedAt: new Date() },
  });
  return { id, deleted: true };
}

async function creditsBalance(userId: string): Promise<number> {
  const aggregate = await prisma.listingCreditTransaction.aggregate({
    where: { userId },
    _sum: { delta: true },
  });
  return aggregate._sum.delta ?? 0;
}

export async function publishListing(userId: string, id: string) {
  const listing = await getOwnedListing(userId, id);
  if (!PUBLISHABLE_STATUSES.includes(listing.status)) {
    throw new BadRequestError(
      'This listing cannot be published in its current state',
      { status: listing.status },
      'LISTING_NOT_PUBLISHABLE',
    );
  }

  const photoCount = await prisma.listingPhoto.count({ where: { listingId: id } });
  if (photoCount < 5) {
    throw new BadRequestError(
      'At least 5 photos are required to publish a listing',
      { photoCount },
      'LISTING_PHOTOS_REQUIRED',
    );
  }

  const subscription = await prisma.subscription.findFirst({
    where: { userId, status: 'ACTIVE', currentPeriodEnd: { gt: new Date() } },
    select: { id: true },
  });

  let consumeCredit = false;
  let creditsAvailable = 0;
  if (!subscription) {
    creditsAvailable = await creditsBalance(userId);
    if (creditsAvailable <= 0) {
      const pricing = await getPricingConfig();
      throw new AppError('Payment is required to publish this listing', 402, 'PAYMENT_REQUIRED', {
        purpose: 'listing_fee',
        listingId: id,
        amountKobo: pricing.perListingFeeKobo,
        currency: pricing.currency,
      });
    }
    consumeCredit = true;
  }

  const priorPublished = await prisma.listing.count({
    where: { agentId: userId, publishedAt: { not: null } },
  });
  const requiresManualReview = priorPublished < 3;
  const now = new Date();
  const status: ListingStatus = requiresManualReview ? 'PENDING_REVIEW' : 'PUBLISHED';

  await prisma.$transaction(async (tx) => {
    if (consumeCredit) {
      await tx.listingCreditTransaction.create({
        data: {
          userId,
          listingId: id,
          delta: -1,
          reason: 'LISTING_PUBLISH',
          balanceAfter: creditsAvailable - 1,
        },
      });
    }
    await tx.listing.update({
      where: { id },
      data: {
        status,
        requiresManualReview,
        expiresAt: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
        ...(status === 'PUBLISHED' ? { publishedAt: now, reviewedAt: now } : {}),
      },
    });
  });

  return {
    id,
    status,
    requiresManualReview,
    creditsRemaining: consumeCredit ? creditsAvailable - 1 : creditsAvailable,
    usesSubscription: Boolean(subscription),
  };
}

const STATUS_ACTIONS = ['archive', 'delist', 'sold', 'rented'] as const;
export type ListingStatusAction = (typeof STATUS_ACTIONS)[number];

const ACTION_TARGET: Record<ListingStatusAction, ListingStatus> = {
  archive: 'ARCHIVED',
  delist: 'DELISTED',
  sold: 'SOLD',
  rented: 'RENTED',
};

export async function applyListingStatusAction(userId: string, id: string, action: ListingStatusAction) {
  const listing = await getOwnedListing(userId, id);
  if ((action === 'sold' || action === 'rented') && listing.status !== 'PUBLISHED') {
    throw new BadRequestError(
      'Only published listings can be marked sold or rented',
      { status: listing.status },
      'LISTING_NOT_PUBLISHED',
    );
  }
  const status = ACTION_TARGET[action];
  await prisma.listing.update({ where: { id }, data: { status } });
  return { id, status };
}

export async function addListingPhotos(userId: string, id: string, files: Express.Multer.File[]) {
  await getOwnedListing(userId, id);
  if (files.length === 0) {
    throw new BadRequestError('At least one photo is required', undefined, 'FILE_REQUIRED');
  }

  const existingCount = await prisma.listingPhoto.count({ where: { listingId: id } });
  if (existingCount + files.length > MAX_PHOTOS) {
    throw new BadRequestError(
      `A listing can have at most ${MAX_PHOTOS} photos`,
      { existingCount, attempted: files.length },
      'LISTING_PHOTO_LIMIT',
    );
  }

  let order = existingCount;
  for (const file of files) {
    validateUpload(file, { maxSizeBytes: 10 * 1024 * 1024, allowedMimeTypes: IMAGE_MIME_TYPES });
    const key = `listings/${id}/${randomUUID()}.${extensionForMime(file.mimetype)}`;
    const stored = await storageService.save({ key, buffer: file.buffer, contentType: file.mimetype });
    await prisma.listingPhoto.create({
      data: {
        listingId: id,
        url: stored.url,
        storageKey: stored.key,
        isCover: existingCount === 0 && order === 0,
        sortOrder: order,
      },
    });
    order += 1;
  }

  return prisma.listingPhoto.findMany({ where: { listingId: id }, orderBy: { sortOrder: 'asc' } });
}

export async function deleteListingPhoto(userId: string, id: string, photoId: string) {
  await getOwnedListing(userId, id);
  const photo = await prisma.listingPhoto.findFirst({
    where: { id: photoId, listingId: id },
    select: { id: true, storageKey: true, isCover: true },
  });
  if (!photo) {
    throw new NotFoundError('Photo was not found', undefined, 'PHOTO_NOT_FOUND');
  }

  await storageService.delete(photo.storageKey);
  await prisma.listingPhoto.delete({ where: { id: photo.id } });

  if (photo.isCover) {
    const next = await prisma.listingPhoto.findFirst({
      where: { listingId: id },
      orderBy: { sortOrder: 'asc' },
      select: { id: true },
    });
    if (next) {
      await prisma.listingPhoto.update({ where: { id: next.id }, data: { isCover: true } });
    }
  }

  return { id: photo.id, deleted: true };
}

export async function reorderListingPhotos(userId: string, id: string, photoIds: string[]) {
  await getOwnedListing(userId, id);
  const owned = await prisma.listingPhoto.findMany({
    where: { listingId: id, id: { in: photoIds } },
    select: { id: true },
  });
  if (owned.length !== photoIds.length) {
    throw new BadRequestError('One or more photos do not belong to this listing', undefined, 'INVALID_PHOTOS');
  }

  await prisma.$transaction(
    photoIds.map((photoId, index) =>
      prisma.listingPhoto.update({
        where: { id: photoId },
        data: { sortOrder: index, isCover: index === 0 },
      }),
    ),
  );

  return prisma.listingPhoto.findMany({ where: { listingId: id }, orderBy: { sortOrder: 'asc' } });
}

export async function setListingCoverPhoto(userId: string, id: string, photoId: string) {
  await getOwnedListing(userId, id);
  const photo = await prisma.listingPhoto.findFirst({
    where: { id: photoId, listingId: id },
    select: { id: true },
  });
  if (!photo) {
    throw new NotFoundError('Photo was not found', undefined, 'PHOTO_NOT_FOUND');
  }

  await prisma.$transaction([
    prisma.listingPhoto.updateMany({ where: { listingId: id }, data: { isCover: false } }),
    prisma.listingPhoto.update({ where: { id: photoId }, data: { isCover: true } }),
  ]);

  return prisma.listingPhoto.findMany({ where: { listingId: id }, orderBy: { sortOrder: 'asc' } });
}

export async function setListingSaved(userId: string, id: string, saved: boolean) {
  const listing = await prisma.listing.findFirst({
    where: { id, status: 'PUBLISHED', deletedAt: null },
    select: { id: true },
  });
  if (!listing) {
    throw new NotFoundError('Listing was not found', undefined, 'LISTING_NOT_FOUND');
  }

  if (saved) {
    await prisma.savedListing.upsert({
      where: { userId_listingId: { userId, listingId: id } },
      create: { userId, listingId: id },
      update: {},
    });
  } else {
    await prisma.savedListing.deleteMany({ where: { userId, listingId: id } });
  }

  return { listingId: id, saved };
}

export async function getListingStats(userId: string, id: string) {
  await getOwnedListing(userId, id);
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [views, viewsLast30Days, saves] = await prisma.$transaction([
    prisma.listingView.count({ where: { listingId: id } }),
    prisma.listingView.count({ where: { listingId: id, createdAt: { gte: since } } }),
    prisma.savedListing.count({ where: { listingId: id } }),
  ]);
  return { listingId: id, views, viewsLast30Days, saves };
}

function formatPriceLabel(priceKobo: bigint): string {
  const naira = Number(priceKobo) / 100;
  const trim = (value: number): string => Number(value.toFixed(1)).toString();
  if (naira >= 1_000_000_000) return `₦${trim(naira / 1_000_000_000)}B`;
  if (naira >= 1_000_000) return `₦${trim(naira / 1_000_000)}M`;
  if (naira >= 1_000) return `₦${trim(naira / 1_000)}K`;
  return `₦${Math.round(naira)}`;
}

export async function getHomeFeed(listingType?: string) {
  const typeFilter: Prisma.ListingWhereInput = listingType
    ? { listingType: listingType.toUpperCase() as ListingType }
    : {};
  const base: Prisma.ListingWhereInput = { status: 'PUBLISHED', deletedAt: null, ...typeFilter };

  const [featured, newListings] = await prisma.$transaction([
    prisma.listing.findMany({
      where: { ...base, isFeatured: true },
      orderBy: { publishedAt: 'desc' },
      take: 10,
      select: LISTING_CARD_SELECT,
    }),
    prisma.listing.findMany({
      where: base,
      orderBy: { publishedAt: 'desc' },
      take: 10,
      select: LISTING_CARD_SELECT,
    }),
  ]);

  return { featured, newListings };
}

export async function listNewListings(query: ListingsQuery) {
  return listListings({ ...query, sort: 'newest' });
}

export async function getMapPins(query: MapQuery) {
  const where = buildPublicWhere(query);
  where.latitude = { gte: query.south, lte: query.north };
  where.longitude = { gte: query.west, lte: query.east };

  const rows = await prisma.listing.findMany({
    where,
    take: 500,
    select: {
      id: true,
      slug: true,
      title: true,
      listingType: true,
      priceKobo: true,
      latitude: true,
      longitude: true,
    },
  });

  const pins = rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    title: row.title,
    listingType: row.listingType,
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    priceLabel: formatPriceLabel(row.priceKobo),
  }));

  let clusters: Array<{ latitude: number; longitude: number; count: number; priceLabel: string }> = [];
  if (query.zoom !== undefined && query.zoom < 12) {
    const buckets = new Map<string, { latSum: number; lngSum: number; count: number; minKobo: bigint }>();
    for (const row of rows) {
      const lat = Number(row.latitude);
      const lng = Number(row.longitude);
      const key = `${lat.toFixed(1)},${lng.toFixed(1)}`;
      const current = buckets.get(key);
      if (current) {
        current.latSum += lat;
        current.lngSum += lng;
        current.count += 1;
        if (row.priceKobo < current.minKobo) current.minKobo = row.priceKobo;
      } else {
        buckets.set(key, { latSum: lat, lngSum: lng, count: 1, minKobo: row.priceKobo });
      }
    }
    clusters = [...buckets.values()].map((bucket) => ({
      latitude: Number((bucket.latSum / bucket.count).toFixed(5)),
      longitude: Number((bucket.lngSum / bucket.count).toFixed(5)),
      count: bucket.count,
      priceLabel: formatPriceLabel(bucket.minKobo),
    }));
  }

  return { pins, clusters };
}

export async function getMapPreview(id: string) {
  const listing = await prisma.listing.findFirst({
    where: { id, status: 'PUBLISHED', deletedAt: null },
    select: {
      id: true,
      slug: true,
      title: true,
      priceKobo: true,
      priceNegotiable: true,
      listingType: true,
      bedrooms: true,
      bathrooms: true,
      sizeSqm: true,
      neighborhood: true,
      photos: { orderBy: { sortOrder: 'asc' }, take: 1, select: { url: true, isCover: true } },
      state: { select: { name: true } },
      lga: { select: { name: true } },
    },
  });
  if (!listing) {
    throw new NotFoundError('Listing was not found', undefined, 'LISTING_NOT_FOUND');
  }
  return { ...listing, priceLabel: formatPriceLabel(listing.priceKobo) };
}

export async function getSimilarListings(id: string, limit = 8) {
  const listing = await prisma.listing.findFirst({
    where: { id, status: 'PUBLISHED', deletedAt: null },
    select: { id: true, listingType: true, categoryId: true, stateId: true },
  });
  if (!listing) {
    throw new NotFoundError('Listing was not found', undefined, 'LISTING_NOT_FOUND');
  }

  const or: Prisma.ListingWhereInput[] = [{ listingType: listing.listingType }];
  if (listing.categoryId) or.push({ categoryId: listing.categoryId });

  return prisma.listing.findMany({
    where: {
      status: 'PUBLISHED',
      deletedAt: null,
      id: { not: id },
      OR: or,
      ...(listing.stateId ? { stateId: listing.stateId } : {}),
    },
    orderBy: { publishedAt: 'desc' },
    take: Math.min(20, Math.max(1, limit)),
    select: LISTING_CARD_SELECT,
  });
}

export async function getShareLink(id: string) {
  const listing = await prisma.listing.findFirst({
    where: { id, status: 'PUBLISHED', deletedAt: null },
    select: { id: true, slug: true },
  });
  if (!listing) {
    throw new NotFoundError('Listing was not found', undefined, 'LISTING_NOT_FOUND');
  }

  await prisma.listing.update({ where: { id }, data: { shareCount: { increment: 1 } } });

  const base = env.APP_DEEP_LINK_BASE.replace(/\/$/, '');
  return {
    url: `${base}/listings/${listing.slug}`,
    deepLink: `spatryx://listings/${listing.id}`,
  };
}

export async function reportListing(userId: string, id: string, input: ReportListingInput) {
  const listing = await prisma.listing.findFirst({
    where: { id, status: 'PUBLISHED', deletedAt: null },
    select: { id: true },
  });
  if (!listing) {
    throw new NotFoundError('Listing was not found', undefined, 'LISTING_NOT_FOUND');
  }
  const report = await prisma.listingReport.create({
    data: { listingId: id, reporterId: userId, reason: input.reason, note: input.note ?? null },
  });
  return { id: report.id };
}

export async function updateListingLocation(userId: string, id: string, input: UpdateLocationInput) {
  await getOwnedListing(userId, id);

  const data: Prisma.ListingUncheckedUpdateInput = {};
  if (input.stateId !== undefined) data.stateId = input.stateId;
  if (input.lgaId !== undefined) data.lgaId = input.lgaId;
  if (input.neighborhood !== undefined) data.neighborhood = input.neighborhood;
  if (input.addressLine !== undefined) data.addressLine = input.addressLine;
  if (input.landmark !== undefined) data.landmark = input.landmark;
  if (input.latitude !== undefined) data.latitude = input.latitude;
  if (input.longitude !== undefined) data.longitude = input.longitude;

  await prisma.listing.update({ where: { id }, data });
  return getMyListing(userId, id);
}

const SPEC_STATUS_MAP: Record<ListingStatusInput['status'], ListingStatus> = {
  active: 'PUBLISHED',
  inactive: 'DELISTED',
  sold: 'SOLD',
  let: 'RENTED',
};

export async function setSpecListingStatus(userId: string, id: string, input: ListingStatusInput) {
  const listing = await getOwnedListing(userId, id);
  const status = SPEC_STATUS_MAP[input.status];
  const now = new Date();
  const shouldStampPublished = status === 'PUBLISHED' && !listing.publishedAt;

  await prisma.listing.update({
    where: { id },
    data: {
      status,
      ...(shouldStampPublished
        ? { publishedAt: now, expiresAt: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000) }
        : {}),
    },
  });

  return { id, status };
}

export async function renewListing(userId: string, id: string) {
  const listing = await getOwnedListing(userId, id);
  if (!['EXPIRED', 'DELISTED', 'ARCHIVED'].includes(listing.status)) {
    throw new BadRequestError(
      'Only expired or inactive listings can be renewed',
      { status: listing.status },
      'LISTING_NOT_RENEWABLE',
    );
  }
  return publishListing(userId, id);
}

export async function getListingPreview(userId: string, id: string) {
  await getOwnedListing(userId, id);
  const listing = await prisma.listing.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      slug: true,
      status: true,
      description: true,
      listingType: true,
      priceKobo: true,
      categoryId: true,
      stateId: true,
      lgaId: true,
      photos: { orderBy: { sortOrder: 'asc' }, select: { id: true, url: true, isCover: true } },
    },
  });
  if (!listing) {
    throw new NotFoundError('Listing was not found', undefined, 'LISTING_NOT_FOUND');
  }

  const checks = [
    { field: 'title', ok: listing.title.trim().length >= 3, message: 'Title is required' },
    {
      field: 'description',
      ok: listing.description.trim().length >= 20,
      message: 'Description must be at least 20 characters',
    },
    { field: 'listingType', ok: Boolean(listing.listingType), message: 'Listing type is required' },
    { field: 'priceKobo', ok: listing.priceKobo > 0n, message: 'Price is required' },
    { field: 'categoryId', ok: Boolean(listing.categoryId), message: 'Category is required' },
    { field: 'stateId', ok: Boolean(listing.stateId), message: 'State is required' },
    { field: 'lgaId', ok: Boolean(listing.lgaId), message: 'LGA is required' },
    { field: 'photos', ok: listing.photos.length >= 5, message: 'At least 5 photos are required' },
  ];

  return {
    id: listing.id,
    title: listing.title,
    slug: listing.slug,
    status: listing.status,
    cover: listing.photos.find((photo) => photo.isCover) ?? listing.photos[0] ?? null,
    photoCount: listing.photos.length,
    checks,
    canPublish: checks.every((check) => check.ok),
  };
}

export async function getListingAnalytics(userId: string, id: string) {
  await getOwnedListing(userId, id);
  const [listing, saves, chats] = await prisma.$transaction([
    prisma.listing.findUnique({
      where: { id },
      select: { viewCount: true, shareCount: true, isVerified: true, verificationLevel: true },
    }),
    prisma.savedListing.count({ where: { listingId: id } }),
    prisma.conversation.count({ where: { listingId: id } }),
  ]);

  return {
    listingId: id,
    views: listing?.viewCount ?? 0,
    saves,
    chats,
    shares: listing?.shareCount ?? 0,
    isVerified: listing?.isVerified ?? false,
    verificationLevel: listing?.verificationLevel ?? null,
  };
}

function statusesForTab(tab: UserListingsQuery['status']): ListingStatus[] | undefined {
  switch (tab) {
    case 'active':
      return ['PUBLISHED'];
    case 'sold':
      return ['SOLD', 'RENTED'];
    case 'draft':
      return ['DRAFT', 'PENDING_REVIEW', 'REJECTED'];
    default:
      return undefined;
  }
}

export async function listUserListings(userId: string, query: UserListingsQuery) {
  const pagination = resolvePagination(query);
  const { skip, take } = toPrismaPagination(pagination);
  const statuses = statusesForTab(query.status);

  const where: Prisma.ListingWhereInput = {
    agentId: userId,
    deletedAt: null,
    ...(statuses ? { status: { in: statuses } } : {}),
  };

  const [total, items] = await prisma.$transaction([
    prisma.listing.count({ where }),
    prisma.listing.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      skip,
      take,
      select: { ...LISTING_CARD_SELECT, status: true, expiresAt: true, updatedAt: true },
    }),
  ]);

  return { items, meta: buildPaginationMeta(pagination, total) };
}

export async function getUserAnalytics(userId: string) {
  const subscription = await prisma.subscription.findFirst({
    where: { userId, status: 'ACTIVE', currentPeriodEnd: { gt: new Date() } },
    select: { id: true },
  });
  if (!subscription) {
    throw new ForbiddenError('A premium subscription is required', undefined, 'PREMIUM_REQUIRED');
  }

  const [aggregate, totalSaves, totalChats] = await prisma.$transaction([
    prisma.listing.aggregate({
      where: { agentId: userId, deletedAt: null },
      _sum: { viewCount: true, shareCount: true },
      _count: { _all: true },
    }),
    prisma.savedListing.count({ where: { listing: { agentId: userId, deletedAt: null } } }),
    prisma.conversation.count({ where: { agentId: userId } }),
  ]);

  return {
    totalListings: aggregate._count._all,
    totalViews: aggregate._sum.viewCount ?? 0,
    totalShares: aggregate._sum.shareCount ?? 0,
    totalSaves,
    totalChats,
  };
}

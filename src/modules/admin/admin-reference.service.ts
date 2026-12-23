import { randomBytes } from 'node:crypto';
import { prisma } from '../../database/prisma.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../shared/errors/index.js';
import { recordAuditLog } from '../../shared/services/audit.service.js';
import { buildPaginationMeta, resolvePagination, toPrismaPagination } from '../../shared/utils/pagination.js';
import { syncBanks } from '../banks/banks.service.js';
import type {
  AdminPaginationQuery,
  CreateAmenityInput,
  CreateLgaInput,
  CreateListingCategoryInput,
  UpdateAmenityInput,
  UpdateLgaInput,
  UpdateListingCategoryInput,
  UpdateStateAvailabilityInput,
} from './admin.validation.js';
import type { AdminContext } from './admin.helpers.js';

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 140);
}

async function resolveSlug(
  base: string,
  exists: (slug: string) => Promise<boolean>,
  explicit: boolean,
): Promise<string> {
  if (!(await exists(base))) return base;
  if (explicit) {
    throw new ConflictError('Slug already exists', undefined, 'SLUG_TAKEN');
  }
  return `${base}-${randomBytes(3).toString('hex')}`;
}

export async function listListingCategories(query: AdminPaginationQuery) {
  const { page, limit } = resolvePagination(query);
  const [items, total] = await Promise.all([
    prisma.category.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      ...toPrismaPagination({ page, limit }),
      include: {
        parent: { select: { id: true, name: true } },
        _count: { select: { listings: true, children: true } },
      },
    }),
    prisma.category.count(),
  ]);
  return { items, meta: buildPaginationMeta({ page, limit }, total) };
}

export async function createListingCategory(actor: AdminContext, input: CreateListingCategoryInput) {
  const baseSlug = input.slug ?? slugify(input.name);
  const slug = await resolveSlug(
    baseSlug,
    async (value) => Boolean(await prisma.category.findUnique({ where: { slug: value }, select: { id: true } })),
    Boolean(input.slug),
  );
  if (input.parentId) {
    const parent = await prisma.category.findUnique({ where: { id: input.parentId }, select: { id: true } });
    if (!parent) {
      throw new NotFoundError('Parent category was not found', undefined, 'CATEGORY_NOT_FOUND');
    }
  }
  const category = await prisma.category.create({
    data: {
      name: input.name,
      slug,
      description: input.description ?? null,
      iconUrl: input.iconUrl ?? null,
      listingTypes: input.listingTypes ?? [],
      parentId: input.parentId ?? null,
      sortOrder: input.sortOrder ?? 0,
      isActive: input.isActive ?? true,
    },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.listing_category.create',
    entityType: 'Category',
    entityId: category.id,
    metadata: { name: category.name, slug: category.slug },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return category;
}

export async function updateListingCategory(
  actor: AdminContext,
  categoryId: string,
  input: UpdateListingCategoryInput,
) {
  const category = await prisma.category.findUnique({ where: { id: categoryId }, select: { id: true } });
  if (!category) {
    throw new NotFoundError('Listing category was not found', undefined, 'CATEGORY_NOT_FOUND');
  }
  if (input.parentId !== undefined && input.parentId !== null) {
    if (input.parentId === category.id) {
      throw new BadRequestError('A category cannot be its own parent', undefined, 'INVALID_PARENT');
    }
    const parent = await prisma.category.findUnique({ where: { id: input.parentId }, select: { id: true } });
    if (!parent) {
      throw new NotFoundError('Parent category was not found', undefined, 'CATEGORY_NOT_FOUND');
    }
  }
  const updated = await prisma.category.update({
    where: { id: category.id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.iconUrl !== undefined ? { iconUrl: input.iconUrl } : {}),
      ...(input.listingTypes !== undefined ? { listingTypes: input.listingTypes } : {}),
      ...(input.parentId !== undefined ? { parentId: input.parentId } : {}),
      ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.listing_category.update',
    entityType: 'Category',
    entityId: category.id,
    metadata: { ...input } as Record<string, unknown>,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function deleteListingCategory(actor: AdminContext, categoryId: string) {
  const category = await prisma.category.findUnique({
    where: { id: categoryId },
    select: { id: true, _count: { select: { listings: true, children: true } } },
  });
  if (!category) {
    throw new NotFoundError('Listing category was not found', undefined, 'CATEGORY_NOT_FOUND');
  }
  if (category._count.listings > 0 || category._count.children > 0) {
    throw new BadRequestError(
      'Category is in use by listings or subcategories',
      undefined,
      'CATEGORY_IN_USE',
    );
  }
  await prisma.category.delete({ where: { id: category.id } });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.listing_category.delete',
    entityType: 'Category',
    entityId: category.id,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return { id: category.id, deleted: true };
}

export async function listAmenities(query: AdminPaginationQuery) {
  const { page, limit } = resolvePagination(query);
  const [items, total] = await Promise.all([
    prisma.amenity.findMany({
      orderBy: { name: 'asc' },
      ...toPrismaPagination({ page, limit }),
      include: { _count: { select: { listings: true } } },
    }),
    prisma.amenity.count(),
  ]);
  return { items, meta: buildPaginationMeta({ page, limit }, total) };
}

export async function createAmenity(actor: AdminContext, input: CreateAmenityInput) {
  const baseSlug = input.slug ?? slugify(input.name);
  const slug = await resolveSlug(
    baseSlug,
    async (value) => Boolean(await prisma.amenity.findUnique({ where: { slug: value }, select: { id: true } })),
    Boolean(input.slug),
  );
  const amenity = await prisma.amenity.create({
    data: {
      name: input.name,
      slug,
      iconUrl: input.iconUrl ?? null,
      isActive: input.isActive ?? true,
    },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.amenity.create',
    entityType: 'Amenity',
    entityId: amenity.id,
    metadata: { name: amenity.name, slug: amenity.slug },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return amenity;
}

export async function updateAmenity(actor: AdminContext, amenityId: string, input: UpdateAmenityInput) {
  const amenity = await prisma.amenity.findUnique({ where: { id: amenityId }, select: { id: true } });
  if (!amenity) {
    throw new NotFoundError('Amenity was not found', undefined, 'AMENITY_NOT_FOUND');
  }
  const updated = await prisma.amenity.update({
    where: { id: amenity.id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.iconUrl !== undefined ? { iconUrl: input.iconUrl } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.amenity.update',
    entityType: 'Amenity',
    entityId: amenity.id,
    metadata: { ...input } as Record<string, unknown>,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function deleteAmenity(actor: AdminContext, amenityId: string) {
  const amenity = await prisma.amenity.findUnique({
    where: { id: amenityId },
    select: { id: true, _count: { select: { listings: true } } },
  });
  if (!amenity) {
    throw new NotFoundError('Amenity was not found', undefined, 'AMENITY_NOT_FOUND');
  }
  if (amenity._count.listings > 0) {
    throw new BadRequestError('Amenity is in use by listings', undefined, 'AMENITY_IN_USE');
  }
  await prisma.amenity.delete({ where: { id: amenity.id } });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.amenity.delete',
    entityType: 'Amenity',
    entityId: amenity.id,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return { id: amenity.id, deleted: true };
}

export async function updateStateAvailability(
  actor: AdminContext,
  stateId: string,
  input: UpdateStateAvailabilityInput,
) {
  const state = await prisma.state.findUnique({ where: { id: stateId }, select: { id: true, name: true } });
  if (!state) {
    throw new NotFoundError('State was not found', undefined, 'STATE_NOT_FOUND');
  }
  const updated = await prisma.state.update({
    where: { id: state.id },
    data: { isActive: input.isActive },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.location.state.update',
    entityType: 'State',
    entityId: state.id,
    metadata: { name: state.name, isActive: input.isActive },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function createLga(actor: AdminContext, stateId: string, input: CreateLgaInput) {
  const state = await prisma.state.findUnique({ where: { id: stateId }, select: { id: true } });
  if (!state) {
    throw new NotFoundError('State was not found', undefined, 'STATE_NOT_FOUND');
  }
  const existing = await prisma.lga.findUnique({
    where: { stateId_name: { stateId: state.id, name: input.name } },
    select: { id: true },
  });
  if (existing) {
    throw new ConflictError('LGA already exists in this state', undefined, 'LGA_EXISTS');
  }
  const lga = await prisma.lga.create({ data: { stateId: state.id, name: input.name } });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.location.lga.create',
    entityType: 'Lga',
    entityId: lga.id,
    metadata: { stateId: state.id, name: lga.name },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return lga;
}

export async function updateLga(actor: AdminContext, lgaId: string, input: UpdateLgaInput) {
  const lga = await prisma.lga.findUnique({ where: { id: lgaId }, select: { id: true, stateId: true } });
  if (!lga) {
    throw new NotFoundError('LGA was not found', undefined, 'LGA_NOT_FOUND');
  }
  if (input.name !== undefined) {
    const existing = await prisma.lga.findUnique({
      where: { stateId_name: { stateId: lga.stateId, name: input.name } },
      select: { id: true },
    });
    if (existing && existing.id !== lga.id) {
      throw new ConflictError('LGA already exists in this state', undefined, 'LGA_EXISTS');
    }
  }
  const updated = await prisma.lga.update({
    where: { id: lga.id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.location.lga.update',
    entityType: 'Lga',
    entityId: lga.id,
    metadata: { ...input } as Record<string, unknown>,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function syncBankDirectory(actor: AdminContext) {
  const result = await syncBanks();
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.bank.sync',
    entityType: 'Bank',
    metadata: { synced: result.synced },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return result;
}

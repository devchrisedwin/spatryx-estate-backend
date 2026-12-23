import { randomBytes, randomUUID } from 'node:crypto';
import type { Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../database/prisma.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../shared/errors/index.js';
import { extensionForMime } from '../../shared/middleware/upload.js';
import { recordAuditLog } from '../../shared/services/audit.service.js';
import { storageService, validateUpload } from '../../shared/services/storage.service.js';
import { buildPaginationMeta, resolvePagination, toPrismaPagination } from '../../shared/utils/pagination.js';
import type {
  AdminArticlesQuery,
  AdminBannersQuery,
  AdminFaqsQuery,
  AdminPaginationQuery,
  CreateArticleCategoryInput,
  CreateArticleInput,
  CreateBannerInput,
  CreateFaqInput,
  UpdateArticleCategoryInput,
  UpdateArticleInput,
  UpdateBannerInput,
  UpdateFaqInput,
  UpsertLegalPageInput,
} from './admin.validation.js';
import type { AdminContext } from './admin.helpers.js';

const ACTOR_SELECT = { id: true, email: true, firstName: true, lastName: true } as const;

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 200);
}

async function uniqueSlug(base: string, existingCheck: (slug: string) => Promise<boolean>, explicit = false) {
  let slug = base;
  if (await existingCheck(slug)) {
    if (explicit) {
      throw new ConflictError('Slug already exists', undefined, 'SLUG_TAKEN');
    }
    slug = `${base}-${randomBytes(3).toString('hex')}`;
  }
  return slug;
}

export async function listArticles(query: AdminArticlesQuery) {
  const { page, limit } = resolvePagination(query);
  const where: Prisma.ArticleWhereInput = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.categoryId ? { categoryId: query.categoryId } : {}),
    ...(query.q
      ? {
          OR: [
            { title: { contains: query.q, mode: 'insensitive' as const } },
            { slug: { contains: query.q, mode: 'insensitive' as const } },
          ],
        }
      : {}),
  };
  const [items, total] = await Promise.all([
    prisma.article.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      ...toPrismaPagination({ page, limit }),
      include: {
        category: { select: { id: true, name: true, slug: true } },
        authorAdmin: { select: ACTOR_SELECT },
      },
    }),
    prisma.article.count({ where }),
  ]);
  return { items, meta: buildPaginationMeta({ page, limit }, total) };
}

export async function getArticle(articleId: string) {
  const article = await prisma.article.findUnique({
    where: { id: articleId },
    include: {
      category: { select: { id: true, name: true, slug: true } },
      authorAdmin: { select: ACTOR_SELECT },
      _count: { select: { bookmarks: true } },
    },
  });
  if (!article) {
    throw new NotFoundError('Article was not found', undefined, 'ARTICLE_NOT_FOUND');
  }
  return article;
}

export async function createArticle(actor: AdminContext, input: CreateArticleInput) {
  const baseSlug = input.slug ?? slugify(input.title);
  const slug = await uniqueSlug(
    baseSlug,
    async (value) => Boolean(await prisma.article.findUnique({ where: { slug: value }, select: { id: true } })),
    Boolean(input.slug),
  );
  const now = new Date();
  const status = input.status ?? 'DRAFT';
  const article = await prisma.article.create({
    data: {
      title: input.title,
      slug,
      excerpt: input.excerpt ?? null,
      content: input.content,
      coverImageUrl: input.coverImageUrl ?? null,
      categoryId: input.categoryId ?? null,
      authorAdminId: actor.adminId,
      status,
      readTimeMinutes: input.readTimeMinutes ?? null,
      scheduledAt: input.scheduledAt ?? null,
      publishedAt: status === 'PUBLISHED' ? now : null,
    },
    include: {
      category: { select: { id: true, name: true, slug: true } },
      authorAdmin: { select: ACTOR_SELECT },
    },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.article.create',
    entityType: 'Article',
    entityId: article.id,
    metadata: { title: article.title, slug: article.slug, status },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return article;
}

export async function updateArticle(actor: AdminContext, articleId: string, input: UpdateArticleInput) {
  const article = await prisma.article.findUnique({ where: { id: articleId }, select: { id: true, publishedAt: true } });
  if (!article) {
    throw new NotFoundError('Article was not found', undefined, 'ARTICLE_NOT_FOUND');
  }
  const publishedAt =
    input.status === 'PUBLISHED' && !article.publishedAt ? new Date() : article.publishedAt;
  const updated = await prisma.article.update({
    where: { id: article.id },
    data: {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.excerpt !== undefined ? { excerpt: input.excerpt } : {}),
      ...(input.content !== undefined ? { content: input.content } : {}),
      ...(input.coverImageUrl !== undefined ? { coverImageUrl: input.coverImageUrl } : {}),
      ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.readTimeMinutes !== undefined ? { readTimeMinutes: input.readTimeMinutes } : {}),
      ...(input.scheduledAt !== undefined ? { scheduledAt: input.scheduledAt } : {}),
      ...(input.status === 'PUBLISHED' ? { publishedAt } : {}),
    },
    include: {
      category: { select: { id: true, name: true, slug: true } },
      authorAdmin: { select: ACTOR_SELECT },
    },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.article.update',
    entityType: 'Article',
    entityId: article.id,
    metadata: { ...input } as Record<string, unknown>,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function uploadArticleCover(
  actor: AdminContext,
  articleId: string,
  file: Express.Multer.File | undefined,
) {
  if (!file) {
    throw new BadRequestError('A cover image is required', undefined, 'FILE_REQUIRED');
  }
  const article = await prisma.article.findUnique({ where: { id: articleId }, select: { id: true } });
  if (!article) {
    throw new NotFoundError('Article was not found', undefined, 'ARTICLE_NOT_FOUND');
  }
  validateUpload(file, {
    maxSizeBytes: 5 * 1024 * 1024,
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
  });
  const key = `article-covers/${article.id}/${randomUUID()}${extensionForMime(file.mimetype)}`;
  const stored = await storageService.save({ key, buffer: file.buffer, contentType: file.mimetype });
  const updated = await prisma.article.update({
    where: { id: article.id },
    data: { coverImageUrl: stored.url },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.article.cover',
    entityType: 'Article',
    entityId: article.id,
    metadata: { key: stored.key },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function deleteArticle(actor: AdminContext, articleId: string) {
  const article = await prisma.article.findUnique({ where: { id: articleId }, select: { id: true } });
  if (!article) {
    throw new NotFoundError('Article was not found', undefined, 'ARTICLE_NOT_FOUND');
  }
  await prisma.article.delete({ where: { id: article.id } });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.article.delete',
    entityType: 'Article',
    entityId: article.id,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return { id: article.id, deleted: true };
}

export async function listArticleCategories(query: AdminPaginationQuery) {
  const { page, limit } = resolvePagination(query);
  const [items, total] = await Promise.all([
    prisma.articleCategory.findMany({
      orderBy: { name: 'asc' },
      ...toPrismaPagination({ page, limit }),
      include: { _count: { select: { articles: true } } },
    }),
    prisma.articleCategory.count(),
  ]);
  return { items, meta: buildPaginationMeta({ page, limit }, total) };
}

export async function createArticleCategory(actor: AdminContext, input: CreateArticleCategoryInput) {
  const baseSlug = input.slug ?? slugify(input.name);
  const slug = await uniqueSlug(
    baseSlug,
    async (value) =>
      Boolean(await prisma.articleCategory.findUnique({ where: { slug: value }, select: { id: true } })),
    Boolean(input.slug),
  );
  const category = await prisma.articleCategory.create({
    data: {
      name: input.name,
      slug,
      description: input.description ?? null,
      isActive: input.isActive ?? true,
    },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.article_category.create',
    entityType: 'ArticleCategory',
    entityId: category.id,
    metadata: { name: category.name, slug: category.slug },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return category;
}

export async function updateArticleCategory(
  actor: AdminContext,
  categoryId: string,
  input: UpdateArticleCategoryInput,
) {
  const category = await prisma.articleCategory.findUnique({ where: { id: categoryId }, select: { id: true } });
  if (!category) {
    throw new NotFoundError('Article category was not found', undefined, 'ARTICLE_CATEGORY_NOT_FOUND');
  }
  const updated = await prisma.articleCategory.update({
    where: { id: category.id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.article_category.update',
    entityType: 'ArticleCategory',
    entityId: category.id,
    metadata: { ...input } as Record<string, unknown>,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function deleteArticleCategory(actor: AdminContext, categoryId: string) {
  const category = await prisma.articleCategory.findUnique({
    where: { id: categoryId },
    select: { id: true, _count: { select: { articles: true } } },
  });
  if (!category) {
    throw new NotFoundError('Article category was not found', undefined, 'ARTICLE_CATEGORY_NOT_FOUND');
  }
  if (category._count.articles > 0) {
    throw new BadRequestError(
      'Category still has articles; reassign them first',
      undefined,
      'CATEGORY_IN_USE',
    );
  }
  await prisma.articleCategory.delete({ where: { id: category.id } });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.article_category.delete',
    entityType: 'ArticleCategory',
    entityId: category.id,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return { id: category.id, deleted: true };
}

export async function listFaqs(query: AdminFaqsQuery) {
  const { page, limit } = resolvePagination(query);
  const where: Prisma.FaqWhereInput = {
    ...(query.category ? { category: query.category } : {}),
    ...(query.isActive ? { isActive: query.isActive === 'true' } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.faq.findMany({
      where,
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
      ...toPrismaPagination({ page, limit }),
    }),
    prisma.faq.count({ where }),
  ]);
  return { items, meta: buildPaginationMeta({ page, limit }, total) };
}

export async function createFaq(actor: AdminContext, input: CreateFaqInput) {
  const faq = await prisma.faq.create({
    data: {
      question: input.question,
      answer: input.answer,
      category: input.category ?? null,
      sortOrder: input.sortOrder ?? 0,
      isActive: input.isActive ?? true,
    },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.faq.create',
    entityType: 'Faq',
    entityId: faq.id,
    metadata: { question: faq.question },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return faq;
}

export async function updateFaq(actor: AdminContext, faqId: string, input: UpdateFaqInput) {
  const faq = await prisma.faq.findUnique({ where: { id: faqId }, select: { id: true } });
  if (!faq) {
    throw new NotFoundError('FAQ was not found', undefined, 'FAQ_NOT_FOUND');
  }
  const updated = await prisma.faq.update({
    where: { id: faq.id },
    data: {
      ...(input.question !== undefined ? { question: input.question } : {}),
      ...(input.answer !== undefined ? { answer: input.answer } : {}),
      ...(input.category !== undefined ? { category: input.category } : {}),
      ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.faq.update',
    entityType: 'Faq',
    entityId: faq.id,
    metadata: { ...input } as Record<string, unknown>,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function deleteFaq(actor: AdminContext, faqId: string) {
  const faq = await prisma.faq.findUnique({ where: { id: faqId }, select: { id: true } });
  if (!faq) {
    throw new NotFoundError('FAQ was not found', undefined, 'FAQ_NOT_FOUND');
  }
  await prisma.faq.delete({ where: { id: faq.id } });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.faq.delete',
    entityType: 'Faq',
    entityId: faq.id,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return { id: faq.id, deleted: true };
}

export async function upsertLegalPage(actor: AdminContext, type: string, input: UpsertLegalPageInput) {
  const slug = type.toLowerCase();
  const page = await prisma.legalPage.upsert({
    where: { slug },
    create: {
      slug,
      title: input.title,
      content: input.content,
      isPublished: input.isPublished ?? true,
    },
    update: {
      title: input.title,
      content: input.content,
      ...(input.isPublished !== undefined ? { isPublished: input.isPublished } : {}),
    },
    include: { versions: { orderBy: { version: 'desc' }, take: 10 } },
  });
  const latest = await prisma.legalPageVersion.findFirst({
    where: { legalPageId: page.id },
    orderBy: { version: 'desc' },
    select: { version: true },
  });
  const version = (latest?.version ?? 0) + 1;
  await prisma.legalPageVersion.create({
    data: {
      legalPageId: page.id,
      slug,
      title: input.title,
      content: input.content,
      version,
      createdByAdminId: actor.adminId,
    },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.legal_page.update',
    entityType: 'LegalPage',
    entityId: page.id,
    metadata: { slug, version },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return { ...page, version };
}

export async function listBanners(query: AdminBannersQuery) {
  const { page, limit } = resolvePagination(query);
  const where: Prisma.BannerWhereInput = {
    ...(query.placement ? { placement: query.placement } : {}),
    ...(query.isActive ? { isActive: query.isActive === 'true' } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.banner.findMany({
      where,
      orderBy: [{ placement: 'asc' }, { sortOrder: 'asc' }],
      ...toPrismaPagination({ page, limit }),
    }),
    prisma.banner.count({ where }),
  ]);
  return { items, meta: buildPaginationMeta({ page, limit }, total) };
}

export async function createBanner(actor: AdminContext, input: CreateBannerInput) {
  const banner = await prisma.banner.create({
    data: {
      title: input.title,
      imageUrl: input.imageUrl,
      linkUrl: input.linkUrl ?? null,
      placement: input.placement ?? 'HOME_HERO',
      sortOrder: input.sortOrder ?? 0,
      isActive: input.isActive ?? true,
      startsAt: input.startsAt ?? null,
      endsAt: input.endsAt ?? null,
    },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.banner.create',
    entityType: 'Banner',
    entityId: banner.id,
    metadata: { title: banner.title, placement: banner.placement },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return banner;
}

export async function updateBanner(actor: AdminContext, bannerId: string, input: UpdateBannerInput) {
  const banner = await prisma.banner.findUnique({ where: { id: bannerId }, select: { id: true } });
  if (!banner) {
    throw new NotFoundError('Banner was not found', undefined, 'BANNER_NOT_FOUND');
  }
  const updated = await prisma.banner.update({
    where: { id: banner.id },
    data: {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl } : {}),
      ...(input.linkUrl !== undefined ? { linkUrl: input.linkUrl } : {}),
      ...(input.placement !== undefined ? { placement: input.placement } : {}),
      ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      ...(input.startsAt !== undefined ? { startsAt: input.startsAt } : {}),
      ...(input.endsAt !== undefined ? { endsAt: input.endsAt } : {}),
    },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.banner.update',
    entityType: 'Banner',
    entityId: banner.id,
    metadata: { ...input } as Record<string, unknown>,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function deleteBanner(actor: AdminContext, bannerId: string) {
  const banner = await prisma.banner.findUnique({ where: { id: bannerId }, select: { id: true } });
  if (!banner) {
    throw new NotFoundError('Banner was not found', undefined, 'BANNER_NOT_FOUND');
  }
  await prisma.banner.delete({ where: { id: banner.id } });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.banner.delete',
    entityType: 'Banner',
    entityId: banner.id,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return { id: banner.id, deleted: true };
}

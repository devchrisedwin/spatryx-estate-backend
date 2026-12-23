import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../database/prisma.js';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getValidated } from '../../shared/validators/request.js';
import { validate } from '../../shared/middleware/validate.js';
import { authenticate, requireCustomer } from '../../shared/middleware/auth.js';
import { buildPaginationMeta, resolvePagination, toPrismaPagination } from '../../shared/utils/pagination.js';
import { NotFoundError } from '../../shared/errors/index.js';

const articleListQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  category: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

const slugParamsSchema = z.object({ slug: z.string().trim().min(1).max(200) });
const idParamsSchema = z.object({ id: z.uuid() });
const legalParamsSchema = z.object({ type: z.enum(['terms', 'privacy']) });

const articleListSelect = {
  id: true,
  title: true,
  slug: true,
  excerpt: true,
  coverImageUrl: true,
  readTimeMinutes: true,
  publishedAt: true,
  category: { select: { id: true, name: true, slug: true } },
} satisfies Prisma.ArticleSelect;

export const articlesRouter = Router();

articlesRouter.get(
  '/',
  validate(articleListQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<z.infer<typeof articleListQuerySchema>>(req, 'query');
    const pagination = resolvePagination(query);
    const { skip, take } = toPrismaPagination(pagination);

    const where: Prisma.ArticleWhereInput = {
      status: 'PUBLISHED',
      OR: [{ scheduledAt: null }, { scheduledAt: { lte: new Date() } }],
      ...(query.q
        ? {
            AND: [
              {
                OR: [
                  { title: { contains: query.q, mode: 'insensitive' } },
                  { excerpt: { contains: query.q, mode: 'insensitive' } },
                ],
              },
            ],
          }
        : {}),
      ...(query.category ? { category: { slug: query.category } } : {}),
    };

    const [total, rows] = await prisma.$transaction([
      prisma.article.count({ where }),
      prisma.article.findMany({
        where,
        orderBy: { publishedAt: 'desc' },
        skip,
        take,
        select: articleListSelect,
      }),
    ]);

    sendSuccess(res, {
      message: 'Articles retrieved',
      data: rows,
      meta: buildPaginationMeta(pagination, total),
    });
  }),
);

articlesRouter.get(
  '/categories',
  asyncHandler(async (_req, res) => {
    const categories = await prisma.articleCategory.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        slug: true,
        _count: { select: { articles: { where: { status: 'PUBLISHED' } } } },
      },
    });
    sendSuccess(res, {
      message: 'Article categories retrieved',
      data: categories.map((category) => ({
        id: category.id,
        name: category.name,
        slug: category.slug,
        articleCount: category._count.articles,
      })),
    });
  }),
);

articlesRouter.post(
  '/:id/bookmark',
  authenticate,
  validate(idParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');

    const article = await prisma.article.findUnique({ where: { id }, select: { id: true } });
    if (!article) {
      throw new NotFoundError('Article was not found', undefined, 'ARTICLE_NOT_FOUND');
    }

    await prisma.articleBookmark.upsert({
      where: { userId_articleId: { userId: auth.userId, articleId: id } },
      create: { userId: auth.userId, articleId: id },
      update: {},
    });

    sendSuccess(res, { message: 'Article bookmarked', data: { articleId: id, bookmarked: true } });
  }),
);

articlesRouter.delete(
  '/:id/bookmark',
  authenticate,
  validate(idParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    await prisma.articleBookmark.deleteMany({ where: { userId: auth.userId, articleId: id } });
    sendSuccess(res, { message: 'Bookmark removed', data: { articleId: id, bookmarked: false } });
  }),
);

articlesRouter.get(
  '/:slug',
  validate(slugParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { slug } = getValidated<{ slug: string }>(req, 'params');
    const article = await prisma.article.findUnique({
      where: { slug },
      include: { category: { select: { id: true, name: true, slug: true } } },
    });

    if (
      !article ||
      article.status !== 'PUBLISHED' ||
      (article.scheduledAt !== null && article.scheduledAt.getTime() > Date.now())
    ) {
      throw new NotFoundError('Article was not found', undefined, 'ARTICLE_NOT_FOUND');
    }

    await prisma.article.update({ where: { id: article.id }, data: { viewCount: { increment: 1 } } });

    sendSuccess(res, {
      message: 'Article retrieved',
      data: { ...article, viewCount: article.viewCount + 1 },
    });
  }),
);

export const faqsRouter = Router();

faqsRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const faqs = await prisma.faq.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { question: 'asc' }],
      select: { id: true, question: true, answer: true, category: true },
    });
    sendSuccess(res, { message: 'FAQs retrieved', data: faqs });
  }),
);

export const legalRouter = Router();

legalRouter.get(
  '/:type',
  validate(legalParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { type } = getValidated<{ type: string }>(req, 'params');
    const page = await prisma.legalPage.findUnique({ where: { slug: type } });
    if (!page || !page.isPublished) {
      throw new NotFoundError('Legal page was not found', undefined, 'LEGAL_PAGE_NOT_FOUND');
    }
    sendSuccess(res, {
      message: 'Legal page retrieved',
      data: { type: page.slug, title: page.title, content: page.content, updatedAt: page.updatedAt },
    });
  }),
);

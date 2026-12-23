import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getValidated } from '../../shared/validators/request.js';
import { validate } from '../../shared/middleware/validate.js';
import { authenticateAdmin, requireAdminRole } from '../../shared/middleware/auth.js';
import { imageUpload, getUploadedFile } from '../../shared/middleware/upload.js';
import { adminContext } from './admin.helpers.js';
import * as contentService from './admin-content.service.js';
import {
  adminArticlesQuerySchema,
  adminBannersQuerySchema,
  adminEntityIdParamsSchema,
  adminFaqsQuerySchema,
  adminPaginationQuerySchema,
  createArticleCategorySchema,
  createArticleSchema,
  createBannerSchema,
  createFaqSchema,
  updateArticleCategorySchema,
  updateArticleSchema,
  updateBannerSchema,
  updateFaqSchema,
  upsertLegalPageSchema,
} from './admin.validation.js';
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

export const adminContentRouter = Router();

adminContentRouter.use(authenticateAdmin, requireAdminRole('SUPER_ADMIN', 'CONTENT_MANAGER'));

adminContentRouter.get(
  '/articles',
  validate(adminArticlesQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminArticlesQuery>(req, 'query');
    const { items, meta } = await contentService.listArticles(query);
    sendSuccess(res, { message: 'Articles retrieved', data: items, meta });
  }),
);

adminContentRouter.post(
  '/articles',
  validate(createArticleSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<CreateArticleInput>(req, 'body');
    const data = await contentService.createArticle(adminContext(req), body);
    sendSuccess(res, { statusCode: 201, message: 'Article created', data });
  }),
);

adminContentRouter.get(
  '/articles/:id',
  validate(adminEntityIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await contentService.getArticle(id);
    sendSuccess(res, { message: 'Article retrieved', data });
  }),
);

adminContentRouter.patch(
  '/articles/:id',
  validate(adminEntityIdParamsSchema, 'params'),
  validate(updateArticleSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<UpdateArticleInput>(req, 'body');
    const data = await contentService.updateArticle(adminContext(req), id, body);
    sendSuccess(res, { message: 'Article updated', data });
  }),
);

adminContentRouter.post(
  '/articles/:id/cover',
  imageUpload,
  validate(adminEntityIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const file = getUploadedFile((req.files ?? []) as Express.Multer.File[], 'cover');
    const data = await contentService.uploadArticleCover(adminContext(req), id, file);
    sendSuccess(res, { message: 'Article cover uploaded', data });
  }),
);

adminContentRouter.delete(
  '/articles/:id',
  validate(adminEntityIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await contentService.deleteArticle(adminContext(req), id);
    sendSuccess(res, { message: 'Article deleted', data });
  }),
);

adminContentRouter.get(
  '/article-categories',
  validate(adminPaginationQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminPaginationQuery>(req, 'query');
    const { items, meta } = await contentService.listArticleCategories(query);
    sendSuccess(res, { message: 'Article categories retrieved', data: items, meta });
  }),
);

adminContentRouter.post(
  '/article-categories',
  validate(createArticleCategorySchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<CreateArticleCategoryInput>(req, 'body');
    const data = await contentService.createArticleCategory(adminContext(req), body);
    sendSuccess(res, { statusCode: 201, message: 'Article category created', data });
  }),
);

adminContentRouter.patch(
  '/article-categories/:id',
  validate(adminEntityIdParamsSchema, 'params'),
  validate(updateArticleCategorySchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<UpdateArticleCategoryInput>(req, 'body');
    const data = await contentService.updateArticleCategory(adminContext(req), id, body);
    sendSuccess(res, { message: 'Article category updated', data });
  }),
);

adminContentRouter.delete(
  '/article-categories/:id',
  validate(adminEntityIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await contentService.deleteArticleCategory(adminContext(req), id);
    sendSuccess(res, { message: 'Article category deleted', data });
  }),
);

adminContentRouter.get(
  '/faqs',
  validate(adminFaqsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminFaqsQuery>(req, 'query');
    const { items, meta } = await contentService.listFaqs(query);
    sendSuccess(res, { message: 'FAQs retrieved', data: items, meta });
  }),
);

adminContentRouter.post(
  '/faqs',
  validate(createFaqSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<CreateFaqInput>(req, 'body');
    const data = await contentService.createFaq(adminContext(req), body);
    sendSuccess(res, { statusCode: 201, message: 'FAQ created', data });
  }),
);

adminContentRouter.patch(
  '/faqs/:id',
  validate(adminEntityIdParamsSchema, 'params'),
  validate(updateFaqSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<UpdateFaqInput>(req, 'body');
    const data = await contentService.updateFaq(adminContext(req), id, body);
    sendSuccess(res, { message: 'FAQ updated', data });
  }),
);

adminContentRouter.delete(
  '/faqs/:id',
  validate(adminEntityIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await contentService.deleteFaq(adminContext(req), id);
    sendSuccess(res, { message: 'FAQ deleted', data });
  }),
);

adminContentRouter.put(
  '/legal-pages/:type',
  validate(z.object({ type: z.enum(['terms', 'privacy']) }), 'params'),
  validate(upsertLegalPageSchema),
  asyncHandler(async (req, res) => {
    const { type } = getValidated<{ type: 'terms' | 'privacy' }>(req, 'params');
    const body = getValidated<UpsertLegalPageInput>(req, 'body');
    const data = await contentService.upsertLegalPage(adminContext(req), type, body);
    sendSuccess(res, { message: 'Legal page updated', data });
  }),
);

adminContentRouter.get(
  '/banners',
  validate(adminBannersQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminBannersQuery>(req, 'query');
    const { items, meta } = await contentService.listBanners(query);
    sendSuccess(res, { message: 'Banners retrieved', data: items, meta });
  }),
);

adminContentRouter.post(
  '/banners',
  validate(createBannerSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<CreateBannerInput>(req, 'body');
    const data = await contentService.createBanner(adminContext(req), body);
    sendSuccess(res, { statusCode: 201, message: 'Banner created', data });
  }),
);

adminContentRouter.patch(
  '/banners/:id',
  validate(adminEntityIdParamsSchema, 'params'),
  validate(updateBannerSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<UpdateBannerInput>(req, 'body');
    const data = await contentService.updateBanner(adminContext(req), id, body);
    sendSuccess(res, { message: 'Banner updated', data });
  }),
);

adminContentRouter.delete(
  '/banners/:id',
  validate(adminEntityIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await contentService.deleteBanner(adminContext(req), id);
    sendSuccess(res, { message: 'Banner deleted', data });
  }),
);

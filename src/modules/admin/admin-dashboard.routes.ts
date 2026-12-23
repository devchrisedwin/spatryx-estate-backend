import { Router } from 'express';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getValidated } from '../../shared/validators/request.js';
import { validate } from '../../shared/middleware/validate.js';
import { authenticateAdmin } from '../../shared/middleware/auth.js';
import * as dashboardService from './admin-dashboard.service.js';
import {
  adminReportExportSchema,
  adminReportQuerySchema,
} from './admin.validation.js';
import type { AdminReportExportInput, AdminReportQuery } from './admin.validation.js';

export const adminDashboardRouter = Router();

adminDashboardRouter.use(authenticateAdmin);

adminDashboardRouter.get(
  '/dashboard',
  asyncHandler(async (_req, res) => {
    const data = await dashboardService.getDashboard();
    sendSuccess(res, { message: 'Dashboard KPIs retrieved', data });
  }),
);

adminDashboardRouter.get(
  '/reports/revenue',
  validate(adminReportQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminReportQuery>(req, 'query');
    const data = await dashboardService.revenueReport(query);
    sendSuccess(res, { message: 'Revenue report retrieved', data });
  }),
);

adminDashboardRouter.get(
  '/reports/users-growth',
  validate(adminReportQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminReportQuery>(req, 'query');
    const data = await dashboardService.usersGrowthReport(query);
    sendSuccess(res, { message: 'User growth report retrieved', data });
  }),
);

adminDashboardRouter.get(
  '/reports/listings',
  asyncHandler(async (_req, res) => {
    const data = await dashboardService.listingsReport();
    sendSuccess(res, { message: 'Listings report retrieved', data });
  }),
);

adminDashboardRouter.get(
  '/reports/services',
  asyncHandler(async (_req, res) => {
    const data = await dashboardService.servicesReport();
    sendSuccess(res, { message: 'Services report retrieved', data });
  }),
);

adminDashboardRouter.get(
  '/reports/deals',
  asyncHandler(async (_req, res) => {
    const data = await dashboardService.dealsReport();
    sendSuccess(res, { message: 'Deals report retrieved', data });
  }),
);

adminDashboardRouter.post(
  '/reports/export',
  validate(adminReportExportSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<AdminReportExportInput>(req, 'body');
    const data = await dashboardService.createExportJob(body);
    sendSuccess(res, { statusCode: 202, message: 'Export started', data });
  }),
);

adminDashboardRouter.get(
  '/reports/export/:jobId',
  asyncHandler(async (req, res) => {
    const { jobId } = getValidated<{ jobId: string }>(req, 'params');
    const data = dashboardService.getExportJob(jobId);
    sendSuccess(res, { message: 'Export job retrieved', data });
  }),
);

adminDashboardRouter.get(
  '/reports/export/:jobId/download',
  asyncHandler(async (req, res) => {
    const { jobId } = getValidated<{ jobId: string }>(req, 'params');
    const { filename, csv } = dashboardService.getExportCsv(jobId);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  }),
);

import { Router } from 'express';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getValidated } from '../../shared/validators/request.js';
import { validate } from '../../shared/middleware/validate.js';
import { authenticateAdmin, requireAdminRole } from '../../shared/middleware/auth.js';
import { adminContext } from './admin.helpers.js';
import * as staffService from './admin-staff.service.js';
import {
  adminStaffQuerySchema,
  auditLogQuerySchema,
  createStaffSchema,
  updateStaffSchema,
} from './admin.validation.js';
import type {
  AdminStaffQuery,
  AuditLogQuery,
  CreateStaffInput,
  UpdateStaffInput,
} from './admin.validation.js';

export const adminStaffRouter = Router();

adminStaffRouter.use(authenticateAdmin);

adminStaffRouter.get(
  '/staff',
  requireAdminRole('SUPER_ADMIN'),
  validate(adminStaffQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminStaffQuery>(req, 'query');
    const { items, meta } = await staffService.listStaff(query);
    sendSuccess(res, { message: 'Staff retrieved', data: items, meta });
  }),
);

adminStaffRouter.post(
  '/staff',
  requireAdminRole('SUPER_ADMIN'),
  validate(createStaffSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<CreateStaffInput>(req, 'body');
    const data = await staffService.createStaff(adminContext(req), body);
    sendSuccess(res, { statusCode: 201, message: 'Staff invited', data });
  }),
);

adminStaffRouter.patch(
  '/staff/:id',
  requireAdminRole('SUPER_ADMIN'),
  validate(updateStaffSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<UpdateStaffInput>(req, 'body');
    const data = await staffService.updateStaff(adminContext(req), id, body);
    sendSuccess(res, { message: 'Staff updated', data });
  }),
);

adminStaffRouter.delete(
  '/staff/:id',
  requireAdminRole('SUPER_ADMIN'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await staffService.removeStaff(adminContext(req), id);
    sendSuccess(res, { message: 'Staff removed', data });
  }),
);

adminStaffRouter.get(
  '/roles',
  requireAdminRole('SUPER_ADMIN'),
  asyncHandler(async (_req, res) => {
    const data = staffService.listRoles();
    sendSuccess(res, { message: 'Roles retrieved', data });
  }),
);

adminStaffRouter.get(
  '/audit-logs',
  requireAdminRole('SUPER_ADMIN'),
  validate(auditLogQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AuditLogQuery>(req, 'query');
    const { items, meta } = await staffService.listAuditLogs(query);
    sendSuccess(res, { message: 'Audit logs retrieved', data: items, meta });
  }),
);

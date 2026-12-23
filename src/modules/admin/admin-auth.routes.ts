import { Router } from 'express';
import type { Request } from 'express';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getValidated } from '../../shared/validators/request.js';
import { validate } from '../../shared/middleware/validate.js';
import { authenticateAdmin } from '../../shared/middleware/auth.js';
import { UnauthorizedError } from '../../shared/errors/index.js';
import * as adminAuthService from './admin-auth.service.js';
import {
  adminChangePasswordSchema,
  adminLoginSchema,
  adminLogoutSchema,
  adminRefreshSchema,
  adminVerify2faSchema,
} from './admin.validation.js';
import type { AdminChangePasswordInput, AdminLoginInput, AdminVerify2faInput } from './admin.validation.js';

export const adminAuthRouter = Router();

function context(req: Request) {
  return {
    ipAddress: req.ip,
    userAgent: req.get('user-agent') ?? undefined,
  };
}

function requireAdmin(req: Request) {
  if (!req.admin) {
    throw new UnauthorizedError('Admin authentication required');
  }
  return req.admin;
}

adminAuthRouter.post(
  '/auth/login',
  validate(adminLoginSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<AdminLoginInput>(req, 'body');
    const data = await adminAuthService.adminLogin(body, context(req));
    sendSuccess(res, { message: 'Two-factor challenge issued', data });
  }),
);

adminAuthRouter.post(
  '/auth/verify-2fa',
  validate(adminVerify2faSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<AdminVerify2faInput>(req, 'body');
    const data = await adminAuthService.adminVerify2fa(body, context(req));
    sendSuccess(res, { message: 'Signed in', data });
  }),
);

adminAuthRouter.post(
  '/auth/refresh',
  validate(adminRefreshSchema),
  asyncHandler(async (req, res) => {
    const { refreshToken } = getValidated<{ refreshToken: string }>(req, 'body');
    const data = await adminAuthService.refreshAdminSession(refreshToken, context(req));
    sendSuccess(res, { message: 'Session refreshed', data });
  }),
);

adminAuthRouter.post(
  '/auth/logout',
  authenticateAdmin,
  validate(adminLogoutSchema),
  asyncHandler(async (req, res) => {
    const admin = requireAdmin(req);
    const body = getValidated<{ refreshToken?: string }>(req, 'body');
    const data = await adminAuthService.logoutAdmin(admin.adminId, body.refreshToken);
    sendSuccess(res, { message: 'Signed out', data });
  }),
);

adminAuthRouter.post(
  '/auth/logout-all',
  authenticateAdmin,
  asyncHandler(async (req, res) => {
    const admin = requireAdmin(req);
    const data = await adminAuthService.logoutAllAdmin(admin.adminId);
    sendSuccess(res, { message: 'All admin sessions revoked', data });
  }),
);

adminAuthRouter.get(
  '/me',
  authenticateAdmin,
  asyncHandler(async (req, res) => {
    const admin = requireAdmin(req);
    const data = await adminAuthService.getAdminProfile(admin.adminId);
    sendSuccess(res, { message: 'Admin profile retrieved', data });
  }),
);

adminAuthRouter.patch(
  '/me/password',
  authenticateAdmin,
  validate(adminChangePasswordSchema),
  asyncHandler(async (req, res) => {
    const admin = requireAdmin(req);
    const body = getValidated<AdminChangePasswordInput>(req, 'body');
    const data = await adminAuthService.changeAdminPassword(admin.adminId, body);
    sendSuccess(res, { message: 'Password updated', data });
  }),
);

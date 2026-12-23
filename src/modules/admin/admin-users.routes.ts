import { Router } from 'express';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getValidated } from '../../shared/validators/request.js';
import { validate } from '../../shared/middleware/validate.js';
import { authenticateAdmin, requireAdminRole } from '../../shared/middleware/auth.js';
import { adminContext } from './admin.helpers.js';
import * as usersService from './admin-users.service.js';
import {
  adminAgentsQuerySchema,
  adminAgentBadgesSchema,
  adminEntityIdParamsSchema,
  adminUsersQuerySchema,
  adminUserStatusSchema,
} from './admin.validation.js';
import type {
  AdminAgentsQuery,
  AdminAgentBadgesInput,
  AdminUsersQuery,
  AdminUserStatusInput,
} from './admin.validation.js';

export const adminUsersRouter = Router();

adminUsersRouter.use(authenticateAdmin);

adminUsersRouter.get(
  '/users',
  requireAdminRole('SUPER_ADMIN', 'SUPPORT_AGENT', 'VERIFICATION_OFFICER'),
  validate(adminUsersQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminUsersQuery>(req, 'query');
    const { items, meta } = await usersService.listUsers(query);
    sendSuccess(res, { message: 'Users retrieved', data: items, meta });
  }),
);

adminUsersRouter.get(
  '/users/:id',
  requireAdminRole('SUPER_ADMIN', 'SUPPORT_AGENT', 'VERIFICATION_OFFICER'),
  validate(adminEntityIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await usersService.getUserDetail(id);
    sendSuccess(res, { message: 'User retrieved', data });
  }),
);

adminUsersRouter.patch(
  '/users/:id/status',
  requireAdminRole('SUPER_ADMIN', 'SUPPORT_AGENT'),
  validate(adminEntityIdParamsSchema, 'params'),
  validate(adminUserStatusSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<AdminUserStatusInput>(req, 'body');
    const data = await usersService.updateUserStatus(adminContext(req), id, body);
    sendSuccess(res, { message: 'User status updated', data });
  }),
);

adminUsersRouter.post(
  '/users/:id/force-logout',
  requireAdminRole('SUPER_ADMIN', 'SUPPORT_AGENT'),
  validate(adminEntityIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await usersService.forceLogoutUser(adminContext(req), id);
    sendSuccess(res, { message: 'User sessions revoked', data });
  }),
);

adminUsersRouter.post(
  '/users/:id/reset-password',
  requireAdminRole('SUPER_ADMIN', 'SUPPORT_AGENT'),
  validate(adminEntityIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await usersService.triggerPasswordReset(adminContext(req), id);
    sendSuccess(res, { message: 'Password reset triggered', data });
  }),
);

adminUsersRouter.get(
  '/agents',
  requireAdminRole('SUPER_ADMIN', 'VERIFICATION_OFFICER', 'OPERATIONS', 'SUPPORT_AGENT'),
  validate(adminAgentsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminAgentsQuery>(req, 'query');
    const { items, meta } = await usersService.listAgents(query);
    sendSuccess(res, { message: 'Agents retrieved', data: items, meta });
  }),
);

adminUsersRouter.patch(
  '/agents/:id/badges',
  requireAdminRole('SUPER_ADMIN', 'VERIFICATION_OFFICER'),
  validate(adminEntityIdParamsSchema, 'params'),
  validate(adminAgentBadgesSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<AdminAgentBadgesInput>(req, 'body');
    const data = await usersService.updateAgentBadges(adminContext(req), id, body);
    sendSuccess(res, { message: 'Agent badges updated', data });
  }),
);

import { Router } from 'express';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getValidated } from '../../shared/validators/request.js';
import { validate } from '../../shared/middleware/validate.js';
import { authenticateAdmin, requireAdminRole } from '../../shared/middleware/auth.js';
import { adminContext } from './admin.helpers.js';
import * as verificationService from './admin-verifications.service.js';
import {
  adminVerificationIdParamsSchema,
  adminVerificationInfoSchema,
  adminVerificationQuerySchema,
  adminVerificationRejectSchema,
} from './admin.validation.js';
import type {
  AdminVerificationInfoInput,
  AdminVerificationQuery,
  AdminVerificationRejectInput,
} from './admin.validation.js';

export const adminVerificationsRouter = Router();

adminVerificationsRouter.use(authenticateAdmin, requireAdminRole('SUPER_ADMIN', 'VERIFICATION_OFFICER'));

adminVerificationsRouter.get(
  '/agent-verifications',
  validate(adminVerificationQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminVerificationQuery>(req, 'query');
    const { items, meta } = await verificationService.listVerifications(query);
    sendSuccess(res, { message: 'Verification queue retrieved', data: items, meta });
  }),
);

adminVerificationsRouter.get(
  '/agent-verifications/:id',
  validate(adminVerificationIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await verificationService.getVerification(id);
    sendSuccess(res, { message: 'Verification retrieved', data });
  }),
);

adminVerificationsRouter.post(
  '/agent-verifications/:id/claim',
  validate(adminVerificationIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await verificationService.claimVerification(adminContext(req), id);
    sendSuccess(res, { message: 'Verification claimed', data });
  }),
);

adminVerificationsRouter.post(
  '/agent-verifications/:id/approve',
  validate(adminVerificationIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await verificationService.approveVerification(adminContext(req), id);
    sendSuccess(res, { message: 'Verification approved', data });
  }),
);

adminVerificationsRouter.post(
  '/agent-verifications/:id/reject',
  validate(adminVerificationIdParamsSchema, 'params'),
  validate(adminVerificationRejectSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<AdminVerificationRejectInput>(req, 'body');
    const data = await verificationService.rejectVerification(adminContext(req), id, body);
    sendSuccess(res, { message: 'Verification rejected', data });
  }),
);

adminVerificationsRouter.post(
  '/agent-verifications/:id/request-info',
  validate(adminVerificationIdParamsSchema, 'params'),
  validate(adminVerificationInfoSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<AdminVerificationInfoInput>(req, 'body');
    const data = await verificationService.requestVerificationInfo(adminContext(req), id, body);
    sendSuccess(res, { message: 'Information requested', data });
  }),
);

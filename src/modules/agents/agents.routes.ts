import { Router } from 'express';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getValidated } from '../../shared/validators/request.js';
import { validate } from '../../shared/middleware/validate.js';
import { authenticate, requireCustomer, requireRole } from '../../shared/middleware/auth.js';
import { documentUpload, getUploadedFile } from '../../shared/middleware/upload.js';
import * as agentsService from './agents.service.js';
import {
  agentIdParamsSchema,
  agentListingsQuerySchema,
  agentsQuerySchema,
  documentIdParamsSchema,
  personalDetailsSchema,
  updateAgentProfileSchema,
  verificationDocumentSchema,
} from './agents.validation.js';
import type {
  AgentListingsQuery,
  AgentsQuery,
  PersonalDetailsInput,
  UpdateAgentProfileInput,
} from './agents.validation.js';

export const agentsRouter = Router();

agentsRouter.get(
  '/',
  authenticate,
  validate(agentsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AgentsQuery>(req, 'query');
    const { items, meta } = await agentsService.listAgents(query);
    sendSuccess(res, { message: 'Agents retrieved', data: items, meta });
  }),
);

agentsRouter.get(
  '/me',
  authenticate,
  requireRole('AGENT'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const data = await agentsService.getMyAgentProfile(auth.userId);
    sendSuccess(res, { message: 'Agent profile retrieved', data });
  }),
);

agentsRouter.patch(
  '/me',
  authenticate,
  requireRole('AGENT'),
  validate(updateAgentProfileSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const body = getValidated<UpdateAgentProfileInput>(req, 'body');
    const data = await agentsService.updateMyAgentProfile(auth.userId, body);
    sendSuccess(res, { message: 'Agent profile updated', data });
  }),
);

agentsRouter.get(
  '/verification',
  authenticate,
  requireRole('AGENT'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const data = await agentsService.getMyVerification(auth.userId);
    sendSuccess(res, { message: 'Verification retrieved', data });
  }),
);

agentsRouter.put(
  '/verification/personal-details',
  authenticate,
  requireRole('AGENT'),
  validate(personalDetailsSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const body = getValidated<PersonalDetailsInput>(req, 'body');
    const data = await agentsService.savePersonalDetails(auth.userId, body);
    sendSuccess(res, { message: 'Verification details saved', data });
  }),
);

agentsRouter.post(
  '/verification/documents',
  authenticate,
  requireRole('AGENT'),
  documentUpload,
  validate(verificationDocumentSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { type } = getValidated<{ type: string }>(req, 'body');
    const file = getUploadedFile((req.files ?? []) as Express.Multer.File[], 'file');
    const data = await agentsService.addVerificationDocument(auth.userId, type, file);
    sendSuccess(res, { statusCode: 201, message: 'Document uploaded', data });
  }),
);

agentsRouter.delete(
  '/verification/documents/:docId',
  authenticate,
  requireRole('AGENT'),
  validate(documentIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { docId } = getValidated<{ docId: string }>(req, 'params');
    const data = await agentsService.deleteVerificationDocument(auth.userId, docId);
    sendSuccess(res, { message: 'Document removed', data });
  }),
);

agentsRouter.post(
  '/verification/submit',
  authenticate,
  requireRole('AGENT'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const data = await agentsService.submitVerification(auth.userId);
    sendSuccess(res, { message: 'Verification submitted', data });
  }),
);

agentsRouter.post(
  '/verification/resubmit',
  authenticate,
  requireRole('AGENT'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const data = await agentsService.resubmitVerification(auth.userId);
    sendSuccess(res, { message: 'Verification resubmitted', data });
  }),
);

agentsRouter.get(
  '/:id/listings',
  authenticate,
  validate(agentIdParamsSchema, 'params'),
  validate(agentListingsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const query = getValidated<AgentListingsQuery>(req, 'query');
    const { items, meta } = await agentsService.getAgentListings(id, query);
    sendSuccess(res, { message: 'Agent listings retrieved', data: items, meta });
  }),
);

agentsRouter.get(
  '/:id',
  authenticate,
  validate(agentIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await agentsService.getAgentProfile(id);
    sendSuccess(res, { message: 'Agent profile retrieved', data });
  }),
);

import { Router } from 'express';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { authenticate } from '../../shared/middleware/auth.js';
import { listBanks } from './banks.service.js';

export const banksRouter = Router();

banksRouter.get(
  '/',
  authenticate,
  asyncHandler(async (_req, res) => {
    const banks = await listBanks();
    sendSuccess(res, { message: 'Banks retrieved', data: banks });
  }),
);

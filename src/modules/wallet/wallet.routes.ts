import { Router } from 'express';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getValidated } from '../../shared/validators/request.js';
import { validate } from '../../shared/middleware/validate.js';
import { authenticate, requireCustomer, requireRole } from '../../shared/middleware/auth.js';
import * as walletService from './wallet.service.js';
import {
  createPayoutAccountSchema,
  createWithdrawalSchema,
  payoutAccountIdParamsSchema,
  resolvePayoutAccountSchema,
  setWalletPinSchema,
  walletTransactionIdParamsSchema,
  walletTransactionsQuerySchema,
  withdrawalIdParamsSchema,
} from './wallet.validation.js';
import type {
  CreatePayoutAccountInput,
  CreateWithdrawalInput,
  ResolvePayoutAccountInput,
  SetWalletPinInput,
  WalletTransactionsQuery,
} from './wallet.validation.js';

export const walletRouter = Router();

walletRouter.use(authenticate, requireRole('AGENT'));

walletRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const data = await walletService.getWallet(auth.userId);
    sendSuccess(res, { message: 'Wallet retrieved', data });
  }),
);

walletRouter.get(
  '/transactions',
  validate(walletTransactionsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const query = getValidated<WalletTransactionsQuery>(req, 'query');
    const { items, meta } = await walletService.listWalletTransactions(auth.userId, query);
    sendSuccess(res, { message: 'Wallet transactions retrieved', data: items, meta });
  }),
);

walletRouter.get(
  '/transactions/:id',
  validate(walletTransactionIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await walletService.getWalletTransaction(auth.userId, id);
    sendSuccess(res, { message: 'Wallet transaction retrieved', data });
  }),
);

walletRouter.post(
  '/pin',
  validate(setWalletPinSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const body = getValidated<SetWalletPinInput>(req, 'body');
    const data = await walletService.setWithdrawalPin(auth.userId, body);
    sendSuccess(res, { message: 'Withdrawal PIN saved', data });
  }),
);

walletRouter.get(
  '/payout-accounts',
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const data = await walletService.listPayoutAccounts(auth.userId);
    sendSuccess(res, { message: 'Payout accounts retrieved', data });
  }),
);

walletRouter.post(
  '/payout-accounts/resolve',
  validate(resolvePayoutAccountSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<ResolvePayoutAccountInput>(req, 'body');
    const data = await walletService.resolvePayoutAccount(body);
    sendSuccess(res, { message: 'Account resolved', data });
  }),
);

walletRouter.post(
  '/payout-accounts',
  validate(createPayoutAccountSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const body = getValidated<CreatePayoutAccountInput>(req, 'body');
    const data = await walletService.createPayoutAccount(auth.userId, body);
    sendSuccess(res, { statusCode: 201, message: 'Payout account saved', data });
  }),
);

walletRouter.patch(
  '/payout-accounts/:id/primary',
  validate(payoutAccountIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await walletService.setPrimaryPayoutAccount(auth.userId, id);
    sendSuccess(res, { message: 'Primary payout account updated', data });
  }),
);

walletRouter.delete(
  '/payout-accounts/:id',
  validate(payoutAccountIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await walletService.deletePayoutAccount(auth.userId, id);
    sendSuccess(res, { message: 'Payout account removed', data });
  }),
);

walletRouter.post(
  '/withdrawals',
  validate(createWithdrawalSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const body = getValidated<CreateWithdrawalInput>(req, 'body');
    const data = await walletService.createWithdrawal(auth.userId, body);
    sendSuccess(res, { statusCode: 201, message: 'Withdrawal requested', data });
  }),
);

walletRouter.get(
  '/withdrawals/:id',
  validate(withdrawalIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await walletService.getWithdrawal(auth.userId, id);
    sendSuccess(res, { message: 'Withdrawal retrieved', data });
  }),
);

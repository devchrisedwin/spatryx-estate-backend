import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getValidated } from '../../shared/validators/request.js';
import { validate } from '../../shared/middleware/validate.js';
import { authenticateAdmin, requireAdminRole } from '../../shared/middleware/auth.js';
import { adminContext } from './admin.helpers.js';
import * as financeService from './admin-finance.service.js';
import {
  adminEntityIdParamsSchema,
  adminEscrowQuerySchema,
  adminLedgerQuerySchema,
  adminPaymentsQuerySchema,
  adminReconciliationQuerySchema,
  adminRefundPaymentSchema,
  adminRejectWithdrawalSchema,
  adminWalletAdjustmentSchema,
  adminWithdrawalsQuerySchema,
} from './admin.validation.js';
import type {
  AdminEscrowQuery,
  AdminLedgerQuery,
  AdminPaymentsQuery,
  AdminReconciliationQuery,
  AdminRefundPaymentInput,
  AdminRejectWithdrawalInput,
  AdminWalletAdjustmentInput,
  AdminWithdrawalsQuery,
} from './admin.validation.js';

export const adminFinanceRouter = Router();

adminFinanceRouter.use(authenticateAdmin, requireAdminRole('SUPER_ADMIN', 'FINANCE'));

adminFinanceRouter.get(
  '/payments',
  validate(adminPaymentsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminPaymentsQuery>(req, 'query');
    const { items, meta } = await financeService.listPayments(query);
    sendSuccess(res, { message: 'Payments retrieved', data: items, meta });
  }),
);

adminFinanceRouter.get(
  '/payments/:id',
  validate(adminEntityIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await financeService.getPaymentDetail(id);
    sendSuccess(res, { message: 'Payment retrieved', data });
  }),
);

adminFinanceRouter.post(
  '/payments/:id/refund',
  validate(adminEntityIdParamsSchema, 'params'),
  validate(adminRefundPaymentSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<AdminRefundPaymentInput>(req, 'body');
    const data = await financeService.refundPayment(adminContext(req), id, body);
    sendSuccess(res, { message: 'Payment refund processed', data });
  }),
);

adminFinanceRouter.post(
  '/payments/:id/reverify',
  validate(adminEntityIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await financeService.reverifyPayment(adminContext(req), id);
    sendSuccess(res, { message: 'Payment re-verified', data });
  }),
);

adminFinanceRouter.get(
  '/escrow',
  validate(adminEscrowQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminEscrowQuery>(req, 'query');
    const { items, meta } = await financeService.listEscrow(query);
    sendSuccess(res, { message: 'Escrow records retrieved', data: items, meta });
  }),
);

adminFinanceRouter.get(
  '/withdrawals',
  validate(adminWithdrawalsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminWithdrawalsQuery>(req, 'query');
    const { items, meta } = await financeService.listWithdrawals(query);
    sendSuccess(res, { message: 'Withdrawals retrieved', data: items, meta });
  }),
);

adminFinanceRouter.get(
  '/withdrawals/:id',
  validate(adminEntityIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await financeService.getWithdrawalDetail(id);
    sendSuccess(res, { message: 'Withdrawal retrieved', data });
  }),
);

adminFinanceRouter.post(
  '/withdrawals/:id/approve',
  validate(adminEntityIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await financeService.approveWithdrawal(adminContext(req), id);
    sendSuccess(res, { message: 'Withdrawal approved', data });
  }),
);

adminFinanceRouter.post(
  '/withdrawals/:id/reject',
  validate(adminEntityIdParamsSchema, 'params'),
  validate(adminRejectWithdrawalSchema),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const body = getValidated<AdminRejectWithdrawalInput>(req, 'body');
    const data = await financeService.rejectWithdrawal(adminContext(req), id, body);
    sendSuccess(res, { message: 'Withdrawal rejected', data });
  }),
);

adminFinanceRouter.post(
  '/withdrawals/:id/retry',
  validate(adminEntityIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { id } = getValidated<{ id: string }>(req, 'params');
    const data = await financeService.retryWithdrawal(adminContext(req), id);
    sendSuccess(res, { message: 'Withdrawal retry initiated', data });
  }),
);

adminFinanceRouter.get(
  '/wallets/:userId',
  validate(z.object({ userId: z.uuid() }), 'params'),
  asyncHandler(async (req, res) => {
    const { userId } = getValidated<{ userId: string }>(req, 'params');
    const data = await financeService.getWallet(userId);
    sendSuccess(res, { message: 'Wallet retrieved', data });
  }),
);

adminFinanceRouter.post(
  '/wallets/:userId/credit',
  validate(z.object({ userId: z.uuid() }), 'params'),
  validate(adminWalletAdjustmentSchema),
  asyncHandler(async (req, res) => {
    const { userId } = getValidated<{ userId: string }>(req, 'params');
    const body = getValidated<AdminWalletAdjustmentInput>(req, 'body');
    const data = await financeService.creditWallet(adminContext(req), userId, body);
    sendSuccess(res, { statusCode: 201, message: 'Wallet credited', data });
  }),
);

adminFinanceRouter.post(
  '/wallets/:userId/debit',
  validate(z.object({ userId: z.uuid() }), 'params'),
  validate(adminWalletAdjustmentSchema),
  asyncHandler(async (req, res) => {
    const { userId } = getValidated<{ userId: string }>(req, 'params');
    const body = getValidated<AdminWalletAdjustmentInput>(req, 'body');
    const data = await financeService.debitWallet(adminContext(req), userId, body);
    sendSuccess(res, { statusCode: 201, message: 'Wallet debited', data });
  }),
);

adminFinanceRouter.get(
  '/ledger',
  validate(adminLedgerQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminLedgerQuery>(req, 'query');
    const { items, meta } = await financeService.listLedger(query);
    sendSuccess(res, { message: 'Ledger retrieved', data: items, meta });
  }),
);

adminFinanceRouter.get(
  '/settlements/reconciliation',
  validate(adminReconciliationQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = getValidated<AdminReconciliationQuery>(req, 'query');
    const data = await financeService.reconciliation(query);
    sendSuccess(res, { message: 'Reconciliation retrieved', data });
  }),
);



import { z } from 'zod';

const pinSchema = z.string().regex(/^\d{4,6}$/, 'PIN must be 4 to 6 digits');

export const walletTransactionsQuerySchema = z.object({
  type: z.enum(['all', 'earnings', 'payouts']).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const walletTransactionIdParamsSchema = z.object({ id: z.uuid() });
export const payoutAccountIdParamsSchema = z.object({ id: z.uuid() });
export const withdrawalIdParamsSchema = z.object({ id: z.uuid() });

export const setWalletPinSchema = z.object({
  pin: pinSchema,
  currentPin: pinSchema.optional(),
});

export const resolvePayoutAccountSchema = z.object({
  bankCode: z.string().trim().min(2).max(10),
  accountNumber: z.string().trim().regex(/^\d{10}$/, 'Account number must be 10 digits'),
});

export const createPayoutAccountSchema = resolvePayoutAccountSchema.extend({
  accountName: z.string().trim().min(2).max(160).optional(),
});

export const createWithdrawalSchema = z.object({
  amountKobo: z.coerce.number().int().positive(),
  payoutAccountId: z.uuid(),
  pin: pinSchema,
});

export type WalletTransactionsQuery = z.infer<typeof walletTransactionsQuerySchema>;
export type SetWalletPinInput = z.infer<typeof setWalletPinSchema>;
export type ResolvePayoutAccountInput = z.infer<typeof resolvePayoutAccountSchema>;
export type CreatePayoutAccountInput = z.infer<typeof createPayoutAccountSchema>;
export type CreateWithdrawalInput = z.infer<typeof createWithdrawalSchema>;

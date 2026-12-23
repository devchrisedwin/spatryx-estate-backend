import { z } from 'zod';

export const PAYMENT_INTENTS = [
  'subscription',
  'listing_fee',
  'listing_credit',
  'service',
  'deal_commission',
] as const;

export const initializePaymentSchema = z.object({
  purpose: z.enum(PAYMENT_INTENTS),
  targetId: z.uuid().optional(),
  paymentMethodId: z.uuid().optional(),
});

export const paymentReferenceParamsSchema = z.object({
  reference: z.string().trim().min(3).max(160),
});

export const paymentIdParamsSchema = z.object({ id: z.uuid() });

export const paymentMethodIdParamsSchema = z.object({ id: z.uuid() });

export const paymentListQuerySchema = z.object({
  purpose: z.string().trim().max(40).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export type InitializePaymentInput = z.infer<typeof initializePaymentSchema>;
export type PaymentListQuery = z.infer<typeof paymentListQuerySchema>;

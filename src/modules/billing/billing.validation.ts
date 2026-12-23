import { z } from 'zod';

export const subscriptionCheckoutSchema = z.object({
  planId: z.uuid(),
});

export const updateSubscriptionSchema = z.object({
  autoRenew: z.boolean(),
});

export const creditCheckoutSchema = z.object({
  packageId: z.uuid(),
  listingId: z.uuid().optional(),
});

export const creditHistoryQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export type SubscriptionCheckoutInput = z.infer<typeof subscriptionCheckoutSchema>;
export type UpdateSubscriptionInput = z.infer<typeof updateSubscriptionSchema>;
export type CreditCheckoutInput = z.infer<typeof creditCheckoutSchema>;
export type CreditHistoryQuery = z.infer<typeof creditHistoryQuerySchema>;

import { z } from 'zod';

const DEAL_STATUSES = [
  'submitted',
  'buyer_confirmed',
  'paid_escrow',
  'handover_confirmed',
  'commission_pending',
  'commission_released',
  'declined',
  'cancelled',
  'disputed',
  'refunded',
] as const;

export const dealIdParamsSchema = z.object({ id: z.uuid() });

export const dealListQuerySchema = z.object({
  status: z.enum(DEAL_STATUSES).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const createDealSchema = z.object({
  listingId: z.uuid().optional(),
  dealType: z.enum(['sale', 'let']),
  finalPriceKobo: z.coerce.bigint().positive(),
  buyerUserId: z.uuid(),
  notes: z.string().trim().max(2000).optional(),
});

export const declineDealSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

export const disputeDealSchema = z.object({
  reason: z.string().trim().min(3).max(200),
  evidence: z.string().trim().max(4000).optional(),
  evidenceUrls: z.array(z.url()).max(10).optional(),
});

export type CreateDealInput = z.infer<typeof createDealSchema>;
export type DealListQuery = z.infer<typeof dealListQuerySchema>;
export type DeclineDealInput = z.infer<typeof declineDealSchema>;
export type DisputeDealInput = z.infer<typeof disputeDealSchema>;

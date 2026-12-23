import { z } from 'zod';

const SERVICE_REQUEST_STATUSES = [
  'awaiting_payment',
  'paid',
  'consultation',
  'field_work',
  'report_delivered',
  'completed',
  'disputed',
  'cancelled',
  'refunded',
] as const;

export const serviceRefParamsSchema = z.object({ id: z.string().trim().min(1).max(200) });
export const serviceRequestIdParamsSchema = z.object({ id: z.uuid() });

export const createServiceRequestSchema = z.object({
  listingId: z.uuid().optional(),
  propertyAddress: z.string().trim().max(300).optional(),
  notes: z.string().trim().max(2000).optional(),
  contactPhone: z.string().trim().min(7).max(20),
  preferredDate: z.coerce.date().optional(),
  stateId: z.uuid().optional(),
  lgaId: z.uuid().optional(),
});

export const serviceRequestListQuerySchema = z.object({
  status: z.enum(SERVICE_REQUEST_STATUSES).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const disputeServiceRequestSchema = z.object({
  reason: z.string().trim().min(3).max(200),
  evidence: z.string().trim().max(4000).optional(),
  evidenceUrls: z.array(z.url()).max(10).optional(),
});

export const reviewServiceRequestSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  comment: z.string().trim().max(1000).optional(),
});

export type CreateServiceRequestInput = z.infer<typeof createServiceRequestSchema>;
export type ServiceRequestListQuery = z.infer<typeof serviceRequestListQuerySchema>;
export type DisputeServiceRequestInput = z.infer<typeof disputeServiceRequestSchema>;
export type ReviewServiceRequestInput = z.infer<typeof reviewServiceRequestSchema>;

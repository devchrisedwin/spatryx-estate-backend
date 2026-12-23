import { z } from 'zod';

const INCIDENT_STATUSES = ['UNRESOLVED', 'RESOLVED'] as const;
const INCIDENT_RESOLUTION_TYPES = ['SELF_RESOLVED', 'TECHNICALLY_RESOLVED'] as const;
const INCIDENT_SEVERITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
const INCIDENT_CATEGORIES = [
  'INTERNAL',
  'VALIDATION',
  'AUTH',
  'PERMISSION',
  'NOT_FOUND',
  'CONFLICT',
  'RATE_LIMIT',
  'EXTERNAL',
  'DATABASE',
] as const;

export const incidentListQuerySchema = z.object({
  status: z.enum(INCIDENT_STATUSES).optional(),
  resolutionType: z.enum(INCIDENT_RESOLUTION_TYPES).optional(),
  severity: z.enum(INCIDENT_SEVERITIES).optional(),
  category: z.enum(INCIDENT_CATEGORIES).optional(),
  q: z.string().trim().max(120).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const incidentIdParamsSchema = z.object({ id: z.uuid() });

export const incidentResolveSchema = z.object({
  note: z.string().trim().min(3).max(1000),
});

export type IncidentListQuery = z.infer<typeof incidentListQuerySchema>;
export type IncidentResolveInput = z.infer<typeof incidentResolveSchema>;

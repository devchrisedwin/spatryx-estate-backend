import { z } from 'zod';

export const agentsQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const agentIdParamsSchema = z.object({ id: z.uuid() });

export const updateAgentProfileSchema = z.object({
  firstName: z.string().trim().min(1).max(80).optional(),
  lastName: z.string().trim().min(1).max(80).optional(),
  displayName: z.string().trim().min(2).max(120).optional(),
  bio: z.string().trim().max(1000).optional(),
  agencyName: z.string().trim().max(160).optional(),
  licenseNumber: z.string().trim().max(80).optional(),
  yearsOfExperience: z.coerce.number().int().min(0).max(80).optional(),
});

export type AgentsQuery = z.infer<typeof agentsQuerySchema>;
export type UpdateAgentProfileInput = z.infer<typeof updateAgentProfileSchema>;

export const VERIFICATION_DOCUMENT_TYPES = [
  'government_id',
  'proof_of_address',
  'selfie',
  'business_registration',
  'other',
] as const;

export const personalDetailsSchema = z.object({
  legalName: z.string().trim().min(2).max(160),
  phone: z.string().trim().min(7).max(20),
  residentialAddress: z.string().trim().min(5).max(300),
  officeAddress: z.string().trim().max(300).optional(),
  idType: z.string().trim().max(60).optional(),
  idNumber: z.string().trim().max(60).optional(),
  agencyName: z.string().trim().max(160).optional(),
  licenseNumber: z.string().trim().max(80).optional(),
  yearsOfExperience: z.coerce.number().int().min(0).max(80).optional(),
});

export const verificationDocumentSchema = z.object({
  type: z.enum(VERIFICATION_DOCUMENT_TYPES),
});

export const documentIdParamsSchema = z.object({ docId: z.uuid() });

export const agentListingsQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export type PersonalDetailsInput = z.infer<typeof personalDetailsSchema>;
export type AgentListingsQuery = z.infer<typeof agentListingsQuerySchema>;

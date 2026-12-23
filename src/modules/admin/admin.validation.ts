import { z } from 'zod';

const ADMIN_ROLES = [
  'SUPER_ADMIN',
  'VERIFICATION_OFFICER',
  'SUPPORT_AGENT',
  'FINANCE',
  'CONTENT_MANAGER',
  'OPERATIONS',
] as const;

const ADMIN_STATUSES = ['ACTIVE', 'SUSPENDED', 'DISABLED'] as const;
const ACCOUNT_STATUSES = ['ACTIVE', 'PENDING', 'SUSPENDED', 'DELETED', 'ANONYMIZED'] as const;
const VERIFICATION_STATUSES = ['UNVERIFIED', 'PENDING', 'APPROVED', 'REJECTED', 'NEEDS_MORE_INFO'] as const;

export const adminPaginationQuerySchema = z.object({
  page: z.coerce
    .number()
    .int()
    .positive()
    .default(1)
    .describe('Page number (1-based). Defaults to 1.'),
  limit: z.coerce
    .number()
    .int()
    .positive()
    .max(100)
    .default(20)
    .describe('Items per page (max 100). Defaults to 20.'),
});

export type AdminPaginationQuery = z.infer<typeof adminPaginationQuerySchema>;

export const adminLoginSchema = z.object({
  email: z.email(),
  password: z.string().min(8).max(200),
});

export const adminEntityIdParamsSchema = z.object({ id: z.uuid() });
export const adminVerificationIdParamsSchema = z.object({ id: z.uuid() });

export const adminVerify2faSchema = z.object({
  challengeId: z.uuid(),
  code: z.string().trim().min(4).max(8),
});

export const adminRefreshSchema = z.object({
  refreshToken: z.string().trim().min(10),
});

export const adminLogoutSchema = z.object({
  refreshToken: z.string().trim().min(10).optional(),
});

export const adminChangePasswordSchema = z.object({
  currentPassword: z.string().min(8).max(200),
  newPassword: z.string().min(8).max(200),
});

export const adminStaffQuerySchema = z.object({
  role: z.enum(ADMIN_ROLES).optional(),
  status: z.enum(ADMIN_STATUSES).optional(),
  q: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const createStaffSchema = z.object({
  email: z.email(),
  password: z.string().min(8).max(200),
  role: z.enum(ADMIN_ROLES),
  firstName: z.string().trim().max(80).optional(),
  lastName: z.string().trim().max(80).optional(),
});

export const updateStaffSchema = z
  .object({
    role: z.enum(ADMIN_ROLES).optional(),
    status: z.enum(ADMIN_STATUSES).optional(),
  })
  .refine((value) => value.role !== undefined || value.status !== undefined, {
    message: 'At least one field is required',
  });

export const auditLogQuerySchema = z.object({
  actorId: z.uuid().optional(),
  entityType: z.string().trim().max(80).optional(),
  action: z.string().trim().max(120).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const adminUsersQuerySchema = z.object({
  role: z.enum(['BUYER', 'AGENT']).optional(),
  status: z.enum(ACCOUNT_STATUSES).optional(),
  q: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const adminUserStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED', 'DELETED']),
  reason: z.string().trim().max(500).optional(),
});

export const adminAgentsQuerySchema = z.object({
  verification: z.enum(VERIFICATION_STATUSES).optional(),
  premium: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const adminAgentBadgesSchema = z
  .object({
    verified: z.boolean().optional(),
    premium: z.boolean().optional(),
    notes: z.string().trim().max(500).optional(),
  })
  .refine((value) => value.verified !== undefined || value.premium !== undefined, {
    message: 'At least one badge is required',
  });

export const adminVerificationQuerySchema = z.object({
  status: z.enum(VERIFICATION_STATUSES).default('PENDING'),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const adminVerificationRejectSchema = z.object({
  reason: z.string().trim().min(3).max(500),
  documentIds: z.array(z.uuid()).max(20).optional(),
});

export const adminVerificationInfoSchema = z.object({
  message: z.string().trim().min(3).max(1000),
  documentIds: z.array(z.uuid()).max(20).optional(),
});

export const adminReportQuerySchema = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  groupBy: z.enum(['day', 'month']).default('day'),
});

export const adminReportExportSchema = z.object({
  type: z.enum(['revenue', 'users-growth', 'listings', 'services', 'deals']),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  groupBy: z.enum(['day', 'month']).default('day'),
});

export type AdminLoginInput = z.infer<typeof adminLoginSchema>;
export type AdminVerify2faInput = z.infer<typeof adminVerify2faSchema>;
export type AdminChangePasswordInput = z.infer<typeof adminChangePasswordSchema>;
export type AdminStaffQuery = z.infer<typeof adminStaffQuerySchema>;
export type CreateStaffInput = z.infer<typeof createStaffSchema>;
export type UpdateStaffInput = z.infer<typeof updateStaffSchema>;
export type AuditLogQuery = z.infer<typeof auditLogQuerySchema>;
export type AdminUsersQuery = z.infer<typeof adminUsersQuerySchema>;
export type AdminUserStatusInput = z.infer<typeof adminUserStatusSchema>;
export type AdminAgentsQuery = z.infer<typeof adminAgentsQuerySchema>;
export type AdminAgentBadgesInput = z.infer<typeof adminAgentBadgesSchema>;
export type AdminVerificationQuery = z.infer<typeof adminVerificationQuerySchema>;
export type AdminVerificationRejectInput = z.infer<typeof adminVerificationRejectSchema>;
export type AdminVerificationInfoInput = z.infer<typeof adminVerificationInfoSchema>;
export type AdminReportQuery = z.infer<typeof adminReportQuerySchema>;
export type AdminReportExportInput = z.infer<typeof adminReportExportSchema>;

const LISTING_STATUSES = [
  'draft',
  'pending_review',
  'published',
  'rejected',
  'expired',
  'archived',
  'sold',
  'rented',
  'delisted',
] as const;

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

export const adminListingsQuerySchema = z.object({
  status: z.enum(LISTING_STATUSES).optional(),
  q: z.string().trim().max(120).optional(),
  agentId: z.uuid().optional(),
  state: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const adminListingRejectSchema = z.object({
  reason: z.string().trim().min(3).max(1000),
});

export const adminListingVerifySchema = z.object({
  level: z.enum(['verified', 'fully_verified']),
  notes: z.string().trim().max(1000).optional(),
});

export const adminListingFeatureSchema = z.object({
  featured: z.boolean(),
  until: z.coerce.date().optional(),
});

export const adminListingStatusSchema = z.object({
  status: z.enum(['active', 'inactive', 'suspended', 'expired']),
  reason: z.string().trim().max(500).optional(),
});

export const adminReportListQuerySchema = z.object({
  status: z.string().trim().max(30).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const adminListingReportResolveSchema = z.object({
  action: z.enum(['resolve', 'dismiss']),
  note: z.string().trim().max(1000).optional(),
});

export const adminConversationReportResolveSchema = z.object({
  action: z.enum(['resolve', 'warn', 'ban', 'dismiss']),
  note: z.string().trim().max(1000).optional(),
});

export const adminServicesQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  categoryId: z.uuid().optional(),
  isActive: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

const serviceInclusionsSchema = z.array(z.string().trim().min(1).max(200)).max(30);
const serviceProcessStepsSchema = z
  .array(
    z.object({
      title: z.string().trim().min(1).max(120),
      description: z.string().trim().max(500).optional(),
    }),
  )
  .max(20);

export const createServiceSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(140)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be kebab-case')
    .optional(),
  summary: z.string().trim().max(300).optional(),
  description: z.string().trim().max(4000).optional(),
  iconUrl: z.url().optional(),
  inclusions: serviceInclusionsSchema.optional(),
  processSteps: serviceProcessStepsSchema.optional(),
  basePriceKobo: z.coerce.bigint().positive(),
  currency: z.string().trim().length(3).optional(),
  unit: z.string().trim().max(60).optional(),
  categoryId: z.uuid().optional(),
  isActive: z.boolean().optional(),
});

export const updateServiceSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    summary: z.string().trim().max(300).nullable().optional(),
    description: z.string().trim().max(4000).nullable().optional(),
    iconUrl: z.url().nullable().optional(),
    inclusions: serviceInclusionsSchema.nullable().optional(),
    processSteps: serviceProcessStepsSchema.nullable().optional(),
    basePriceKobo: z.coerce.bigint().positive().optional(),
    currency: z.string().trim().length(3).optional(),
    unit: z.string().trim().max(60).nullable().optional(),
    categoryId: z.uuid().nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'At least one field is required' });

export const adminServicePriceSchema = z.object({
  priceKobo: z.coerce.bigint().positive(),
  reason: z.string().trim().min(3).max(500),
  effectiveFrom: z.coerce.date().optional(),
});

export const adminServiceRequestsQuerySchema = z.object({
  status: z.enum(SERVICE_REQUEST_STATUSES).optional(),
  serviceId: z.uuid().optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const adminServiceRequestPriceSchema = z.object({
  agreedPriceKobo: z.coerce.bigint().positive(),
  reason: z.string().trim().min(3).max(500),
});

export const adminAssignProviderSchema = z.object({
  providerId: z.uuid(),
});

export const adminServiceRequestStatusSchema = z.object({
  status: z.enum(SERVICE_REQUEST_STATUSES),
  note: z.string().trim().max(1000).optional(),
});

export const adminDeliverableSchema = z.object({
  note: z.string().trim().max(1000).optional(),
});

export const adminEscrowReleaseSchema = z.object({
  notes: z.string().trim().max(1000).optional(),
});

export const adminEscrowRefundSchema = z.object({
  amountKobo: z.coerce.bigint().positive().optional(),
  reason: z.string().trim().min(3).max(1000),
});

export const adminDisputesQuerySchema = z.object({
  type: z.enum(['service', 'deal']).optional(),
  status: z.enum(['OPEN', 'UNDER_REVIEW', 'RESOLVED', 'REJECTED', 'ESCALATED']).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const adminResolveDisputeSchema = z.object({
  action: z.enum(['release', 'refund', 'partial']),
  notes: z.string().trim().min(3).max(2000),
  amountKobo: z.coerce.bigint().positive().optional(),
});

export const adminServiceProvidersQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  isActive: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const adminCreateProviderSchema = z.object({
  userId: z.uuid().optional(),
  businessName: z.string().trim().min(2).max(160),
  description: z.string().trim().max(2000).optional(),
  verificationStatus: z.enum(['UNVERIFIED', 'PENDING', 'APPROVED', 'REJECTED', 'NEEDS_MORE_INFO']).optional(),
});

export const adminUpdateProviderSchema = z
  .object({
    businessName: z.string().trim().min(2).max(160).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    isActive: z.boolean().optional(),
    verificationStatus: z.enum(['UNVERIFIED', 'PENDING', 'APPROVED', 'REJECTED', 'NEEDS_MORE_INFO']).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'At least one field is required' });

export type AdminListingsQuery = z.infer<typeof adminListingsQuerySchema>;
export type AdminListingRejectInput = z.infer<typeof adminListingRejectSchema>;
export type AdminListingVerifyInput = z.infer<typeof adminListingVerifySchema>;
export type AdminListingFeatureInput = z.infer<typeof adminListingFeatureSchema>;
export type AdminListingStatusInput = z.infer<typeof adminListingStatusSchema>;
export type AdminReportListQuery = z.infer<typeof adminReportListQuerySchema>;
export type AdminListingReportResolveInput = z.infer<typeof adminListingReportResolveSchema>;
export type AdminConversationReportResolveInput = z.infer<typeof adminConversationReportResolveSchema>;
export type AdminServicesQuery = z.infer<typeof adminServicesQuerySchema>;
export type CreateServiceInput = z.infer<typeof createServiceSchema>;
export type UpdateServiceInput = z.infer<typeof updateServiceSchema>;
export type AdminServicePriceInput = z.infer<typeof adminServicePriceSchema>;
export type AdminServiceRequestsQuery = z.infer<typeof adminServiceRequestsQuerySchema>;
export type AdminServiceRequestPriceInput = z.infer<typeof adminServiceRequestPriceSchema>;
export type AdminAssignProviderInput = z.infer<typeof adminAssignProviderSchema>;
export type AdminServiceRequestStatusInput = z.infer<typeof adminServiceRequestStatusSchema>;
export type AdminDeliverableInput = z.infer<typeof adminDeliverableSchema>;
export type AdminEscrowReleaseInput = z.infer<typeof adminEscrowReleaseSchema>;
export type AdminEscrowRefundInput = z.infer<typeof adminEscrowRefundSchema>;
export type AdminDisputesQuery = z.infer<typeof adminDisputesQuerySchema>;
export type AdminResolveDisputeInput = z.infer<typeof adminResolveDisputeSchema>;
export type AdminServiceProvidersQuery = z.infer<typeof adminServiceProvidersQuerySchema>;
export type AdminCreateProviderInput = z.infer<typeof adminCreateProviderSchema>;
export type AdminUpdateProviderInput = z.infer<typeof adminUpdateProviderSchema>;

const PLAN_INTERVALS = ['MONTHLY', 'QUARTERLY', 'YEARLY'] as const;

export const adminPlansQuerySchema = z.object({
  isActive: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const createPlanSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(140)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be kebab-case')
    .optional(),
  description: z.string().trim().max(2000).optional(),
  priceKobo: z.coerce.bigint().nonnegative(),
  currency: z.string().trim().length(3).optional(),
  interval: z.enum(PLAN_INTERVALS).optional(),
  listingLimit: z.coerce.number().int().positive().nullable().optional(),
  features: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.coerce.number().int().optional(),
});

export const updatePlanSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    priceKobo: z.coerce.bigint().nonnegative().optional(),
    currency: z.string().trim().length(3).optional(),
    interval: z.enum(PLAN_INTERVALS).optional(),
    listingLimit: z.coerce.number().int().positive().nullable().optional(),
    features: z.array(z.string().trim().min(1).max(200)).max(50).nullable().optional(),
    isActive: z.boolean().optional(),
    sortOrder: z.coerce.number().int().optional(),
    applyToExisting: z.boolean().optional(),
    syncPaystack: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'At least one field is required' });

export const adminSubscriptionsQuerySchema = z.object({
  status: z.enum(['pending', 'active', 'expired', 'cancelled']).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const adminGrantSubscriptionSchema = z.object({
  days: z.coerce.number().int().positive().max(3650),
  reason: z.string().trim().max(500).optional(),
});

export const adminCancelSubscriptionSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export const adminGrantCreditsSchema = z.object({
  userId: z.uuid(),
  count: z.coerce.number().int().positive().max(10000),
  reason: z.string().trim().min(3).max(500),
});

export const adminPromoCodesQuerySchema = z.object({
  isActive: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const createPromoCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(/^[A-Za-z0-9_-]+$/, 'Code may only contain letters, numbers, dashes and underscores'),
  discountType: z.enum(['PERCENTAGE', 'FIXED']),
  discountValue: z.coerce.number().int().positive(),
  maxUses: z.coerce.number().int().positive().nullable().optional(),
  appliesTo: z.string().trim().max(120).nullable().optional(),
  startsAt: z.coerce.date().nullable().optional(),
  expiresAt: z.coerce.date().nullable().optional(),
  isActive: z.boolean().optional(),
});

export const updatePromoCodeSchema = z
  .object({
    discountType: z.enum(['PERCENTAGE', 'FIXED']).optional(),
    discountValue: z.coerce.number().int().positive().optional(),
    maxUses: z.coerce.number().int().positive().nullable().optional(),
    appliesTo: z.string().trim().max(120).nullable().optional(),
    startsAt: z.coerce.date().nullable().optional(),
    expiresAt: z.coerce.date().nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'At least one field is required' });

export type AdminPlansQuery = z.infer<typeof adminPlansQuerySchema>;
export type CreatePlanInput = z.infer<typeof createPlanSchema>;
export type UpdatePlanInput = z.infer<typeof updatePlanSchema>;
export type AdminSubscriptionsQuery = z.infer<typeof adminSubscriptionsQuerySchema>;
export type AdminGrantSubscriptionInput = z.infer<typeof adminGrantSubscriptionSchema>;
export type AdminCancelSubscriptionInput = z.infer<typeof adminCancelSubscriptionSchema>;
export type AdminGrantCreditsInput = z.infer<typeof adminGrantCreditsSchema>;
export type AdminPromoCodesQuery = z.infer<typeof adminPromoCodesQuerySchema>;
export type CreatePromoCodeInput = z.infer<typeof createPromoCodeSchema>;
export type UpdatePromoCodeInput = z.infer<typeof updatePromoCodeSchema>;

const PAYMENT_PURPOSES = [
  'SUBSCRIPTION',
  'LISTING_CREDIT',
  'LISTING_FEE',
  'SERVICE_PAYMENT',
  'DEAL_COMMISSION',
  'VERIFICATION_FEE',
  'REFUND',
  'OTHER',
] as const;

const PAYMENT_STATUSES = [
  'PENDING',
  'PROCESSING',
  'SUCCESS',
  'FAILED',
  'ABANDONED',
  'REFUNDED',
  'PARTIALLY_REFUNDED',
] as const;

export const adminPaymentsQuerySchema = z.object({
  purpose: z.enum(PAYMENT_PURPOSES).optional(),
  status: z.enum(PAYMENT_STATUSES).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const adminRefundPaymentSchema = z.object({
  amountKobo: z.coerce.bigint().positive().optional(),
  reason: z.string().trim().min(3).max(1000),
});

export const adminEscrowQuerySchema = z.object({
  status: z.enum(['PENDING', 'FUNDED', 'HELD', 'RELEASED', 'REFUNDED', 'DISPUTED', 'CANCELLED']).optional(),
  type: z.enum(['service', 'deal']).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const adminWithdrawalsQuerySchema = z.object({
  status: z.enum(['PENDING', 'PROCESSING', 'PAID', 'FAILED', 'REJECTED', 'CANCELLED']).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const adminRejectWithdrawalSchema = z.object({
  reason: z.string().trim().min(3).max(1000),
});

export const adminWalletAdjustmentSchema = z.object({
  amountKobo: z.coerce.bigint().positive(),
  reason: z.string().trim().min(3).max(1000),
});

export const adminLedgerQuerySchema = z.object({
  type: z.enum(['CREDIT', 'DEBIT', 'HOLD', 'RELEASE', 'REFUND', 'COMMISSION', 'WITHDRAWAL', 'ADJUSTMENT']).optional(),
  direction: z.enum(['CREDIT', 'DEBIT']).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const adminReconciliationQuerySchema = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

export type AdminPaymentsQuery = z.infer<typeof adminPaymentsQuerySchema>;
export type AdminRefundPaymentInput = z.infer<typeof adminRefundPaymentSchema>;
export type AdminEscrowQuery = z.infer<typeof adminEscrowQuerySchema>;
export type AdminWithdrawalsQuery = z.infer<typeof adminWithdrawalsQuerySchema>;
export type AdminRejectWithdrawalInput = z.infer<typeof adminRejectWithdrawalSchema>;
export type AdminWalletAdjustmentInput = z.infer<typeof adminWalletAdjustmentSchema>;
export type AdminLedgerQuery = z.infer<typeof adminLedgerQuerySchema>;
export type AdminReconciliationQuery = z.infer<typeof adminReconciliationQuerySchema>;

const DEAL_STATUSES = [
  'SUBMITTED',
  'BUYER_CONFIRMED',
  'PAID_ESCROW',
  'HANDOVER_CONFIRMED',
  'COMMISSION_PENDING',
  'COMMISSION_RELEASED',
  'DECLINED',
  'CANCELLED',
  'DISPUTED',
  'REFUNDED',
] as const;

export const adminDealsQuerySchema = z.object({
  status: z.enum(DEAL_STATUSES).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const adminRejectDealSchema = z.object({
  reason: z.string().trim().min(3).max(1000),
});

export const adminAdjustCommissionSchema = z.object({
  amountKobo: z.coerce.bigint().nonnegative(),
  reason: z.string().trim().min(3).max(1000),
});

export const adminClawbackCommissionSchema = z.object({
  reason: z.string().trim().min(3).max(1000),
});

export const adminCommissionSettingsSchema = z.object({
  saleRateBps: z.coerce.number().int().min(0).max(10000),
  rentRateBps: z.coerce.number().int().min(0).max(10000),
  platformCutBps: z.coerce.number().int().min(0).max(10000),
  holdDays: z.coerce.number().int().min(0).max(365),
  referralBonusKobo: z.coerce.bigint().nonnegative(),
});

export type AdminDealsQuery = z.infer<typeof adminDealsQuerySchema>;
export type AdminRejectDealInput = z.infer<typeof adminRejectDealSchema>;
export type AdminAdjustCommissionInput = z.infer<typeof adminAdjustCommissionSchema>;
export type AdminClawbackCommissionInput = z.infer<typeof adminClawbackCommissionSchema>;
export type AdminCommissionSettingsInput = z.infer<typeof adminCommissionSettingsSchema>;

export const adminSupportConversationsQuerySchema = z.object({
  status: z.enum(['open', 'pending', 'resolved', 'closed', 'archived']).optional(),
  assignee: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const adminSupportMessageSchema = z.object({
  body: z.string().trim().min(1).max(5000),
  clientId: z.string().trim().max(120).optional(),
});

export const adminSupportAssignSchema = z.object({
  adminId: z.uuid().optional(),
});

export const adminSupportStatusSchema = z.object({
  status: z.enum(['open', 'pending', 'resolved', 'closed', 'archived']),
});

export const adminSupportMessagesQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(200).optional(),
});

export const createCannedResponseSchema = z.object({
  title: z.string().trim().min(2).max(160),
  body: z.string().trim().min(2).max(5000),
  category: z.string().trim().max(120).optional(),
  isActive: z.boolean().optional(),
});

export const updateCannedResponseSchema = createCannedResponseSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, { message: 'At least one field is required' });

export const adminArticlesQuerySchema = z.object({
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).optional(),
  q: z.string().trim().max(120).optional(),
  categoryId: z.uuid().optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const createArticleSchema = z.object({
  title: z.string().trim().min(2).max(200),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(220)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be kebab-case')
    .optional(),
  excerpt: z.string().trim().max(500).optional(),
  content: z.string().trim().min(1),
  coverImageUrl: z.url().optional(),
  categoryId: z.uuid().optional(),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).optional(),
  readTimeMinutes: z.coerce.number().int().positive().max(120).optional(),
  scheduledAt: z.coerce.date().optional(),
});

export const updateArticleSchema = z
  .object({
    title: z.string().trim().min(2).max(200).optional(),
    excerpt: z.string().trim().max(500).nullable().optional(),
    content: z.string().trim().min(1).optional(),
    coverImageUrl: z.url().nullable().optional(),
    categoryId: z.uuid().nullable().optional(),
    status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).optional(),
    readTimeMinutes: z.coerce.number().int().positive().max(120).nullable().optional(),
    scheduledAt: z.coerce.date().nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'At least one field is required' });

export const createArticleCategorySchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(140)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be kebab-case')
    .optional(),
  description: z.string().trim().max(500).optional(),
  isActive: z.boolean().optional(),
});

export const updateArticleCategorySchema = createArticleCategorySchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, { message: 'At least one field is required' });

export const adminFaqsQuerySchema = z.object({
  category: z.string().trim().max(120).optional(),
  isActive: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const createFaqSchema = z.object({
  question: z.string().trim().min(3).max(500),
  answer: z.string().trim().min(3).max(5000),
  category: z.string().trim().max(120).optional(),
  sortOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

export const updateFaqSchema = createFaqSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, { message: 'At least one field is required' });

export const upsertLegalPageSchema = z.object({
  title: z.string().trim().min(2).max(200),
  content: z.string().trim().min(1),
  isPublished: z.boolean().optional(),
});

export const adminBannersQuerySchema = z.object({
  placement: z.enum(['HOME_HERO', 'HOME_MIDDLE', 'LISTINGS_TOP', 'SIDEBAR', 'MOBILE']).optional(),
  isActive: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const createBannerSchema = z.object({
  title: z.string().trim().min(2).max(200),
  imageUrl: z.url(),
  linkUrl: z.url().optional(),
  placement: z.enum(['HOME_HERO', 'HOME_MIDDLE', 'LISTINGS_TOP', 'SIDEBAR', 'MOBILE']).optional(),
  sortOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
  startsAt: z.coerce.date().optional(),
  endsAt: z.coerce.date().optional(),
});

export const updateBannerSchema = createBannerSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, { message: 'At least one field is required' });

export type AdminSupportConversationsQuery = z.infer<typeof adminSupportConversationsQuerySchema>;
export type AdminSupportMessageInput = z.infer<typeof adminSupportMessageSchema>;
export type AdminSupportAssignInput = z.infer<typeof adminSupportAssignSchema>;
export type AdminSupportStatusInput = z.infer<typeof adminSupportStatusSchema>;
export type AdminSupportMessagesQuery = z.infer<typeof adminSupportMessagesQuerySchema>;
export type CreateCannedResponseInput = z.infer<typeof createCannedResponseSchema>;
export type UpdateCannedResponseInput = z.infer<typeof updateCannedResponseSchema>;
export type AdminArticlesQuery = z.infer<typeof adminArticlesQuerySchema>;
export type CreateArticleInput = z.infer<typeof createArticleSchema>;
export type UpdateArticleInput = z.infer<typeof updateArticleSchema>;
export type CreateArticleCategoryInput = z.infer<typeof createArticleCategorySchema>;
export type UpdateArticleCategoryInput = z.infer<typeof updateArticleCategorySchema>;
export type AdminFaqsQuery = z.infer<typeof adminFaqsQuerySchema>;
export type CreateFaqInput = z.infer<typeof createFaqSchema>;
export type UpdateFaqInput = z.infer<typeof updateFaqSchema>;
export type UpsertLegalPageInput = z.infer<typeof upsertLegalPageSchema>;
export type AdminBannersQuery = z.infer<typeof adminBannersQuerySchema>;
export type CreateBannerInput = z.infer<typeof createBannerSchema>;
export type UpdateBannerInput = z.infer<typeof updateBannerSchema>;

export const createListingCategorySchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(140)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be kebab-case')
    .optional(),
  description: z.string().trim().max(500).optional(),
  iconUrl: z.url().optional(),
  listingTypes: z.array(z.enum(['SALE', 'RENT', 'LAND', 'COMMERCIAL'])).optional(),
  parentId: z.uuid().optional(),
  sortOrder: z.coerce.number().int().optional(),
  isActive: z.boolean().optional(),
});

export const updateListingCategorySchema = createListingCategorySchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, { message: 'At least one field is required' });

export const createAmenitySchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(140)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be kebab-case')
    .optional(),
  iconUrl: z.url().optional(),
  isActive: z.boolean().optional(),
});

export const updateAmenitySchema = createAmenitySchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, { message: 'At least one field is required' });

export const updateStateAvailabilitySchema = z.object({
  isActive: z.boolean(),
});

export const createLgaSchema = z.object({
  name: z.string().trim().min(2).max(120),
});

export const updateLgaSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'At least one field is required' });

export type CreateListingCategoryInput = z.infer<typeof createListingCategorySchema>;
export type UpdateListingCategoryInput = z.infer<typeof updateListingCategorySchema>;
export type CreateAmenityInput = z.infer<typeof createAmenitySchema>;
export type UpdateAmenityInput = z.infer<typeof updateAmenitySchema>;
export type UpdateStateAvailabilityInput = z.infer<typeof updateStateAvailabilitySchema>;
export type CreateLgaInput = z.infer<typeof createLgaSchema>;
export type UpdateLgaInput = z.infer<typeof updateLgaSchema>;

const adminNotificationTypes = [
  'SYSTEM',
  'LISTING',
  'PAYMENT',
  'SUBSCRIPTION',
  'SERVICE',
  'DEAL',
  'WALLET',
  'CHAT',
  'DISPUTE',
  'ACCOUNT',
] as const;

export const adminBroadcastAudienceSchema = z.enum(['ALL', 'AGENTS', 'BUYERS', 'SEGMENT']);

export const adminBroadcastSegmentSchema = z
  .object({
    role: z.enum(['BUYER', 'AGENT']).optional(),
    stateId: z.uuid().optional(),
    verified: z.boolean().optional(),
    isPremium: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Segment cannot be empty' });

export const adminBroadcastSchema = z.object({
  title: z.string().trim().min(2).max(200),
  body: z.string().trim().min(1).max(2000),
  type: z.enum(adminNotificationTypes).optional(),
  audience: adminBroadcastAudienceSchema.optional(),
  segment: adminBroadcastSegmentSchema.optional(),
  scheduledAt: z.coerce.date().optional(),
});

export const adminSendNotificationSchema = z.object({
  userId: z.uuid(),
  title: z.string().trim().min(2).max(200),
  body: z.string().trim().min(1).max(2000),
  type: z.enum(adminNotificationTypes).optional(),
  data: z.record(z.string(), z.unknown()).optional(),
});

export const adminNotificationHistoryQuerySchema = z.object({
  status: z.enum(['SCHEDULED', 'SENT', 'CANCELLED', 'FAILED']).optional(),
  audience: adminBroadcastAudienceSchema.optional(),
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export const adminNotificationTemplateKeyParamsSchema = z.object({
  key: z.string().trim().min(1).max(120),
});

export const updateNotificationTemplateSchema = z
  .object({
    title: z.string().trim().min(2).max(200).optional(),
    body: z.string().trim().min(1).max(2000).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'At least one field is required' });

export type AdminBroadcastInput = z.infer<typeof adminBroadcastSchema>;
export type AdminSendNotificationInput = z.infer<typeof adminSendNotificationSchema>;
export type AdminNotificationHistoryQuery = z.infer<typeof adminNotificationHistoryQuerySchema>;
export type UpdateNotificationTemplateInput = z.infer<typeof updateNotificationTemplateSchema>;

export const adminAppSettingsSchema = z
  .object({
    minVersions: z
      .object({ ios: z.string().trim().min(1), android: z.string().trim().min(1) })
      .optional(),
    latestVersions: z
      .object({ ios: z.string().trim().min(1), android: z.string().trim().min(1) })
      .optional(),
    forceUpdate: z.boolean().optional(),
    maintenanceMode: z.boolean().optional(),
    maintenanceMessage: z.string().trim().max(1000).optional(),
    supportPhone: z.string().trim().max(40).optional(),
    supportEmail: z.email().optional(),
    featureFlags: z.record(z.string(), z.boolean()).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'At least one field is required' });

export const adminListingSettingsSchema = z
  .object({
    reviewFirstNListings: z.coerce.number().int().min(0).max(100).optional(),
    minPhotos: z.coerce.number().int().min(1).max(50).optional(),
    maxPhotos: z.coerce.number().int().min(1).max(50).optional(),
    listingDurationDays: z.coerce.number().int().min(1).max(365).optional(),
    featuredPriceKobo: z.coerce.number().int().min(0).optional(),
    featuredDurationDays: z.coerce.number().int().min(1).max(365).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'At least one field is required' });

export const adminPaymentSettingsSchema = z
  .object({
    escrowAutoReleaseDays: z.coerce.number().int().min(1).max(90).optional(),
    minWithdrawalKobo: z.coerce.number().int().min(0).optional(),
    approvalMode: z.enum(['AUTO', 'MANUAL']).optional(),
    paystackFeeBearer: z.enum(['CUSTOMER', 'PLATFORM', 'SUBACCOUNT']).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'At least one field is required' });

export const adminVerificationSettingsSchema = z
  .object({
    acceptedIdTypes: z.array(z.string().trim().min(1).max(80)).min(1).optional(),
    slaHours: z.coerce.number().int().min(1).max(720).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'At least one field is required' });

export const adminSmsSettingsSchema = z
  .object({
    otpLength: z.coerce.number().int().min(4).max(8).optional(),
    otpExpiryMinutes: z.coerce.number().int().min(1).max(60).optional(),
    rateLimitPerHour: z.coerce.number().int().min(1).max(100).optional(),
    provider: z.string().trim().min(1).max(80).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'At least one field is required' });

export type AdminAppSettingsInput = z.infer<typeof adminAppSettingsSchema>;
export type AdminListingSettingsInput = z.infer<typeof adminListingSettingsSchema>;
export type AdminPaymentSettingsInput = z.infer<typeof adminPaymentSettingsSchema>;
export type AdminVerificationSettingsInput = z.infer<typeof adminVerificationSettingsSchema>;
export type AdminSmsSettingsInput = z.infer<typeof adminSmsSettingsSchema>;

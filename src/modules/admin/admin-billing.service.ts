import { randomBytes } from 'node:crypto';
import { Prisma } from '../../generated/prisma/client.js';
import type { SubscriptionStatus } from '../../generated/prisma/enums.js';
import { prisma } from '../../database/prisma.js';
import { ConflictError, NotFoundError } from '../../shared/errors/index.js';
import { recordAuditLog } from '../../shared/services/audit.service.js';
import { createNotification } from '../../shared/services/notification.service.js';
import { buildPaginationMeta, resolvePagination, toPrismaPagination } from '../../shared/utils/pagination.js';
import type {
  AdminCancelSubscriptionInput,
  AdminGrantCreditsInput,
  AdminGrantSubscriptionInput,
  AdminPlansQuery,
  AdminPromoCodesQuery,
  AdminSubscriptionsQuery,
  CreatePlanInput,
  CreatePromoCodeInput,
  UpdatePlanInput,
  UpdatePromoCodeInput,
} from './admin.validation.js';
import type { AdminContext } from './admin.helpers.js';

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

const SUBSCRIPTION_STATUS_MAP: Record<string, SubscriptionStatus> = {
  pending: 'PENDING',
  active: 'ACTIVE',
  expired: 'EXPIRED',
  cancelled: 'CANCELLED',
};

const PLAN_INCLUDE = {
  _count: { select: { subscriptions: true } },
} as const;

export async function listPlans(query: AdminPlansQuery) {
  const { page, limit } = resolvePagination(query);
  const where: Prisma.SubscriptionPlanWhereInput = {
    ...(query.isActive ? { isActive: query.isActive === 'true' } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.subscriptionPlan.findMany({
      where,
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
      ...toPrismaPagination({ page, limit }),
      include: PLAN_INCLUDE,
    }),
    prisma.subscriptionPlan.count({ where }),
  ]);
  return { items, meta: buildPaginationMeta({ page, limit }, total) };
}

export async function createPlan(actor: AdminContext, input: CreatePlanInput) {
  const baseSlug = input.slug ?? slugify(input.name);
  let slug = baseSlug;
  const existing = await prisma.subscriptionPlan.findUnique({ where: { slug }, select: { id: true } });
  if (existing) {
    if (input.slug) {
      throw new ConflictError('Plan slug already exists', undefined, 'PLAN_SLUG_TAKEN');
    }
    slug = `${baseSlug}-${randomBytes(3).toString('hex')}`;
  }
  const plan = await prisma.subscriptionPlan.create({
    data: {
      name: input.name,
      slug,
      description: input.description ?? null,
      priceKobo: input.priceKobo,
      currency: input.currency ?? 'NGN',
      interval: input.interval ?? 'MONTHLY',
      listingLimit: input.listingLimit ?? null,
      features: (input.features ?? undefined) as Prisma.InputJsonValue | undefined,
      isActive: input.isActive ?? true,
      sortOrder: input.sortOrder ?? 0,
    },
    include: PLAN_INCLUDE,
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.plan.create',
    entityType: 'SubscriptionPlan',
    entityId: plan.id,
    metadata: { name: plan.name, slug: plan.slug, priceKobo: plan.priceKobo.toString() },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return plan;
}

export async function updatePlan(actor: AdminContext, planId: string, input: UpdatePlanInput) {
  const plan = await prisma.subscriptionPlan.findUnique({ where: { id: planId }, select: { id: true } });
  if (!plan) {
    throw new NotFoundError('Plan was not found', undefined, 'PLAN_NOT_FOUND');
  }
  const data: Prisma.SubscriptionPlanUncheckedUpdateInput = {
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.description !== undefined ? { description: input.description } : {}),
    ...(input.priceKobo !== undefined ? { priceKobo: input.priceKobo } : {}),
    ...(input.currency !== undefined ? { currency: input.currency } : {}),
    ...(input.interval !== undefined ? { interval: input.interval } : {}),
    ...(input.listingLimit !== undefined ? { listingLimit: input.listingLimit } : {}),
    ...(input.features !== undefined
      ? {
          features:
            input.features === null ? Prisma.DbNull : (input.features as Prisma.InputJsonValue),
        }
      : {}),
    ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
  };
  const updated = await prisma.subscriptionPlan.update({
    where: { id: plan.id },
    data,
    include: PLAN_INCLUDE,
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.plan.update',
    entityType: 'SubscriptionPlan',
    entityId: plan.id,
    metadata: {
      ...input,
      priceKobo: input.priceKobo?.toString() ?? null,
    } as Record<string, unknown>,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function listSubscriptions(query: AdminSubscriptionsQuery) {
  const { page, limit } = resolvePagination(query);
  const where: Prisma.SubscriptionWhereInput = {
    ...(query.status ? { status: SUBSCRIPTION_STATUS_MAP[query.status] } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.subscription.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      ...toPrismaPagination({ page, limit }),
      include: {
        user: {
          select: { id: true, email: true, phone: true, firstName: true, lastName: true },
        },
        plan: { select: { id: true, name: true, slug: true, priceKobo: true, interval: true } },
        payment: { select: { id: true, reference: true, status: true, amountKobo: true } },
      },
    }),
    prisma.subscription.count({ where }),
  ]);
  return { items, meta: buildPaginationMeta({ page, limit }, total) };
}

export async function grantSubscription(
  actor: AdminContext,
  subscriptionId: string,
  input: AdminGrantSubscriptionInput,
) {
  const subscription = await prisma.subscription.findUnique({
    where: { id: subscriptionId },
    select: { id: true, userId: true, currentPeriodEnd: true, currentPeriodStart: true },
  });
  if (!subscription) {
    throw new NotFoundError('Subscription was not found', undefined, 'SUBSCRIPTION_NOT_FOUND');
  }
  const now = new Date();
  const base = subscription.currentPeriodEnd && subscription.currentPeriodEnd > now
    ? subscription.currentPeriodEnd
    : now;
  const periodEnd = new Date(base.getTime() + input.days * 24 * 60 * 60 * 1000);
  const updated = await prisma.subscription.update({
    where: { id: subscription.id },
    data: {
      status: 'ACTIVE',
      currentPeriodStart: subscription.currentPeriodStart ?? now,
      currentPeriodEnd: periodEnd,
      autoRenew: true,
      cancelledAt: null,
      cancelAtPeriodEnd: false,
    },
  });
  await createNotification({
    userId: subscription.userId,
    type: 'SUBSCRIPTION',
    title: 'Subscription extended',
    body: `Your subscription was extended by ${input.days} days.`,
    data: { subscriptionId: subscription.id, periodEnd: periodEnd.toISOString() },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.subscription.grant',
    entityType: 'Subscription',
    entityId: subscription.id,
    metadata: { ...input },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function cancelSubscription(
  actor: AdminContext,
  subscriptionId: string,
  input: AdminCancelSubscriptionInput,
) {
  const subscription = await prisma.subscription.findUnique({
    where: { id: subscriptionId },
    select: { id: true, userId: true },
  });
  if (!subscription) {
    throw new NotFoundError('Subscription was not found', undefined, 'SUBSCRIPTION_NOT_FOUND');
  }
  const updated = await prisma.subscription.update({
    where: { id: subscription.id },
    data: { status: 'CANCELLED', cancelledAt: new Date(), autoRenew: false, cancelAtPeriodEnd: true },
  });
  await createNotification({
    userId: subscription.userId,
    type: 'SUBSCRIPTION',
    title: 'Subscription cancelled',
    body: `Your subscription was cancelled${input.reason ? `: ${input.reason}` : '.'}`,
    data: { subscriptionId: subscription.id },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.subscription.cancel',
    entityType: 'Subscription',
    entityId: subscription.id,
    metadata: { ...input },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function grantListingCredits(actor: AdminContext, input: AdminGrantCreditsInput) {
  const user = await prisma.user.findUnique({ where: { id: input.userId }, select: { id: true } });
  if (!user) {
    throw new NotFoundError('User was not found', undefined, 'USER_NOT_FOUND');
  }
  const latest = await prisma.listingCreditTransaction.findFirst({
    where: { userId: user.id },
    orderBy: { createdAt: 'desc' },
    select: { balanceAfter: true },
  });
  const balanceAfter = (latest?.balanceAfter ?? 0) + input.count;
  const transaction = await prisma.listingCreditTransaction.create({
    data: {
      userId: user.id,
      delta: input.count,
      reason: `Admin grant: ${input.reason}`,
      balanceAfter,
      metadata: { adminId: actor.adminId, reason: input.reason } as Prisma.InputJsonValue,
    },
  });
  await createNotification({
    userId: user.id,
    type: 'LISTING',
    title: 'Listing credits added',
    body: `${input.count} listing credit(s) were added to your account.`,
    data: { transactionId: transaction.id, balanceAfter },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.listing_credits.grant',
    entityType: 'User',
    entityId: user.id,
    metadata: { ...input },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return { userId: user.id, granted: input.count, balanceAfter, transactionId: transaction.id };
}

export async function listPromoCodes(query: AdminPromoCodesQuery) {
  const { page, limit } = resolvePagination(query);
  const where: Prisma.PromoCodeWhereInput = {
    ...(query.isActive ? { isActive: query.isActive === 'true' } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.promoCode.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      ...toPrismaPagination({ page, limit }),
      include: { _count: { select: { subscriptions: true } } },
    }),
    prisma.promoCode.count({ where }),
  ]);
  return { items, meta: buildPaginationMeta({ page, limit }, total) };
}

export async function createPromoCode(actor: AdminContext, input: CreatePromoCodeInput) {
  const code = input.code.toUpperCase();
  const existing = await prisma.promoCode.findUnique({ where: { code }, select: { id: true } });
  if (existing) {
    throw new ConflictError('Promo code already exists', undefined, 'PROMO_CODE_TAKEN');
  }
  const promo = await prisma.promoCode.create({
    data: {
      code,
      discountType: input.discountType,
      discountValue: input.discountValue,
      maxUses: input.maxUses ?? null,
      appliesTo: input.appliesTo ?? null,
      startsAt: input.startsAt ?? null,
      expiresAt: input.expiresAt ?? null,
      isActive: input.isActive ?? true,
    },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.promo_code.create',
    entityType: 'PromoCode',
    entityId: promo.id,
    metadata: { ...input, code },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return promo;
}

export async function updatePromoCode(
  actor: AdminContext,
  promoCodeId: string,
  input: UpdatePromoCodeInput,
) {
  const promo = await prisma.promoCode.findUnique({ where: { id: promoCodeId }, select: { id: true } });
  if (!promo) {
    throw new NotFoundError('Promo code was not found', undefined, 'PROMO_CODE_NOT_FOUND');
  }
  const updated = await prisma.promoCode.update({
    where: { id: promo.id },
    data: {
      ...(input.discountType !== undefined ? { discountType: input.discountType } : {}),
      ...(input.discountValue !== undefined ? { discountValue: input.discountValue } : {}),
      ...(input.maxUses !== undefined ? { maxUses: input.maxUses } : {}),
      ...(input.appliesTo !== undefined ? { appliesTo: input.appliesTo } : {}),
      ...(input.startsAt !== undefined ? { startsAt: input.startsAt } : {}),
      ...(input.expiresAt !== undefined ? { expiresAt: input.expiresAt } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.promo_code.update',
    entityType: 'PromoCode',
    entityId: promo.id,
    metadata: { ...input },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}


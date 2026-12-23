import { prisma } from '../../database/prisma.js';
import { NotFoundError } from '../../shared/errors/index.js';
import { getCreditBalance } from '../../shared/services/credit.service.js';
import { buildPaginationMeta, resolvePagination, toPrismaPagination } from '../../shared/utils/pagination.js';
import * as paymentsService from '../payments/payments.service.js';
import type { CreditHistoryQuery } from './billing.validation.js';

export async function listBillingPlans() {
  const [subscriptionPlans, creditPackages] = await prisma.$transaction([
    prisma.subscriptionPlan.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: 'asc' },
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        priceKobo: true,
        currency: true,
        interval: true,
        listingLimit: true,
        features: true,
      },
    }),
    prisma.listingCreditPackage.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: 'asc' },
      select: {
        id: true,
        name: true,
        credits: true,
        priceKobo: true,
        currency: true,
      },
    }),
  ]);

  return { subscriptionPlans, creditPackages };
}

export async function getSubscription(userId: string) {
  const subscription = await prisma.subscription.findFirst({
    where: { userId, status: { in: ['ACTIVE', 'PENDING'] } },
    orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    select: {
      id: true,
      status: true,
      currentPeriodStart: true,
      currentPeriodEnd: true,
      autoRenew: true,
      cancelAtPeriodEnd: true,
      cancelledAt: true,
      createdAt: true,
      plan: {
        select: {
          id: true,
          name: true,
          slug: true,
          priceKobo: true,
          currency: true,
          interval: true,
          listingLimit: true,
          features: true,
        },
      },
    },
  });

  const creditsRemaining = await getCreditBalance(userId);
  return { subscription, creditsRemaining };
}

export async function checkoutSubscription(userId: string, planId: string) {
  return paymentsService.initializeSubscriptionCheckout(userId, planId);
}

export async function updateAutoRenew(userId: string, autoRenew: boolean) {
  const subscription = await prisma.subscription.findFirst({
    where: { userId, status: { in: ['ACTIVE', 'PENDING'] } },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });
  if (!subscription) {
    throw new NotFoundError('Subscription was not found', undefined, 'SUBSCRIPTION_NOT_FOUND');
  }
  return prisma.subscription.update({
    where: { id: subscription.id },
    data: { autoRenew },
    select: { id: true, autoRenew: true },
  });
}

export async function cancelSubscription(userId: string) {
  const subscription = await prisma.subscription.findFirst({
    where: { userId, status: 'ACTIVE' },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });
  if (!subscription) {
    throw new NotFoundError('Active subscription was not found', undefined, 'SUBSCRIPTION_NOT_FOUND');
  }
  return prisma.subscription.update({
    where: { id: subscription.id },
    data: { cancelAtPeriodEnd: true, autoRenew: false, cancelledAt: new Date() },
    select: { id: true, status: true, cancelAtPeriodEnd: true, autoRenew: true, currentPeriodEnd: true },
  });
}

export async function checkoutListingCredits(userId: string, packageId: string, listingId?: string) {
  return paymentsService.initializeListingCreditCheckout(userId, packageId, listingId);
}

export async function getListingCredits(userId: string, query: CreditHistoryQuery) {
  const pagination = resolvePagination(query);
  const { skip, take } = toPrismaPagination(pagination);

  const [balance, total, history] = await Promise.all([
    getCreditBalance(userId),
    prisma.listingCreditTransaction.count({ where: { userId } }),
    prisma.listingCreditTransaction.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      skip,
      take,
      select: {
        id: true,
        listingId: true,
        paymentId: true,
        delta: true,
        reason: true,
        balanceAfter: true,
        metadata: true,
        createdAt: true,
      },
    }),
  ]);

  return { balance, history, meta: buildPaginationMeta(pagination, total) };
}

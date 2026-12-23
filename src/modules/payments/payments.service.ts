import { randomBytes } from 'node:crypto';
import type { Prisma } from '../../generated/prisma/client.js';
import type {
  PaymentPurpose,
  SubscriptionInterval,
} from '../../generated/prisma/enums.js';
import { env } from '../../config/env.js';
import { prisma } from '../../database/prisma.js';
import { BadRequestError, NotFoundError } from '../../shared/errors/index.js';
import { logger } from '../../shared/services/logger.js';
import { getPricingConfig } from '../../shared/services/settings.service.js';
import { addCredits } from '../../shared/services/credit.service.js';
import {
  initializeTransaction,
  verifyPaystackSignature,
  verifyTransaction,
} from '../../shared/services/payment/paystack.client.js';
import { buildPaginationMeta, resolvePagination, toPrismaPagination } from '../../shared/utils/pagination.js';
import * as listingsService from '../listings/listings.service.js';
import type { InitializePaymentInput, PaymentListQuery } from './payments.validation.js';

const PURPOSE_MAP: Record<InitializePaymentInput['purpose'], PaymentPurpose> = {
  subscription: 'SUBSCRIPTION',
  listing_fee: 'LISTING_FEE',
  listing_credit: 'LISTING_CREDIT',
  service: 'SERVICE_PAYMENT',
  deal_commission: 'DEAL_COMMISSION',
};

function generateReference(): string {
  return `SPX-${Date.now()}-${randomBytes(4).toString('hex').toUpperCase()}`;
}

function asRecord(value: Prisma.JsonValue | null | undefined): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function addInterval(from: Date, interval: SubscriptionInterval): Date {
  const next = new Date(from);
  if (interval === 'YEARLY') {
    next.setFullYear(next.getFullYear() + 1);
  } else if (interval === 'QUARTERLY') {
    next.setMonth(next.getMonth() + 3);
  } else {
    next.setMonth(next.getMonth() + 1);
  }
  return next;
}

interface PaymentIntent {
  amountKobo: bigint;
  currency: string;
  metadata: Record<string, unknown>;
}

interface CreatePaymentResult {
  id: string;
  reference: string;
  purpose: PaymentPurpose;
  amountKobo: bigint;
  currency: string;
  checkout: { authorizationUrl: string; accessCode: string } | null;
}

async function createPayment(
  userId: string,
  purpose: PaymentPurpose,
  intent: PaymentIntent,
): Promise<CreatePaymentResult> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  const reference = generateReference();

  const payment = await prisma.payment.create({
    data: {
      reference,
      userId,
      purpose,
      amountKobo: intent.amountKobo,
      currency: intent.currency,
      provider: 'paystack',
      metadata: intent.metadata as Prisma.InputJsonValue,
    },
    select: { id: true },
  });

  let checkout: CreatePaymentResult['checkout'] = null;
  if (env.PAYSTACK_SECRET_KEY) {
    const initialized = await initializeTransaction({
      email: user?.email ?? `${userId}@spatryx.local`,
      amountKobo: intent.amountKobo,
      reference,
      ...(env.PAYSTACK_CALLBACK_URL ? { callbackUrl: env.PAYSTACK_CALLBACK_URL } : {}),
      metadata: { ...intent.metadata, purpose: purpose.toLowerCase(), paymentId: payment.id },
    });
    checkout = { authorizationUrl: initialized.authorization_url, accessCode: initialized.access_code };
    await prisma.payment.update({
      where: { id: payment.id },
      data: { gatewayReference: initialized.reference },
    });
  }

  return {
    id: payment.id,
    reference,
    purpose,
    amountKobo: intent.amountKobo,
    currency: intent.currency,
    checkout,
  };
}

async function resolveIntent(userId: string, input: InitializePaymentInput): Promise<PaymentIntent> {
  const pricing = await getPricingConfig();

  switch (input.purpose) {
    case 'subscription': {
      const plan = input.targetId
        ? await prisma.subscriptionPlan.findFirst({ where: { id: input.targetId, isActive: true } })
        : await prisma.subscriptionPlan.findFirst({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } });
      if (!plan) {
        throw new NotFoundError('Subscription plan was not found', undefined, 'PLAN_NOT_FOUND');
      }
      return {
        amountKobo: plan.priceKobo,
        currency: plan.currency,
        metadata: { planId: plan.id, planSlug: plan.slug },
      };
    }
    case 'listing_fee': {
      if (!input.targetId) {
        throw new BadRequestError('A listing id is required for this payment', undefined, 'TARGET_REQUIRED');
      }
      const listing = await prisma.listing.findFirst({
        where: { id: input.targetId, agentId: userId, deletedAt: null },
        select: { id: true, status: true },
      });
      if (!listing) {
        throw new NotFoundError('Listing was not found', undefined, 'LISTING_NOT_FOUND');
      }
      return {
        amountKobo: BigInt(pricing.perListingFeeKobo),
        currency: pricing.currency,
        metadata: { listingId: listing.id },
      };
    }
    case 'listing_credit': {
      const creditPackage = input.targetId
        ? await prisma.listingCreditPackage.findFirst({ where: { id: input.targetId, isActive: true } })
        : await prisma.listingCreditPackage.findFirst({ where: { isActive: true }, orderBy: { priceKobo: 'asc' } });
      if (!creditPackage) {
        throw new NotFoundError('Listing credit package was not found', undefined, 'PACKAGE_NOT_FOUND');
      }
      return {
        amountKobo: creditPackage.priceKobo,
        currency: creditPackage.currency,
        metadata: { packageId: creditPackage.id, credits: creditPackage.credits },
      };
    }
    case 'service': {
      if (!input.targetId) {
        throw new BadRequestError('A service request id is required', undefined, 'TARGET_REQUIRED');
      }
      const request = await prisma.serviceRequest.findFirst({
        where: { id: input.targetId, buyerId: userId },
        select: { id: true, agreedPriceKobo: true },
      });
      if (!request) {
        throw new NotFoundError('Service request was not found', undefined, 'SERVICE_REQUEST_NOT_FOUND');
      }
      return {
        amountKobo: request.agreedPriceKobo ?? BigInt(pricing.serviceFeeKobo),
        currency: pricing.currency,
        metadata: { serviceRequestId: request.id },
      };
    }
    case 'deal_commission': {
      if (!input.targetId) {
        throw new BadRequestError('A deal id is required', undefined, 'TARGET_REQUIRED');
      }
      const deal = await prisma.deal.findFirst({
        where: { id: input.targetId, buyerId: userId },
        select: { id: true, agencyFeeKobo: true },
      });
      if (!deal) {
        throw new NotFoundError('Deal was not found', undefined, 'DEAL_NOT_FOUND');
      }
      return {
        amountKobo: deal.agencyFeeKobo,
        currency: pricing.currency,
        metadata: { dealId: deal.id },
      };
    }
    default:
      throw new BadRequestError('Unsupported payment purpose', undefined, 'UNSUPPORTED_PURPOSE');
  }
}

export async function initializePayment(userId: string, input: InitializePaymentInput) {
  const intent = await resolveIntent(userId, input);
  return createPayment(userId, PURPOSE_MAP[input.purpose], intent);
}

export async function initializeSubscriptionCheckout(userId: string, planId: string) {
  const plan = await prisma.subscriptionPlan.findFirst({ where: { id: planId, isActive: true } });
  if (!plan) {
    throw new NotFoundError('Subscription plan was not found', undefined, 'PLAN_NOT_FOUND');
  }
  return createPayment(userId, 'SUBSCRIPTION', {
    amountKobo: plan.priceKobo,
    currency: plan.currency,
    metadata: { planId: plan.id, planSlug: plan.slug },
  });
}

export async function initializeListingCreditCheckout(
  userId: string,
  packageId: string,
  listingId?: string,
) {
  const creditPackage = await prisma.listingCreditPackage.findFirst({
    where: { id: packageId, isActive: true },
  });
  if (!creditPackage) {
    throw new NotFoundError('Listing credit package was not found', undefined, 'PACKAGE_NOT_FOUND');
  }
  if (listingId) {
    const listing = await prisma.listing.findFirst({
      where: { id: listingId, agentId: userId, deletedAt: null },
      select: { id: true },
    });
    if (!listing) {
      throw new NotFoundError('Listing was not found', undefined, 'LISTING_NOT_FOUND');
    }
  }
  return createPayment(userId, 'LISTING_CREDIT', {
    amountKobo: creditPackage.priceKobo,
    currency: creditPackage.currency,
    metadata: {
      packageId: creditPackage.id,
      credits: creditPackage.credits,
      ...(listingId ? { listingId } : {}),
    },
  });
}

export async function initializeCardSetup(userId: string) {
  return createPayment(userId, 'OTHER', {
    amountKobo: 5_000n,
    currency: 'NGN',
    metadata: { setupCard: true },
  });
}

export async function listPayments(userId: string, query: PaymentListQuery) {
  const pagination = resolvePagination(query);
  const { skip, take } = toPrismaPagination(pagination);
  const purpose = query.purpose?.toUpperCase();

  const where: Prisma.PaymentWhereInput = {
    userId,
    ...(purpose ? { purpose: purpose as PaymentPurpose } : {}),
  };

  const [total, items] = await prisma.$transaction([
    prisma.payment.count({ where }),
    prisma.payment.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take,
      select: {
        id: true,
        reference: true,
        purpose: true,
        amountKobo: true,
        currency: true,
        status: true,
        channel: true,
        paidAt: true,
        failureReason: true,
        createdAt: true,
      },
    }),
  ]);

  return { items, meta: buildPaginationMeta(pagination, total) };
}

export async function getPayment(userId: string, paymentId: string) {
  const payment = await prisma.payment.findFirst({
    where: { id: paymentId, userId },
    select: {
      id: true,
      reference: true,
      purpose: true,
      amountKobo: true,
      currency: true,
      status: true,
      provider: true,
      gatewayReference: true,
      channel: true,
      paidAt: true,
      failureReason: true,
      metadata: true,
      createdAt: true,
    },
  });
  if (!payment) {
    throw new NotFoundError('Payment was not found', undefined, 'PAYMENT_NOT_FOUND');
  }
  return { ...payment, receiptNumber: payment.reference };
}

export async function verifyPayment(userId: string, reference: string) {
  const payment = await prisma.payment.findFirst({
    where: { reference, userId },
    select: {
      id: true,
      reference: true,
      purpose: true,
      amountKobo: true,
      currency: true,
      status: true,
      channel: true,
      paidAt: true,
      metadata: true,
      createdAt: true,
    },
  });
  if (!payment) {
    throw new NotFoundError('Payment was not found', undefined, 'PAYMENT_NOT_FOUND');
  }

  let providerStatus: string | null = null;
  if (
    (payment.status === 'PENDING' || payment.status === 'PROCESSING') &&
    env.PAYSTACK_SECRET_KEY
  ) {
    try {
      const verified = await verifyTransaction(reference);
      providerStatus = verified.status;

      const amountMatches = BigInt(Math.round(verified.amount)) === payment.amountKobo;
      const currencyMatches = !verified.currency || verified.currency === payment.currency;

      if (
        verified.status === 'success' &&
        verified.reference === reference &&
        amountMatches &&
        currencyMatches
      ) {
        await markPaymentSuccess(reference, {
          channel: verified.channel,
          gateway_response: verified.gateway_response,
          authorization: verified.authorization,
        });
      } else if (verified.status === 'failed') {
        await markPaymentFailed(reference, { gateway_response: verified.gateway_response });
      } else {
        if (verified.status === 'success') {
          logger.warn(
            {
              reference,
              expectedAmountKobo: payment.amountKobo.toString(),
              actualAmount: verified.amount,
              expectedCurrency: payment.currency,
              actualCurrency: verified.currency,
            },
            'Paystack verification amount or currency mismatch',
          );
        }
        await prisma.payment.update({
          where: { id: payment.id },
          data: {
            ...(verified.channel ? { channel: verified.channel } : {}),
            ...(verified.gateway_response ? { failureReason: null } : {}),
          },
        });
      }
    } catch (error) {
      logger.warn({ err: error, reference }, 'Paystack verification lookup failed');
    }
  }

  const refreshed = await prisma.payment.findUnique({
    where: { id: payment.id },
    select: {
      id: true,
      reference: true,
      purpose: true,
      amountKobo: true,
      currency: true,
      status: true,
      channel: true,
      paidAt: true,
      metadata: true,
      createdAt: true,
    },
  });

  return {
    payment: { ...(refreshed ?? payment), receiptNumber: payment.reference },
    providerStatus,
  };
}

export async function listPaymentMethods(userId: string) {
  return prisma.paymentMethod.findMany({
    where: { userId },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    select: {
      id: true,
      type: true,
      brand: true,
      last4: true,
      expMonth: true,
      expYear: true,
      bank: true,
      isDefault: true,
      createdAt: true,
    },
  });
}

export async function setDefaultPaymentMethod(userId: string, methodId: string) {
  const method = await prisma.paymentMethod.findFirst({
    where: { id: methodId, userId },
    select: { id: true },
  });
  if (!method) {
    throw new NotFoundError('Payment method was not found', undefined, 'PAYMENT_METHOD_NOT_FOUND');
  }
  await prisma.$transaction([
    prisma.paymentMethod.updateMany({ where: { userId }, data: { isDefault: false } }),
    prisma.paymentMethod.update({ where: { id: methodId }, data: { isDefault: true } }),
  ]);
  return { id: methodId, isDefault: true };
}

export async function removePaymentMethod(userId: string, methodId: string) {
  const result = await prisma.paymentMethod.deleteMany({ where: { id: methodId, userId } });
  if (result.count === 0) {
    throw new NotFoundError('Payment method was not found', undefined, 'PAYMENT_METHOD_NOT_FOUND');
  }
  return { id: methodId };
}

async function saveCardFromAuthorization(
  userId: string,
  paymentId: string,
  authorization: Record<string, unknown>,
): Promise<void> {
  const authorizationCode = typeof authorization.authorization_code === 'string' ? authorization.authorization_code : null;
  const last4 = typeof authorization.last4 === 'string' ? authorization.last4 : null;
  if (!authorizationCode || !last4) return;

  const existing = await prisma.paymentMethod.findFirst({
    where: { userId, authorizationCode },
    select: { id: true },
  });
  if (existing) return;

  const hasDefault = await prisma.paymentMethod.findFirst({ where: { userId }, select: { id: true } });
  const expMonth = typeof authorization.exp_month === 'string' ? Number(authorization.exp_month) : null;
  const expYear = typeof authorization.exp_year === 'string' ? Number(authorization.exp_year) : null;

  await prisma.paymentMethod.create({
    data: {
      userId,
      type: 'CARD',
      provider: 'paystack',
      authorizationCode,
      signature: typeof authorization.signature === 'string' ? authorization.signature : null,
      last4,
      brand: typeof authorization.brand === 'string' ? authorization.brand : null,
      bank: typeof authorization.bank === 'string' ? authorization.bank : null,
      expMonth: Number.isFinite(expMonth) ? expMonth : null,
      expYear: Number.isFinite(expYear) ? expYear : null,
      isDefault: !hasDefault,
    },
  });

  logger.info({ userId, paymentId }, 'Saved new payment card from Paystack authorization');
}

export async function activatePayment(paymentId: string): Promise<void> {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment) return;
  const metadata = asRecord(payment.metadata);

  if (payment.purpose === 'SUBSCRIPTION') {
    const planId = typeof metadata.planId === 'string' ? metadata.planId : null;
    if (!planId) return;
    const plan = await prisma.subscriptionPlan.findUnique({ where: { id: planId } });
    if (!plan) return;

    const now = new Date();
    const current = await prisma.subscription.findFirst({
      where: { userId: payment.userId, status: 'ACTIVE' },
      orderBy: { currentPeriodEnd: 'desc' },
    });

    if (current && current.planId === plan.id) {
      const base =
        current.currentPeriodEnd && current.currentPeriodEnd > now ? current.currentPeriodEnd : now;
      await prisma.subscription.update({
        where: { id: current.id },
        data: {
          status: 'ACTIVE',
          currentPeriodStart: current.currentPeriodStart ?? now,
          currentPeriodEnd: addInterval(base, plan.interval),
          paymentId: payment.id,
          autoRenew: true,
          cancelAtPeriodEnd: false,
          cancelledAt: null,
        },
      });
      return;
    }

    if (current) {
      await prisma.subscription.update({
        where: { id: current.id },
        data: { status: 'CANCELLED', cancelledAt: now },
      });
    }

    await prisma.subscription.create({
      data: {
        userId: payment.userId,
        planId: plan.id,
        status: 'ACTIVE',
        currentPeriodStart: now,
        currentPeriodEnd: addInterval(now, plan.interval),
        autoRenew: true,
        paymentId: payment.id,
      },
    });
    return;
  }

  if (payment.purpose === 'LISTING_CREDIT') {
    const credits = typeof metadata.credits === 'number' ? metadata.credits : 0;
    if (credits <= 0) return;
    const packageId = typeof metadata.packageId === 'string' ? metadata.packageId : undefined;
    await addCredits(payment.userId, credits, {
      reason: 'CREDIT_PURCHASE',
      paymentId: payment.id,
      ...(packageId ? { metadata: { packageId } } : {}),
    });

    const listingId = typeof metadata.listingId === 'string' ? metadata.listingId : null;
    if (listingId) {
      try {
        await listingsService.publishListing(payment.userId, listingId);
      } catch (error) {
        logger.warn({ err: error, listingId }, 'Auto-publish after credit purchase failed');
      }
    }
    return;
  }

  if (payment.purpose === 'LISTING_FEE') {
    const listingId = typeof metadata.listingId === 'string' ? metadata.listingId : null;
    if (!listingId) return;
    const now = new Date();
    await prisma.listing.updateMany({
      where: { id: listingId, agentId: payment.userId, deletedAt: null },
      data: {
        status: 'PUBLISHED',
        requiresManualReview: false,
        publishedAt: now,
        reviewedAt: now,
        expiresAt: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
      },
    });
    return;
  }

  if (payment.purpose === 'SERVICE_PAYMENT') {
    const serviceRequestId =
      typeof metadata.serviceRequestId === 'string' ? metadata.serviceRequestId : null;
    if (!serviceRequestId) return;
    await prisma.serviceRequest.updateMany({
      where: { id: serviceRequestId, buyerId: payment.userId },
      data: {
        paymentId: payment.id,
        status: 'PAID',
        agreedPriceKobo: payment.amountKobo,
      },
    });
    const request = await prisma.serviceRequest.findFirst({
      where: { id: serviceRequestId, buyerId: payment.userId },
      select: { id: true, providerId: true },
    });
    if (request) {
      await prisma.escrow.upsert({
        where: { serviceRequestId: request.id },
        create: {
          reference: `SPX-ESC-${payment.reference}`,
          payerUserId: payment.userId,
          providerId: request.providerId,
          serviceRequestId: request.id,
          paymentId: payment.id,
          amountKobo: payment.amountKobo,
          currency: payment.currency,
          status: 'FUNDED',
          fundedAt: new Date(),
        },
        update: {
          paymentId: payment.id,
          amountKobo: payment.amountKobo,
          status: 'FUNDED',
          fundedAt: new Date(),
        },
      });
    }
    return;
  }

  if (payment.purpose === 'DEAL_COMMISSION') {
    const dealId = typeof metadata.dealId === 'string' ? metadata.dealId : null;
    if (!dealId) return;
    const deal = await prisma.deal.findFirst({
      where: { id: dealId, buyerId: payment.userId },
      select: { id: true, agentId: true },
    });
    if (!deal) return;
    await prisma.deal.update({
      where: { id: deal.id },
      data: { paymentId: payment.id, status: 'PAID_ESCROW' },
    });
    await prisma.escrow.upsert({
      where: { dealId: deal.id },
      create: {
        reference: `SPX-ESC-${payment.reference}`,
        payerUserId: payment.userId,
        agentId: deal.agentId,
        dealId: deal.id,
        paymentId: payment.id,
        amountKobo: payment.amountKobo,
        currency: payment.currency,
        status: 'FUNDED',
        fundedAt: new Date(),
      },
      update: {
        paymentId: payment.id,
        amountKobo: payment.amountKobo,
        status: 'FUNDED',
        fundedAt: new Date(),
      },
    });
  }
}

async function markPaymentSuccess(reference: string, data: Record<string, unknown>): Promise<void> {
  const payment = await prisma.payment.findUnique({ where: { reference } });
  if (!payment) return;
  if (payment.status === 'SUCCESS') return;

  const metadata = asRecord(payment.metadata);
  const authorization = asRecord(data.authorization as Prisma.JsonValue | undefined);

  const claimed = await prisma.payment.updateMany({
    where: { id: payment.id, status: { not: 'SUCCESS' } },
    data: {
      status: 'SUCCESS',
      paidAt: new Date(),
      ...(typeof data.channel === 'string' ? { channel: data.channel } : {}),
      ...(data.gateway_response ? { failureReason: null } : {}),
    },
  });
  if (claimed.count === 0) {
    return;
  }

  if (metadata.setupCard === true) {
    await saveCardFromAuthorization(payment.userId, payment.id, authorization);
    return;
  }

  await activatePayment(payment.id);
}

async function markPaymentFailed(reference: string, data: Record<string, unknown>): Promise<void> {
  const payment = await prisma.payment.findUnique({ where: { reference } });
  if (!payment || payment.status === 'SUCCESS') return;
  await prisma.payment.update({
    where: { id: payment.id },
    data: {
      status: 'FAILED',
      failureReason:
        typeof data.gateway_response === 'string' ? data.gateway_response : 'Payment failed',
    },
  });
}

export interface WebhookResult {
  received: boolean;
  duplicate?: boolean;
}

export async function handlePaystackWebhook(
  rawBody: Buffer | string,
  signature: string | null | undefined,
): Promise<WebhookResult> {
  if (!verifyPaystackSignature(rawBody, signature)) {
    throw new BadRequestError('Invalid Paystack signature', undefined, 'INVALID_WEBHOOK_SIGNATURE');
  }

  const text = typeof rawBody === 'string' ? rawBody : rawBody.toString('utf8');
  const event = JSON.parse(text) as {
    id?: string | number;
    event?: string;
    data?: Record<string, unknown>;
  };
  const eventType = event.event ?? 'unknown';
  const eventId = String(event.id ?? `${eventType}:${String(event.data?.reference ?? Date.now())}`);

  let webhook;
  try {
    webhook = await prisma.webhookEvent.create({
      data: {
        provider: 'paystack',
        eventId,
        eventType,
        payload: event as Prisma.InputJsonValue,
      },
      select: { id: true },
    });
  } catch (error) {
    if ((error as { code?: string }).code === 'P2002') {
      return { received: true, duplicate: true };
    }
    throw error;
  }

  const data = event.data ?? {};
  const reference = typeof data.reference === 'string' ? data.reference : null;

  try {
    switch (eventType) {
      case 'charge.success':
        if (reference) await markPaymentSuccess(reference, data);
        break;
      case 'charge.failed':
        if (reference) await markPaymentFailed(reference, data);
        break;
      case 'transfer.success':
      case 'transfer.failed':
      case 'transfer.reversed':
        if (reference) {
          const status = eventType === 'transfer.success' ? 'PAID' : 'FAILED';
          await prisma.withdrawal.updateMany({
            where: { reference },
            data: {
              status,
              processedAt: new Date(),
              ...(status === 'FAILED' ? { failureReason: 'Paystack transfer failed' } : {}),
            },
          });
        }
        break;
      default:
        break;
    }

    await prisma.webhookEvent.update({
      where: { id: webhook.id },
      data: { status: 'PROCESSED', processedAt: new Date() },
    });
  } catch (error) {
    await prisma.webhookEvent.update({
      where: { id: webhook.id },
      data: {
        status: 'FAILED',
        processedAt: new Date(),
        error: error instanceof Error ? error.message : 'Unknown error',
      },
    });
    logger.error({ err: error, eventType }, 'Paystack webhook processing failed');
  }

  return { received: true };
}


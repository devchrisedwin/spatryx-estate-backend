import type { Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../database/prisma.js';

export interface CreditChangeOptions {
  reason: string;
  listingId?: string;
  paymentId?: string;
  metadata?: Record<string, unknown>;
}

export async function getCreditBalance(userId: string): Promise<number> {
  const latest = await prisma.listingCreditTransaction.findFirst({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    select: { balanceAfter: true },
  });
  return latest?.balanceAfter ?? 0;
}

async function applyChange(userId: string, delta: number, options: CreditChangeOptions) {
  return prisma.$transaction(async (tx) => {
    const latest = await tx.listingCreditTransaction.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      select: { balanceAfter: true },
    });
    const balanceAfter = (latest?.balanceAfter ?? 0) + delta;
    const data: Prisma.ListingCreditTransactionUncheckedCreateInput = {
      userId,
      delta,
      reason: options.reason,
      balanceAfter,
      ...(options.listingId ? { listingId: options.listingId } : {}),
      ...(options.paymentId ? { paymentId: options.paymentId } : {}),
      ...(options.metadata ? { metadata: options.metadata as Prisma.InputJsonValue } : {}),
    };
    return tx.listingCreditTransaction.create({ data, select: { id: true, balanceAfter: true } });
  });
}

export async function addCredits(userId: string, credits: number, options: CreditChangeOptions) {
  if (credits <= 0) {
    throw new Error('Credits to add must be positive');
  }
  return applyChange(userId, credits, options);
}

export async function consumeCredit(userId: string, options: CreditChangeOptions) {
  const balance = await getCreditBalance(userId);
  if (balance <= 0) {
    return null;
  }
  return applyChange(userId, -1, options);
}

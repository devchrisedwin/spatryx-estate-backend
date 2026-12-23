import { randomBytes } from 'node:crypto';
import type { Prisma } from '../../generated/prisma/client.js';
import { env } from '../../config/env.js';
import { prisma } from '../../database/prisma.js';
import {
  BadRequestError,
  NotFoundError,
  ServiceUnavailableError,
} from '../../shared/errors/index.js';
import { recordAuditLog } from '../../shared/services/audit.service.js';
import { createNotification } from '../../shared/services/notification.service.js';
import {
  initiateTransfer,
  refundTransaction,
  verifyTransaction,
} from '../../shared/services/payment/paystack.client.js';
import { buildPaginationMeta, resolvePagination, toPrismaPagination } from '../../shared/utils/pagination.js';
import { activatePayment } from '../payments/payments.service.js';
import type {
  AdminEscrowQuery,
  AdminLedgerQuery,
  AdminPaymentsQuery,
  AdminReconciliationQuery,
  AdminRefundPaymentInput,
  AdminRejectWithdrawalInput,
  AdminWalletAdjustmentInput,
  AdminWithdrawalsQuery,
} from './admin.validation.js';
import type { AdminContext } from './admin.helpers.js';

function reference(prefix: string): string {
  return `SPX-${prefix}-${Date.now()}-${randomBytes(4).toString('hex').toUpperCase()}`;
}

function dateRange(from?: Date, to?: Date): { gte?: Date; lte?: Date } | undefined {
  if (!from && !to) return undefined;
  return {
    ...(from ? { gte: from } : {}),
    ...(to ? { lte: to } : {}),
  };
}

const USER_BRIEF = {
  id: true,
  email: true,
  phone: true,
  firstName: true,
  lastName: true,
} as const;

export async function listPayments(query: AdminPaymentsQuery) {
  const { page, limit } = resolvePagination(query);
  const where: Prisma.PaymentWhereInput = {
    ...(query.purpose ? { purpose: query.purpose } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.from || query.to ? { createdAt: dateRange(query.from, query.to) } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.payment.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      ...toPrismaPagination({ page, limit }),
      include: { user: { select: USER_BRIEF } },
    }),
    prisma.payment.count({ where }),
  ]);
  return { items, meta: buildPaginationMeta({ page, limit }, total) };
}

export async function getPaymentDetail(paymentId: string) {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: {
      user: { select: USER_BRIEF },
      escrow: true,
      subscription: { include: { plan: { select: { id: true, name: true } } } },
      creditTransactions: true,
      serviceRequests: { select: { id: true, reference: true, status: true } },
      deals: { select: { id: true, reference: true, status: true } },
      webhookEvent: true,
    },
  });
  if (!payment) {
    throw new NotFoundError('Payment was not found', undefined, 'PAYMENT_NOT_FOUND');
  }
  return payment;
}

export async function refundPayment(
  actor: AdminContext,
  paymentId: string,
  input: AdminRefundPaymentInput,
) {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: { escrow: true },
  });
  if (!payment) {
    throw new NotFoundError('Payment was not found', undefined, 'PAYMENT_NOT_FOUND');
  }
  if (payment.status !== 'SUCCESS' && payment.status !== 'PARTIALLY_REFUNDED') {
    throw new BadRequestError('Only successful payments can be refunded', undefined, 'INVALID_PAYMENT_STATUS');
  }
  const amount = input.amountKobo ?? payment.amountKobo;
  if (amount > payment.amountKobo) {
    throw new BadRequestError('Refund amount exceeds payment amount', undefined, 'INVALID_REFUND_AMOUNT');
  }
  let providerRefund: { status: string; amount: number } | null = null;
  if (env.PAYSTACK_SECRET_KEY && payment.gatewayReference) {
    providerRefund = await refundTransaction({
      reference: payment.gatewayReference,
      amountKobo: amount,
      reason: input.reason,
    });
  }
  const fullRefund = amount === payment.amountKobo;
  const updated = await prisma.payment.update({
    where: { id: payment.id },
    data: {
      status: fullRefund ? 'REFUNDED' : 'PARTIALLY_REFUNDED',
      metadata: {
        ...(typeof payment.metadata === 'object' && payment.metadata !== null
          ? (payment.metadata as Record<string, unknown>)
          : {}),
        refundAmountKobo: amount.toString(),
        refundReason: input.reason,
        refundedByAdminId: actor.adminId,
        refundedAt: new Date().toISOString(),
        ...(providerRefund ? { providerRefundStatus: providerRefund.status } : {}),
      } as Prisma.InputJsonValue,
    },
  });
  if (fullRefund && payment.escrow) {
    await prisma.escrow.update({
      where: { id: payment.escrow.id },
      data: { status: 'REFUNDED', refundedAt: new Date() },
    });
  }
  await createNotification({
    userId: payment.userId,
    type: 'PAYMENT',
    title: 'Payment refunded',
    body: `A refund of ${amount.toString()} kobo was processed for payment ${payment.reference}.`,
    data: { paymentId: payment.id },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.payment.refund',
    entityType: 'Payment',
    entityId: payment.id,
    metadata: { ...input, amountKobo: amount.toString(), fullRefund } as Record<string, unknown>,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return { payment: updated, refundedKobo: amount, fullRefund, providerRefund };
}

export async function reverifyPayment(actor: AdminContext, paymentId: string) {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment) {
    throw new NotFoundError('Payment was not found', undefined, 'PAYMENT_NOT_FOUND');
  }
  const verified = await verifyTransaction(payment.reference);
  const paidAt = verified.paid_at ? new Date(verified.paid_at) : new Date();
  if (verified.status === 'success') {
    await prisma.payment.update({
      where: { id: payment.id },
      data: {
        status: 'SUCCESS',
        paidAt,
        gatewayReference: verified.reference,
        ...(verified.channel ? { channel: verified.channel } : {}),
        failureReason: null,
      },
    });
    await activatePayment(payment.id);
  } else if (verified.status === 'failed' || verified.status === 'abandoned') {
    await prisma.payment.update({
      where: { id: payment.id },
      data: {
        status: verified.status === 'failed' ? 'FAILED' : 'ABANDONED',
        failureReason: verified.gateway_response ?? null,
      },
    });
  }
  const refreshed = await prisma.payment.findUnique({ where: { id: payment.id } });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.payment.reverify',
    entityType: 'Payment',
    entityId: payment.id,
    metadata: { providerStatus: verified.status },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return { payment: refreshed, providerStatus: verified.status };
}

export async function listEscrow(query: AdminEscrowQuery) {
  const { page, limit } = resolvePagination(query);
  const where: Prisma.EscrowWhereInput = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.type === 'service' ? { serviceRequestId: { not: null } } : {}),
    ...(query.type === 'deal' ? { dealId: { not: null } } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.escrow.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      ...toPrismaPagination({ page, limit }),
      include: {
        payer: { select: USER_BRIEF },
        provider: { select: { id: true, businessName: true, verificationStatus: true } },
        agent: { select: USER_BRIEF },
        serviceRequest: { select: { id: true, reference: true, status: true } },
        deal: { select: { id: true, reference: true, status: true } },
      },
    }),
    prisma.escrow.count({ where }),
  ]);
  return { items, meta: buildPaginationMeta({ page, limit }, total) };
}

export async function listWithdrawals(query: AdminWithdrawalsQuery) {
  const { page, limit } = resolvePagination(query);
  const where: Prisma.WithdrawalWhereInput = {
    ...(query.status ? { status: query.status } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.withdrawal.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      ...toPrismaPagination({ page, limit }),
      include: {
        agent: { select: USER_BRIEF },
        payoutAccount: {
          select: { id: true, bankName: true, accountNumber: true, accountName: true, status: true },
        },
      },
    }),
    prisma.withdrawal.count({ where }),
  ]);
  return { items, meta: buildPaginationMeta({ page, limit }, total) };
}

export async function getWithdrawalDetail(withdrawalId: string) {
  const withdrawal = await prisma.withdrawal.findUnique({
    where: { id: withdrawalId },
    include: {
      agent: { select: USER_BRIEF },
      payoutAccount: true,
      walletTransactions: { orderBy: { createdAt: 'desc' } },
    },
  });
  if (!withdrawal) {
    throw new NotFoundError('Withdrawal was not found', undefined, 'WITHDRAWAL_NOT_FOUND');
  }
  return withdrawal;
}

export async function approveWithdrawal(actor: AdminContext, withdrawalId: string) {
  const withdrawal = await prisma.withdrawal.findUnique({
    where: { id: withdrawalId },
    include: {
      payoutAccount: { select: { providerRecipientCode: true, status: true } },
    },
  });
  if (!withdrawal) {
    throw new NotFoundError('Withdrawal was not found', undefined, 'WITHDRAWAL_NOT_FOUND');
  }
  if (withdrawal.status !== 'PENDING') {
    throw new BadRequestError('Only pending withdrawals can be approved', undefined, 'INVALID_WITHDRAWAL_STATUS');
  }
  if (!env.PAYSTACK_SECRET_KEY) {
    throw new ServiceUnavailableError('Paystack is not configured (PAYSTACK_SECRET_KEY missing)');
  }
  if (!withdrawal.payoutAccount.providerRecipientCode) {
    throw new BadRequestError('Payout account is missing a Paystack recipient code', undefined, 'RECIPIENT_NOT_SET');
  }
  const transfer = await initiateTransfer({
    amountKobo: withdrawal.amountKobo,
    recipientCode: withdrawal.payoutAccount.providerRecipientCode,
    reference: withdrawal.reference,
    reason: 'Spatryx withdrawal approval',
  });
  const updated = await prisma.withdrawal.update({
    where: { id: withdrawal.id },
    data: { status: 'PROCESSING', providerTransferCode: transfer.transfer_code },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.withdrawal.approve',
    entityType: 'Withdrawal',
    entityId: withdrawal.id,
    metadata: { transferCode: transfer.transfer_code },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function rejectWithdrawal(
  actor: AdminContext,
  withdrawalId: string,
  input: AdminRejectWithdrawalInput,
) {
  const withdrawal = await prisma.withdrawal.findUnique({
    where: { id: withdrawalId },
    select: {
      id: true,
      agentId: true,
      amountKobo: true,
      status: true,
      agentWalletId: true,
    },
  });
  if (!withdrawal) {
    throw new NotFoundError('Withdrawal was not found', undefined, 'WITHDRAWAL_NOT_FOUND');
  }
  if (!['PENDING', 'FAILED'].includes(withdrawal.status)) {
    throw new BadRequestError('This withdrawal cannot be rejected', undefined, 'INVALID_WITHDRAWAL_STATUS');
  }
  const wallet = withdrawal.agentWalletId
    ? await prisma.agentWallet.findUnique({ where: { id: withdrawal.agentWalletId } })
    : await prisma.agentWallet.findUnique({ where: { agentId: withdrawal.agentId } });
  if (!wallet) {
    throw new NotFoundError('Agent wallet was not found', undefined, 'WALLET_NOT_FOUND');
  }
  const balanceAfter = wallet.availableBalanceKobo + withdrawal.amountKobo;
  const updated = await prisma.$transaction(async (tx) => {
    const result = await tx.withdrawal.update({
      where: { id: withdrawal.id },
      data: { status: 'REJECTED', failureReason: input.reason },
    });
    await tx.agentWallet.update({
      where: { id: wallet.id },
      data: { availableBalanceKobo: { increment: withdrawal.amountKobo } },
    });
    await tx.walletTransaction.create({
      data: {
        walletId: wallet.id,
        type: 'REFUND',
        direction: 'CREDIT',
        amountKobo: withdrawal.amountKobo,
        balanceAfterKobo: balanceAfter,
        reference: reference('WR-REFUND'),
        description: `Withdrawal rejected: ${input.reason}`,
        withdrawalId: withdrawal.id,
      },
    });
    return result;
  });
  await createNotification({
    userId: withdrawal.agentId,
    type: 'WALLET',
    title: 'Withdrawal rejected',
    body: `Your withdrawal was rejected and the funds returned to your balance: ${input.reason}`,
    data: { withdrawalId: withdrawal.id },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.withdrawal.reject',
    entityType: 'Withdrawal',
    entityId: withdrawal.id,
    metadata: { ...input },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function retryWithdrawal(actor: AdminContext, withdrawalId: string) {
  const withdrawal = await prisma.withdrawal.findUnique({
    where: { id: withdrawalId },
    include: { payoutAccount: { select: { providerRecipientCode: true } } },
  });
  if (!withdrawal) {
    throw new NotFoundError('Withdrawal was not found', undefined, 'WITHDRAWAL_NOT_FOUND');
  }
  if (withdrawal.status !== 'FAILED') {
    throw new BadRequestError('Only failed withdrawals can be retried', undefined, 'INVALID_WITHDRAWAL_STATUS');
  }
  if (!env.PAYSTACK_SECRET_KEY) {
    throw new ServiceUnavailableError('Paystack is not configured (PAYSTACK_SECRET_KEY missing)');
  }
  if (!withdrawal.payoutAccount.providerRecipientCode) {
    throw new BadRequestError('Payout account is missing a Paystack recipient code', undefined, 'RECIPIENT_NOT_SET');
  }
  const transfer = await initiateTransfer({
    amountKobo: withdrawal.amountKobo,
    recipientCode: withdrawal.payoutAccount.providerRecipientCode,
    reference: withdrawal.reference,
    reason: 'Spatryx withdrawal retry',
  });
  const updated = await prisma.withdrawal.update({
    where: { id: withdrawal.id },
    data: { status: 'PROCESSING', providerTransferCode: transfer.transfer_code, failureReason: null },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.withdrawal.retry',
    entityType: 'Withdrawal',
    entityId: withdrawal.id,
    metadata: { transferCode: transfer.transfer_code },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function getWallet(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: USER_BRIEF });
  if (!user) {
    throw new NotFoundError('User was not found', undefined, 'USER_NOT_FOUND');
  }
  const wallet = await prisma.agentWallet.findUnique({
    where: { agentId: userId },
    include: {
      transactions: { orderBy: { createdAt: 'desc' }, take: 50 },
      withdrawals: { orderBy: { createdAt: 'desc' }, take: 20 },
    },
  });
  return {
    user,
    wallet: wallet ?? {
      agentId: userId,
      currency: 'NGN',
      availableBalanceKobo: 0n,
      pendingBalanceKobo: 0n,
      totalEarnedKobo: 0n,
      totalWithdrawnKobo: 0n,
      transactions: [],
      withdrawals: [],
    },
  };
}

async function adjustWallet(
  actor: AdminContext,
  userId: string,
  amountKobo: bigint,
  direction: 'CREDIT' | 'DEBIT',
  reason: string,
) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!user) {
    throw new NotFoundError('User was not found', undefined, 'USER_NOT_FOUND');
  }
  const wallet = await prisma.agentWallet.upsert({
    where: { agentId: user.id },
    update: {},
    create: { agentId: user.id },
  });
  if (direction === 'DEBIT' && amountKobo > wallet.availableBalanceKobo) {
    throw new BadRequestError('Insufficient wallet balance', undefined, 'INSUFFICIENT_BALANCE');
  }
  const balanceAfter =
    direction === 'CREDIT'
      ? wallet.availableBalanceKobo + amountKobo
      : wallet.availableBalanceKobo - amountKobo;
  const transaction = await prisma.$transaction(async (tx) => {
    await tx.agentWallet.update({
      where: { id: wallet.id },
      data: {
        availableBalanceKobo: direction === 'CREDIT' ? { increment: amountKobo } : { decrement: amountKobo },
        ...(direction === 'CREDIT' ? { totalEarnedKobo: { increment: amountKobo } } : {}),
      },
    });
    return tx.walletTransaction.create({
      data: {
        walletId: wallet.id,
        type: 'ADJUSTMENT',
        direction,
        amountKobo,
        balanceAfterKobo: balanceAfter,
        reference: reference('ADJ'),
        description: reason,
        metadata: { adminId: actor.adminId, reason } as Prisma.InputJsonValue,
      },
    });
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: `admin.wallet.${direction.toLowerCase()}`,
    entityType: 'AgentWallet',
    entityId: wallet.id,
    metadata: { userId, amountKobo: amountKobo.toString(), reason, transactionId: transaction.id },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return { walletId: wallet.id, balanceAfterKobo: balanceAfter, transaction };
}

export async function creditWallet(actor: AdminContext, userId: string, input: AdminWalletAdjustmentInput) {
  return adjustWallet(actor, userId, input.amountKobo, 'CREDIT', input.reason);
}

export async function debitWallet(actor: AdminContext, userId: string, input: AdminWalletAdjustmentInput) {
  return adjustWallet(actor, userId, input.amountKobo, 'DEBIT', input.reason);
}

export async function listLedger(query: AdminLedgerQuery) {
  const { page, limit } = resolvePagination(query);
  const where: Prisma.WalletTransactionWhereInput = {
    ...(query.type ? { type: query.type } : {}),
    ...(query.direction ? { direction: query.direction } : {}),
    ...(query.from || query.to ? { createdAt: dateRange(query.from, query.to) } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.walletTransaction.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      ...toPrismaPagination({ page, limit }),
      include: {
        wallet: { select: { id: true, agentId: true, currency: true } },
        commission: { select: { id: true, dealId: true, amountKobo: true, status: true } },
        withdrawal: { select: { id: true, reference: true, status: true } },
      },
    }),
    prisma.walletTransaction.count({ where }),
  ]);
  return { items, meta: buildPaginationMeta({ page, limit }, total) };
}

export async function reconciliation(query: AdminReconciliationQuery) {
  const range = dateRange(query.from, query.to);
  const where = range ? { createdAt: range } : {};
  const [payments, withdrawals, escrows, commissions] = await Promise.all([
    prisma.payment.groupBy({
      by: ['purpose', 'status'],
      where,
      _sum: { amountKobo: true },
      _count: { _all: true },
    }),
    prisma.withdrawal.groupBy({
      by: ['status'],
      where,
      _sum: { amountKobo: true },
      _count: { _all: true },
    }),
    prisma.escrow.groupBy({
      by: ['status'],
      where,
      _sum: { amountKobo: true },
      _count: { _all: true },
    }),
    prisma.commission.groupBy({
      by: ['status'],
      where,
      _sum: { amountKobo: true },
      _count: { _all: true },
    }),
  ]);
  return {
    paystackConfigured: Boolean(env.PAYSTACK_SECRET_KEY),
    note: 'Local reconciliation only. Direct Paystack balance comparison is not configured.',
    payments: payments.map((row) => ({
      purpose: row.purpose,
      status: row.status,
      count: row._count._all,
      amountKobo: (row._sum.amountKobo ?? 0n).toString(),
    })),
    withdrawals: withdrawals.map((row) => ({
      status: row.status,
      count: row._count._all,
      amountKobo: (row._sum.amountKobo ?? 0n).toString(),
    })),
    escrows: escrows.map((row) => ({
      status: row.status,
      count: row._count._all,
      amountKobo: (row._sum.amountKobo ?? 0n).toString(),
    })),
    commissions: commissions.map((row) => ({
      status: row.status,
      count: row._count._all,
      amountKobo: (row._sum.amountKobo ?? 0n).toString(),
    })),
  };
}

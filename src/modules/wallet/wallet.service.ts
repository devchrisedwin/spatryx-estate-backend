import { randomBytes } from 'node:crypto';
import type { Prisma } from '../../generated/prisma/client.js';
import { env } from '../../config/env.js';
import { prisma } from '../../database/prisma.js';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
} from '../../shared/errors/index.js';
import { getPricingConfig } from '../../shared/services/settings.service.js';
import { hashPassword, verifyPassword } from '../../shared/utils/crypto.js';
import {
  createTransferRecipient,
  initiateTransfer,
  resolveAccount,
} from '../../shared/services/payment/paystack.client.js';
import { buildPaginationMeta, resolvePagination, toPrismaPagination } from '../../shared/utils/pagination.js';
import type {
  CreatePayoutAccountInput,
  CreateWithdrawalInput,
  ResolvePayoutAccountInput,
  SetWalletPinInput,
  WalletTransactionsQuery,
} from './wallet.validation.js';

function generateWithdrawalReference(): string {
  return `SPX-WD-${Date.now()}-${randomBytes(3).toString('hex').toUpperCase()}`;
}

function normalizeName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

async function ensureWallet(agentId: string) {
  return prisma.agentWallet.upsert({
    where: { agentId },
    create: { agentId },
    update: {},
    select: {
      id: true,
      agentId: true,
      currency: true,
      availableBalanceKobo: true,
      pendingBalanceKobo: true,
      totalEarnedKobo: true,
      totalWithdrawnKobo: true,
      withdrawalPinHash: true,
      withdrawalPinSetAt: true,
    },
  });
}

export async function getWallet(agentId: string) {
  const [wallet, pricing] = await Promise.all([ensureWallet(agentId), getPricingConfig()]);
  return {
    currency: wallet.currency,
    availableBalanceKobo: wallet.availableBalanceKobo,
    pendingBalanceKobo: wallet.pendingBalanceKobo,
    totalEarnedKobo: wallet.totalEarnedKobo,
    totalWithdrawnKobo: wallet.totalWithdrawnKobo,
    minimumWithdrawalKobo: BigInt(pricing.withdrawalMinimumKobo),
    hasPin: Boolean(wallet.withdrawalPinHash),
  };
}

export async function listWalletTransactions(agentId: string, query: WalletTransactionsQuery) {
  const wallet = await ensureWallet(agentId);
  const pagination = resolvePagination(query);
  const { skip, take } = toPrismaPagination(pagination);

  const where: Prisma.WalletTransactionWhereInput = { walletId: wallet.id };
  if (query.type === 'earnings') where.direction = 'CREDIT';
  if (query.type === 'payouts') where.type = 'WITHDRAWAL';

  const [total, items] = await prisma.$transaction([
    prisma.walletTransaction.count({ where }),
    prisma.walletTransaction.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take,
      select: {
        id: true,
        type: true,
        direction: true,
        amountKobo: true,
        balanceAfterKobo: true,
        reference: true,
        description: true,
        commissionId: true,
        withdrawalId: true,
        paymentId: true,
        metadata: true,
        createdAt: true,
      },
    }),
  ]);

  return { items, meta: buildPaginationMeta(pagination, total) };
}

export async function getWalletTransaction(agentId: string, transactionId: string) {
  const wallet = await ensureWallet(agentId);
  const transaction = await prisma.walletTransaction.findFirst({
    where: { id: transactionId, walletId: wallet.id },
    select: {
      id: true,
      type: true,
      direction: true,
      amountKobo: true,
      balanceAfterKobo: true,
      reference: true,
      description: true,
      commissionId: true,
      withdrawalId: true,
      paymentId: true,
      metadata: true,
      createdAt: true,
    },
  });
  if (!transaction) {
    throw new NotFoundError('Transaction was not found', undefined, 'TRANSACTION_NOT_FOUND');
  }
  return transaction;
}

export async function setWithdrawalPin(agentId: string, input: SetWalletPinInput) {
  const wallet = await ensureWallet(agentId);
  if (wallet.withdrawalPinHash) {
    if (!input.currentPin) {
      throw new BadRequestError('Current PIN is required', undefined, 'CURRENT_PIN_REQUIRED');
    }
    const valid = await verifyPassword(input.currentPin, wallet.withdrawalPinHash);
    if (!valid) {
      throw new BadRequestError('Current PIN is incorrect', undefined, 'INVALID_CURRENT_PIN');
    }
  }

  const withdrawalPinHash = await hashPassword(input.pin);
  await prisma.agentWallet.update({
    where: { id: wallet.id },
    data: { withdrawalPinHash, withdrawalPinSetAt: new Date() },
  });
  return { pinSet: true };
}

export async function listPayoutAccounts(agentId: string) {
  return prisma.payoutAccount.findMany({
    where: { agentId },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    select: {
      id: true,
      bankName: true,
      bankCode: true,
      accountNumber: true,
      accountName: true,
      status: true,
      isDefault: true,
      createdAt: true,
    },
  });
}

export async function resolvePayoutAccount(input: ResolvePayoutAccountInput) {
  if (!env.PAYSTACK_SECRET_KEY) {
    throw new ServiceUnavailableError('Account resolution is not configured');
  }
  const resolved = await resolveAccount(input.accountNumber, input.bankCode);
  return { accountName: resolved.account_name, accountNumber: resolved.account_number };
}

export async function createPayoutAccount(
  agentId: string,
  input: CreatePayoutAccountInput,
) {
  const verification = await prisma.agentVerification.findUnique({
    where: { userId: agentId },
    select: { status: true, legalName: true },
  });
  if (!verification || verification.status !== 'APPROVED' || !verification.legalName) {
    throw new ForbiddenError(
      'Your agent verification must be approved before adding a payout account',
      undefined,
      'VERIFICATION_REQUIRED',
    );
  }

  let resolvedName = input.accountName ?? null;
  let resolved = false;
  if (env.PAYSTACK_SECRET_KEY) {
    const account = await resolveAccount(input.accountNumber, input.bankCode);
    resolvedName = account.account_name;
    resolved = true;
  }
  if (!resolvedName) {
    throw new BadRequestError('Account name could not be resolved', undefined, 'ACCOUNT_NAME_REQUIRED');
  }
  if (normalizeName(resolvedName) !== normalizeName(verification.legalName)) {
    throw new BadRequestError(
      'Account name must match your verified legal name',
      { expected: verification.legalName, received: resolvedName },
      'ACCOUNT_NAME_MISMATCH',
    );
  }

  const bank = await prisma.bank.findFirst({
    where: { code: input.bankCode, active: true },
    select: { name: true },
  });
  if (!bank) {
    throw new NotFoundError('Bank was not found', undefined, 'BANK_NOT_FOUND');
  }

  const existing = await prisma.payoutAccount.findFirst({
    where: { agentId, accountNumber: input.accountNumber, bankCode: input.bankCode },
    select: { id: true },
  });
  if (existing) {
    throw new BadRequestError('This payout account already exists', undefined, 'PAYOUT_ACCOUNT_EXISTS');
  }

  let providerRecipientCode: string | null = null;
  if (env.PAYSTACK_SECRET_KEY) {
    try {
      const recipient = await createTransferRecipient({
        name: resolvedName,
        accountNumber: input.accountNumber,
        bankCode: input.bankCode,
      });
      providerRecipientCode = recipient.recipient_code;
    } catch {
      providerRecipientCode = null;
    }
  }

  const hasDefault = await prisma.payoutAccount.findFirst({ where: { agentId }, select: { id: true } });
  const account = await prisma.payoutAccount.create({
    data: {
      agentId,
      bankName: bank.name,
      bankCode: input.bankCode,
      accountNumber: input.accountNumber,
      accountName: resolvedName,
      status: resolved ? 'VERIFIED' : 'PENDING',
      providerRecipientCode,
      isDefault: !hasDefault,
    },
    select: {
      id: true,
      bankName: true,
      bankCode: true,
      accountNumber: true,
      accountName: true,
      status: true,
      isDefault: true,
    },
  });
  return account;
}

export async function setPrimaryPayoutAccount(agentId: string, accountId: string) {
  const account = await prisma.payoutAccount.findFirst({
    where: { id: accountId, agentId },
    select: { id: true },
  });
  if (!account) {
    throw new NotFoundError('Payout account was not found', undefined, 'PAYOUT_ACCOUNT_NOT_FOUND');
  }
  await prisma.$transaction([
    prisma.payoutAccount.updateMany({ where: { agentId }, data: { isDefault: false } }),
    prisma.payoutAccount.update({ where: { id: accountId }, data: { isDefault: true } }),
  ]);
  return { id: accountId, isDefault: true };
}

export async function deletePayoutAccount(agentId: string, accountId: string) {
  const account = await prisma.payoutAccount.findFirst({
    where: { id: accountId, agentId },
    select: { id: true },
  });
  if (!account) {
    throw new NotFoundError('Payout account was not found', undefined, 'PAYOUT_ACCOUNT_NOT_FOUND');
  }
  const pending = await prisma.withdrawal.findFirst({
    where: { payoutAccountId: accountId, status: { in: ['PENDING', 'PROCESSING'] } },
    select: { id: true },
  });
  if (pending) {
    throw new BadRequestError(
      'A payout account with pending withdrawals cannot be removed',
      undefined,
      'PAYOUT_ACCOUNT_IN_USE',
    );
  }
  await prisma.payoutAccount.delete({ where: { id: accountId } });
  return { id: accountId };
}

export async function createWithdrawal(agentId: string, input: CreateWithdrawalInput) {
  const [wallet, pricing] = await Promise.all([ensureWallet(agentId), getPricingConfig()]);

  if (!wallet.withdrawalPinHash) {
    throw new BadRequestError('Set a withdrawal PIN first', undefined, 'PIN_NOT_SET');
  }
  const pinValid = await verifyPassword(input.pin, wallet.withdrawalPinHash);
  if (!pinValid) {
    throw new BadRequestError('Withdrawal PIN is incorrect', undefined, 'INVALID_PIN');
  }

  if (BigInt(input.amountKobo) < BigInt(pricing.withdrawalMinimumKobo)) {
    throw new BadRequestError(
      'Amount is below the minimum withdrawal',
      { minimumKobo: pricing.withdrawalMinimumKobo },
      'BELOW_MINIMUM_WITHDRAWAL',
    );
  }
  if (BigInt(input.amountKobo) > wallet.availableBalanceKobo) {
    throw new BadRequestError('Insufficient available balance', undefined, 'INSUFFICIENT_BALANCE');
  }

  const payoutAccount = await prisma.payoutAccount.findFirst({
    where: { id: input.payoutAccountId, agentId },
    select: { id: true, status: true, providerRecipientCode: true },
  });
  if (!payoutAccount) {
    throw new NotFoundError('Payout account was not found', undefined, 'PAYOUT_ACCOUNT_NOT_FOUND');
  }
  if (payoutAccount.status === 'REJECTED') {
    throw new BadRequestError('This payout account is not eligible for withdrawals', undefined, 'PAYOUT_ACCOUNT_REJECTED');
  }

  const amount = BigInt(input.amountKobo);
  const reference = generateWithdrawalReference();
  const balanceAfter = wallet.availableBalanceKobo - amount;

  const withdrawal = await prisma.$transaction(async (tx) => {
    const created = await tx.withdrawal.create({
      data: {
        reference,
        agentId,
        payoutAccountId: payoutAccount.id,
        amountKobo: amount,
        currency: wallet.currency,
        agentWalletId: wallet.id,
      },
      select: { id: true, reference: true, status: true },
    });

    await tx.agentWallet.update({
      where: { id: wallet.id },
      data: { availableBalanceKobo: { decrement: amount } },
    });

    await tx.walletTransaction.create({
      data: {
        walletId: wallet.id,
        type: 'WITHDRAWAL',
        direction: 'DEBIT',
        amountKobo: amount,
        balanceAfterKobo: balanceAfter,
        reference,
        description: 'Withdrawal request',
        withdrawalId: created.id,
      },
    });

    return created;
  });

  if (env.PAYSTACK_SECRET_KEY && payoutAccount.providerRecipientCode) {
    try {
      const transfer = await initiateTransfer({
        amountKobo: amount,
        recipientCode: payoutAccount.providerRecipientCode,
        reference,
        reason: 'Spatryx wallet withdrawal',
      });
      await prisma.withdrawal.update({
        where: { id: withdrawal.id },
        data: { status: 'PROCESSING', providerTransferCode: transfer.transfer_code },
      });
      return { ...withdrawal, status: 'PROCESSING' as const };
    } catch {
      // leave the withdrawal pending for manual processing
    }
  }

  return withdrawal;
}

export async function getWithdrawal(agentId: string, withdrawalId: string) {
  const withdrawal = await prisma.withdrawal.findFirst({
    where: { id: withdrawalId, agentId },
    select: {
      id: true,
      reference: true,
      amountKobo: true,
      feeKobo: true,
      currency: true,
      status: true,
      failureReason: true,
      processedAt: true,
      createdAt: true,
      payoutAccount: {
        select: { id: true, bankName: true, accountNumber: true, accountName: true },
      },
    },
  });
  if (!withdrawal) {
    throw new NotFoundError('Withdrawal was not found', undefined, 'WITHDRAWAL_NOT_FOUND');
  }
  return withdrawal;
}

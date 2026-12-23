import { env } from '../../../config/env.js';
import { ServiceUnavailableError } from '../../errors/index.js';
import { verifyHmacSha512 } from '../../utils/crypto.js';

interface PaystackEnvelope<T> {
  status: boolean;
  message: string;
  data: T;
}

export interface InitializeTransactionInput {
  email: string;
  amountKobo: number | bigint;
  reference: string;
  callbackUrl?: string;
  channels?: string[];
  metadata?: Record<string, unknown>;
}

export interface InitializeTransactionData {
  authorization_url: string;
  access_code: string;
  reference: string;
}

export interface VerifyTransactionData {
  id: number;
  status: string;
  reference: string;
  amount: number;
  currency: string;
  channel?: string;
  paid_at?: string;
  gateway_response?: string;
  customer?: { email?: string };
  authorization?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}

function requireSecretKey(): string {
  if (!env.PAYSTACK_SECRET_KEY) {
    throw new ServiceUnavailableError('Paystack is not configured (PAYSTACK_SECRET_KEY missing)');
  }
  return env.PAYSTACK_SECRET_KEY;
}

const PAYSTACK_TIMEOUT_MS = 15_000;

async function paystackRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const secretKey = requireSecretKey();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PAYSTACK_TIMEOUT_MS);
  const signal = init?.signal ? AbortSignal.any([init.signal, controller.signal]) : controller.signal;

  let response: Response;
  try {
    response = await fetch(`${env.PAYSTACK_BASE_URL}${path}`, {
      ...init,
      signal,
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new ServiceUnavailableError('Paystack request timed out', { timeoutMs: PAYSTACK_TIMEOUT_MS });
    }
    throw new ServiceUnavailableError('Unable to reach Paystack', {
      cause: error instanceof Error ? error.message : 'network error',
    });
  } finally {
    clearTimeout(timeout);
  }

  const text = await response.text();
  let body: PaystackEnvelope<T>;
  try {
    body = JSON.parse(text) as PaystackEnvelope<T>;
  } catch {
    throw new ServiceUnavailableError('Paystack returned an invalid response', {
      status: response.status,
    });
  }

  if (!response.ok || !body.status) {
    throw new ServiceUnavailableError(body.message || 'Paystack request failed', {
      status: response.status,
    });
  }

  return body.data;
}

export interface PaystackBankData {
  name: string;
  code: string;
  slug?: string;
}

export async function listPaystackBanks(): Promise<PaystackBankData[]> {
  const banks = await paystackRequest<PaystackBankData[]>('/bank?country=nigeria&currency=NGN');
  if (!Array.isArray(banks)) {
    throw new ServiceUnavailableError('Paystack returned an invalid bank directory');
  }
  return banks;
}

export async function initializeTransaction(
  input: InitializeTransactionInput,
): Promise<InitializeTransactionData> {
  return paystackRequest<InitializeTransactionData>('/transaction/initialize', {
    method: 'POST',
    body: JSON.stringify({
      email: input.email,
      amount: Number(input.amountKobo),
      reference: input.reference,
      ...(input.callbackUrl ? { callback_url: input.callbackUrl } : {}),
      ...(input.channels ? { channels: input.channels } : {}),
      ...(input.metadata ? { metadata: input.metadata } : {}),
    }),
  });
}

export async function verifyTransaction(reference: string): Promise<VerifyTransactionData> {
  return paystackRequest<VerifyTransactionData>(`/transaction/verify/${encodeURIComponent(reference)}`);
}

export interface ResolvedAccountData {
  account_number: string;
  account_name: string;
  bank_id?: number;
}

export async function resolveAccount(accountNumber: string, bankCode: string): Promise<ResolvedAccountData> {
  const query = new URLSearchParams({ account_number: accountNumber, bank_code: bankCode });
  return paystackRequest<ResolvedAccountData>(`/bank/resolve?${query.toString()}`);
}

export interface TransferRecipientInput {
  name: string;
  accountNumber: string;
  bankCode: string;
  currency?: string;
}

export interface TransferRecipientData {
  recipient_code: string;
  type?: string;
  details?: Record<string, unknown>;
}

export async function createTransferRecipient(
  input: TransferRecipientInput,
): Promise<TransferRecipientData> {
  return paystackRequest<TransferRecipientData>('/transferrecipient', {
    method: 'POST',
    body: JSON.stringify({
      type: 'nuban',
      name: input.name,
      account_number: input.accountNumber,
      bank_code: input.bankCode,
      currency: input.currency ?? 'NGN',
    }),
  });
}

export interface InitiateTransferInput {
  amountKobo: number | bigint;
  recipientCode: string;
  reference: string;
  reason?: string;
}

export interface InitiateTransferData {
  transfer_code: string;
  status: string;
  reference: string;
}

export async function initiateTransfer(input: InitiateTransferInput): Promise<InitiateTransferData> {
  return paystackRequest<InitiateTransferData>('/transfer', {
    method: 'POST',
    body: JSON.stringify({
      source: 'balance',
      amount: Number(input.amountKobo),
      recipient: input.recipientCode,
      reference: input.reference,
      ...(input.reason ? { reason: input.reason } : {}),
    }),
  });
}


export interface RefundTransactionInput {
  reference: string;
  amountKobo?: number | bigint;
  reason?: string;
}

export interface RefundTransactionData {
  id: number;
  status: string;
  amount: number;
  currency: string;
  transaction?: { reference?: string };
}

export async function refundTransaction(
  input: RefundTransactionInput,
): Promise<RefundTransactionData> {
  return paystackRequest<RefundTransactionData>('/refund', {
    method: 'POST',
    body: JSON.stringify({
      transaction: input.reference,
      ...(input.amountKobo !== undefined ? { amount: Number(input.amountKobo) } : {}),
      ...(input.reason ? { merchant_note: input.reason } : {}),
    }),
  });
}
export function verifyPaystackSignature(
  rawBody: string | Buffer,
  signature: string | null | undefined,
): boolean {
  if (!signature || !env.PAYSTACK_SECRET_KEY) {
    return false;
  }
  return verifyHmacSha512(env.PAYSTACK_SECRET_KEY, rawBody, signature);
}


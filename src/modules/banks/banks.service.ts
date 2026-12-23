import { prisma } from '../../database/prisma.js';
import { env } from '../../config/env.js';
import { ServiceUnavailableError } from '../../shared/errors/index.js';
import { listPaystackBanks } from '../../shared/services/payment/paystack.client.js';
import type { PaystackBankData } from '../../shared/services/payment/paystack.client.js';

export interface BankSummary {
  id: string;
  name: string;
  code: string;
  slug: string | null;
}

export interface BankSyncResult {
  synced: number;
  created: number;
  updated: number;
  deactivated: number;
  duplicatesSkipped: number;
}

interface DesiredBank {
  name: string;
  code: string;
  slug: string;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 140);
}

function normalizeBanks(input: PaystackBankData[]): {
  banks: DesiredBank[];
  duplicatesSkipped: number;
} {
  const byCode = new Map<string, DesiredBank>();
  let duplicatesSkipped = 0;

  for (const record of input) {
    const code = typeof record.code === 'string' ? record.code.trim() : '';
    const name = typeof record.name === 'string' ? record.name.trim() : '';
    if (!code || !name) {
      continue;
    }

    const baseSlug =
      (typeof record.slug === 'string' ? slugify(record.slug) : '') || slugify(name) || `bank-${code}`;
    if (byCode.has(code)) {
      duplicatesSkipped += 1;
    }
    byCode.set(code, { code, name, slug: baseSlug });
  }

  const slugOwners = new Map<string, string>();
  const banks: DesiredBank[] = [];
  for (const bank of byCode.values()) {
    let slug = bank.slug;
    let suffix = 2;
    while (slugOwners.has(slug) && slugOwners.get(slug) !== bank.code) {
      slug = `${bank.slug}-${bank.code}${suffix > 2 ? `-${suffix}` : ''}`.slice(0, 160);
      suffix += 1;
    }
    slugOwners.set(slug, bank.code);
    banks.push({ ...bank, slug });
  }

  return { banks, duplicatesSkipped };
}

export async function listBanks(): Promise<BankSummary[]> {
  let banks = await prisma.bank.findMany({
    where: { active: true },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, code: true, slug: true },
  });

  if (banks.length === 0 && env.PAYSTACK_SECRET_KEY) {
    await syncBanks();
    banks = await prisma.bank.findMany({
      where: { active: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, code: true, slug: true },
    });
  }

  return banks;
}

export async function syncBanks(): Promise<BankSyncResult> {
  if (!env.PAYSTACK_SECRET_KEY) {
    throw new ServiceUnavailableError('Paystack is not configured (PAYSTACK_SECRET_KEY missing)');
  }

  const providerBanks = await listPaystackBanks();
  if (providerBanks.length === 0) {
    throw new ServiceUnavailableError('Paystack returned an empty bank directory');
  }

  const { banks, duplicatesSkipped } = normalizeBanks(providerBanks);
  if (banks.length === 0) {
    throw new ServiceUnavailableError('Paystack bank directory did not contain valid banks');
  }

  const desiredCodes = banks.map((bank) => bank.code);
  const desiredSlugs = banks.map((bank) => bank.slug);
  const existing = await prisma.bank.findMany({
    where: { code: { in: desiredCodes } },
    select: { code: true },
  });
  const existingCodes = new Set(existing.map((bank) => bank.code));

  const result = await prisma.$transaction(
    async (tx) => {
      await tx.bank.updateMany({
        where: {
          OR: [{ code: { in: desiredCodes } }, { slug: { in: desiredSlugs } }],
        },
        data: { slug: null },
      });

      for (const bank of banks) {
        await tx.bank.upsert({
          where: { code: bank.code },
          create: { name: bank.name, code: bank.code, slug: bank.slug, active: true },
          update: { name: bank.name, slug: bank.slug, active: true },
        });
      }

      const deactivated = await tx.bank.updateMany({
        where: { code: { notIn: desiredCodes }, active: true },
        data: { active: false },
      });

      return { deactivated: deactivated.count };
    },
    { timeout: 30_000, maxWait: 5_000 },
  );

  const created = banks.filter((bank) => !existingCodes.has(bank.code)).length;

  return {
    synced: banks.length,
    created,
    updated: banks.length - created,
    deactivated: result.deactivated,
    duplicatesSkipped,
  };
}

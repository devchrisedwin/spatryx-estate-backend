import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  prisma: {
    bank: {
      findMany: vi.fn(),
      updateMany: vi.fn(),
      upsert: vi.fn(),
    },
    $transaction: vi.fn(),
  },
  listPaystackBanks: vi.fn(),
}));

vi.mock('../src/config/env.js', () => ({
  env: {
    PAYSTACK_SECRET_KEY: 'test-secret',
    PAYSTACK_BASE_URL: 'https://paystack.test',
  },
}));

vi.mock('../src/database/prisma.js', () => ({ prisma: mocks.prisma }));

vi.mock('../src/shared/services/payment/paystack.client.js', () => ({
  listPaystackBanks: mocks.listPaystackBanks,
}));

import { syncBanks } from '../src/modules/banks/banks.service.js';

describe('bank directory sync', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.prisma.bank.findMany.mockResolvedValue([]);
    mocks.prisma.bank.upsert.mockResolvedValue({});
    mocks.prisma.bank.updateMany.mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 0 });
    mocks.prisma.$transaction.mockImplementation(
      async (callback: (tx: { bank: typeof mocks.prisma.bank }) => Promise<unknown>) =>
        callback({ bank: mocks.prisma.bank }),
    );
  });

  it('deduplicates provider banks that share a code', async () => {
    mocks.listPaystackBanks.mockResolvedValue([
      { name: 'BANKIT MFB', code: '50572', slug: 'bankit-mfb-ng' },
      { name: 'BANKIT MICROFINANCE BANK LTD', code: '50572', slug: 'bankit-microfinance-bank-ltd-ng' },
    ]);

    const result = await syncBanks();

    expect(result.synced).toBe(1);
    expect(result.duplicatesSkipped).toBe(1);
    expect(mocks.prisma.bank.upsert).toHaveBeenCalledTimes(1);
    expect(mocks.prisma.bank.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { code: '50572' },
        create: expect.objectContaining({ name: 'BANKIT MICROFINANCE BANK LTD' }),
        update: expect.objectContaining({ name: 'BANKIT MICROFINANCE BANK LTD' }),
      }),
    );
  });

  it('frees colliding slugs before assigning provider slugs', async () => {
    mocks.listPaystackBanks.mockResolvedValue([
      { name: 'Example Bank', code: '123', slug: 'example-bank' },
    ]);

    await syncBanks();

    expect(mocks.prisma.bank.updateMany).toHaveBeenNthCalledWith(1, {
      where: {
        OR: [{ code: { in: ['123'] } }, { slug: { in: ['example-bank'] } }],
      },
      data: { slug: null },
    });
    expect(mocks.prisma.bank.upsert).toHaveBeenCalledWith({
      where: { code: '123' },
      create: { name: 'Example Bank', code: '123', slug: 'example-bank', active: true },
      update: { name: 'Example Bank', slug: 'example-bank', active: true },
    });
  });

  it('deactivates stale banks instead of leaving them selectable', async () => {
    mocks.listPaystackBanks.mockResolvedValue([
      { name: 'Example Bank', code: '123', slug: 'example-bank' },
    ]);
    mocks.prisma.bank.updateMany.mockReset();
    mocks.prisma.bank.updateMany.mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 3 });

    const result = await syncBanks();

    expect(result.deactivated).toBe(3);
    expect(mocks.prisma.bank.updateMany).toHaveBeenNthCalledWith(2, {
      where: { code: { notIn: ['123'] }, active: true },
      data: { active: false },
    });
  });

  it('rejects an empty provider directory without deactivating every bank', async () => {
    mocks.listPaystackBanks.mockResolvedValue([]);

    await expect(syncBanks()).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    expect(mocks.prisma.$transaction).not.toHaveBeenCalled();
    expect(mocks.prisma.bank.updateMany).not.toHaveBeenCalled();
  });
});

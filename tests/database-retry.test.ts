import { describe, expect, it, vi } from 'vitest';
import { isTransientDatabaseError, withDatabaseRetry } from '../src/shared/utils/database-retry.js';

describe('database retry handling', () => {
  it('classifies transient connection errors', () => {
    expect(isTransientDatabaseError({ code: 'P1001' })).toBe(true);
    expect(isTransientDatabaseError({ errorCode: 'P1017' })).toBe(true);
    expect(isTransientDatabaseError(new Error("Can't reach database server at db.example.com"))).toBe(true);
    expect(isTransientDatabaseError({ code: 'P2002' })).toBe(false);
    expect(isTransientDatabaseError(new Error('Validation failed'))).toBe(false);
  });

  it('retries transient failures and returns the successful result', async () => {
    let attempts = 0;
    const operation = vi.fn(async () => {
      attempts += 1;
      if (attempts < 3) {
        throw Object.assign(new Error('Database unavailable'), { code: 'P1001' });
      }
      return 'ok';
    });

    await expect(withDatabaseRetry(operation, { delaysMs: [0, 0] })).resolves.toBe('ok');
    expect(operation).toHaveBeenCalledTimes(3);
  });

  it('stops after the configured retry limit', async () => {
    const operation = vi.fn(async () => {
      throw Object.assign(new Error('Database unavailable'), { code: 'P1001' });
    });

    await expect(withDatabaseRetry(operation, { delaysMs: [0, 0] })).rejects.toMatchObject({
      code: 'P1001',
    });
    expect(operation).toHaveBeenCalledTimes(3);
  });

  it('does not retry non-transient failures', async () => {
    const operation = vi.fn(async () => {
      throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
    });

    await expect(withDatabaseRetry(operation, { delaysMs: [0, 0] })).rejects.toMatchObject({
      code: 'P2002',
    });
    expect(operation).toHaveBeenCalledTimes(1);
  });
});

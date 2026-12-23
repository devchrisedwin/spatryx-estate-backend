import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';
import { AppError, NotFoundError } from '../src/shared/errors/index.js';

const mocks = vi.hoisted(() => ({
  prisma: {
    incident: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      count: vi.fn(),
    },
    incidentEvent: {
      create: vi.fn(),
      createMany: vi.fn(),
    },
    auditLog: {
      create: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

vi.mock('../src/database/prisma.js', () => ({ prisma: mocks.prisma }));

import {
  loadRecoverableActions,
  recordIncident,
  recoverSuccessfulRequest,
  resolveIncident,
} from '../src/modules/admin/admin-incident.service.js';

const userId = '11111111-1111-4111-8111-111111111111';

function request(overrides: Record<string, unknown> = {}): Request {
  return {
    method: 'GET',
    originalUrl: `/users/${userId}`,
    baseUrl: '',
    path: `/users/${userId}`,
    requestId: 'req-123',
    headers: {},
    route: { path: '/users/:id' },
    ...overrides,
  } as unknown as Request;
}

describe('incident capture', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.prisma.$transaction.mockImplementation(async (operations: unknown) =>
      Array.isArray(operations) ? Promise.all(operations) : operations,
    );
    mocks.prisma.incident.findUnique.mockResolvedValue(null);
    mocks.prisma.incident.create.mockResolvedValue({ id: 'incident-1' });
    mocks.prisma.incident.update.mockResolvedValue({});
    mocks.prisma.incidentEvent.create.mockResolvedValue({});
    mocks.prisma.incidentEvent.createMany.mockResolvedValue({ count: 1 });
    mocks.prisma.auditLog.create.mockResolvedValue({});
  });

  it('captures server errors with a sanitized metadata snapshot', async () => {
    const error = new Error('Database connection failed');
    const appError = new AppError('Database connection failed', 500, 'DATABASE_ERROR', {
      password: 'super-secret',
      nested: { token: 'abc123', retry: 2 },
    });
    const req = request({
      method: 'POST',
      auth: { userId, role: 'AGENT', tokenId: 'session-1' },
    });

    const incidentId = await recordIncident({
      request: req,
      error,
      appError,
      category: 'DATABASE',
      severity: 'CRITICAL',
    });

    expect(incidentId).toBe('incident-1');
    expect(mocks.prisma.incident.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          category: 'DATABASE',
          severity: 'CRITICAL',
          method: 'POST',
          path: '/users/{id}',
          affectedUserId: userId,
          metadata: {
            password: '[redacted]',
            nested: { token: '[redacted]', retry: 2 },
          },
          events: {
            create: expect.objectContaining({ kind: 'OPENED', requestId: 'req-123' }),
          },
        }),
      }),
    );
  });

  it('groups repeat failures by fingerprint and records an occurrence event', async () => {
    mocks.prisma.incident.findUnique.mockResolvedValue({ id: 'incident-1', status: 'UNRESOLVED' });
    const req = request();

    const incidentId = await recordIncident({
      request: req,
      appError: new AppError('Paystack request failed', 503, 'SERVICE_UNAVAILABLE'),
    });

    expect(incidentId).toBe('incident-1');
    expect(mocks.prisma.incident.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'incident-1' },
        data: expect.objectContaining({ occurrenceCount: { increment: 1 } }),
      }),
    );
    expect(mocks.prisma.incidentEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ kind: 'OCCURRENCE' }) }),
    );
  });

  it('reopens a resolved incident when the same failure returns', async () => {
    mocks.prisma.incident.findUnique.mockResolvedValue({ id: 'incident-1', status: 'RESOLVED' });

    await recordIncident({
      request: request(),
      appError: new AppError('Authentication required', 401, 'UNAUTHORIZED'),
    });

    expect(mocks.prisma.incident.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'UNRESOLVED', resolvedAt: null }),
      }),
    );
    expect(mocks.prisma.incidentEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ kind: 'REOPENED' }) }),
    );
  });

  it('ignores expected client errors that do not need incident tracking', async () => {
    const incidentId = await recordIncident({
      request: request(),
      appError: new NotFoundError('Not here'),
    });

    expect(incidentId).toBeNull();
    expect(mocks.prisma.incident.findUnique).not.toHaveBeenCalled();
    expect(mocks.prisma.incident.create).not.toHaveBeenCalled();
  });

  it('auto-resolves recoverable external failures after a successful retry', async () => {
    mocks.prisma.incident.findMany.mockResolvedValue([{ id: 'incident-1' }]);
    const req = request({ method: 'POST', originalUrl: '/admin/banks/sync', route: { path: '/banks/sync' }, baseUrl: '/admin' });

    await recordIncident({
      request: req,
      appError: new AppError('Paystack is unavailable', 503, 'SERVICE_UNAVAILABLE'),
    });
    mocks.prisma.incident.findMany.mockResolvedValue([{ id: 'incident-1' }]);

    await recoverSuccessfulRequest(req);

    expect(mocks.prisma.incident.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          actionKey: 'POST /admin/banks/sync',
          status: 'UNRESOLVED',
          OR: [
            { category: { in: ['EXTERNAL', 'RATE_LIMIT'] } },
            { category: 'DATABASE', code: { in: ['DATABASE_UNAVAILABLE'] } },
          ],
        }),
      }),
    );
    expect(mocks.prisma.incident.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'RESOLVED', resolutionType: 'SELF_RESOLVED' }),
      }),
    );
    expect(mocks.prisma.incidentEvent.createMany).toHaveBeenCalled();
  });

  it('auto-resolves transient database failures after a successful retry', async () => {
    const req = request({
      originalUrl: '/admin/articles?page=1',
      path: '/admin/articles',
      route: { path: '/articles' },
      baseUrl: '/admin',
    });

    await recordIncident({
      request: req,
      appError: new AppError(
        'Database is temporarily unavailable. Please retry shortly.',
        503,
        'DATABASE_UNAVAILABLE',
      ),
      category: 'DATABASE',
      severity: 'CRITICAL',
    });
    mocks.prisma.incident.findMany.mockResolvedValue([{ id: 'incident-db' }]);

    await recoverSuccessfulRequest(req);

    expect(mocks.prisma.incident.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          actionKey: 'GET /admin/articles',
          status: 'UNRESOLVED',
          OR: [
            { category: { in: ['EXTERNAL', 'RATE_LIMIT'] } },
            { category: 'DATABASE', code: { in: ['DATABASE_UNAVAILABLE'] } },
          ],
        }),
      }),
    );
    expect(mocks.prisma.incident.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'incident-db' },
        data: expect.objectContaining({ status: 'RESOLVED', resolutionType: 'SELF_RESOLVED' }),
      }),
    );
  });

  it('hydrates recoverable actions after a process restart', async () => {
    const req = request({
      originalUrl: '/admin/amenities?page=1',
      path: '/admin/amenities',
      route: { path: '/amenities' },
      baseUrl: '/admin',
    });
    mocks.prisma.incident.findMany.mockResolvedValueOnce([{ actionKey: 'GET /admin/amenities' }]);

    await loadRecoverableActions();
    mocks.prisma.incident.findMany.mockResolvedValueOnce([{ id: 'incident-hydrated' }]);

    await recoverSuccessfulRequest(req);

    expect(mocks.prisma.incident.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'incident-hydrated' },
        data: expect.objectContaining({ status: 'RESOLVED', resolutionType: 'SELF_RESOLVED' }),
      }),
    );
  });

  it('does not auto-resolve non-transient database failures', async () => {
    const req = request({
      originalUrl: '/admin/listing-categories?page=1',
      path: '/admin/listing-categories',
      route: { path: '/listing-categories' },
      baseUrl: '/admin',
    });

    await recordIncident({
      request: req,
      appError: new AppError('Database request failed', 500, 'DATABASE_ERROR'),
      category: 'DATABASE',
      severity: 'CRITICAL',
    });

    await recoverSuccessfulRequest(req);

    expect(mocks.prisma.incident.findMany).not.toHaveBeenCalled();
  });

  it('marks incidents resolved by the technical team as technically resolved', async () => {
    mocks.prisma.incident.findUnique.mockResolvedValue({ id: 'incident-1', status: 'UNRESOLVED' });
    mocks.prisma.incident.update.mockResolvedValue({ id: 'incident-1' });

    await resolveIncident(
      {
        adminId: '22222222-2222-4222-8222-222222222222',
        role: 'SUPER_ADMIN',
        ipAddress: '127.0.0.1',
        userAgent: 'vitest',
      },
      'incident-1',
      'Fixed by the technical team',
    );

    expect(mocks.prisma.incident.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'RESOLVED',
          resolutionType: 'TECHNICALLY_RESOLVED',
          resolutionNote: 'Fixed by the technical team',
          resolvedById: '22222222-2222-4222-8222-222222222222',
        }),
      }),
    );
    expect(mocks.prisma.auditLog.create).toHaveBeenCalled();
  });
});

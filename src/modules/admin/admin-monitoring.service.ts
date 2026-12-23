import os from 'node:os';
import { env } from '../../config/env.js';
import { prisma } from '../../database/prisma.js';
import { logger } from '../../shared/services/logger.js';

type MonitorStatus = 'up' | 'down' | 'degraded';

function megabytes(bytes: number): number {
  return Math.round((bytes / 1024 / 1024) * 10) / 10;
}

function integration(
  key: string,
  label: string,
  configured: boolean,
  detail: string,
): { key: string; label: string; status: 'configured' | 'missing'; detail: string } {
  return { key, label, status: configured ? 'configured' : 'missing', detail };
}

async function safeCount(run: () => Promise<number>): Promise<number | null> {
  try {
    return await run();
  } catch {
    return null;
  }
}

export async function getMonitoringOverview() {
  const now = new Date();
  const startedAt = performance.now();
  let databaseStatus: MonitorStatus = 'up';
  let databaseError: string | undefined;

  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch (error) {
    databaseStatus = 'down';
    databaseError = error instanceof Error ? error.message : 'Database ping failed';
    logger.warn({ error: databaseError }, 'Monitoring database ping failed');
  }

  const databaseLatencyMs = Math.round(performance.now() - startedAt);

  const integrations = [
    integration(
      'email',
      'Email delivery',
      Boolean(env.RESEND_API_KEY),
      env.RESEND_API_KEY ? `Resend · ${env.EMAIL_FROM}` : 'RESEND_API_KEY is not configured',
    ),
    integration(
      'payments',
      'Payments',
      Boolean(env.PAYSTACK_SECRET_KEY),
      env.PAYSTACK_SECRET_KEY ? `Paystack · ${env.PAYSTACK_BASE_URL}` : 'PAYSTACK_SECRET_KEY is not configured',
    ),
    integration(
      'sms',
      'SMS',
      Boolean(env.SMS_API_KEY),
      env.SMS_API_KEY ? `${env.SMS_PROVIDER} · ${env.SMS_SENDER_ID}` : 'SMS_API_KEY is not configured',
    ),
    integration(
      'storage',
      'File storage',
      env.STORAGE_DRIVER === 'local' || env.STORAGE_DRIVER === 'cloudinary'
        ? env.STORAGE_DRIVER === 'local' || Boolean(env.CLOUDINARY_CLOUD_NAME)
        : Boolean(env.S3_BUCKET || env.SUPABASE_URL),
      env.STORAGE_DRIVER === 'cloudinary'
        ? `Cloudinary · ${env.CLOUDINARY_CLOUD_NAME ?? 'missing cloud name'}`
        : env.STORAGE_DRIVER,
    ),
  ];

  const criticalOk = databaseStatus === 'up';
  const emailReady = integrations[0]?.status === 'configured';
  const paymentsReady = integrations[1]?.status === 'configured';
  const status: MonitorStatus = !criticalOk ? 'down' : emailReady && paymentsReady ? 'up' : 'degraded';

  const counts =
    databaseStatus === 'up'
      ? {
          users: await safeCount(() => prisma.user.count({ where: { deletedAt: null } })),
          agents: await safeCount(() => prisma.user.count({ where: { role: 'AGENT', deletedAt: null } })),
          listedProperties: await safeCount(() => prisma.listing.count({ where: { status: 'PUBLISHED' } })),
          pendingListings: await safeCount(() => prisma.listing.count({ where: { status: 'PENDING_REVIEW' } })),
          pendingWithdrawals: await safeCount(() =>
            prisma.withdrawal.count({ where: { status: { in: ['PENDING', 'PROCESSING'] } } }),
          ),
          openDisputes: await safeCount(() =>
            prisma.dispute.count({ where: { status: { in: ['OPEN', 'UNDER_REVIEW', 'ESCALATED'] } } }),
          ),
          openServiceRequests: await safeCount(() =>
            prisma.serviceRequest.count({
              where: {
                status: { in: ['AWAITING_PAYMENT', 'PAID', 'CONSULTATION', 'FIELD_WORK', 'REPORT_DELIVERED'] },
              },
            }),
          ),
          scheduledBroadcasts: await safeCount(() =>
            prisma.notificationBroadcast.count({ where: { status: 'SCHEDULED' } }),
          ),
          activeAdminSessions: await safeCount(() =>
            prisma.adminRefreshToken.count({ where: { revokedAt: null, expiresAt: { gt: now } } }),
          ),
        }
      : null;

  const recentAuditLogs =
    databaseStatus === 'up'
      ? await prisma.auditLog
          .findMany({
            take: 12,
            orderBy: { createdAt: 'desc' },
            include: { admin: { select: { email: true, role: true } } },
          })
          .catch(() => [])
      : [];

  const memory = process.memoryUsage();
  const cpu = process.cpuUsage();
  const totalMemory = os.totalmem();

  return {
    status,
    appName: env.APP_NAME,
    environment: env.NODE_ENV,
    generatedAt: now,
    uptimeSeconds: Math.round(process.uptime()),
    database: {
      status: databaseStatus,
      latencyMs: databaseLatencyMs,
      ...(databaseError ? { error: databaseError } : {}),
    },
    runtime: {
      pid: process.pid,
      nodeVersion: process.version,
      platform: `${os.type()} ${os.release()}`,
      architecture: os.arch(),
      hostname: os.hostname(),
      cpuModel: os.cpus()[0]?.model ?? 'Unknown CPU',
      cpuCores: os.cpus().length,
      loadAverage: os.loadavg().map((value) => Math.round(value * 100) / 100),
      memory: {
        rssMb: megabytes(memory.rss),
        heapUsedMb: megabytes(memory.heapUsed),
        heapTotalMb: megabytes(memory.heapTotal),
        externalMb: megabytes(memory.external),
      },
      cpuTime: {
        userMs: Math.round(cpu.user / 1000),
        systemMs: Math.round(cpu.system / 1000),
      },
      systemMemory: {
        totalMb: megabytes(totalMemory),
        freeMb: megabytes(os.freemem()),
        usedPercent: Math.round(((totalMemory - os.freemem()) / totalMemory) * 1000) / 10,
      },
    },
    integrations,
    counts,
    recentAuditLogs: recentAuditLogs.map((entry) => ({
      id: entry.id,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      adminEmail: entry.admin?.email ?? null,
      adminRole: entry.admin?.role ?? null,
      ipAddress: entry.ipAddress,
      createdAt: entry.createdAt,
    })),
  };
}

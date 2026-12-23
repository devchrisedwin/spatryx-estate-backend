import { randomUUID } from 'node:crypto';
import { prisma } from '../../database/prisma.js';
import { NotFoundError } from '../../shared/errors/index.js';
import type { AdminReportQuery } from './admin.validation.js';

function rangeFromQuery(query: AdminReportQuery): { from: Date; to: Date } {
  const to = query.to ?? new Date();
  const from = query.from ?? new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);
  return { from, to };
}

function bucketKey(date: Date, groupBy: 'day' | 'month'): string {
  const iso = date.toISOString();
  return groupBy === 'month' ? iso.slice(0, 7) : iso.slice(0, 10);
}

function sumBigInts(values: bigint[]): bigint {
  return values.reduce((total, value) => total + value, 0n);
}

export async function getDashboard() {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [
    users,
    agents,
    listings,
    pendingReview,
    servicesOpen,
    dealsOpen,
    disputesOpen,
    activeSubscriptions,
    revenue,
    escrowHeld,
    pendingWithdrawals,
  ] = await Promise.all([
    prisma.user.count({ where: { deletedAt: null } }),
    prisma.user.count({ where: { role: 'AGENT', deletedAt: null } }),
    prisma.listing.count({ where: { status: 'PUBLISHED' } }),
    prisma.listing.count({ where: { status: 'PENDING_REVIEW' } }),
    prisma.serviceRequest.count({
      where: { status: { in: ['AWAITING_PAYMENT', 'PAID', 'CONSULTATION', 'FIELD_WORK', 'REPORT_DELIVERED'] } },
    }),
    prisma.deal.count({
      where: { status: { in: ['SUBMITTED', 'BUYER_CONFIRMED', 'PAID_ESCROW', 'COMMISSION_PENDING'] } },
    }),
    prisma.dispute.count({ where: { status: { in: ['OPEN', 'UNDER_REVIEW', 'ESCALATED'] } } }),
    prisma.subscription.count({ where: { status: 'ACTIVE' } }),
    prisma.payment.findMany({ where: { status: 'SUCCESS' }, select: { amountKobo: true } }),
    prisma.escrow.findMany({
      where: { status: { in: ['FUNDED', 'HELD', 'DISPUTED'] } },
      select: { amountKobo: true },
    }),
    prisma.withdrawal.count({ where: { status: { in: ['PENDING', 'PROCESSING'] } } }),
  ]);

  const signupsLast30 = await prisma.user.count({ where: { createdAt: { gte: since }, deletedAt: null } });

  return {
    users,
    agents,
    listings,
    pendingReview,
    servicesOpen,
    dealsOpen,
    disputesOpen,
    activeSubscriptions,
    signupsLast30,
    pendingWithdrawals,
    revenueKobo: sumBigInts(revenue.map((row) => row.amountKobo)),
    escrowHeldKobo: sumBigInts(escrowHeld.map((row) => row.amountKobo)),
  };
}

export async function revenueReport(query: AdminReportQuery) {
  const { from, to } = rangeFromQuery(query);
  const payments = await prisma.payment.findMany({
    where: { status: 'SUCCESS', paidAt: { gte: from, lte: to } },
    select: { purpose: true, amountKobo: true, paidAt: true },
  });
  const byPurpose = new Map<string, bigint>();
  const buckets = new Map<string, bigint>();
  for (const payment of payments) {
    byPurpose.set(payment.purpose, (byPurpose.get(payment.purpose) ?? 0n) + payment.amountKobo);
    const key = bucketKey(payment.paidAt ?? from, query.groupBy);
    buckets.set(key, (buckets.get(key) ?? 0n) + payment.amountKobo);
  }

  const commissions = await prisma.commission.findMany({
    where: { createdAt: { gte: from, lte: to } },
    include: { deal: { select: { agencyFeeKobo: true } } },
  });
  const platformCutKobo = commissions.reduce(
    (total, commission) => total + (commission.deal.agencyFeeKobo - commission.amountKobo),
    0n,
  );

  return {
    from,
    to,
    totalKobo: sumBigInts(payments.map((payment) => payment.amountKobo)),
    byPurpose: Object.fromEntries([...byPurpose.entries()]),
    series: [...buckets.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([period, amountKobo]) => ({ period, amountKobo })),
    commissionPlatformCutKobo: platformCutKobo,
    commissionCount: commissions.length,
  };
}

export async function usersGrowthReport(query: AdminReportQuery) {
  const { from, to } = rangeFromQuery(query);
  const [signups, activated] = await Promise.all([
    prisma.user.findMany({ where: { createdAt: { gte: from, lte: to } }, select: { createdAt: true } }),
    prisma.user.findMany({
      where: { createdAt: { gte: from, lte: to }, status: 'ACTIVE' },
      select: { createdAt: true },
    }),
  ]);
  const signupBuckets = new Map<string, number>();
  const activationBuckets = new Map<string, number>();
  for (const user of signups) {
    const key = bucketKey(user.createdAt, query.groupBy);
    signupBuckets.set(key, (signupBuckets.get(key) ?? 0) + 1);
  }
  for (const user of activated) {
    const key = bucketKey(user.createdAt, query.groupBy);
    activationBuckets.set(key, (activationBuckets.get(key) ?? 0) + 1);
  }
  const periods = new Set([...signupBuckets.keys(), ...activationBuckets.keys()]);
  return {
    from,
    to,
    totalSignups: signups.length,
    totalActivated: activated.length,
    series: [...periods]
      .sort((a, b) => a.localeCompare(b))
      .map((period) => ({
        period,
        signups: signupBuckets.get(period) ?? 0,
        activations: activationBuckets.get(period) ?? 0,
      })),
  };
}

export async function listingsReport() {
  const [byStatus, byType, byState] = await Promise.all([
    prisma.listing.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.listing.groupBy({ by: ['listingType'], _count: { _all: true } }),
    prisma.listing.groupBy({ by: ['stateId'], _count: { _all: true } }),
  ]);
  const stateIds = byState.map((row) => row.stateId).filter((id): id is string => Boolean(id));
  const states = await prisma.state.findMany({ where: { id: { in: stateIds } }, select: { id: true, name: true } });
  const stateNames = new Map(states.map((state) => [state.id, state.name]));
  return {
    total: byStatus.reduce((sum, row) => sum + row._count._all, 0),
    byStatus: byStatus.map((row) => ({ status: row.status, count: row._count._all })),
    byType: byType.map((row) => ({ type: row.listingType, count: row._count._all })),
    byState: byState.map((row) => ({
      stateId: row.stateId,
      state: row.stateId ? (stateNames.get(row.stateId) ?? 'Unknown') : 'Unknown',
      count: row._count._all,
    })),
  };
}

export async function servicesReport() {
  const [byStatus, completed] = await Promise.all([
    prisma.serviceRequest.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.serviceRequest.findMany({
      where: { status: 'COMPLETED', completedAt: { not: null } },
      select: { createdAt: true, completedAt: true },
    }),
  ]);
  const turnaroundDays =
    completed.length === 0
      ? 0
      : completed.reduce((sum, row) => {
          const end = row.completedAt?.getTime() ?? row.createdAt.getTime();
          return sum + (end - row.createdAt.getTime()) / (24 * 60 * 60 * 1000);
        }, 0) / completed.length;
  return {
    total: byStatus.reduce((sum, row) => sum + row._count._all, 0),
    byStatus: byStatus.map((row) => ({ status: row.status, count: row._count._all })),
    completed: completed.length,
    averageTurnaroundDays: Math.round(turnaroundDays * 100) / 100,
  };
}

export async function dealsReport() {
  const [byStatus, aggregate, commissions] = await Promise.all([
    prisma.deal.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.deal.aggregate({ _sum: { agencyFeeKobo: true, agreedPriceKobo: true } }),
    prisma.commission.aggregate({ _sum: { amountKobo: true }, _count: { _all: true } }),
  ]);
  return {
    total: byStatus.reduce((sum, row) => sum + row._count._all, 0),
    byStatus: byStatus.map((row) => ({ status: row.status, count: row._count._all })),
    agencyFeeVolumeKobo: aggregate._sum.agencyFeeKobo ?? 0n,
    agreedPriceVolumeKobo: aggregate._sum.agreedPriceKobo ?? 0n,
    commissionPaidKobo: commissions._sum.amountKobo ?? 0n,
    commissionCount: commissions._count._all,
  };
}

interface ExportJob {
  id: string;
  type: string;
  status: 'ready' | 'processing' | 'failed';
  csv: string;
  createdAt: Date;
}

const exportJobs = new Map<string, ExportJob>();

function toCsv(value: unknown): string {
  if (!value || typeof value !== 'object') return 'value\n';
  const rows: string[] = [];
  if (Array.isArray((value as { series?: unknown }).series)) {
    const series = (value as { series: Record<string, unknown>[] }).series;
    const headers = Object.keys(series[0] ?? {});
    rows.push(headers.join(','));
    for (const row of series) rows.push(headers.map((key) => String(row[key] ?? '')).join(','));
    return `${rows.join('\n')}\n`;
  }
  const record = value as Record<string, unknown>;
  rows.push('key,value');
  for (const [key, entry] of Object.entries(record)) {
    rows.push(`${key},"${typeof entry === 'object' ? JSON.stringify(entry) : String(entry)}"`);
  }
  return `${rows.join('\n')}\n`;
}

export async function createExportJob(input: {
  type: 'revenue' | 'users-growth' | 'listings' | 'services' | 'deals';
  from?: Date;
  to?: Date;
  groupBy: 'day' | 'month';
}) {
  const query: AdminReportQuery = { from: input.from, to: input.to, groupBy: input.groupBy };
  let report: unknown;
  switch (input.type) {
    case 'revenue':
      report = await revenueReport(query);
      break;
    case 'users-growth':
      report = await usersGrowthReport(query);
      break;
    case 'listings':
      report = await listingsReport();
      break;
    case 'services':
      report = await servicesReport();
      break;
    case 'deals':
      report = await dealsReport();
      break;
  }
  const job: ExportJob = {
    id: randomUUID(),
    type: input.type,
    status: 'ready',
    csv: toCsv(report),
    createdAt: new Date(),
  };
  exportJobs.set(job.id, job);
  return { jobId: job.id, status: job.status, downloadUrl: `/admin/reports/export/${job.id}/download` };
}

export function getExportJob(jobId: string) {
  const job = exportJobs.get(jobId);
  if (!job) {
    throw new NotFoundError('Export job was not found', undefined, 'EXPORT_NOT_FOUND');
  }
  return {
    jobId: job.id,
    type: job.type,
    status: job.status,
    createdAt: job.createdAt,
    ...(job.status === 'ready' ? { downloadUrl: `/admin/reports/export/${job.id}/download` } : {}),
  };
}

export function getExportCsv(jobId: string): { filename: string; csv: string } {
  const job = exportJobs.get(jobId);
  if (!job) {
    throw new NotFoundError('Export job was not found', undefined, 'EXPORT_NOT_FOUND');
  }
  return { filename: `spatryx-${job.type}-${job.id}.csv`, csv: job.csv };
}

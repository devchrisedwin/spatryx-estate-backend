import { createHash } from 'node:crypto';
import type { Request } from 'express';
import { Prisma } from '../../generated/prisma/client.js';
import type {
  IncidentCategory,
  IncidentSeverity,
  IncidentStatus,
} from '../../generated/prisma/enums.js';
import { env } from '../../config/env.js';
import { prisma } from '../../database/prisma.js';
import { AppError, ConflictError, NotFoundError } from '../../shared/errors/index.js';
import { logger } from '../../shared/services/logger.js';
import { recordAuditLog } from '../../shared/services/audit.service.js';
import { withDatabaseRetry } from '../../shared/utils/database-retry.js';
import type { AdminContext } from './admin.helpers.js';
import type { IncidentListQuery } from './admin-monitoring.validation.js';

const SENSITIVE_KEY = /(password|passcode|token|secret|authorization|cookie|otp|api[_-]?key|refresh|access[_-]?token|card|cvv|pin)/i;
const MAX_STRING_LENGTH = 500;
const MAX_ARRAY_LENGTH = 25;
const MAX_DEPTH = 4;
const STACK_LIMIT = 8_000;

const recoverableActions = new Set<string>();
const AUTO_RESOLVABLE_CATEGORIES = new Set<IncidentCategory>(['EXTERNAL', 'RATE_LIMIT']);
const AUTO_RESOLVABLE_DATABASE_CODES = new Set(['DATABASE_UNAVAILABLE']);
const AUTO_RESOLVE_WINDOW_MS = 15 * 60 * 1000;
const INCIDENT_DB_RETRY = { maxAttempts: 2, baseDelayMs: 300, maxDelayMs: 2_000 } as const;

function isAutoResolvable(category: IncidentCategory, code: string): boolean {
  return (
    AUTO_RESOLVABLE_CATEGORIES.has(category) ||
    (category === 'DATABASE' && AUTO_RESOLVABLE_DATABASE_CODES.has(code))
  );
}

interface RecordIncidentInput {
  request: Request;
  error?: unknown;
  appError: AppError;
  category?: IncidentCategory;
  severity?: IncidentSeverity;
  title?: string;
  autoResolvable?: boolean;
}

interface IncidentActor {
  actorType?: string;
  actorId?: string;
  affectedUserId?: string;
}

function sanitizeValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    return value.length > MAX_STRING_LENGTH ? `${value.slice(0, MAX_STRING_LENGTH)}...` : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (depth >= MAX_DEPTH) {
    return '[truncated]';
  }
  if (Array.isArray(value)) {
    return value.slice(0, MAX_ARRAY_LENGTH).map((entry) => sanitizeValue(entry, depth + 1));
  }
  if (typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>).slice(0, MAX_ARRAY_LENGTH)) {
      result[key] = SENSITIVE_KEY.test(key) ? '[redacted]' : sanitizeValue(entry, depth + 1);
    }
    return result;
  }
  return String(value);
}

function sanitizeMetadata(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined) {
    return undefined;
  }
  const sanitized = sanitizeValue(value);
  return sanitized as Prisma.InputJsonValue;
}

function stackFor(error: unknown): string | undefined {
  if (!(error instanceof Error) || !error.stack) {
    return undefined;
  }
  return error.stack.slice(0, STACK_LIMIT);
}

function normalizePath(path: string): string {
  return (
    path
      .split('?')[0]
      ?.replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}(?=\/|$)/gi, '/{id}')
      .replace(/\/\d+(?=\/|$)/g, '/{id}')
      .replace(/\/+$/, '') || '/'
  );
}

function requestPath(request: Request): string {
  const routePath = (request as Request & { route?: { path?: string } }).route?.path;
  if (routePath) {
    return normalizePath(`${request.baseUrl}${routePath}`).replace(/:([A-Za-z0-9_]+)/g, '{$1}');
  }
  return normalizePath(request.originalUrl || request.path || '/');
}

function actionKeyFor(request: Request): string {
  return `${request.method.toUpperCase()} ${requestPath(request)}`;
}

function actorFor(request: Request): IncidentActor {
  const admin = request.admin;
  if (admin) {
    return { actorType: 'admin', actorId: admin.adminId };
  }
  const auth = request.auth;
  if (auth) {
    return { actorType: 'customer', actorId: auth.userId, affectedUserId: auth.userId };
  }
  return {};
}

function fingerprintFor(category: IncidentCategory, code: string, actionKey: string, message: string): string {
  const stableMessage = message
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/gi, '{id}')
    .replace(/\b\d{4,}\b/g, '{number}')
    .slice(0, 240);
  return createHash('sha256')
    .update(`${category}|${code}|${actionKey}|${stableMessage}`)
    .digest('hex');
}

function classify(appError: AppError): {
  category: IncidentCategory;
  severity: IncidentSeverity;
  title: string;
} | null {
  if (appError.code.startsWith('DATABASE')) {
    return { category: 'DATABASE', severity: 'CRITICAL', title: 'Database operation failed' };
  }
  if (appError.statusCode === 401) {
    return { category: 'AUTH', severity: 'LOW', title: 'Authentication failure' };
  }
  if (appError.statusCode === 403) {
    return { category: 'PERMISSION', severity: 'MEDIUM', title: 'Authorization failure' };
  }
  if (appError.statusCode === 429) {
    return { category: 'RATE_LIMIT', severity: 'MEDIUM', title: 'Rate limit exceeded' };
  }
  if (appError.statusCode === 503 || appError.code === 'SERVICE_UNAVAILABLE') {
    return { category: 'EXTERNAL', severity: 'HIGH', title: 'External service failure' };
  }
  if (appError.statusCode >= 500) {
    return { category: 'INTERNAL', severity: 'CRITICAL', title: 'Unhandled server error' };
  }
  return null;
}

function eventData(input: RecordIncidentInput, kind: string): Prisma.IncidentEventUncheckedCreateWithoutIncidentInput {
  const actor = actorFor(input.request);
  const metadata = sanitizeMetadata(input.appError.details);
  const stackTrace = stackFor(input.error);
  return {
    kind,
    ...(input.request.requestId ? { requestId: input.request.requestId } : {}),
    ...(actor.actorType ? { actorType: actor.actorType } : {}),
    ...(actor.actorId ? { actorId: actor.actorId } : {}),
    statusCode: input.appError.statusCode,
    message: input.appError.message,
    ...(metadata !== undefined ? { metadata } : {}),
    ...(stackTrace ? { stackTrace } : {}),
  };
}

async function appendOccurrence(
  incidentId: string,
  input: RecordIncidentInput,
  reopen: boolean,
): Promise<void> {
  const now = new Date();
  const metadata = sanitizeMetadata(input.appError.details);
  const stackTrace = stackFor(input.error);
  const update: Prisma.IncidentUpdateInput = {
    occurrenceCount: { increment: 1 },
    lastSeenAt: now,
    lastRequestId: input.request.requestId ?? null,
    statusCode: input.appError.statusCode,
    message: input.appError.message,
    ...(metadata !== undefined ? { metadata } : {}),
    ...(stackTrace ? { stackTrace } : {}),
    ...(reopen
      ? {
          status: 'UNRESOLVED',
          resolvedAt: null,
          resolvedById: null,
          resolutionType: null,
          resolutionNote: null,
        }
      : {}),
  };
  await prisma.$transaction([
    prisma.incident.update({ where: { id: incidentId }, data: update }),
    prisma.incidentEvent.create({
      data: { incidentId, ...eventData(input, reopen ? 'REOPENED' : 'OCCURRENCE') },
    }),
  ]);
}

export async function recordIncident(input: RecordIncidentInput): Promise<string | null> {
  const classified = classify(input.appError);
  if (!classified && !input.category) {
    return null;
  }

  const category = input.category ?? classified?.category ?? 'INTERNAL';
  const severity = input.severity ?? classified?.severity ?? 'MEDIUM';
  const baseTitle = input.title ?? classified?.title ?? 'Application incident';
  const actionKey = actionKeyFor(input.request);
  const path = requestPath(input.request);
  const actor = actorFor(input.request);
  const fingerprint = fingerprintFor(category, input.appError.code, actionKey, input.appError.message);
  const metadata = sanitizeMetadata(input.appError.details);
  const stackTrace = stackFor(input.error);

  if (input.autoResolvable !== false && isAutoResolvable(category, input.appError.code)) {
    recoverableActions.add(actionKey);
  }

  let existing: { id: string; status: IncidentStatus } | null = null;
  try {
    existing = await prisma.incident.findUnique({
      where: { fingerprint },
      select: { id: true, status: true },
    });
  } catch (error) {
    logger.error({ err: error, actionKey }, 'Failed to look up incident');
    return null;
  }

  try {
    if (existing) {
      await appendOccurrence(existing.id, input, existing.status === 'RESOLVED');
      return existing.id;
    }

    const created = await prisma.incident.create({
      data: {
        fingerprint,
        actionKey,
        category,
        severity,
        status: 'UNRESOLVED',
        title: baseTitle,
        message: input.appError.message,
        code: input.appError.code,
        method: input.request.method.toUpperCase(),
        path,
        statusCode: input.appError.statusCode,
        environment: env.NODE_ENV,
        lastRequestId: input.request.requestId ?? null,
        ...(actor.actorType ? { actorType: actor.actorType } : {}),
        ...(actor.actorId ? { actorId: actor.actorId } : {}),
        ...(actor.affectedUserId ? { affectedUserId: actor.affectedUserId } : {}),
        ...(metadata !== undefined ? { metadata } : {}),
        ...(stackTrace ? { stackTrace } : {}),
        events: { create: eventData(input, 'OPENED') },
      },
      select: { id: true },
    });
    return created.id;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      try {
        const raced = await prisma.incident.findUnique({
          where: { fingerprint },
          select: { id: true, status: true },
        });
        if (raced) {
          await appendOccurrence(raced.id, input, raced.status === 'RESOLVED');
          return raced.id;
        }
      } catch (retryError) {
        logger.error({ err: retryError, actionKey }, 'Failed to append incident after fingerprint race');
        return null;
      }
    }
    logger.error({ err: error, actionKey }, 'Failed to record incident');
    return null;
  }
}

export function reportIncident(input: RecordIncidentInput): void {
  void recordIncident(input).catch((error: unknown) => {
    logger.error({ err: error }, 'Failed to report incident');
  });
}

export function reportRateLimitIncident(request: Request): void {
  reportIncident({
    request,
    appError: new AppError('Too many requests, please try again later', 429, 'TOO_MANY_REQUESTS'),
    category: 'RATE_LIMIT',
    severity: 'MEDIUM',
    title: 'Rate limit exceeded',
  });
}

export async function loadRecoverableActions(): Promise<void> {
  const recent = await withDatabaseRetry(
    () =>
      prisma.incident.findMany({
        where: {
          status: 'UNRESOLVED',
          lastSeenAt: { gte: new Date(Date.now() - AUTO_RESOLVE_WINDOW_MS) },
          OR: [
            { category: { in: [...AUTO_RESOLVABLE_CATEGORIES] } },
            {
              category: 'DATABASE',
              code: { in: [...AUTO_RESOLVABLE_DATABASE_CODES] },
            },
          ],
        },
        select: { actionKey: true },
        distinct: ['actionKey'],
      }),
    { ...INCIDENT_DB_RETRY, operationName: 'admin.loadRecoverableActions' },
  );
  for (const incident of recent) {
    recoverableActions.add(incident.actionKey);
  }
  logger.info({ count: recent.length }, 'Loaded recoverable incident actions');
}

export async function recoverSuccessfulRequest(request: Request): Promise<void> {
  const actionKey = actionKeyFor(request);
  if (!recoverableActions.has(actionKey)) {
    return;
  }
  recoverableActions.delete(actionKey);

  try {
    const open = await prisma.incident.findMany({
      where: {
        actionKey,
        status: 'UNRESOLVED',
        lastSeenAt: { gte: new Date(Date.now() - AUTO_RESOLVE_WINDOW_MS) },
        OR: [
          { category: { in: [...AUTO_RESOLVABLE_CATEGORIES] } },
          {
            category: 'DATABASE',
            code: { in: [...AUTO_RESOLVABLE_DATABASE_CODES] },
          },
        ],
      },
      select: { id: true },
    });
    if (open.length === 0) {
      return;
    }

    const now = new Date();
    await prisma.$transaction(
      open.map((incident) =>
        prisma.incident.update({
          where: { id: incident.id },
          data: {
            status: 'RESOLVED',
            resolvedAt: now,
            resolutionType: 'SELF_RESOLVED',
            resolutionNote: 'Automatically resolved after a successful request to the same endpoint.',
          },
        }),
      ),
    );
    await prisma.incidentEvent.createMany({
      data: open.map((incident) => ({
        incidentId: incident.id,
        kind: 'AUTO_RESOLVED',
        message: 'Recovered automatically after a successful request.',
        metadata: { actionKey },
      })),
    });
  } catch (error) {
    logger.error({ err: error, actionKey }, 'Failed to auto-resolve incident');
  }
}

export async function listIncidents(query: IncidentListQuery) {
  const page = query.page ?? 1;
  const limit = query.limit ?? 20;
  const where: Prisma.IncidentWhereInput = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.category ? { category: query.category } : {}),
    ...(query.severity ? { severity: query.severity } : {}),
    ...(query.resolutionType ? { resolutionType: query.resolutionType } : {}),
    ...(query.from || query.to
      ? {
          lastSeenAt: {
            ...(query.from ? { gte: query.from } : {}),
            ...(query.to ? { lte: query.to } : {}),
          },
        }
      : {}),
    ...(query.q
      ? {
          OR: [
            { title: { contains: query.q, mode: 'insensitive' } },
            { message: { contains: query.q, mode: 'insensitive' } },
            { path: { contains: query.q, mode: 'insensitive' } },
            { code: { contains: query.q, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [items, total, unresolvedCount, criticalCount, last24hCount] = await prisma.$transaction([
    prisma.incident.findMany({
      where,
      orderBy: [{ lastSeenAt: 'desc' }, { createdAt: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true,
        title: true,
        message: true,
        category: true,
        severity: true,
        status: true,
        code: true,
        method: true,
        path: true,
        statusCode: true,
        environment: true,
        occurrenceCount: true,
        firstSeenAt: true,
        lastSeenAt: true,
        lastRequestId: true,
        resolvedAt: true,
        resolutionType: true,
        resolvedBy: { select: { id: true, email: true } },
      },
    }),
    prisma.incident.count({ where }),
    prisma.incident.count({ where: { status: 'UNRESOLVED' } }),
    prisma.incident.count({ where: { status: 'UNRESOLVED', severity: 'CRITICAL' } }),
    prisma.incident.count({ where: { lastSeenAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } } }),
  ]);

  return {
    items,
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
    summary: {
      unresolved: unresolvedCount,
      critical: criticalCount,
      last24h: last24hCount,
    },
  };
}

export async function getIncident(incidentId: string) {
  const incident = await prisma.incident.findUnique({
    where: { id: incidentId },
    include: {
      resolvedBy: { select: { id: true, email: true, role: true } },
      affectedUser: { select: { id: true, email: true, role: true } },
      events: { orderBy: { occurredAt: 'desc' }, take: 100 },
    },
  });
  if (!incident) {
    throw new NotFoundError('Incident was not found', undefined, 'INCIDENT_NOT_FOUND');
  }
  return incident;
}

export async function resolveIncident(actor: AdminContext, incidentId: string, note: string) {
  const incident = await prisma.incident.findUnique({
    where: { id: incidentId },
    select: { id: true, status: true },
  });
  if (!incident) {
    throw new NotFoundError('Incident was not found', undefined, 'INCIDENT_NOT_FOUND');
  }
  if (incident.status === 'RESOLVED') {
    throw new ConflictError('Incident is already resolved', undefined, 'INCIDENT_ALREADY_RESOLVED');
  }

  const updated = await prisma.incident.update({
    where: { id: incident.id },
    data: {
      status: 'RESOLVED',
      resolvedAt: new Date(),
      resolvedById: actor.adminId,
      resolutionType: 'TECHNICALLY_RESOLVED',
      resolutionNote: note,
    },
    include: { resolvedBy: { select: { id: true, email: true, role: true } } },
  });

  await prisma.incidentEvent.create({
    data: {
      incidentId: incident.id,
      kind: 'RESOLVED',
      actorType: 'admin',
      actorId: actor.adminId,
      message: note,
    },
  });

  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.incident.resolve',
    entityType: 'Incident',
    entityId: incident.id,
    metadata: { note },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });

  return updated;
}

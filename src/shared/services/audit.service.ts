import type { Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../database/prisma.js';
import { logger } from './logger.js';

export interface AuditLogInput {
  adminId?: string;
  userId?: string;
  action: string;
  entityType: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string;
  userAgent?: string;
}

export async function recordAuditLog(input: AuditLogInput): Promise<void> {
  const data: Prisma.AuditLogUncheckedCreateInput = {
    action: input.action,
    entityType: input.entityType,
    ...(input.adminId ? { adminId: input.adminId } : {}),
    ...(input.userId ? { userId: input.userId } : {}),
    ...(input.entityId ? { entityId: input.entityId } : {}),
    ...(input.metadata ? { metadata: input.metadata as Prisma.InputJsonValue } : {}),
    ...(input.ipAddress ? { ipAddress: input.ipAddress } : {}),
    ...(input.userAgent ? { userAgent: input.userAgent } : {}),
  };

  try {
    await prisma.auditLog.create({ data });
  } catch (error) {
    logger.error({ err: error, action: input.action }, 'Failed to record audit log');
  }
}

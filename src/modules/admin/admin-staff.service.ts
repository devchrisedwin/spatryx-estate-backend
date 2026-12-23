import { prisma } from '../../database/prisma.js';
import { ALL_PERMISSIONS, ROLE_PERMISSIONS } from '../../shared/constants/permissions.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../shared/errors/index.js';
import { recordAuditLog } from '../../shared/services/audit.service.js';
import { hashPassword } from '../../shared/utils/crypto.js';
import { buildPaginationMeta, resolvePagination, toPrismaPagination } from '../../shared/utils/pagination.js';
import type {
  AdminStaffQuery,
  AuditLogQuery,
  CreateStaffInput,
  UpdateStaffInput,
} from './admin.validation.js';

interface ActorContext {
  adminId: string;
  ipAddress?: string;
  userAgent?: string;
}

const ADMIN_SELECT = {
  id: true,
  email: true,
  role: true,
  status: true,
  firstName: true,
  lastName: true,
  avatarUrl: true,
  twoFactorEnabled: true,
  lastLoginAt: true,
  createdAt: true,
} as const;

export async function listStaff(query: AdminStaffQuery) {
  const { page, limit } = resolvePagination(query);
  const where = {
    ...(query.role ? { role: query.role } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.q
      ? {
          OR: [
            { email: { contains: query.q, mode: 'insensitive' as const } },
            { firstName: { contains: query.q, mode: 'insensitive' as const } },
            { lastName: { contains: query.q, mode: 'insensitive' as const } },
          ],
        }
      : {}),
  };
  const [items, total] = await Promise.all([
    prisma.adminUser.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      ...toPrismaPagination({ page, limit }),
      select: ADMIN_SELECT,
    }),
    prisma.adminUser.count({ where }),
  ]);
  return { items, meta: buildPaginationMeta({ page, limit }, total) };
}

export async function createStaff(actor: ActorContext, input: CreateStaffInput) {
  const email = input.email.trim().toLowerCase();
  const existing = await prisma.adminUser.findUnique({ where: { email } });
  if (existing) {
    throw new ConflictError('An admin with this email already exists', undefined, 'EMAIL_IN_USE');
  }
  const passwordHash = await hashPassword(input.password);
  const admin = await prisma.adminUser.create({
    data: {
      email,
      passwordHash,
      role: input.role,
      status: 'ACTIVE',
      firstName: input.firstName ?? null,
      lastName: input.lastName ?? null,
    },
    select: ADMIN_SELECT,
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.staff.create',
    entityType: 'AdminUser',
    entityId: admin.id,
    metadata: { email, role: input.role },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return admin;
}

export async function updateStaff(actor: ActorContext, staffId: string, input: UpdateStaffInput) {
  const staff = await prisma.adminUser.findUnique({ where: { id: staffId }, select: { id: true, role: true } });
  if (!staff) {
    throw new NotFoundError('Staff member was not found', undefined, 'STAFF_NOT_FOUND');
  }
  if (staff.id === actor.adminId && input.status && input.status !== 'ACTIVE') {
    throw new BadRequestError('You cannot suspend your own account', undefined, 'CANNOT_SUSPEND_SELF');
  }
  const updated = await prisma.adminUser.update({
    where: { id: staff.id },
    data: {
      ...(input.role ? { role: input.role } : {}),
      ...(input.status ? { status: input.status } : {}),
    },
    select: ADMIN_SELECT,
  });
  if (input.status && input.status !== 'ACTIVE') {
    await prisma.adminRefreshToken.updateMany({
      where: { adminId: staff.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.staff.update',
    entityType: 'AdminUser',
    entityId: staff.id,
    metadata: { ...input },
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return updated;
}

export async function removeStaff(actor: ActorContext, staffId: string) {
  if (staffId === actor.adminId) {
    throw new BadRequestError('You cannot remove your own account', undefined, 'CANNOT_REMOVE_SELF');
  }
  const staff = await prisma.adminUser.findUnique({ where: { id: staffId }, select: { id: true } });
  if (!staff) {
    throw new NotFoundError('Staff member was not found', undefined, 'STAFF_NOT_FOUND');
  }
  await prisma.adminUser.update({ where: { id: staff.id }, data: { status: 'DISABLED' } });
  await prisma.adminRefreshToken.updateMany({
    where: { adminId: staff.id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  await recordAuditLog({
    adminId: actor.adminId,
    action: 'admin.staff.remove',
    entityType: 'AdminUser',
    entityId: staff.id,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
  return { id: staff.id, status: 'DISABLED' };
}

export function listRoles() {
  const roles = Object.entries(ROLE_PERMISSIONS).map(([role, permissions]) => ({
    role,
    permissions: [...permissions],
  }));
  return { roles, allPermissions: ALL_PERMISSIONS };
}

export async function listAuditLogs(query: AuditLogQuery) {
  const { page, limit } = resolvePagination(query);
  const where = {
    ...(query.actorId ? { adminId: query.actorId } : {}),
    ...(query.entityType ? { entityType: query.entityType } : {}),
    ...(query.action ? { action: { contains: query.action, mode: 'insensitive' as const } } : {}),
    ...(query.from || query.to
      ? {
          createdAt: {
            ...(query.from ? { gte: query.from } : {}),
            ...(query.to ? { lte: query.to } : {}),
          },
        }
      : {}),
  };
  const [items, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      ...toPrismaPagination({ page, limit }),
      include: {
        admin: { select: { id: true, email: true, role: true } },
      },
    }),
    prisma.auditLog.count({ where }),
  ]);
  return { items, meta: buildPaginationMeta({ page, limit }, total) };
}

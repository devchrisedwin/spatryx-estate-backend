import type { Request } from 'express';
import { UnauthorizedError } from '../../shared/errors/index.js';

export interface AdminContext {
  adminId: string;
  role: NonNullable<Request['admin']>['role'];
  ipAddress?: string;
  userAgent?: string;
}

export function requireAdmin(req: Request): NonNullable<Request['admin']> {
  if (!req.admin) {
    throw new UnauthorizedError('Admin authentication required');
  }
  return req.admin;
}

export function adminContext(req: Request): AdminContext {
  const admin = requireAdmin(req);
  return {
    adminId: admin.adminId,
    role: admin.role,
    ipAddress: req.ip,
    userAgent: req.get('user-agent') ?? undefined,
  };
}

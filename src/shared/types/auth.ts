import type { AdminRole, UserRole } from '../../generated/prisma/enums.js';

export interface CustomerAuthContext {
  userId: string;
  role: UserRole;
  tokenId?: string;
}

export interface AdminAuthContext {
  adminId: string;
  role: AdminRole;
  tokenId?: string;
}

export type AuthPrincipal =
  | { kind: 'customer'; auth: CustomerAuthContext }
  | { kind: 'admin'; auth: AdminAuthContext };

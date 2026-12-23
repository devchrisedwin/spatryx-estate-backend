import { verify as verifyTotp } from 'otplib';
import type { AdminRole } from '../../generated/prisma/enums.js';
import { env } from '../../config/env.js';
import { prisma } from '../../database/prisma.js';
import { ALL_PERMISSIONS } from '../../shared/constants/permissions.js';
import {
  BadRequestError,
  ForbiddenError,
  UnauthorizedError,
} from '../../shared/errors/index.js';
import { sendEmail } from '../../shared/services/email.service.js';
import { buildOtpEmail } from '../../shared/services/email-templates.js';
import {
  generateNumericCode,
  generateOpaqueToken,
  hashOtp,
  hashPassword,
  hashToken,
  verifyPassword,
} from '../../shared/utils/crypto.js';
import { parseDurationMs } from '../../shared/utils/duration.js';
import { signAdminAccessToken } from '../../shared/utils/jwt.js';
import type {
  AdminChangePasswordInput,
  AdminLoginInput,
  AdminVerify2faInput,
} from './admin.validation.js';

interface AdminSessionMeta {
  ipAddress?: string;
  userAgent?: string;
}

const ADMIN_REFRESH_TTL_MS = parseDurationMs(env.ADMIN_JWT_REFRESH_EXPIRES_IN, 7 * 86_400_000);
const MAX_LOGIN_ATTEMPTS = 5;
const LOCK_MS = 15 * 60_000;

function maskEmail(email: string): string {
  const [name, domain] = email.split('@');
  if (!name || !domain) return email;
  const visible = name.slice(0, 2);
  return `${visible}${'*'.repeat(Math.max(1, name.length - 2))}@${domain}`;
}

async function issueAdminSession(admin: { id: string; role: AdminRole }, meta: AdminSessionMeta = {}) {
  const refreshToken = generateOpaqueToken();
  const family = generateOpaqueToken(16);
  const expiresAt = new Date(Date.now() + ADMIN_REFRESH_TTL_MS);
  await prisma.adminRefreshToken.create({
    data: {
      adminId: admin.id,
      tokenHash: hashToken(refreshToken),
      family,
      expiresAt,
      ...(meta.ipAddress ? { ipAddress: meta.ipAddress } : {}),
      ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
    },
  });
  return {
    accessToken: signAdminAccessToken(admin.id, admin.role),
    refreshToken,
    refreshExpiresAt: expiresAt,
  };
}

async function adminPermissions(adminId: string, role: AdminRole): Promise<string[]> {
  const [rolePermissions, overrides] = await Promise.all([
    prisma.rolePermission.findMany({ where: { role }, include: { permission: true } }),
    prisma.adminUserPermission.findMany({ where: { adminId }, include: { permission: true } }),
  ]);
  const granted = new Set(rolePermissions.map((row) => row.permission.key));
  for (const override of overrides) {
    if (override.granted) granted.add(override.permission.key);
    else granted.delete(override.permission.key);
  }
  if (role === 'SUPER_ADMIN') {
    return ALL_PERMISSIONS;
  }
  return [...granted].sort();
}

export async function adminLogin(input: AdminLoginInput, meta: AdminSessionMeta = {}) {
  const admin = await prisma.adminUser.findUnique({ where: { email: input.email.trim().toLowerCase() } });
  if (!admin) {
    throw new UnauthorizedError('Invalid email or password', undefined, 'INVALID_CREDENTIALS');
  }
  if (admin.lockedUntil && admin.lockedUntil.getTime() > Date.now()) {
    throw new ForbiddenError('Account temporarily locked', { lockedUntil: admin.lockedUntil }, 'ACCOUNT_LOCKED');
  }
  if (admin.status !== 'ACTIVE') {
    throw new ForbiddenError('This admin account is not active', { status: admin.status }, 'ACCOUNT_INACTIVE');
  }

  const valid = await verifyPassword(input.password, admin.passwordHash);
  if (!valid) {
    const attempts = admin.failedLoginAttempts + 1;
    await prisma.adminUser.update({
      where: { id: admin.id },
      data: {
        failedLoginAttempts: attempts,
        ...(attempts >= MAX_LOGIN_ATTEMPTS ? { lockedUntil: new Date(Date.now() + LOCK_MS) } : {}),
      },
    });
    throw new UnauthorizedError('Invalid email or password', undefined, 'INVALID_CREDENTIALS');
  }

  const method: 'totp' | 'email' = admin.twoFactorEnabled && admin.totpSecret ? 'totp' : 'email';
  const code = method === 'email' ? generateNumericCode(env.OTP_LENGTH) : null;
  const record = await prisma.adminOtpCode.create({
    data: {
      adminId: admin.id,
      purpose: 'ADMIN_2FA',
      codeHash: code ? hashOtp(admin.email, code, env.ADMIN_JWT_ACCESS_SECRET) : 'totp',
      maxAttempts: env.OTP_MAX_ATTEMPTS,
      expiresAt: new Date(Date.now() + env.OTP_TTL_SECONDS * 1000),
    },
  });

  const otpRecipient = env.ADMIN_2FA_EMAIL ?? admin.email;

  if (code) {
    const minutes = Math.max(1, Math.round(env.OTP_TTL_SECONDS / 60));
    const email = buildOtpEmail({
      appName: env.APP_NAME,
      code,
      expiresMinutes: minutes,
      context: 'admin',
    });
    const delivery = await sendEmail({
      to: otpRecipient,
      subject: email.subject,
      text: email.text,
      html: email.html,
    });
    if (!delivery.sent && !env.OTP_DEBUG_RETURN_CODE) {
      await prisma.adminOtpCode.delete({ where: { id: record.id } }).catch(() => undefined);
      throw new BadRequestError(
        'We could not send your verification email. Please try again shortly.',
        undefined,
        'EMAIL_DELIVERY_FAILED',
      );
    }
  }

  await prisma.adminUser.update({
    where: { id: admin.id },
    data: { failedLoginAttempts: 0, lastLoginIp: meta.ipAddress ?? null },
  });

  return {
    requires2fa: true,
    challengeId: record.id,
    method,
    email: maskEmail(otpRecipient),
    expiresAt: record.expiresAt,
    ...(env.OTP_DEBUG_RETURN_CODE && code ? { debugCode: code } : {}),
  };
}

export async function adminVerify2fa(input: AdminVerify2faInput, meta: AdminSessionMeta = {}) {
  const record = await prisma.adminOtpCode.findFirst({
    where: { id: input.challengeId, purpose: 'ADMIN_2FA' },
    include: { admin: true },
  });
  if (!record) {
    throw new UnauthorizedError('Invalid verification challenge', undefined, 'INVALID_CHALLENGE');
  }
  if (record.consumedAt) {
    throw new UnauthorizedError('This challenge has already been used', undefined, 'CHALLENGE_USED');
  }
  if (record.expiresAt.getTime() <= Date.now()) {
    throw new UnauthorizedError('This challenge has expired', undefined, 'CHALLENGE_EXPIRED');
  }
  if (record.attempts >= record.maxAttempts) {
    throw new ForbiddenError('Too many verification attempts', undefined, 'TOO_MANY_ATTEMPTS');
  }
  if (record.admin.status !== 'ACTIVE') {
    throw new ForbiddenError('This admin account is not active', { status: record.admin.status }, 'ACCOUNT_INACTIVE');
  }

  let valid = false;
  if (record.codeHash === 'totp' && record.admin.totpSecret) {
    try {
      const result = await verifyTotp({ secret: record.admin.totpSecret, token: input.code });
      valid = result.valid;
    } catch {
      valid = false;
    }
  } else if (record.admin.email) {
    const expected = hashOtp(record.admin.email, input.code, env.ADMIN_JWT_ACCESS_SECRET);
    valid = expected.length === record.codeHash.length && hashToken(expected) === hashToken(record.codeHash);
  }

  if (!valid) {
    await prisma.adminOtpCode.update({
      where: { id: record.id },
      data: { attempts: { increment: 1 } },
    });
    throw new UnauthorizedError('Invalid verification code', undefined, 'INVALID_OTP');
  }

  await prisma.adminOtpCode.update({ where: { id: record.id }, data: { consumedAt: new Date() } });
  await prisma.adminUser.update({
    where: { id: record.admin.id },
    data: { lastLoginAt: new Date(), lastLoginIp: meta.ipAddress ?? null },
  });

  const tokens = await issueAdminSession(record.admin, meta);
  return {
    ...tokens,
    admin: {
      id: record.admin.id,
      email: record.admin.email,
      role: record.admin.role,
      firstName: record.admin.firstName,
      lastName: record.admin.lastName,
      twoFactorEnabled: record.admin.twoFactorEnabled,
    },
  };
}

export async function refreshAdminSession(rawToken: string, meta: AdminSessionMeta = {}) {
  const existing = await prisma.adminRefreshToken.findUnique({
    where: { tokenHash: hashToken(rawToken) },
    include: { admin: true },
  });
  if (!existing) {
    throw new UnauthorizedError('Invalid refresh token', undefined, 'INVALID_REFRESH_TOKEN');
  }
  if (existing.revokedAt) {
    if (existing.family) {
      await prisma.adminRefreshToken.updateMany({
        where: { family: existing.family, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    throw new UnauthorizedError('Refresh token has already been used', undefined, 'REFRESH_TOKEN_REUSED');
  }
  if (existing.expiresAt.getTime() <= Date.now()) {
    throw new UnauthorizedError('Refresh token has expired', undefined, 'REFRESH_TOKEN_EXPIRED');
  }
  if (existing.admin.status !== 'ACTIVE') {
    throw new ForbiddenError('This admin account is not active', { status: existing.admin.status }, 'ACCOUNT_INACTIVE');
  }

  const refreshToken = generateOpaqueToken();
  const expiresAt = new Date(Date.now() + ADMIN_REFRESH_TTL_MS);
  const created = await prisma.$transaction(async (tx) => {
    const record = await tx.adminRefreshToken.create({
      data: {
        adminId: existing.adminId,
        tokenHash: hashToken(refreshToken),
        family: existing.family,
        expiresAt,
        ...(meta.ipAddress ? { ipAddress: meta.ipAddress } : {}),
        ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
      },
    });
    await tx.adminRefreshToken.update({
      where: { id: existing.id },
      data: { revokedAt: new Date(), replacedByTokenId: record.id },
    });
    return record;
  });

  return {
    accessToken: signAdminAccessToken(existing.admin.id, existing.admin.role),
    refreshToken,
    refreshExpiresAt: created.expiresAt,
  };
}

export async function logoutAdmin(adminId: string, rawToken?: string) {
  if (rawToken) {
    await prisma.adminRefreshToken.updateMany({
      where: { adminId, tokenHash: hashToken(rawToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  return { loggedOut: true };
}

export async function logoutAllAdmin(adminId: string) {
  await prisma.adminRefreshToken.updateMany({
    where: { adminId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return { loggedOut: true };
}

export async function getAdminProfile(adminId: string) {
  const admin = await prisma.adminUser.findUnique({
    where: { id: adminId },
    select: {
      id: true,
      email: true,
      role: true,
      status: true,
      firstName: true,
      lastName: true,
      avatarUrl: true,
      twoFactorEnabled: true,
      lastLoginAt: true,
      lastLoginIp: true,
      createdAt: true,
    },
  });
  if (!admin) {
    throw new UnauthorizedError('Admin account not found');
  }
  const permissions = await adminPermissions(admin.id, admin.role);
  return { ...admin, permissions };
}

export async function changeAdminPassword(adminId: string, input: AdminChangePasswordInput) {
  const admin = await prisma.adminUser.findUnique({ where: { id: adminId } });
  if (!admin) {
    throw new UnauthorizedError('Admin account not found');
  }
  const valid = await verifyPassword(input.currentPassword, admin.passwordHash);
  if (!valid) {
    throw new BadRequestError('Current password is incorrect', undefined, 'INVALID_PASSWORD');
  }
  const passwordHash = await hashPassword(input.newPassword);
  await prisma.adminUser.update({ where: { id: admin.id }, data: { passwordHash } });
  await logoutAllAdmin(admin.id);
  return { updated: true };
}

import type { UserRole } from '../../generated/prisma/enums.js';
import { prisma } from '../../database/prisma.js';
import { env } from '../../config/env.js';
import { generateOpaqueToken, hashToken } from '../utils/crypto.js';
import { parseDurationMs } from '../utils/duration.js';
import { signCustomerAccessToken } from '../utils/jwt.js';
import { ForbiddenError, UnauthorizedError } from '../errors/index.js';

export const REFRESH_TOKEN_TTL_MS = parseDurationMs(env.JWT_REFRESH_EXPIRES_IN, 30 * 86_400_000);

export interface SessionMeta {
  deviceId?: string;
  userAgent?: string;
  ipAddress?: string;
}

export interface SessionTokens {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
}

export interface SessionUser {
  id: string;
  role: UserRole;
  status: string;
}

export async function issueSession(user: SessionUser, meta: SessionMeta = {}): Promise<SessionTokens> {
  const refreshToken = generateOpaqueToken();
  const family = generateOpaqueToken(16);
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);

  await prisma.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash: hashToken(refreshToken),
      family,
      ...(meta.deviceId ? { deviceId: meta.deviceId } : {}),
      ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
      ...(meta.ipAddress ? { ipAddress: meta.ipAddress } : {}),
      expiresAt,
    },
  });

  return {
    accessToken: signCustomerAccessToken(user.id, user.role),
    refreshToken,
    refreshExpiresAt: expiresAt,
  };
}

export async function rotateRefreshToken(
  rawToken: string,
  meta: SessionMeta = {},
): Promise<{ user: SessionUser; tokens: SessionTokens }> {
  const existing = await prisma.refreshToken.findUnique({
    where: { tokenHash: hashToken(rawToken) },
    include: { user: true },
  });

  if (!existing) {
    throw new UnauthorizedError('Invalid refresh token', undefined, 'INVALID_REFRESH_TOKEN');
  }

  if (existing.revokedAt) {
    if (existing.family) {
      await prisma.refreshToken.updateMany({
        where: { family: existing.family, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    throw new UnauthorizedError(
      'Refresh token has already been used. All sessions were revoked.',
      undefined,
      'REFRESH_TOKEN_REUSED',
    );
  }

  if (existing.expiresAt.getTime() <= Date.now()) {
    throw new UnauthorizedError('Refresh token has expired', undefined, 'REFRESH_TOKEN_EXPIRED');
  }

  if (existing.user.status !== 'ACTIVE') {
    throw new ForbiddenError('This account is not active', { status: existing.user.status }, 'ACCOUNT_INACTIVE');
  }

  const refreshToken = generateOpaqueToken();
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);

  const created = await prisma.$transaction(async (tx) => {
    const record = await tx.refreshToken.create({
      data: {
        userId: existing.userId,
        tokenHash: hashToken(refreshToken),
        family: existing.family,
        ...(meta.deviceId ? { deviceId: meta.deviceId } : {}),
        ...(meta.userAgent ? { userAgent: meta.userAgent } : {}),
        ...(meta.ipAddress ? { ipAddress: meta.ipAddress } : {}),
        expiresAt,
      },
    });
    await tx.refreshToken.update({
      where: { id: existing.id },
      data: { revokedAt: new Date(), replacedByTokenId: record.id },
    });
    return record;
  });

  return {
    user: existing.user,
    tokens: {
      accessToken: signCustomerAccessToken(existing.user.id, existing.user.role),
      refreshToken,
      refreshExpiresAt: created.expiresAt,
    },
  };
}

export async function revokeRefreshToken(userId: string, rawToken: string): Promise<void> {
  await prisma.refreshToken.updateMany({
    where: { userId, tokenHash: hashToken(rawToken), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function revokeAllRefreshTokens(userId: string): Promise<void> {
  await prisma.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

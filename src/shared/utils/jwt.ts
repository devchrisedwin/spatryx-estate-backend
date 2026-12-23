import jwt from 'jsonwebtoken';
import type { JwtPayload, SignOptions } from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { UnauthorizedError } from '../errors/index.js';
import type { AdminRole, UserRole } from '../../generated/prisma/enums.js';

export interface CustomerAccessTokenPayload extends JwtPayload {
  sub: string;
  role: UserRole;
  typ: 'access';
  sid?: string;
}

export interface AdminAccessTokenPayload extends JwtPayload {
  sub: string;
  role: AdminRole;
  typ: 'access';
  sid?: string;
}

function signOptions(
  audience: string,
  issuer: string,
  expiresIn: string,
): SignOptions {
  return {
    audience,
    issuer,
    expiresIn: expiresIn as SignOptions['expiresIn'],
  };
}

export function signCustomerAccessToken(
  userId: string,
  role: UserRole,
  sessionId?: string,
): string {
  return jwt.sign(
    { role, typ: 'access', ...(sessionId ? { sid: sessionId } : {}) },
    env.JWT_ACCESS_SECRET,
    { ...signOptions(env.JWT_CUSTOMER_AUDIENCE, env.JWT_ISSUER, env.JWT_ACCESS_EXPIRES_IN), subject: userId },
  );
}

export function verifyCustomerAccessToken(token: string): CustomerAccessTokenPayload {
  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      audience: env.JWT_CUSTOMER_AUDIENCE,
      issuer: env.JWT_ISSUER,
    });
    if (
      typeof decoded === 'string' ||
      typeof decoded.sub !== 'string' ||
      decoded.typ !== 'access' ||
      typeof decoded.role !== 'string'
    ) {
      throw new UnauthorizedError('Malformed token');
    }
    return decoded as CustomerAccessTokenPayload;
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      throw error;
    }
    throw new UnauthorizedError('Invalid or expired token');
  }
}

export function signAdminAccessToken(
  adminId: string,
  role: AdminRole,
  sessionId?: string,
): string {
  return jwt.sign(
    { role, typ: 'access', ...(sessionId ? { sid: sessionId } : {}) },
    env.ADMIN_JWT_ACCESS_SECRET,
    {
      ...signOptions(env.ADMIN_JWT_AUDIENCE, env.JWT_ISSUER, env.ADMIN_JWT_ACCESS_EXPIRES_IN),
      subject: adminId,
    },
  );
}

export function verifyAdminAccessToken(token: string): AdminAccessTokenPayload {
  try {
    const decoded = jwt.verify(token, env.ADMIN_JWT_ACCESS_SECRET, {
      audience: env.ADMIN_JWT_AUDIENCE,
      issuer: env.JWT_ISSUER,
    });
    if (
      typeof decoded === 'string' ||
      typeof decoded.sub !== 'string' ||
      decoded.typ !== 'access' ||
      typeof decoded.role !== 'string'
    ) {
      throw new UnauthorizedError('Malformed token');
    }
    return decoded as AdminAccessTokenPayload;
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      throw error;
    }
    throw new UnauthorizedError('Invalid or expired token');
  }
}

export interface RegistrationTokenPayload extends JwtPayload {
  sub: string;
  typ: 'registration';
}

export interface ResetTokenPayload extends JwtPayload {
  sub: string;
  typ: 'reset';
}

export interface GoogleTokenPayload extends JwtPayload {
  sub: string;
  typ: 'google';
  email: string;
  name?: string;
  picture?: string;
}

type ScopedPayload = RegistrationTokenPayload | ResetTokenPayload | GoogleTokenPayload;

function signScopedToken(
  payload: Record<string, unknown>,
  subject: string,
  expiresIn: string,
): string {
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    ...signOptions(env.JWT_CUSTOMER_AUDIENCE, env.JWT_ISSUER, expiresIn),
    subject,
  });
}

function verifyScopedToken<T extends ScopedPayload>(token: string, expectedType: T['typ']): T {
  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      audience: env.JWT_CUSTOMER_AUDIENCE,
      issuer: env.JWT_ISSUER,
    });
    if (typeof decoded === 'string' || typeof decoded.sub !== 'string' || decoded.typ !== expectedType) {
      throw new UnauthorizedError('Malformed token');
    }
    return decoded as T;
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      throw error;
    }
    throw new UnauthorizedError('Invalid or expired token');
  }
}

export function signRegistrationToken(userId: string): string {
  return signScopedToken({ typ: 'registration' }, userId, '15m');
}

export function verifyRegistrationToken(token: string): RegistrationTokenPayload {
  return verifyScopedToken<RegistrationTokenPayload>(token, 'registration');
}

export function signResetToken(userId: string): string {
  return signScopedToken({ typ: 'reset' }, userId, '10m');
}

export function verifyResetToken(token: string): ResetTokenPayload {
  return verifyScopedToken<ResetTokenPayload>(token, 'reset');
}

export function signGoogleToken(input: {
  googleId: string;
  email: string;
  name?: string;
  picture?: string;
}): string {
  return signScopedToken(
    {
      typ: 'google',
      email: input.email,
      ...(input.name ? { name: input.name } : {}),
      ...(input.picture ? { picture: input.picture } : {}),
    },
    input.googleId,
    '15m',
  );
}

export function verifyGoogleToken(token: string): GoogleTokenPayload {
  return verifyScopedToken<GoogleTokenPayload>(token, 'google');
}

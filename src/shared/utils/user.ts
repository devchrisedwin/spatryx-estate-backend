import { randomBytes } from 'node:crypto';

export const PHONE_REGEX = /^\+[1-9]\d{7,14}$/;

export function normalizePhone(input: string): string {
  let phone = input.replace(/[\s()-]/g, '');
  if (phone.startsWith('00')) {
    phone = `+${phone.slice(2)}`;
  }
  if (phone.startsWith('0')) {
    phone = `+234${phone.slice(1)}`;
  }
  if (!phone.startsWith('+')) {
    phone = `+${phone}`;
  }
  return phone;
}

export function isEmailIdentifier(identifier: string): boolean {
  return identifier.includes('@');
}

export function splitFullName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  const firstName = parts.shift() ?? fullName.trim();
  return { firstName, lastName: parts.join(' ') };
}

export function generateReferralCode(): string {
  return randomBytes(4).toString('hex').toUpperCase();
}

export interface PublicUserSource {
  id: string;
  email: string | null;
  phone: string | null;
  role: string;
  status: string;
  firstName: string | null;
  lastName: string | null;
  displayName: string | null;
  bio: string | null;
  avatarUrl: string | null;
  emailVerified: boolean;
  phoneVerified: boolean;
  referralCode: string | null;
  lastLoginAt: Date | null;
  createdAt: Date;
}

export function toPublicUser(user: PublicUserSource): Record<string, unknown> {
  const fullName =
    [user.firstName, user.lastName].filter(Boolean).join(' ').trim() ||
    user.displayName ||
    null;

  return {
    id: user.id,
    email: user.email,
    phone: user.phone,
    role: user.role.toLowerCase(),
    status: user.status.toLowerCase(),
    firstName: user.firstName,
    lastName: user.lastName,
    displayName: user.displayName,
    fullName,
    bio: user.bio,
    avatarUrl: user.avatarUrl,
    emailVerified: user.emailVerified,
    phoneVerified: user.phoneVerified,
    referralCode: user.referralCode,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
  };
}

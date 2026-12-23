import type { Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../database/prisma.js';
import { env } from '../../config/env.js';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from '../../shared/errors/index.js';
import { hashPassword, verifyPassword } from '../../shared/utils/crypto.js';
import { generateReferralCode, toPublicUser } from '../../shared/utils/user.js';
import { validateUpload, storageService } from '../../shared/services/storage.service.js';
import { extensionForMime } from '../../shared/middleware/upload.js';
import { buildPaginationMeta, resolvePagination, toPrismaPagination } from '../../shared/utils/pagination.js';
import { requestEmailVerificationOtp } from '../auth/auth.service.js';
import type {
  ChangePasswordInput,
  DeleteAccountInput,
  NotificationSettingsInput,
  RegisterDeviceInput,
  SavedListingsQuery,
  UpdateMeInput,
} from './users.validation.js';

const NOTIFICATION_CATEGORIES = [
  'messages',
  'listings',
  'payments',
  'subscriptions',
  'services',
  'deals',
  'wallet',
  'announcements',
];

function defaultChannelToggles(): Record<string, boolean> {
  return Object.fromEntries(NOTIFICATION_CATEGORIES.map((category) => [category, true]));
}

async function uniqueReferralCode(): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = generateReferralCode();
    const existing = await prisma.user.findUnique({ where: { referralCode: code }, select: { id: true } });
    if (!existing) {
      return code;
    }
  }
  return `${generateReferralCode()}${Date.now().toString(36).toUpperCase().slice(-2)}`;
}

const listingSummaryInclude = {
  photos: { orderBy: { sortOrder: 'asc' as const }, take: 1 },
  state: { select: { id: true, name: true } },
  lga: { select: { id: true, name: true } },
  category: { select: { id: true, name: true, slug: true } },
} satisfies Prisma.ListingInclude;

type ListingWithSummary = Prisma.ListingGetPayload<{ include: typeof listingSummaryInclude }>;

function toListingSummary(listing: ListingWithSummary): Record<string, unknown> {
  const cover = listing.photos[0];
  return {
    id: listing.id,
    title: listing.title,
    slug: listing.slug,
    listingType: listing.listingType.toLowerCase(),
    status: listing.status.toLowerCase(),
    priceKobo: listing.priceKobo,
    currency: listing.currency,
    addressLine: listing.addressLine,
    state: listing.state,
    lga: listing.lga,
    category: listing.category,
    coverPhotoUrl: cover?.url ?? null,
    bedrooms: listing.bedrooms,
    bathrooms: listing.bathrooms,
    isFeatured: listing.isFeatured,
    publishedAt: listing.publishedAt,
  };
}

export async function getMe(userId: string): Promise<Record<string, unknown>> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { agentVerification: true },
  });

  if (!user) {
    throw new NotFoundError('User profile was not found', undefined, 'USER_NOT_FOUND');
  }

  const [myListings, savedProperties, activeSubscription] = await Promise.all([
    prisma.listing.count({ where: { agentId: userId, deletedAt: null } }),
    prisma.savedListing.count({ where: { userId } }),
    prisma.subscription.findFirst({
      where: { userId, status: 'ACTIVE', currentPeriodEnd: { gt: new Date() } },
      include: { plan: { select: { id: true, name: true, slug: true } } },
    }),
  ]);

  return {
    ...toPublicUser(user),
    isVerifiedAgent: user.agentVerification?.status === 'APPROVED',
    isPremium: Boolean(activeSubscription),
    verificationStatus: (user.agentVerification?.status ?? 'UNVERIFIED').toLowerCase(),
    verificationRejectionReason: user.agentVerification?.rejectionReason ?? null,
    counts: { myListings, savedProperties },
    subscription: activeSubscription
      ? {
          planId: activeSubscription.planId,
          plan: activeSubscription.plan,
          status: activeSubscription.status.toLowerCase(),
          currentPeriodEnd: activeSubscription.currentPeriodEnd,
          cancelAtPeriodEnd: activeSubscription.cancelAtPeriodEnd,
        }
      : null,
  };
}

export async function updateMe(userId: string, input: UpdateMeInput): Promise<Record<string, unknown>> {
  const data: Prisma.UserUpdateInput = {};
  if (input.firstName !== undefined) data.firstName = input.firstName;
  if (input.lastName !== undefined) data.lastName = input.lastName;
  if (input.displayName !== undefined) data.displayName = input.displayName;
  if (input.bio !== undefined) data.bio = input.bio;

  let emailChanged = false;
  if (input.email !== undefined) {
    const email = input.email.toLowerCase();
    const existing = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
    if (!existing) {
      throw new NotFoundError('User profile was not found', undefined, 'USER_NOT_FOUND');
    }
    if (existing.email !== email) {
      const taken = await prisma.user.findFirst({ where: { email, NOT: { id: userId } }, select: { id: true } });
      if (taken) {
        throw new ConflictError('This email address is already in use', undefined, 'EMAIL_IN_USE');
      }
      data.email = email;
      data.emailVerified = false;
      emailChanged = true;
    }
  }

  const updated = await prisma.user.update({ where: { id: userId }, data });
  if (emailChanged) {
    await requestEmailVerificationOtp(userId);
  }
  return toPublicUser(updated);
}

export async function changePassword(userId: string, input: ChangePasswordInput): Promise<Record<string, unknown>> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
  if (!user?.passwordHash) {
    throw new BadRequestError('No password is set on this account', undefined, 'PASSWORD_NOT_SET');
  }
  const valid = await verifyPassword(input.currentPassword, user.passwordHash);
  if (!valid) {
    throw new BadRequestError('Your current password is incorrect', undefined, 'INVALID_CURRENT_PASSWORD');
  }
  const passwordHash = await hashPassword(input.newPassword);
  await prisma.user.update({ where: { id: userId }, data: { passwordHash } });
  return { message: 'Password updated successfully' };
}

export async function deleteAccount(userId: string, input: DeleteAccountInput): Promise<Record<string, unknown>> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
  if (!user) {
    throw new NotFoundError('User profile was not found', undefined, 'USER_NOT_FOUND');
  }
  if (user.passwordHash && input.password) {
    const valid = await verifyPassword(input.password, user.passwordHash);
    if (!valid) {
      throw new BadRequestError('Your password is incorrect', undefined, 'INVALID_PASSWORD');
    }
  }

  const openEscrows = await prisma.escrow.count({
    where: { payerUserId: userId, status: { in: ['PENDING', 'FUNDED', 'HELD', 'DISPUTED'] } },
  });
  if (openEscrows > 0) {
    throw new ConflictError('You have open escrow items that must be resolved first', { openEscrows }, 'OPEN_ESCROW_EXISTS');
  }

  const wallet = await prisma.agentWallet.findUnique({ where: { agentId: userId } });
  if (wallet && (wallet.availableBalanceKobo > 0n || wallet.pendingBalanceKobo > 0n)) {
    throw new ConflictError(
      'You must withdraw your wallet balance before deleting your account',
      undefined,
      'WALLET_BALANCE_EXISTS',
    );
  }

  await prisma.$transaction([
    prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }),
    prisma.deviceToken.deleteMany({ where: { userId } }),
    prisma.user.update({
      where: { id: userId },
      data: {
        status: 'ANONYMIZED',
        email: null,
        phone: null,
        googleId: null,
        passwordHash: null,
        firstName: null,
        lastName: null,
        displayName: null,
        bio: null,
        avatarUrl: null,
        emailVerified: false,
        phoneVerified: false,
        referralCode: null,
        deletedAt: new Date(),
        anonymizedAt: new Date(),
      },
    }),
  ]);

  return { message: 'Your account has been deleted' };
}

export async function getNotificationSettings(userId: string): Promise<Record<string, unknown>> {
  const pref = await prisma.notificationPreference.findUnique({ where: { userId } });
  const stored = (pref?.settings as { email?: Record<string, boolean>; sms?: Record<string, boolean>; push?: Record<string, boolean> } | null) ?? {};

  return {
    emailEnabled: pref?.emailEnabled ?? true,
    smsEnabled: pref?.smsEnabled ?? true,
    pushEnabled: pref?.pushEnabled ?? true,
    marketingEnabled: pref?.marketingEnabled ?? false,
    settings: {
      email: { ...defaultChannelToggles(), ...(stored.email ?? {}) },
      sms: { ...defaultChannelToggles(), ...(stored.sms ?? {}) },
      push: { ...defaultChannelToggles(), ...(stored.push ?? {}) },
    },
  };
}

export async function updateNotificationSettings(
  userId: string,
  input: NotificationSettingsInput,
): Promise<Record<string, unknown>> {
  const current = await prisma.notificationPreference.findUnique({ where: { userId } });
  const stored = (current?.settings as { email?: Record<string, boolean>; sms?: Record<string, boolean>; push?: Record<string, boolean> } | null) ?? {};

  const mergedSettings = input.settings
    ? {
        email: { ...(stored.email ?? {}), ...(input.settings.email ?? {}) },
        sms: { ...(stored.sms ?? {}), ...(input.settings.sms ?? {}) },
        push: { ...(stored.push ?? {}), ...(input.settings.push ?? {}) },
      }
    : (stored as Prisma.InputJsonValue);

  const data = {
    ...(input.emailEnabled !== undefined ? { emailEnabled: input.emailEnabled } : {}),
    ...(input.smsEnabled !== undefined ? { smsEnabled: input.smsEnabled } : {}),
    ...(input.pushEnabled !== undefined ? { pushEnabled: input.pushEnabled } : {}),
    ...(input.marketingEnabled !== undefined ? { marketingEnabled: input.marketingEnabled } : {}),
    settings: mergedSettings,
  };

  await prisma.notificationPreference.upsert({
    where: { userId },
    create: { userId, ...data },
    update: data,
  });

  return getNotificationSettings(userId);
}

export async function registerDevice(userId: string, input: RegisterDeviceInput): Promise<Record<string, unknown>> {
  const platform = input.platform === 'ios' ? 'IOS' : input.platform === 'android' ? 'ANDROID' : 'WEB';
  const device = await prisma.deviceToken.upsert({
    where: { token: input.token },
    create: {
      userId,
      token: input.token,
      platform,
      ...(input.deviceId ? { deviceId: input.deviceId } : {}),
      ...(input.appVersion ? { appVersion: input.appVersion } : {}),
    },
    update: {
      userId,
      platform,
      ...(input.deviceId ? { deviceId: input.deviceId } : {}),
      ...(input.appVersion ? { appVersion: input.appVersion } : {}),
      lastActiveAt: new Date(),
    },
  });

  return {
    id: device.id,
    deviceId: device.deviceId,
    platform: device.platform.toLowerCase(),
    appVersion: device.appVersion,
    lastActiveAt: device.lastActiveAt,
  };
}

export async function removeDevice(userId: string, deviceId: string): Promise<Record<string, unknown>> {
  const result = await prisma.deviceToken.deleteMany({ where: { userId, deviceId } });
  return { removed: result.count, message: 'Device unregistered' };
}

export async function listSavedListings(userId: string, query: SavedListingsQuery): Promise<Record<string, unknown>> {
  const pagination = resolvePagination(query);
  const { skip, take } = toPrismaPagination(pagination);

  const [total, rows] = await prisma.$transaction([
    prisma.savedListing.count({ where: { userId } }),
    prisma.savedListing.findMany({
      where: { userId },
      include: { listing: { include: listingSummaryInclude } },
      orderBy: { createdAt: 'desc' },
      skip,
      take,
    }),
  ]);

  return {
    items: rows.map((row) => ({ savedAt: row.createdAt, listing: toListingSummary(row.listing) })),
    meta: buildPaginationMeta(pagination, total),
  };
}

export async function getReferral(userId: string): Promise<Record<string, unknown>> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { referralCode: true } });
  if (!user) {
    throw new NotFoundError('User profile was not found', undefined, 'USER_NOT_FOUND');
  }

  let code = user.referralCode;
  if (!code) {
    code = await uniqueReferralCode();
    await prisma.user.update({ where: { id: userId }, data: { referralCode: code } });
  }

  const [total, completed, rewarded, rewardAggregate] = await Promise.all([
    prisma.referral.count({ where: { referrerId: userId } }),
    prisma.referral.count({ where: { referrerId: userId, status: 'COMPLETED' } }),
    prisma.referral.count({ where: { referrerId: userId, status: 'REWARDED' } }),
    prisma.referral.aggregate({ where: { referrerId: userId }, _sum: { rewardAmountKobo: true } }),
  ]);

  return {
    code,
    link: `${env.APP_DEEP_LINK_BASE}/ref/${code}`,
    stats: {
      totalReferrals: total,
      completedReferrals: completed,
      rewardedReferrals: rewarded,
      pendingReferrals: total - completed - rewarded,
      totalRewardKobo: rewardAggregate._sum.rewardAmountKobo ?? 0n,
    },
  };
}

export async function updateAvatar(userId: string, file: Express.Multer.File): Promise<Record<string, unknown>> {
  validateUpload(file, {
    maxSizeBytes: 5 * 1024 * 1024,
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'],
  });

  const key = `avatars/${userId}/${Date.now()}.${extensionForMime(file.mimetype)}`;
  const stored = await storageService.save({ key, buffer: file.buffer, contentType: file.mimetype });
  await prisma.user.update({ where: { id: userId }, data: { avatarUrl: stored.url } });
  return { avatarUrl: stored.url };
}

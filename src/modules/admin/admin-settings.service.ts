import { prisma } from '../../database/prisma.js';
import { getAppConfig, setSetting } from '../../shared/services/settings.service.js';
import { recordAuditLog } from '../../shared/services/audit.service.js';
import type {
  AdminAppSettingsInput,
  AdminListingSettingsInput,
  AdminPaymentSettingsInput,
  AdminSmsSettingsInput,
  AdminVerificationSettingsInput,
} from './admin.validation.js';
import type { AdminContext } from './admin.helpers.js';

interface ListingSettings {
  reviewFirstNListings: number;
  minPhotos: number;
  maxPhotos: number;
  listingDurationDays: number;
  featuredPriceKobo: number;
  featuredDurationDays: number;
}

interface PaymentSettings {
  escrowAutoReleaseDays: number;
  minWithdrawalKobo: number;
  approvalMode: 'AUTO' | 'MANUAL';
  paystackFeeBearer: 'CUSTOMER' | 'PLATFORM' | 'SUBACCOUNT';
}

interface VerificationSettings {
  acceptedIdTypes: string[];
  slaHours: number;
}

interface SmsSettings {
  otpLength: number;
  otpExpiryMinutes: number;
  rateLimitPerHour: number;
  provider: string;
}

const DEFAULT_LISTING_SETTINGS: ListingSettings = {
  reviewFirstNListings: 3,
  minPhotos: 5,
  maxPhotos: 20,
  listingDurationDays: 30,
  featuredPriceKobo: 500_000,
  featuredDurationDays: 30,
};

const DEFAULT_PAYMENT_SETTINGS: PaymentSettings = {
  escrowAutoReleaseDays: 7,
  minWithdrawalKobo: 100_000,
  approvalMode: 'MANUAL',
  paystackFeeBearer: 'PLATFORM',
};

const DEFAULT_VERIFICATION_SETTINGS: VerificationSettings = {
  acceptedIdTypes: ['NIN', 'DRIVERS_LICENSE', 'INTERNATIONAL_PASSPORT', 'VOTERS_CARD'],
  slaHours: 48,
};

const DEFAULT_SMS_SETTINGS: SmsSettings = {
  otpLength: 4,
  otpExpiryMinutes: 10,
  rateLimitPerHour: 5,
  provider: 'termii',
};

async function readSetting<T extends object>(key: string, fallback: T): Promise<T> {
  const row = await prisma.platformSetting.findUnique({ where: { key } });
  if (!row || typeof row.value !== 'object' || row.value === null || Array.isArray(row.value)) {
    return fallback;
  }
  return { ...fallback, ...(row.value as Partial<T>) };
}

function audit(
  actor: AdminContext,
  action: string,
  entityType: string,
  metadata: Record<string, unknown>,
) {
  return recordAuditLog({
    adminId: actor.adminId,
    action,
    entityType,
    metadata,
    ipAddress: actor.ipAddress,
    userAgent: actor.userAgent,
  });
}

export async function getAppSettings() {
  return getAppConfig();
}

export async function updateAppSettings(actor: AdminContext, input: AdminAppSettingsInput) {
  const current = await getAppConfig();
  const next = { ...current, ...input };
  await setSetting('app_config', next as unknown as Record<string, unknown>, 'app');
  await audit(actor, 'admin.settings.app.update', 'PlatformSetting', { ...input } as Record<string, unknown>);
  return next;
}

export async function getListingSettings() {
  return readSetting('listing_settings', DEFAULT_LISTING_SETTINGS);
}

export async function updateListingSettings(actor: AdminContext, input: AdminListingSettingsInput) {
  const current = await getListingSettings();
  const next = { ...current, ...input };
  await setSetting('listing_settings', next as unknown as Record<string, unknown>, 'listings');
  await audit(actor, 'admin.settings.listings.update', 'PlatformSetting', {
    ...input,
  } as Record<string, unknown>);
  return next;
}

export async function getPaymentSettings() {
  return readSetting('payment_settings', DEFAULT_PAYMENT_SETTINGS);
}

export async function updatePaymentSettings(actor: AdminContext, input: AdminPaymentSettingsInput) {
  const current = await getPaymentSettings();
  const next = { ...current, ...input };
  await setSetting('payment_settings', next as unknown as Record<string, unknown>, 'payments');
  await audit(actor, 'admin.settings.payments.update', 'PlatformSetting', {
    ...input,
  } as Record<string, unknown>);
  return next;
}

export async function getVerificationSettings() {
  return readSetting('verification_settings', DEFAULT_VERIFICATION_SETTINGS);
}

export async function updateVerificationSettings(
  actor: AdminContext,
  input: AdminVerificationSettingsInput,
) {
  const current = await getVerificationSettings();
  const next = { ...current, ...input };
  await setSetting('verification_settings', next as unknown as Record<string, unknown>, 'verification');
  await audit(actor, 'admin.settings.verification.update', 'PlatformSetting', {
    ...input,
  } as Record<string, unknown>);
  return next;
}

export async function getSmsSettings() {
  return readSetting('sms_settings', DEFAULT_SMS_SETTINGS);
}

export async function updateSmsSettings(actor: AdminContext, input: AdminSmsSettingsInput) {
  const current = await getSmsSettings();
  const next = { ...current, ...input };
  await setSetting('sms_settings', next as unknown as Record<string, unknown>, 'sms');
  await audit(actor, 'admin.settings.sms.update', 'PlatformSetting', {
    ...input,
  } as Record<string, unknown>);
  return next;
}

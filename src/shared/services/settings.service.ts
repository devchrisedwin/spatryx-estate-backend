import type { Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../database/prisma.js';

export interface AppConfig {
  minVersions: { ios: string; android: string };
  latestVersions: { ios: string; android: string };
  forceUpdate: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  supportPhone: string;
  supportEmail: string;
  featureFlags: Record<string, boolean>;
}

export interface PricingConfig {
  subscriptionMonthlyKobo: number;
  perListingFeeKobo: number;
  serviceFeeKobo: number;
  withdrawalMinimumKobo: number;
  currency: string;
}

export interface SearchFiltersConfig {
  priceMinKobo: number;
  priceMaxKobo: number;
  bedrooms: number[];
  sortOptions: string[];
}

export interface CommissionConfig {
  saleRateBps: number;
  rentRateBps: number;
  platformCutBps: number;
  holdDays: number;
  referralBonusKobo: number;
}

export const DEFAULT_APP_CONFIG: AppConfig = {
  minVersions: { ios: '1.0.0', android: '1.0.0' },
  latestVersions: { ios: '1.0.0', android: '1.0.0' },
  forceUpdate: false,
  maintenanceMode: false,
  maintenanceMessage: 'Spatryx is undergoing scheduled maintenance. Please check back shortly.',
  supportPhone: '+2348000000000',
  supportEmail: 'support@spatryx.com',
  featureFlags: { chat: true, services: true, wallet: true, referrals: true },
};

export const DEFAULT_PRICING: PricingConfig = {
  subscriptionMonthlyKobo: 50_000,
  perListingFeeKobo: 20_000,
  serviceFeeKobo: 50_000,
  withdrawalMinimumKobo: 100_000,
  currency: 'NGN',
};

export const DEFAULT_SEARCH_FILTERS: SearchFiltersConfig = {
  priceMinKobo: 0,
  priceMaxKobo: 100_000_000_000,
  bedrooms: [1, 2, 3, 4, 5],
  sortOptions: ['newest', 'price_asc', 'price_desc', 'popular', 'relevance'],
};

export const DEFAULT_COMMISSION: CommissionConfig = {
  saleRateBps: 500,
  rentRateBps: 1000,
  platformCutBps: 1000,
  holdDays: 7,
  referralBonusKobo: 0,
};

function mergeDefaults<T extends object>(fallback: T, value: unknown): T {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return { ...fallback, ...(value as Partial<T>) };
  }
  return fallback;
}

async function readSetting<T extends object>(key: string, fallback: T): Promise<T> {
  const row = await prisma.platformSetting.findUnique({ where: { key } });
  if (!row) {
    return fallback;
  }
  return mergeDefaults(fallback, row.value);
}

export function getAppConfig(): Promise<AppConfig> {
  return readSetting('app_config', DEFAULT_APP_CONFIG);
}

export function getPricingConfig(): Promise<PricingConfig> {
  return readSetting('pricing', DEFAULT_PRICING);
}

export function getSearchFiltersConfig(): Promise<SearchFiltersConfig> {
  return readSetting('search_filters', DEFAULT_SEARCH_FILTERS);
}

export function getCommissionConfig(): Promise<CommissionConfig> {
  return readSetting('commission', DEFAULT_COMMISSION);
}

export async function setSetting(
  key: string,
  value: Record<string, unknown>,
  category?: string,
): Promise<void> {
  const jsonValue = value as Prisma.InputJsonValue;
  await prisma.platformSetting.upsert({
    where: { key },
    create: { key, value: jsonValue, ...(category ? { category } : {}) },
    update: { value: jsonValue, ...(category ? { category } : {}) },
  });
}

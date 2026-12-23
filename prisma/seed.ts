import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { ALL_PERMISSIONS, ROLE_PERMISSIONS } from '../src/shared/constants/permissions.js';

const connectionString = process.env.DIRECT_URL ?? process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DIRECT_URL or DATABASE_URL must be set to run the seed script');
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

const STATES: Array<{ name: string; code: string }> = [
  { name: 'Abia', code: 'AB' },
  { name: 'Adamawa', code: 'AD' },
  { name: 'Akwa Ibom', code: 'AK' },
  { name: 'Anambra', code: 'AN' },
  { name: 'Bauchi', code: 'BA' },
  { name: 'Bayelsa', code: 'BY' },
  { name: 'Benue', code: 'BE' },
  { name: 'Borno', code: 'BO' },
  { name: 'Cross River', code: 'CR' },
  { name: 'Delta', code: 'DE' },
  { name: 'Ebonyi', code: 'EB' },
  { name: 'Edo', code: 'ED' },
  { name: 'Ekiti', code: 'EK' },
  { name: 'Enugu', code: 'EN' },
  { name: 'Federal Capital Territory', code: 'FC' },
  { name: 'Gombe', code: 'GO' },
  { name: 'Imo', code: 'IM' },
  { name: 'Jigawa', code: 'JI' },
  { name: 'Kaduna', code: 'KD' },
  { name: 'Kano', code: 'KN' },
  { name: 'Katsina', code: 'KT' },
  { name: 'Kebbi', code: 'KE' },
  { name: 'Kogi', code: 'KO' },
  { name: 'Kwara', code: 'KW' },
  { name: 'Lagos', code: 'LA' },
  { name: 'Nasarawa', code: 'NA' },
  { name: 'Niger', code: 'NI' },
  { name: 'Ogun', code: 'OG' },
  { name: 'Ondo', code: 'ON' },
  { name: 'Osun', code: 'OS' },
  { name: 'Oyo', code: 'OY' },
  { name: 'Plateau', code: 'PL' },
  { name: 'Rivers', code: 'RI' },
  { name: 'Sokoto', code: 'SO' },
  { name: 'Taraba', code: 'TA' },
  { name: 'Yobe', code: 'YO' },
  { name: 'Zamfara', code: 'ZA' },
];

async function seedPermissions(): Promise<void> {
  for (const key of ALL_PERMISSIONS) {
    await prisma.permission.upsert({
      where: { key },
      update: {},
      create: { key },
    });
  }

  for (const [role, keys] of Object.entries(ROLE_PERMISSIONS)) {
    const permissions = await prisma.permission.findMany({ where: { key: { in: [...keys] } } });
    for (const permission of permissions) {
      await prisma.rolePermission.upsert({
        where: { role_permissionId: { role: role as never, permissionId: permission.id } },
        update: {},
        create: { role: role as never, permissionId: permission.id },
      });
    }
  }
}

async function seedStates(): Promise<void> {
  for (const state of STATES) {
    await prisma.state.upsert({
      where: { code: state.code },
      update: { name: state.name },
      create: { name: state.name, code: state.code, country: 'NG' },
    });
  }
}

async function seedPlatformSettings(): Promise<void> {
  const settings: Array<{ key: string; category: string; description: string; value: object }> = [
    {
      key: 'app_config',
      category: 'app',
      description: 'Mobile app configuration and feature flags',
      value: {
        minVersions: { ios: '1.0.0', android: '1.0.0' },
        latestVersions: { ios: '1.0.0', android: '1.0.0' },
        forceUpdate: false,
        maintenanceMode: false,
        maintenanceMessage: 'Spatryx is undergoing scheduled maintenance. Please check back shortly.',
        supportPhone: '+2348000000000',
        supportEmail: 'support@spatryx.com',
        featureFlags: { chat: true, services: true, wallet: true, referrals: true },
      },
    },
    {
      key: 'pricing',
      category: 'pricing',
      description: 'Platform pricing in kobo',
      value: {
        subscriptionMonthlyKobo: 50_000,
        perListingFeeKobo: 20_000,
        serviceFeeKobo: 50_000,
        withdrawalMinimumKobo: 100_000,
        currency: 'NGN',
      },
    },
    {
      key: 'search_filters',
      category: 'search',
      description: 'Listing search filter bounds and sort options',
      value: {
        priceMinKobo: 0,
        priceMaxKobo: 100_000_000_000,
        bedrooms: [1, 2, 3, 4, 5],
        sortOptions: ['newest', 'price_asc', 'price_desc', 'popular', 'relevance'],
      },
    },
    {
      key: 'listing_settings',
      category: 'listings',
      description: 'Listing moderation and lifecycle settings',
      value: {
        reviewFirstNListings: 3,
        minPhotos: 5,
        maxPhotos: 20,
        listingDurationDays: 30,
        featuredPriceKobo: 500_000,
        featuredDurationDays: 30,
      },
    },
    {
      key: 'payment_settings',
      category: 'payments',
      description: 'Escrow, withdrawal and Paystack fee settings',
      value: {
        escrowAutoReleaseDays: 7,
        minWithdrawalKobo: 100_000,
        approvalMode: 'MANUAL',
        paystackFeeBearer: 'PLATFORM',
      },
    },
    {
      key: 'verification_settings',
      category: 'verification',
      description: 'Agent verification document policy',
      value: {
        acceptedIdTypes: ['NIN', 'DRIVERS_LICENSE', 'INTERNATIONAL_PASSPORT', 'VOTERS_CARD'],
        slaHours: 48,
      },
    },
    {
      key: 'sms_settings',
      category: 'sms',
      description: 'OTP delivery and rate limit settings',
      value: {
        otpLength: 4,
        otpExpiryMinutes: 10,
        rateLimitPerHour: 5,
        provider: 'termii',
      },
    },
  ];

  for (const setting of settings) {
    await prisma.platformSetting.upsert({
      where: { key: setting.key },
      update: { value: setting.value, category: setting.category, description: setting.description },
      create: setting,
    });
  }
}

async function seedLegalPages(): Promise<void> {
  const pages = [
    {
      slug: 'terms',
      title: 'Terms of Service',
      content:
        '# Terms of Service\n\nThese Terms govern your use of the Spatryx platform. By creating an account you agree to provide accurate information, keep your credentials secure, and use the platform in compliance with Nigerian law.\n\n## Listings\nAgents are responsible for the accuracy of listing details and for the properties they publish. Spatryx may review, moderate, or remove listings that violate our policies.\n\n## Payments\nPayments are processed by our payment partner. Escrow funds are released according to the platform escrow policy.\n\n## Contact\nQuestions about these Terms can be sent to support@spatryx.com.',
    },
    {
      slug: 'privacy',
      title: 'Privacy Policy',
      content:
        '# Privacy Policy\n\nSpatryx collects the information you provide when you register, publish listings, or contact support. We use this information to operate and improve the platform, to process payments, and to keep the marketplace safe.\n\n## Data sharing\nWe share limited data with payment, verification, and messaging providers strictly to deliver the service. We do not sell your personal data.\n\n## Your rights\nYou may access, correct, or delete your account data from the app, or by contacting support@spatryx.com.',
    },
  ];

  for (const page of pages) {
    await prisma.legalPage.upsert({
      where: { slug: page.slug },
      update: { title: page.title, content: page.content, isPublished: true },
      create: { ...page, isPublished: true },
    });
  }
}

async function seedFaqs(): Promise<void> {
  const faqs = [
    {
      question: 'How do I create an account on Spatryx?',
      answer: 'Download the app, choose whether you are a buyer or agent, and register with your email and phone number. You will receive a 4-digit OTP by email to verify your account.',
      category: 'account',
      sortOrder: 1,
    },
    {
      question: 'How much does it cost to list a property?',
      answer: 'Agents can list properties through an active subscription or by paying the per-listing fee shown in the app. Current pricing is available in the pricing section.',
      category: 'listings',
      sortOrder: 2,
    },
    {
      question: 'How does escrow protect me?',
      answer: 'Funds paid through Spatryx escrow are held securely until both parties confirm the transaction. Disputes are reviewed by our support team.',
      category: 'payments',
      sortOrder: 3,
    },
    {
      question: 'How long does agent verification take?',
      answer: 'Verification typically takes 24 to 72 hours after you submit all required documents. You will receive a notification once the review is complete.',
      category: 'verification',
      sortOrder: 4,
    },
    {
      question: 'What services can I request?',
      answer: 'You can request property verification, land verification, building inspection, valuation, legal due diligence, photography, and facility management.',
      category: 'services',
      sortOrder: 5,
    },
    {
      question: 'How do I withdraw my earnings?',
      answer: 'Add a payout bank account, then request a withdrawal from your wallet. Payouts are processed after the 7-day hold period and the platform commission.',
      category: 'wallet',
      sortOrder: 6,
    },
  ];

  for (const faq of faqs) {
    const existing = await prisma.faq.findFirst({ where: { question: faq.question } });
    if (existing) {
      await prisma.faq.update({ where: { id: existing.id }, data: { ...faq, isActive: true } });
    } else {
      await prisma.faq.create({ data: { ...faq, isActive: true } });
    }
  }
}

async function seedCategories(): Promise<void> {
  const categories: Array<{ name: string; slug: string; listingTypes: Array<'SALE' | 'RENT' | 'LAND' | 'COMMERCIAL'>; sortOrder: number }> = [
    { name: 'Apartment', slug: 'apartment', listingTypes: ['SALE', 'RENT', 'COMMERCIAL'], sortOrder: 1 },
    { name: 'Duplex', slug: 'duplex', listingTypes: ['SALE', 'RENT'], sortOrder: 2 },
    { name: 'Bungalow', slug: 'bungalow', listingTypes: ['SALE', 'RENT'], sortOrder: 3 },
    { name: 'Detached House', slug: 'detached-house', listingTypes: ['SALE', 'RENT'], sortOrder: 4 },
    { name: 'Semi-Detached House', slug: 'semi-detached-house', listingTypes: ['SALE', 'RENT'], sortOrder: 5 },
    { name: 'Terraced House', slug: 'terraced-house', listingTypes: ['SALE', 'RENT'], sortOrder: 6 },
    { name: 'Self-Contained', slug: 'self-contained', listingTypes: ['RENT'], sortOrder: 7 },
    { name: 'Mini Flat', slug: 'mini-flat', listingTypes: ['RENT'], sortOrder: 8 },
    { name: 'Shop', slug: 'shop', listingTypes: ['RENT', 'COMMERCIAL'], sortOrder: 9 },
    { name: 'Office Space', slug: 'office-space', listingTypes: ['RENT', 'COMMERCIAL'], sortOrder: 10 },
    { name: 'Warehouse', slug: 'warehouse', listingTypes: ['RENT', 'COMMERCIAL'], sortOrder: 11 },
    { name: 'Land', slug: 'land', listingTypes: ['LAND'], sortOrder: 12 },
    { name: 'Commercial Property', slug: 'commercial-property', listingTypes: ['COMMERCIAL'], sortOrder: 13 },
  ];

  for (const category of categories) {
    await prisma.category.upsert({
      where: { slug: category.slug },
      update: { name: category.name, listingTypes: category.listingTypes, sortOrder: category.sortOrder, isActive: true },
      create: { ...category, isActive: true },
    });
  }
}

async function seedAmenities(): Promise<void> {
  const amenities = [
    'Parking',
    'Swimming Pool',
    'Gym',
    'Security',
    '24/7 Power',
    'Borehole Water',
    'Air Conditioning',
    'Furnished',
    'Balcony',
    'Elevator',
    'Garden',
    'Servant Quarters',
    'CCTV',
    'Gated Estate',
    'Solar Power',
    'Water Heater',
    'Kitchen Cabinets',
    'Walk-in Closet',
    'Pet Friendly',
    'Wheelchair Access',
  ];

  for (const [index, name] of amenities.entries()) {
    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    await prisma.amenity.upsert({
      where: { slug },
      update: { name, isActive: true },
      create: { name, slug, isActive: true },
    });
    void index;
  }
}

async function seedArticleCategories(): Promise<void> {
  const categories = [
    { name: 'Buying Guides', slug: 'buying-guides' },
    { name: 'Selling Tips', slug: 'selling-tips' },
    { name: 'Renting', slug: 'renting' },
    { name: 'Property Investment', slug: 'property-investment' },
    { name: 'Legal & Documentation', slug: 'legal-documentation' },
    { name: 'Home Improvement', slug: 'home-improvement' },
  ];

  for (const category of categories) {
    await prisma.articleCategory.upsert({
      where: { slug: category.slug },
      update: { name: category.name, isActive: true },
      create: { ...category, isActive: true },
    });
  }
}

async function seedSubscriptionPlans(): Promise<void> {
  const plans = [
    {
      name: 'Agent Monthly',
      slug: 'agent-monthly',
      description: 'Unlimited browsing with 10 active listings per month.',
      priceKobo: 50_000n,
      interval: 'MONTHLY' as const,
      listingLimit: 10,
      features: { activeListings: 10, featuredListings: 1, prioritySupport: true },
      sortOrder: 1,
    },
    {
      name: 'Agent Quarterly',
      slug: 'agent-quarterly',
      description: 'Save 10% with a quarterly subscription and 15 active listings.',
      priceKobo: 135_000n,
      interval: 'QUARTERLY' as const,
      listingLimit: 15,
      features: { activeListings: 15, featuredListings: 3, prioritySupport: true },
      sortOrder: 2,
    },
    {
      name: 'Agent Yearly',
      slug: 'agent-yearly',
      description: 'Best value with up to 20 active listings for a full year.',
      priceKobo: 500_000n,
      interval: 'YEARLY' as const,
      listingLimit: 20,
      features: { activeListings: 20, featuredListings: 5, prioritySupport: true },
      sortOrder: 3,
    },
  ];

  for (const plan of plans) {
    await prisma.subscriptionPlan.upsert({
      where: { slug: plan.slug },
      update: { ...plan, isActive: true },
      create: { ...plan, isActive: true },
    });
  }
}

async function seedListingCreditPackages(): Promise<void> {
  const packages = [
    { name: 'Single Listing', credits: 1, priceKobo: 20_000n, sortOrder: 1 },
    { name: 'Starter Pack (5)', credits: 5, priceKobo: 90_000n, sortOrder: 2 },
    { name: 'Growth Pack (10)', credits: 10, priceKobo: 160_000n, sortOrder: 3 },
  ];

  for (const pack of packages) {
    const existing = await prisma.listingCreditPackage.findFirst({ where: { name: pack.name } });
    if (existing) {
      await prisma.listingCreditPackage.update({ where: { id: existing.id }, data: { ...pack, isActive: true } });
    } else {
      await prisma.listingCreditPackage.create({ data: { ...pack, isActive: true } });
    }
  }
}

async function seedServices(): Promise<void> {
  const category = await prisma.serviceCategory.upsert({
    where: { slug: 'property-services' },
    update: { name: 'Property Services', isActive: true },
    create: { name: 'Property Services', slug: 'property-services', isActive: true },
  });

  const services = [
    { name: 'Property Verification', slug: 'property-verification', description: 'Confirm ownership and details of a property.' },
    { name: 'Land Verification', slug: 'land-verification', description: 'Verify land title and status with the relevant authorities.' },
    { name: 'Building Inspection', slug: 'building-inspection', description: 'Inspect the structural condition of a building.' },
    { name: 'Property Valuation', slug: 'property-valuation', description: 'Independent market valuation of a property.' },
    { name: 'Legal Due Diligence', slug: 'legal-due-diligence', description: 'Review title documents and encumbrances.' },
    { name: 'Property Photography', slug: 'property-photography', description: 'Professional photography for your listing.' },
    { name: 'Facility Management', slug: 'facility-management', description: 'Ongoing maintenance and facility management.' },
  ];

  for (const service of services) {
    await prisma.service.upsert({
      where: { slug: service.slug },
      update: { ...service, categoryId: category.id, basePriceKobo: 50_000n, isActive: true },
      create: { ...service, categoryId: category.id, basePriceKobo: 50_000n, isActive: true },
    });
  }
}

async function seedBanks(): Promise<void> {
  const banks: Array<{ name: string; code: string; slug: string }> = [
    { name: 'Access Bank', code: '044', slug: 'access-bank' },
    { name: 'Access Bank (Diamond)', code: '063', slug: 'access-bank-diamond' },
    { name: 'Citibank', code: '023', slug: 'citibank' },
    { name: 'Ecobank', code: '050', slug: 'ecobank' },
    { name: 'Fidelity Bank', code: '070', slug: 'fidelity-bank' },
    { name: 'First Bank of Nigeria', code: '011', slug: 'first-bank' },
    { name: 'First City Monument Bank', code: '214', slug: 'fcmb' },
    { name: 'Globus Bank', code: '103', slug: 'globus-bank' },
    { name: 'Guaranty Trust Bank', code: '058', slug: 'gtbank' },
    { name: 'Heritage Bank', code: '030', slug: 'heritage-bank' },
    { name: 'Jaiz Bank', code: '301', slug: 'jaiz-bank' },
    { name: 'Keystone Bank', code: '082', slug: 'keystone-bank' },
    { name: 'Kuda Bank', code: '50211', slug: 'kuda-bank' },
    { name: 'Moniepoint MFB', code: '50515', slug: 'moniepoint' },
    { name: 'OPay', code: '999992', slug: 'opay' },
    { name: 'PalmPay', code: '999991', slug: 'palmpay' },
    { name: 'Polaris Bank', code: '076', slug: 'polaris-bank' },
    { name: 'Providus Bank', code: '101', slug: 'providus-bank' },
    { name: 'Stanbic IBTC Bank', code: '221', slug: 'stanbic-ibtc' },
    { name: 'Standard Chartered', code: '068', slug: 'standard-chartered' },
    { name: 'Sterling Bank', code: '232', slug: 'sterling-bank' },
    { name: 'Suntrust Bank', code: '100', slug: 'suntrust-bank' },
    { name: 'Union Bank', code: '032', slug: 'union-bank' },
    { name: 'United Bank for Africa', code: '033', slug: 'uba' },
    { name: 'Unity Bank', code: '215', slug: 'unity-bank' },
    { name: 'Wema Bank', code: '035', slug: 'wema-bank' },
    { name: 'Zenith Bank', code: '057', slug: 'zenith-bank' },
  ];

  for (const bank of banks) {
    await prisma.bank.upsert({
      where: { code: bank.code },
      update: { name: bank.name, slug: bank.slug, active: true },
      create: { ...bank, active: true },
    });
  }
}

async function seedSuperAdmin(): Promise<void> {
  const email = process.env.SEED_ADMIN_EMAIL;
  const password = process.env.SEED_ADMIN_PASSWORD;

  if (!email || !password) {
    console.log('[seed] SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD not set; skipping super admin creation');
    return;
  }

  const passwordHash = await bcrypt.hash(password, 12);
  await prisma.adminUser.upsert({
    where: { email },
    update: {},
    create: {
      email,
      passwordHash,
      role: 'SUPER_ADMIN',
      firstName: 'Super',
      lastName: 'Admin',
      twoFactorEnabled: false,
    },
  });
  console.log(`[seed] Super admin ensured for ${email}`);
}

async function seedNotificationTemplates(): Promise<void> {
  const templates = [
    {
      key: 'new_message',
      title: 'New message',
      body: 'You have a new message on Spatryx.',
      type: 'CHAT' as const,
    },
    {
      key: 'agent_approved',
      title: 'Verification approved',
      body: 'Congratulations! Your agent verification has been approved.',
      type: 'ACCOUNT' as const,
    },
    {
      key: 'agent_rejected',
      title: 'Verification update',
      body: 'Your agent verification could not be approved. Please review the feedback and resubmit.',
      type: 'ACCOUNT' as const,
    },
    {
      key: 'listing_published',
      title: 'Listing published',
      body: 'Your listing is now live on Spatryx.',
      type: 'LISTING' as const,
    },
    {
      key: 'listing_rejected',
      title: 'Listing needs changes',
      body: 'Your listing was not approved. Please review the feedback and update it.',
      type: 'LISTING' as const,
    },
    {
      key: 'payment_success',
      title: 'Payment received',
      body: 'Your payment was successful.',
      type: 'PAYMENT' as const,
    },
    {
      key: 'withdrawal_status',
      title: 'Withdrawal update',
      body: 'There is an update on your withdrawal request.',
      type: 'WALLET' as const,
    },
    {
      key: 'commission_earned',
      title: 'Commission earned',
      body: 'You earned a new commission on Spatryx.',
      type: 'DEAL' as const,
    },
    {
      key: 'announcement',
      title: 'Announcement',
      body: 'You have a new announcement from Spatryx.',
      type: 'SYSTEM' as const,
    },
  ];

  for (const template of templates) {
    await prisma.notificationTemplate.upsert({
      where: { key: template.key },
      update: {},
      create: { ...template, description: 'Default notification copy' },
    });
  }
}

async function main(): Promise<void> {
  console.log('[seed] Seeding reference permissions...');
  await seedPermissions();

  console.log('[seed] Seeding Nigerian states...');
  await seedStates();

  console.log('[seed] Seeding platform settings...');
  await seedPlatformSettings();

  console.log('[seed] Seeding legal pages and FAQs...');
  await seedLegalPages();
  await seedFaqs();

  console.log('[seed] Seeding listing categories and amenities...');
  await seedCategories();
  await seedAmenities();

  console.log('[seed] Seeding article categories, subscription plans and services...');
  await seedArticleCategories();
  await seedSubscriptionPlans();
  await seedListingCreditPackages();
  await seedServices();

  console.log('[seed] Seeding banks...');
  await seedBanks();

  console.log('[seed] Seeding notification templates...');
  await seedNotificationTemplates();

  console.log('[seed] Seeding optional super admin...');
  await seedSuperAdmin();

  console.log('[seed] Done.');
}

main()
  .catch((error) => {
    console.error('[seed] Failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

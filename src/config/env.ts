import 'dotenv/config';
import { z } from 'zod';

const booleanString = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  APP_NAME: z.string().min(1).default('Spatryx'),
  APP_BASE_URL: z.url().default(`http://localhost:${process.env.PORT ?? '4000'}`),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:3000,http://localhost:5173')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter((origin) => origin.length > 0),
    ),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DIRECT_URL: z.string().min(1).optional(),

  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('30d'),
  JWT_CUSTOMER_AUDIENCE: z.string().default('spatryx:customer'),
  JWT_ISSUER: z.string().default('spatryx'),

  ADMIN_JWT_ACCESS_SECRET: z
    .string()
    .min(32, 'ADMIN_JWT_ACCESS_SECRET must be at least 32 characters'),
  ADMIN_JWT_REFRESH_SECRET: z
    .string()
    .min(32, 'ADMIN_JWT_REFRESH_SECRET must be at least 32 characters'),
  ADMIN_JWT_ACCESS_EXPIRES_IN: z.string().default('10m'),
  ADMIN_JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),
  ADMIN_JWT_AUDIENCE: z.string().default('spatryx:admin'),
  ADMIN_TOTP_ISSUER: z.string().default('Spatryx Admin'),

  OTP_LENGTH: z.coerce.number().int().min(4).max(8).default(4),
  OTP_TTL_SECONDS: z.coerce.number().int().positive().default(300),
  OTP_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().nonnegative().default(60),
  OTP_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  OTP_MAX_PER_HOUR: z.coerce.number().int().positive().default(5),
  // Development/testing only: echo the generated OTP back in API responses.
  OTP_DEBUG_RETURN_CODE: booleanString.default(false),

  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_MAPS_API_KEY: z.string().optional(),

  APP_DEEP_LINK_BASE: z.string().default('https://spatryx.com'),

  PAYSTACK_SECRET_KEY: z.string().optional(),
  PAYSTACK_PUBLIC_KEY: z.string().optional(),
  PAYSTACK_BASE_URL: z.url().default('https://api.paystack.co'),
  PAYSTACK_CALLBACK_URL: z.url().optional(),

  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default('Spatryx <no-reply@spatryx.com>'),
  // Resend test-mode fallback: when EMAIL_FROM uses @resend.dev, sends are redirected here.
  RESEND_FALLBACK_TO: z.string().email().optional(),
  ADMIN_2FA_EMAIL: z.string().email().optional(),

  SMS_PROVIDER: z.string().default('termii'),
  SMS_API_KEY: z.string().optional(),
  SMS_API_URL: z.string().optional(),
  SMS_SENDER_ID: z.string().default('Spatryx'),

  STORAGE_DRIVER: z.enum(['local', 'cloudinary', 's3', 'supabase']).default('local'),
  STORAGE_LOCAL_DIR: z.string().default('uploads'),
  CLOUDINARY_CLOUD_NAME: z.string().optional(),
  CLOUDINARY_API_KEY: z.string().optional(),
  CLOUDINARY_API_SECRET: z.string().optional(),
  CLOUDINARY_FOLDER: z.string().default('spatryx'),
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().optional(),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  SUPABASE_URL: z.string().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  SUPABASE_STORAGE_BUCKET: z.string().default('spatryx'),

  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900_000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(200),

  DB_POOL_MAX: z.coerce.number().int().positive().max(50).default(5),
  DB_POOL_IDLE_TIMEOUT_MS: z.coerce.number().int().nonnegative().default(30_000),
  DB_CONNECTION_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
  DB_QUERY_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
  DB_RETRY_MAX_ATTEMPTS: z.coerce.number().int().min(0).max(10).default(3),
  DB_RETRY_BASE_DELAY_MS: z.coerce.number().int().positive().default(500),
  DB_RETRY_MAX_DELAY_MS: z.coerce.number().int().positive().default(5_000),

  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  LOG_PRETTY: booleanString.default(false),

  SWAGGER_ENABLED: booleanString.default(true),
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    // eslint-disable-next-line no-console
    console.error(`\n[env] Invalid environment configuration:\n${details}\n`);
    process.exit(1);
  }

  return parsed.data;
}

export const env: Env = loadEnv();

export const isProduction = env.NODE_ENV === 'production';
export const isDevelopment = env.NODE_ENV === 'development';
export const isTest = env.NODE_ENV === 'test';

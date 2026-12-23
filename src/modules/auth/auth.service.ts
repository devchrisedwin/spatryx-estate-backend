import { prisma } from '../../database/prisma.js';
import { env } from '../../config/env.js';
import type { OtpPurpose } from '../../generated/prisma/enums.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  TooManyRequestsError,
  UnauthorizedError,
} from '../../shared/errors/index.js';
import {
  generateNumericCode,
  hashOtp,
  hashPassword,
  safeEqualHex,
  verifyPassword,
} from '../../shared/utils/crypto.js';
import {
  signGoogleToken,
  signRegistrationToken,
  signResetToken,
  verifyGoogleToken,
  verifyRegistrationToken,
  verifyResetToken,
} from '../../shared/utils/jwt.js';
import {
  generateReferralCode,
  isEmailIdentifier,
  normalizePhone,
  splitFullName,
  toPublicUser,
} from '../../shared/utils/user.js';
import { sendEmail } from '../../shared/services/email.service.js';
import { buildOtpEmail } from '../../shared/services/email-templates.js';
import {
  issueSession,
  revokeAllRefreshTokens,
  revokeRefreshToken,
  rotateRefreshToken,
} from '../../shared/utils/session.js';
import type { SessionMeta } from '../../shared/utils/session.js';
import { verifyGoogleIdToken } from './google.service.js';
import type {
  ChangeEmailInput,
  ForgotPasswordInput,
  GoogleCompleteInput,
  GoogleInput,
  LoginInput,
  LogoutInput,
  RefreshInput,
  RegisterInput,
  ResendOtpInput,
  ResetPasswordInput,
  VerifyOtpInput,
  VerifyResetOtpInput,
} from './auth.validation.js';

function mapRole(role: 'buyer' | 'agent'): 'BUYER' | 'AGENT' {
  return role === 'agent' ? 'AGENT' : 'BUYER';
}

function normalizeIdentifier(identifier: string): string {
  return isEmailIdentifier(identifier) ? identifier.trim().toLowerCase() : normalizePhone(identifier);
}

async function uniqueReferralCode(): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = generateReferralCode();
    const existing = await prisma.user.findUnique({ where: { referralCode: code }, select: { id: true } });
    if (!existing) {
      return code;
    }
  }
  return generateReferralCode() + Date.now().toString(36).toUpperCase().slice(-2);
}

async function createOtp(input: {
  identifier: string;
  purpose: OtpPurpose;
  userId?: string;
}): Promise<{ code: string }> {
  const since = new Date(Date.now() - 3_600_000);
  const recentCount = await prisma.otpCode.count({
    where: { identifier: input.identifier, purpose: input.purpose, createdAt: { gte: since } },
  });
  if (recentCount >= env.OTP_MAX_PER_HOUR) {
    throw new TooManyRequestsError(
      'Too many verification codes requested. Please try again later.',
      { retryAfterSeconds: 3600 },
      'OTP_RATE_LIMITED',
    );
  }

  const last = await prisma.otpCode.findFirst({
    where: { identifier: input.identifier, purpose: input.purpose },
    orderBy: { createdAt: 'desc' },
  });
  if (last) {
    const elapsed = Date.now() - last.createdAt.getTime();
    const cooldownMs = env.OTP_RESEND_COOLDOWN_SECONDS * 1000;
    if (elapsed < cooldownMs) {
      throw new TooManyRequestsError(
        'Please wait before requesting another code.',
        { retryAfterSeconds: Math.ceil((cooldownMs - elapsed) / 1000) },
        'OTP_COOLDOWN',
      );
    }
  }

  await prisma.otpCode.updateMany({
    where: { identifier: input.identifier, purpose: input.purpose, consumedAt: null },
    data: { consumedAt: new Date() },
  });

  const code = generateNumericCode(env.OTP_LENGTH);
  await prisma.otpCode.create({
    data: {
      identifier: input.identifier,
      purpose: input.purpose,
      codeHash: hashOtp(input.identifier, code, env.JWT_ACCESS_SECRET),
      ...(input.userId ? { userId: input.userId } : {}),
      expiresAt: new Date(Date.now() + env.OTP_TTL_SECONDS * 1000),
      maxAttempts: env.OTP_MAX_ATTEMPTS,
    },
  });

  return { code };
}

async function verifyOtpCode(identifier: string, purpose: OtpPurpose, code: string): Promise<void> {
  const otp = await prisma.otpCode.findFirst({
    where: { identifier, purpose, consumedAt: null },
    orderBy: { createdAt: 'desc' },
  });

  if (!otp) {
    throw new BadRequestError('No active verification code was found', undefined, 'OTP_NOT_FOUND');
  }

  if (otp.expiresAt.getTime() <= Date.now()) {
    await prisma.otpCode.update({ where: { id: otp.id }, data: { consumedAt: new Date() } });
    throw new BadRequestError('The verification code has expired', undefined, 'OTP_EXPIRED');
  }

  if (otp.attempts >= otp.maxAttempts) {
    throw new BadRequestError('Too many incorrect attempts. Request a new code.', undefined, 'OTP_MAX_ATTEMPTS');
  }

  const expected = hashOtp(identifier, code, env.JWT_ACCESS_SECRET);
  if (!safeEqualHex(expected, otp.codeHash)) {
    const updated = await prisma.otpCode.update({
      where: { id: otp.id },
      data: { attempts: { increment: 1 } },
    });
    if (updated.attempts >= updated.maxAttempts) {
      throw new BadRequestError('Too many incorrect attempts. Request a new code.', undefined, 'OTP_MAX_ATTEMPTS');
    }
    throw new BadRequestError('The verification code is incorrect', undefined, 'OTP_INVALID');
  }

  await prisma.otpCode.update({ where: { id: otp.id }, data: { consumedAt: new Date() } });
}

async function sendOtpEmail(email: string, code: string): Promise<void> {
  const minutes = Math.max(1, Math.round(env.OTP_TTL_SECONDS / 60));
  const message = buildOtpEmail({
    appName: env.APP_NAME,
    code,
    expiresMinutes: minutes,
    context: 'account',
  });
  await sendEmail({
    to: email,
    subject: message.subject,
    html: message.html,
    text: message.text,
  });
}

function withDebug<T extends Record<string, unknown>>(payload: T, code: string): T & { debugCode?: string } {
  return env.OTP_DEBUG_RETURN_CODE ? { ...payload, debugCode: code } : payload;
}

export async function register(input: RegisterInput, _meta: SessionMeta = {}): Promise<Record<string, unknown>> {
  const phone = normalizePhone(input.phone);
  const email = input.email.trim().toLowerCase();
  const passwordHash = await hashPassword(input.password);
  const { firstName, lastName } = splitFullName(input.fullName);

  const matches = await prisma.user.findMany({ where: { OR: [{ phone }, { email }] } });
  if (matches.length > 1) {
    throw new ConflictError('An account already exists with this phone or email', undefined, 'ACCOUNT_EXISTS');
  }

  const existing = matches[0];
  if (existing?.emailVerified || existing?.phoneVerified) {
    throw new ConflictError('An account already exists with this phone or email', undefined, 'ACCOUNT_EXISTS');
  }

  const user = existing
    ? await prisma.user.update({
        where: { id: existing.id },
        data: {
          role: mapRole(input.role),
          phone,
          email,
          passwordHash,
          firstName,
          lastName,
          displayName: input.fullName.trim(),
          emailVerified: false,
        },
      })
    : await prisma.user.create({
        data: {
          role: mapRole(input.role),
          phone,
          email,
          passwordHash,
          firstName,
          lastName,
          displayName: input.fullName.trim(),
          status: 'PENDING',
          referralCode: await uniqueReferralCode(),
        },
      });

  const { code } = await createOtp({ identifier: email, purpose: 'EMAIL_VERIFICATION', userId: user.id });
  await sendOtpEmail(email, code);

  return withDebug(
    {
      registrationToken: signRegistrationToken(user.id),
      email,
      phone,
      expiresInSeconds: env.OTP_TTL_SECONDS,
    },
    code,
  );
}

export async function verifyRegistrationOtp(
  input: VerifyOtpInput,
  meta: SessionMeta = {},
): Promise<Record<string, unknown>> {
  const email = input.email.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    throw new NotFoundError('No account was found for this email address', undefined, 'ACCOUNT_NOT_FOUND');
  }

  await verifyOtpCode(email, 'EMAIL_VERIFICATION', input.code);

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: {
      emailVerified: true,
      status: user.status === 'PENDING' ? 'ACTIVE' : user.status,
      lastLoginAt: new Date(),
    },
  });

  const tokens = await issueSession(updated, meta);
  return {
    tokenType: 'Bearer',
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    refreshExpiresAt: tokens.refreshExpiresAt.toISOString(),
    user: toPublicUser(updated),
  };
}

export async function resendRegistrationOtp(input: ResendOtpInput): Promise<Record<string, unknown>> {
  const email = input.email.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    throw new NotFoundError('No account was found for this email address', undefined, 'ACCOUNT_NOT_FOUND');
  }
  if (user.emailVerified) {
    throw new BadRequestError('This email address is already verified', undefined, 'ALREADY_VERIFIED');
  }

  const { code } = await createOtp({ identifier: email, purpose: 'EMAIL_VERIFICATION', userId: user.id });
  await sendOtpEmail(email, code);

  return withDebug({ email, expiresInSeconds: env.OTP_TTL_SECONDS }, code);
}

export async function changeRegistrationEmail(input: ChangeEmailInput): Promise<Record<string, unknown>> {
  const payload = verifyRegistrationToken(input.registrationToken);
  const email = input.email.trim().toLowerCase();

  const taken = await prisma.user.findUnique({ where: { email } });
  if (taken && taken.id !== payload.sub) {
    throw new ConflictError('This email address is already in use', undefined, 'EMAIL_IN_USE');
  }

  const user = await prisma.user.update({
    where: { id: payload.sub },
    data: { email, emailVerified: false },
  });

  const { code } = await createOtp({ identifier: email, purpose: 'EMAIL_VERIFICATION', userId: user.id });
  await sendOtpEmail(email, code);

  return withDebug(
    {
      registrationToken: signRegistrationToken(user.id),
      email,
      expiresInSeconds: env.OTP_TTL_SECONDS,
    },
    code,
  );
}

export async function login(input: LoginInput, meta: SessionMeta = {}): Promise<Record<string, unknown>> {
  const identifier = normalizeIdentifier(input.identifier);
  const user = await prisma.user.findUnique({
    where: isEmailIdentifier(identifier) ? { email: identifier } : { phone: identifier },
  });

  if (!user?.passwordHash) {
    throw new UnauthorizedError('Invalid email/phone or password', undefined, 'INVALID_CREDENTIALS');
  }

  const valid = await verifyPassword(input.password, user.passwordHash);
  if (!valid) {
    throw new UnauthorizedError('Invalid email/phone or password', undefined, 'INVALID_CREDENTIALS');
  }

  if (user.status === 'SUSPENDED' || user.status === 'DELETED' || user.status === 'ANONYMIZED') {
    throw new ForbiddenError('This account is not available', { status: user.status }, 'ACCOUNT_UNAVAILABLE');
  }

  if (!user.emailVerified && !user.phoneVerified) {
    let codeSent = false;
    if (user.email) {
      try {
        const { code } = await createOtp({
          identifier: user.email,
          purpose: 'EMAIL_VERIFICATION',
          userId: user.id,
        });
        await sendOtpEmail(user.email, code);
        codeSent = true;
      } catch (error) {
        if (!(error instanceof TooManyRequestsError)) {
          throw error;
        }
      }
    }
    throw new ForbiddenError(
      codeSent
        ? 'Your email address is not verified. A new verification code has been sent.'
        : 'Your email address is not verified. Request a new code to continue.',
      { email: user.email, verificationRequired: true },
      'EMAIL_NOT_VERIFIED',
    );
  }

  const updated = await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  const tokens = await issueSession(updated, meta);

  return {
    tokenType: 'Bearer',
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    refreshExpiresAt: tokens.refreshExpiresAt.toISOString(),
    user: toPublicUser(updated),
  };
}

export async function loginWithGoogle(input: GoogleInput, meta: SessionMeta = {}): Promise<Record<string, unknown>> {
  const profile = await verifyGoogleIdToken(input.idToken);
  const googleToken = signGoogleToken({
    googleId: profile.googleId,
    email: profile.email,
    ...(profile.name ? { name: profile.name } : {}),
    ...(profile.picture ? { picture: profile.picture } : {}),
  });

  const user =
    (await prisma.user.findUnique({ where: { googleId: profile.googleId } })) ??
    (await prisma.user.findUnique({ where: { email: profile.email } }));

  if (!user) {
    return {
      needsProfile: true,
      googleToken,
      googleProfile: {
        email: profile.email,
        name: profile.name ?? null,
        picture: profile.picture ?? null,
      },
    };
  }

  if (user.status === 'SUSPENDED' || user.status === 'DELETED' || user.status === 'ANONYMIZED') {
    throw new ForbiddenError('This account is not available', { status: user.status }, 'ACCOUNT_UNAVAILABLE');
  }

  const linked = await prisma.user.update({
    where: { id: user.id },
    data: {
      googleId: profile.googleId,
      emailVerified: true,
      ...(user.status === 'PENDING' ? { status: 'ACTIVE' } : {}),
    },
  });

  const tokens = await issueSession(linked, meta);
  return {
    needsProfile: false,
    tokenType: 'Bearer',
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    refreshExpiresAt: tokens.refreshExpiresAt.toISOString(),
    user: toPublicUser(linked),
  };
}

export async function completeGoogleProfile(
  input: GoogleCompleteInput,
  meta: SessionMeta = {},
): Promise<Record<string, unknown>> {
  const payload = verifyGoogleToken(input.googleToken);
  const phone = normalizePhone(input.phone);
  const email = payload.email.toLowerCase();

  const byGoogle = await prisma.user.findUnique({ where: { googleId: payload.sub } });
  const byEmail = await prisma.user.findUnique({ where: { email } });
  const byPhone = await prisma.user.findUnique({ where: { phone } });

  const account = byGoogle ?? byEmail;
  if (byPhone && byPhone.id !== account?.id) {
    throw new ConflictError('This phone number is already in use', undefined, 'PHONE_IN_USE');
  }
  if (byGoogle && byEmail && byGoogle.id !== byEmail.id) {
    throw new ConflictError('This email address is already in use', undefined, 'EMAIL_IN_USE');
  }

  const { firstName, lastName } = splitFullName(payload.name ?? email);

  const user = account
    ? await prisma.user.update({
        where: { id: account.id },
        data: {
          googleId: payload.sub,
          email,
          emailVerified: true,
          phone,
          ...(account.status === 'PENDING' ? { status: 'ACTIVE' } : {}),
        },
      })
    : await prisma.user.create({
        data: {
          googleId: payload.sub,
          email,
          emailVerified: true,
          phone,
          phoneVerified: false,
          role: mapRole(input.role),
          status: 'ACTIVE',
          firstName,
          lastName,
          displayName: payload.name ?? null,
          avatarUrl: payload.picture ?? null,
          referralCode: await uniqueReferralCode(),
        },
      });

  const tokens = await issueSession(user, meta);
  return {
    needsProfile: false,
    tokenType: 'Bearer',
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    refreshExpiresAt: tokens.refreshExpiresAt.toISOString(),
    user: toPublicUser(user),
  };
}

export async function forgotPassword(input: ForgotPasswordInput): Promise<Record<string, unknown>> {
  const identifier = normalizeIdentifier(input.identifier);
  const user = await prisma.user.findUnique({
    where: isEmailIdentifier(identifier) ? { email: identifier } : { phone: identifier },
  });

  const generic = { message: 'If an account exists, a reset code has been sent.' };
  if (!user?.email) {
    return generic;
  }

  try {
    const { code } = await createOtp({ identifier, purpose: 'PASSWORD_RESET', userId: user.id });
    await sendOtpEmail(user.email, code);
    return withDebug({ ...generic, expiresInSeconds: env.OTP_TTL_SECONDS }, code);
  } catch (error) {
    if (error instanceof TooManyRequestsError) {
      return generic;
    }
    throw error;
  }
}

export async function verifyResetOtp(input: VerifyResetOtpInput): Promise<Record<string, unknown>> {
  const identifier = normalizeIdentifier(input.identifier);
  await verifyOtpCode(identifier, 'PASSWORD_RESET', input.code);

  const user = await prisma.user.findUnique({
    where: isEmailIdentifier(identifier) ? { email: identifier } : { phone: identifier },
  });
  if (!user) {
    throw new NotFoundError('No account was found', undefined, 'ACCOUNT_NOT_FOUND');
  }

  return { resetToken: signResetToken(user.id) };
}

export async function resetPassword(input: ResetPasswordInput): Promise<Record<string, unknown>> {
  const payload = verifyResetToken(input.resetToken);
  const passwordHash = await hashPassword(input.password);
  await prisma.user.update({ where: { id: payload.sub }, data: { passwordHash } });
  await revokeAllRefreshTokens(payload.sub);
  return { message: 'Password has been reset. Please sign in with your new password.' };
}

export async function refreshSession(input: RefreshInput, meta: SessionMeta = {}): Promise<Record<string, unknown>> {
  const { user, tokens } = await rotateRefreshToken(input.refreshToken, meta);
  return {
    tokenType: 'Bearer',
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    refreshExpiresAt: tokens.refreshExpiresAt.toISOString(),
    user: toPublicUser(user as never),
  };
}

export async function logout(userId: string, input: LogoutInput): Promise<Record<string, unknown>> {
  if (input.refreshToken) {
    await revokeRefreshToken(userId, input.refreshToken);
  }
  if (input.deviceId) {
    await prisma.deviceToken.deleteMany({ where: { userId, deviceId: input.deviceId } });
  }
  return { message: 'Signed out successfully' };
}

export async function logoutAll(userId: string): Promise<Record<string, unknown>> {
  await revokeAllRefreshTokens(userId);
  return { message: 'Signed out from all devices' };
}

/** Used when a user changes their email in profile settings. */
export async function requestEmailVerificationOtp(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user?.email || user.emailVerified) {
    return;
  }
  try {
    const { code } = await createOtp({ identifier: user.email, purpose: 'EMAIL_VERIFICATION', userId: user.id });
    await sendOtpEmail(user.email, code);
  } catch (error) {
    if (!(error instanceof TooManyRequestsError)) {
      throw error;
    }
  }
}

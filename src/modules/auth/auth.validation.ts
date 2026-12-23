import { z } from 'zod';
import { normalizePhone, PHONE_REGEX } from '../../shared/utils/user.js';

const phoneSchema = z
  .string()
  .trim()
  .min(7)
  .max(20)
  .refine((value) => PHONE_REGEX.test(normalizePhone(value)), {
    message: 'Enter a valid phone number in E.164 format (e.g. +2348012345678)',
  });

const passwordSchema = z.string().min(8, 'Password must be at least 8 characters').max(128);
const emailSchema = z.email();
const otpCodeSchema = z.string().trim().regex(/^\d{4,8}$/, 'Enter the numeric verification code');
const roleSchema = z.enum(['buyer', 'agent']);

export const registerSchema = z.object({
  role: roleSchema,
  fullName: z.string().trim().min(2).max(120),
  phone: phoneSchema,
  email: emailSchema,
  password: passwordSchema,
});

export const verifyOtpSchema = z.object({
  email: emailSchema,
  code: otpCodeSchema,
});

export const resendOtpSchema = z.object({ email: emailSchema });

export const changeEmailSchema = z.object({
  registrationToken: z.string().min(10),
  email: emailSchema,
});

export const loginSchema = z.object({
  identifier: z.string().trim().min(3).max(120),
  password: z.string().min(1).max(128),
});

export const googleSchema = z.object({ idToken: z.string().min(10) });

export const googleCompleteSchema = z.object({
  googleToken: z.string().min(10),
  role: roleSchema,
  phone: phoneSchema,
});

export const forgotPasswordSchema = z.object({
  identifier: z.string().trim().min(3).max(120),
});

export const verifyResetOtpSchema = z.object({
  identifier: z.string().trim().min(3).max(120),
  code: otpCodeSchema,
});

export const resetPasswordSchema = z.object({
  resetToken: z.string().min(10),
  password: passwordSchema,
});

export const refreshSchema = z.object({ refreshToken: z.string().min(20) });

export const logoutSchema = z.object({
  refreshToken: z.string().min(20).optional(),
  deviceId: z.string().min(1).max(200).optional(),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type VerifyOtpInput = z.infer<typeof verifyOtpSchema>;
export type ResendOtpInput = z.infer<typeof resendOtpSchema>;
export type ChangeEmailInput = z.infer<typeof changeEmailSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type GoogleInput = z.infer<typeof googleSchema>;
export type GoogleCompleteInput = z.infer<typeof googleCompleteSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type VerifyResetOtpInput = z.infer<typeof verifyResetOtpSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type RefreshInput = z.infer<typeof refreshSchema>;
export type LogoutInput = z.infer<typeof logoutSchema>;

import { Router } from 'express';
import type { Request } from 'express';
import { asyncHandler } from '../../shared/utils/async-handler.js';
import { sendSuccess } from '../../shared/utils/api-response.js';
import { getValidated } from '../../shared/validators/request.js';
import { validate } from '../../shared/middleware/validate.js';
import { authenticate, requireCustomer } from '../../shared/middleware/auth.js';
import { authRateLimiter } from '../../shared/middleware/rate-limit.js';
import type { SessionMeta } from '../../shared/utils/session.js';
import * as authService from './auth.service.js';
import {
  changeEmailSchema,
  forgotPasswordSchema,
  googleCompleteSchema,
  googleSchema,
  loginSchema,
  logoutSchema,
  refreshSchema,
  registerSchema,
  resendOtpSchema,
  resetPasswordSchema,
  verifyOtpSchema,
  verifyResetOtpSchema,
} from './auth.validation.js';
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

function sessionMeta(req: Request): SessionMeta {
  const userAgent = req.headers['user-agent'];
  const deviceId = (req.body as { deviceId?: unknown } | undefined)?.deviceId;
  return {
    ...(typeof userAgent === 'string' ? { userAgent } : {}),
    ...(req.ip ? { ipAddress: req.ip } : {}),
    ...(typeof deviceId === 'string' && deviceId.length > 0 ? { deviceId } : {}),
  };
}

export const authRouter = Router();

authRouter.post(
  '/register',
  authRateLimiter,
  validate(registerSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<RegisterInput>(req, 'body');
    const data = await authService.register(body, sessionMeta(req));
    sendSuccess(res, {
      statusCode: 201,
      message: 'Registration started. A verification code has been sent to your email.',
      data,
    });
  }),
);

authRouter.post(
  '/verify-otp',
  authRateLimiter,
  validate(verifyOtpSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<VerifyOtpInput>(req, 'body');
    const data = await authService.verifyRegistrationOtp(body, sessionMeta(req));
    sendSuccess(res, { message: 'Email address verified successfully', data });
  }),
);

authRouter.post(
  '/resend-otp',
  validate(resendOtpSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<ResendOtpInput>(req, 'body');
    const data = await authService.resendRegistrationOtp(body);
    sendSuccess(res, { message: 'A new verification code has been sent', data });
  }),
);

authRouter.post(
  '/change-email',
  validate(changeEmailSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<ChangeEmailInput>(req, 'body');
    const data = await authService.changeRegistrationEmail(body);
    sendSuccess(res, { message: 'Email address updated. A new code has been sent.', data });
  }),
);

authRouter.post(
  '/login',
  authRateLimiter,
  validate(loginSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<LoginInput>(req, 'body');
    const data = await authService.login(body, sessionMeta(req));
    sendSuccess(res, { message: 'Signed in successfully', data });
  }),
);

authRouter.post(
  '/google',
  authRateLimiter,
  validate(googleSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<GoogleInput>(req, 'body');
    const data = await authService.loginWithGoogle(body, sessionMeta(req));
    sendSuccess(res, { message: 'Google sign-in processed', data });
  }),
);

authRouter.post(
  '/google/complete',
  authRateLimiter,
  validate(googleCompleteSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<GoogleCompleteInput>(req, 'body');
    const data = await authService.completeGoogleProfile(body, sessionMeta(req));
    sendSuccess(res, { message: 'Profile completed successfully', data });
  }),
);

authRouter.post(
  '/forgot-password',
  authRateLimiter,
  validate(forgotPasswordSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<ForgotPasswordInput>(req, 'body');
    const data = await authService.forgotPassword(body);
    sendSuccess(res, { message: 'Password reset request processed', data });
  }),
);

authRouter.post(
  '/verify-reset-otp',
  authRateLimiter,
  validate(verifyResetOtpSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<VerifyResetOtpInput>(req, 'body');
    const data = await authService.verifyResetOtp(body);
    sendSuccess(res, { message: 'Reset code verified', data });
  }),
);

authRouter.post(
  '/reset-password',
  authRateLimiter,
  validate(resetPasswordSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<ResetPasswordInput>(req, 'body');
    const data = await authService.resetPassword(body);
    sendSuccess(res, { message: 'Password reset successfully', data });
  }),
);

authRouter.post(
  '/refresh',
  validate(refreshSchema),
  asyncHandler(async (req, res) => {
    const body = getValidated<RefreshInput>(req, 'body');
    const data = await authService.refreshSession(body, sessionMeta(req));
    sendSuccess(res, { message: 'Session refreshed', data });
  }),
);

authRouter.post(
  '/logout',
  authenticate,
  validate(logoutSchema),
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const body = getValidated<LogoutInput>(req, 'body');
    const data = await authService.logout(auth.userId, body);
    sendSuccess(res, { message: 'Signed out successfully', data });
  }),
);

authRouter.post(
  '/logout-all',
  authenticate,
  asyncHandler(async (req, res) => {
    const auth = requireCustomer(req);
    const data = await authService.logoutAll(auth.userId);
    sendSuccess(res, { message: 'Signed out from all devices', data });
  }),
);

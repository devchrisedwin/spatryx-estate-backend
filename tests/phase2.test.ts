import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { resendOtpSchema, verifyOtpSchema } from '../src/modules/auth/auth.validation.js';

const app = createApp();

describe('environment defaults', () => {
  it('uses a 4-digit OTP by default', () => {
    expect(env.OTP_LENGTH).toBe(4);
  });
});

describe('registration OTP delivery', () => {
  it('requires email for OTP verification and resend', () => {
    expect(verifyOtpSchema.safeParse({ phone: '+2348012345678', code: '1234' }).success).toBe(false);
    expect(verifyOtpSchema.safeParse({ email: 'user@example.com', code: '1234' }).success).toBe(true);
    expect(resendOtpSchema.safeParse({ phone: '+2348012345678' }).success).toBe(false);
    expect(resendOtpSchema.safeParse({ email: 'user@example.com' }).success).toBe(true);
  });
});

describe('request validation', () => {
  it('rejects an empty registration payload', async () => {
    const response = await request(app).post('/auth/register').send({});
    expect(response.status).toBe(400);
    expect(response.body.success).toBe(false);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects an unknown listing form type', async () => {
    const response = await request(app).get('/listings/form-schema').query({ listingType: 'bogus' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects an unsupported legal page type', async () => {
    const response = await request(app).get('/legal/refund-policy');
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('authentication guards', () => {
  it('protects the current user endpoint', async () => {
    const response = await request(app).get('/users/me');
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('protects the bank list endpoint', async () => {
    const response = await request(app).get('/banks');
    expect(response.status).toBe(401);
  });

  it('requires authentication before validating bookmark params', async () => {
    const response = await request(app).post('/articles/not-a-uuid/bookmark');
    expect(response.status).toBe(401);
  });
});

describe('signed file access', () => {
  it('rejects an unsigned request for a private file', async () => {
    const response = await request(app).get('/files/private/secret.pdf');
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FILE_LINK_INVALID');
  });
});

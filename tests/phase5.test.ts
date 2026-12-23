import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';

const app = createApp();

describe('payment guards', () => {
  it('requires authentication to initialise a payment', async () => {
    const response = await request(app).post('/payments/initialize').send({ purpose: 'subscription' });
    expect(response.status).toBe(401);
  });

  it('requires authentication to list payments', async () => {
    const response = await request(app).get('/payments');
    expect(response.status).toBe(401);
  });

  it('requires authentication to list payment methods', async () => {
    const response = await request(app).get('/billing/payment-methods');
    expect(response.status).toBe(401);
  });

  it('rejects webhooks without a valid signature', async () => {
    const response = await request(app)
      .post('/webhooks/paystack')
      .set('Content-Type', 'application/json')
      .send({ event: 'charge.success', data: { reference: 'SPX-TEST' } });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_WEBHOOK_SIGNATURE');
  });
});

describe('billing guards', () => {
  it('requires authentication to view billing plans', async () => {
    const response = await request(app).get('/billing/plans');
    expect(response.status).toBe(401);
  });

  it('requires authentication to view the subscription', async () => {
    const response = await request(app).get('/billing/subscription');
    expect(response.status).toBe(401);
  });
});

describe('wallet guards', () => {
  it('requires authentication to view the wallet', async () => {
    const response = await request(app).get('/wallet');
    expect(response.status).toBe(401);
  });

  it('requires authentication to request a withdrawal', async () => {
    const response = await request(app).post('/wallet/withdrawals').send({});
    expect(response.status).toBe(401);
  });
});

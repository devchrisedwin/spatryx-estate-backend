import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';

const app = createApp();
const id = '00000000-0000-4000-8000-000000000000';

describe('admin listing moderation guards', () => {
  it('requires an admin token for listings', async () => {
    const response = await request(app).get('/admin/listings');
    expect(response.status).toBe(401);
  });

  it('requires an admin token for pending listings', async () => {
    const response = await request(app).get('/admin/listings/pending-review');
    expect(response.status).toBe(401);
  });

  it('requires an admin token to approve a listing', async () => {
    const response = await request(app).post(`/admin/listings/${id}/approve`);
    expect(response.status).toBe(401);
  });

  it('requires an admin token for listing reports', async () => {
    const response = await request(app).get('/admin/reports/listing-reports');
    expect(response.status).toBe(401);
  });

  it('requires an admin token for conversation reports', async () => {
    const response = await request(app).get('/admin/reports/conversation-reports');
    expect(response.status).toBe(401);
  });
});

describe('admin service management guards', () => {
  it('requires an admin token for services', async () => {
    const response = await request(app).get('/admin/services');
    expect(response.status).toBe(401);
  });

  it('requires an admin token to create a service', async () => {
    const response = await request(app).post('/admin/services').send({ name: 'Inspection' });
    expect(response.status).toBe(401);
  });

  it('requires an admin token for service requests', async () => {
    const response = await request(app).get('/admin/service-requests');
    expect(response.status).toBe(401);
  });

  it('requires an admin token to release escrow', async () => {
    const response = await request(app).post(`/admin/service-requests/${id}/release-escrow`).send({});
    expect(response.status).toBe(401);
  });

  it('requires an admin token for disputes', async () => {
    const response = await request(app).get('/admin/disputes');
    expect(response.status).toBe(401);
  });

  it('requires an admin token for service providers', async () => {
    const response = await request(app).get('/admin/service-providers');
    expect(response.status).toBe(401);
  });
});


describe('admin billing guards', () => {
  it('requires an admin token for plans', async () => {
    const response = await request(app).get('/admin/plans');
    expect(response.status).toBe(401);
  });

  it('requires an admin token for subscriptions', async () => {
    const response = await request(app).get('/admin/subscriptions');
    expect(response.status).toBe(401);
  });

  it('requires an admin token to grant credits', async () => {
    const response = await request(app).post('/admin/listing-credits/grant').send({});
    expect(response.status).toBe(401);
  });

  it('requires an admin token for promo codes', async () => {
    const response = await request(app).get('/admin/promo-codes');
    expect(response.status).toBe(401);
  });
});

describe('admin finance guards', () => {
  it('requires an admin token for payments', async () => {
    const response = await request(app).get('/admin/payments');
    expect(response.status).toBe(401);
  });

  it('requires an admin token for escrow', async () => {
    const response = await request(app).get('/admin/escrow');
    expect(response.status).toBe(401);
  });

  it('requires an admin token for withdrawals', async () => {
    const response = await request(app).get('/admin/withdrawals');
    expect(response.status).toBe(401);
  });

  it('requires an admin token for the ledger', async () => {
    const response = await request(app).get('/admin/ledger');
    expect(response.status).toBe(401);
  });

  it('requires an admin token for reconciliation', async () => {
    const response = await request(app).get('/admin/settlements/reconciliation');
    expect(response.status).toBe(401);
  });
});

describe('admin deal and commission guards', () => {
  it('requires an admin token for deals', async () => {
    const response = await request(app).get('/admin/deals');
    expect(response.status).toBe(401);
  });

  it('requires an admin token to release a commission', async () => {
    const response = await request(app).post(`/admin/commissions/${id}/release`);
    expect(response.status).toBe(401);
  });

  it('requires an admin token for commission settings', async () => {
    const response = await request(app).get('/admin/settings/commission');
    expect(response.status).toBe(401);
  });
});

describe('admin support guards', () => {
  it('requires an admin token for support conversations', async () => {
    const response = await request(app).get('/admin/support/conversations');
    expect(response.status).toBe(401);
  });

  it('requires an admin token to reply to a conversation', async () => {
    const response = await request(app)
      .post(`/admin/support/conversations/${id}/messages`)
      .send({ body: 'hi' });
    expect(response.status).toBe(401);
  });

  it('requires an admin token for canned responses', async () => {
    const response = await request(app).get('/admin/support/canned-responses');
    expect(response.status).toBe(401);
  });

  it('requires an admin token for reported chats', async () => {
    const response = await request(app).get(`/admin/chats/${id}`);
    expect(response.status).toBe(401);
  });
});

describe('admin content guards', () => {
  it('requires an admin token for articles', async () => {
    const response = await request(app).get('/admin/articles');
    expect(response.status).toBe(401);
  });

  it('requires an admin token to create an article', async () => {
    const response = await request(app).post('/admin/articles').send({});
    expect(response.status).toBe(401);
  });

  it('requires an admin token for article categories', async () => {
    const response = await request(app).get('/admin/article-categories');
    expect(response.status).toBe(401);
  });

  it('requires an admin token for faqs', async () => {
    const response = await request(app).get('/admin/faqs');
    expect(response.status).toBe(401);
  });

  it('requires an admin token to update a legal page', async () => {
    const response = await request(app).put('/admin/legal-pages/terms').send({});
    expect(response.status).toBe(401);
  });

  it('requires an admin token for banners', async () => {
    const response = await request(app).get('/admin/banners');
    expect(response.status).toBe(401);
  });
});

describe('admin reference data guards', () => {
  it('requires an admin token for listing categories', async () => {
    const response = await request(app).get('/admin/listing-categories');
    expect(response.status).toBe(401);
  });

  it('requires an admin token for amenities', async () => {
    const response = await request(app).get('/admin/amenities');
    expect(response.status).toBe(401);
  });

  it('requires an admin token to toggle a state', async () => {
    const response = await request(app).patch(`/admin/locations/states/${id}`).send({ isActive: false });
    expect(response.status).toBe(401);
  });

  it('requires an admin token to add an LGA', async () => {
    const response = await request(app).post(`/admin/locations/states/${id}/lgas`).send({ name: 'Test' });
    expect(response.status).toBe(401);
  });

  it('requires an admin token to sync banks', async () => {
    const response = await request(app).post('/admin/banks/sync');
    expect(response.status).toBe(401);
  });
});

describe('admin notification guards', () => {
  it('requires an admin token to broadcast', async () => {
    const response = await request(app).post('/admin/notifications/broadcast').send({});
    expect(response.status).toBe(401);
  });

  it('requires an admin token to send a notification', async () => {
    const response = await request(app).post('/admin/notifications/send').send({});
    expect(response.status).toBe(401);
  });

  it('requires an admin token for notification history', async () => {
    const response = await request(app).get('/admin/notifications/history');
    expect(response.status).toBe(401);
  });

  it('requires an admin token for notification templates', async () => {
    const response = await request(app).get('/admin/notification-templates');
    expect(response.status).toBe(401);
  });
});

describe('admin settings guards', () => {
  it('requires an admin token for app settings', async () => {
    const response = await request(app).get('/admin/settings/app');
    expect(response.status).toBe(401);
  });

  it('requires an admin token for listing settings', async () => {
    const response = await request(app).get('/admin/settings/listings');
    expect(response.status).toBe(401);
  });

  it('requires an admin token for payment settings', async () => {
    const response = await request(app).get('/admin/settings/payments');
    expect(response.status).toBe(401);
  });

  it('requires an admin token for verification settings', async () => {
    const response = await request(app).get('/admin/settings/verification');
    expect(response.status).toBe(401);
  });

  it('requires an admin token for sms settings', async () => {
    const response = await request(app).get('/admin/settings/sms');
    expect(response.status).toBe(401);
  });
});

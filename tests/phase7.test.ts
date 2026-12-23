import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';

const app = createApp();
const id = '00000000-0000-4000-8000-000000000000';

describe('deal guards', () => {
  it('requires authentication to list incoming deals', async () => {
    const response = await request(app).get('/deals/incoming');
    expect(response.status).toBe(401);
  });

  it('requires authentication to view a deal', async () => {
    const response = await request(app).get(`/deals/${id}`);
    expect(response.status).toBe(401);
  });

  it('requires authentication to confirm a deal', async () => {
    const response = await request(app).post(`/deals/${id}/confirm`);
    expect(response.status).toBe(401);
  });

  it('requires authentication to decline a deal', async () => {
    const response = await request(app).post(`/deals/${id}/decline`).send({});
    expect(response.status).toBe(401);
  });

  it('requires authentication to pay for a deal', async () => {
    const response = await request(app).post(`/deals/${id}/pay`);
    expect(response.status).toBe(401);
  });

  it('requires authentication to confirm handover', async () => {
    const response = await request(app).post(`/deals/${id}/confirm-handover`);
    expect(response.status).toBe(401);
  });

  it('requires authentication to dispute a deal', async () => {
    const response = await request(app).post(`/deals/${id}/dispute`).send({});
    expect(response.status).toBe(401);
  });

  it('requires authentication to create a deal', async () => {
    const response = await request(app).post('/deals').send({});
    expect(response.status).toBe(401);
  });

  it('requires authentication to cancel a deal', async () => {
    const response = await request(app).post(`/deals/${id}/cancel`);
    expect(response.status).toBe(401);
  });

  it('requires authentication to upload deal evidence', async () => {
    const response = await request(app).post(`/deals/${id}/evidence`);
    expect(response.status).toBe(401);
  });
});

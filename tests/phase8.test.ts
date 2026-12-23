import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';

const app = createApp();
const id = '00000000-0000-4000-8000-000000000000';

describe('admin auth guards', () => {
  it('validates the login payload', async () => {
    const response = await request(app).post('/admin/auth/login').send({});
    expect(response.status).toBe(400);
  });

  it('requires an admin token for the profile', async () => {
    const response = await request(app).get('/admin/me');
    expect(response.status).toBe(401);
  });
});

describe('admin back-office guards', () => {
  it('requires an admin token for the dashboard', async () => {
    const response = await request(app).get('/admin/dashboard');
    expect(response.status).toBe(401);
  });

  it('requires an admin token for staff', async () => {
    const response = await request(app).get('/admin/staff');
    expect(response.status).toBe(401);
  });

  it('requires an admin token for users', async () => {
    const response = await request(app).get('/admin/users');
    expect(response.status).toBe(401);
  });

  it('requires an admin token for the verification queue', async () => {
    const response = await request(app).get('/admin/agent-verifications');
    expect(response.status).toBe(401);
  });

  it('requires an admin token for audit logs', async () => {
    const response = await request(app).get('/admin/audit-logs');
    expect(response.status).toBe(401);
  });

  it('requires an admin token to change a user status', async () => {
    const response = await request(app).patch(`/admin/users/${id}/status`).send({});
    expect(response.status).toBe(401);
  });
});

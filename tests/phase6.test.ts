import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

const mocks = vi.hoisted(() => ({
  listServices: vi.fn(),
  getService: vi.fn(),
}));

vi.mock('../src/modules/services/services.service.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/modules/services/services.service.js')>();
  return { ...actual, listServices: mocks.listServices, getService: mocks.getService };
});

import { createApp } from '../src/app.js';

const app = createApp();

describe('services guards', () => {
  beforeEach(() => {
    mocks.listServices.mockResolvedValue([]);
    mocks.getService.mockResolvedValue({ id: 'service-1', slug: 'property-verification' });
  });

  it('allows unauthenticated users to list services', async () => {
    const response = await request(app).get('/services');
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual([]);
  });

  it('allows unauthenticated users to view a service', async () => {
    const response = await request(app).get('/services/property-verification');
    expect(response.status).toBe(200);
    expect(response.body.data.slug).toBe('property-verification');
  });

  it('requires authentication to book a service', async () => {
    const response = await request(app).post('/services/property-verification/requests').send({});
    expect(response.status).toBe(401);
  });
});

describe('service request guards', () => {
  const id = '00000000-0000-4000-8000-000000000000';

  it('requires authentication to list service requests', async () => {
    const response = await request(app).get('/service-requests');
    expect(response.status).toBe(401);
  });

  it('requires authentication to view a service request', async () => {
    const response = await request(app).get(`/service-requests/${id}`);
    expect(response.status).toBe(401);
  });

  it('requires authentication to pay for a service request', async () => {
    const response = await request(app).post(`/service-requests/${id}/pay`);
    expect(response.status).toBe(401);
  });

  it('requires authentication to download deliverables', async () => {
    const response = await request(app).get(`/service-requests/${id}/deliverables`);
    expect(response.status).toBe(401);
  });

  it('requires authentication to approve a service request', async () => {
    const response = await request(app).post(`/service-requests/${id}/approve`);
    expect(response.status).toBe(401);
  });

  it('requires authentication to dispute a service request', async () => {
    const response = await request(app).post(`/service-requests/${id}/dispute`).send({});
    expect(response.status).toBe(401);
  });

  it('requires authentication to cancel a service request', async () => {
    const response = await request(app).post(`/service-requests/${id}/cancel`);
    expect(response.status).toBe(401);
  });

  it('requires authentication to review a service request', async () => {
    const response = await request(app).post(`/service-requests/${id}/review`).send({});
    expect(response.status).toBe(401);
  });
});

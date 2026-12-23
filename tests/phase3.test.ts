import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';

const mocks = vi.hoisted(() => ({ getHomeFeed: vi.fn() }));

vi.mock('../src/modules/listings/listings.service.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/modules/listings/listings.service.js')>();
  return { ...actual, getHomeFeed: mocks.getHomeFeed };
});

import { createApp } from '../src/app.js';

const app = createApp();

describe('listing guards and validation', () => {
  it('requires authentication to create a listing', async () => {
    const response = await request(app).post('/listings').send({});
    expect(response.status).toBe(401);
  });

  it('requires authentication to list own listings', async () => {
    const response = await request(app).get('/listings/mine');
    expect(response.status).toBe(401);
  });

  it('requires authentication to save a listing', async () => {
    const response = await request(app).post(
      '/listings/00000000-0000-0000-0000-000000000000/save',
    );
    expect(response.status).toBe(401);
  });

  it('requires authentication to browse discovery listings', async () => {
    const response = await request(app).get('/listings').query({ minPriceKobo: -100 });
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('requires authentication for the map but allows the public home feed', async () => {
    mocks.getHomeFeed.mockResolvedValue({ featured: [], newListings: [] });
    const [mapResponse, homeResponse] = await Promise.all([
      request(app).get('/listings/map'),
      request(app).get('/home'),
    ]);
    expect(mapResponse.status).toBe(401);
    expect(homeResponse.status).toBe(200);
    expect(homeResponse.body.data).toEqual({ featured: [], newListings: [] });
  });

  it('rejects a non-uuid listing id on owner routes', async () => {
    const response = await request(app).patch('/listings/not-a-uuid').send({ title: 'Hello there' });
    expect(response.status).toBe(401);
  });
});

describe('agent routes', () => {
  it('requires authentication to view an agent profile', async () => {
    const response = await request(app).get('/agents/not-a-uuid');
    expect(response.status).toBe(401);
  });

  it('requires authentication for the agent self profile', async () => {
    const response = await request(app).get('/agents/me');
    expect(response.status).toBe(401);
  });

  it('requires authentication for agent verification', async () => {
    const response = await request(app).get('/agents/verification');
    expect(response.status).toBe(401);
  });
});

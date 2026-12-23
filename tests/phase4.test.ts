import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';

const app = createApp();

describe('chat guards', () => {
  it('requires authentication to list conversations', async () => {
    const response = await request(app).get('/conversations');
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('requires authentication to read the unread count', async () => {
    const response = await request(app).get('/conversations/unread-count');
    expect(response.status).toBe(401);
  });

  it('requires authentication to start a support conversation', async () => {
    const response = await request(app).post('/support/conversations').send({});
    expect(response.status).toBe(401);
  });
});

describe('notification guards', () => {
  it('requires authentication to list notifications', async () => {
    const response = await request(app).get('/notifications');
    expect(response.status).toBe(401);
  });

  it('requires authentication for the notification unread count', async () => {
    const response = await request(app).get('/notifications/unread-count');
    expect(response.status).toBe(401);
  });

  it('requires authentication to mark all notifications read', async () => {
    const response = await request(app).post('/notifications/read-all');
    expect(response.status).toBe(401);
  });
});

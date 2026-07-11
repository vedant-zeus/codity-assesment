/**
 * API Integration Tests — Auth, Jobs, Queues, DLQ
 */

import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { app } from '../../src/index';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient({
  datasources: {
    db: { url: process.env.TEST_DATABASE_URL || 'postgresql://jobflow_test:jobflow_test_secret@localhost:5433/jobflow_test' },
  },
});

let accessToken: string;
let projectId: string;
let queueId: string;
let jobId: string;

// ─── Auth Tests ───────────────────────────────────────────────────────────────

describe('Auth — /api/v1/auth', () => {
  const testEmail = `test_${Date.now()}@example.com`;

  it('POST /register — creates user + org, returns tokens', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: testEmail, password: 'password123!', name: 'Test User' });

    expect(res.status).toBe(201);
    expect(res.body.data).toHaveProperty('accessToken');
    expect(res.body.data).toHaveProperty('refreshToken');
    expect(res.body.data.user.email).toBe(testEmail);
    expect(res.body.data.organization).toBeDefined();

    accessToken = res.body.data.accessToken;
  });

  it('POST /register — rejects duplicate email with 409', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: testEmail, password: 'password123!', name: 'Duplicate' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
  });

  it('POST /login — returns tokens for valid credentials', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: testEmail, password: 'password123!' });
    expect(res.status).toBe(200);
    expect(res.body.data.accessToken).toBeTruthy();
    accessToken = res.body.data.accessToken;
  });

  it('POST /login — rejects wrong password with 401', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: testEmail, password: 'wrongpassword' });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('POST /login — validates email format (Zod)', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'not-an-email', password: 'password123!' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('GET (any protected route) — 401 without token', async () => {
    const res = await request(app).get('/api/v1/projects');
    expect(res.status).toBe(401);
  });
});

// ─── Projects Tests ───────────────────────────────────────────────────────────

describe('Projects — /api/v1/projects', () => {
  let orgId: string;

  beforeAll(async () => {
    const user = await prisma.user.findFirst({ where: { email: { contains: 'test_' } } });
    const org = await prisma.organization.findFirst({ where: { ownerId: user!.id } });
    orgId = org!.id;
  });

  it('POST /projects — creates project', async () => {
    const res = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name: 'Test Project', orgId });

    expect(res.status).toBe(201);
    expect(res.body.data.name).toBe('Test Project');
    expect(res.body.data.apiKey).toBeTruthy();
    projectId = res.body.data.id;
  });

  it('GET /projects — returns paginated list', async () => {
    const res = await request(app)
      .get('/api/v1/projects')
      .set('Authorization', `Bearer ${accessToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.meta).toHaveProperty('total');
  });

  it('GET /projects/:id — returns project with queues', async () => {
    const res = await request(app)
      .get(`/api/v1/projects/${projectId}`)
      .set('Authorization', `Bearer ${accessToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe(projectId);
  });
});

// ─── Queues Tests ─────────────────────────────────────────────────────────────

describe('Queues', () => {
  it('POST /projects/:projectId/queues — creates queue with retry policy', async () => {
    const res = await request(app)
      .post(`/api/v1/projects/${projectId}/queues`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        name: 'test-queue',
        priority: 5,
        maxConcurrency: 3,
        retryPolicy: { strategy: 'exponential', baseDelayMs: 1000, maxDelayMs: 30000, maxAttempts: 3 },
      });

    expect(res.status).toBe(201);
    expect(res.body.data.name).toBe('test-queue');
    queueId = res.body.data.id;
  });

  it('GET /queues/:id/stats — returns status counts and throughput', async () => {
    const res = await request(app)
      .get(`/api/v1/queues/${queueId}/stats`)
      .set('Authorization', `Bearer ${accessToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveProperty('statusCounts');
    expect(res.body.data).toHaveProperty('throughput');
  });

  it('POST /queues/:id/pause — pauses queue', async () => {
    const res = await request(app)
      .post(`/api/v1/queues/${queueId}/pause`)
      .set('Authorization', `Bearer ${accessToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.isPaused).toBe(true);
  });

  it('POST /queues/:id/resume — resumes queue', async () => {
    const res = await request(app)
      .post(`/api/v1/queues/${queueId}/resume`)
      .set('Authorization', `Bearer ${accessToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.isPaused).toBe(false);
  });

  it('PATCH /queues/:id — updates priority and concurrency', async () => {
    const res = await request(app)
      .patch(`/api/v1/queues/${queueId}`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ priority: 10, maxConcurrency: 5 });

    expect(res.status).toBe(200);
    expect(res.body.data.priority).toBe(10);
    expect(res.body.data.maxConcurrency).toBe(5);
  });

  it('POST /queues/:id/jobs — rejects job creation on paused queue', async () => {
    // Pause first
    await request(app).post(`/api/v1/queues/${queueId}/pause`).set('Authorization', `Bearer ${accessToken}`);
    const res = await request(app)
      .post(`/api/v1/queues/${queueId}/jobs`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ type: 'test_job', payload: {} });

    expect(res.status).toBe(409);

    // Resume
    await request(app).post(`/api/v1/queues/${queueId}/resume`).set('Authorization', `Bearer ${accessToken}`);
  });
});

// ─── Jobs Tests ───────────────────────────────────────────────────────────────

describe('Jobs', () => {
  it('POST /queues/:queueId/jobs — creates immediate job', async () => {
    const res = await request(app)
      .post(`/api/v1/queues/${queueId}/jobs`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ type: 'email_send', payload: { to: 'test@example.com' }, priority: 5 });

    expect(res.status).toBe(201);
    expect(res.body.data.type).toBe('email_send');
    expect(res.body.data.status).toBe('queued');
    jobId = res.body.data.id;
  });

  it('POST /queues/:queueId/jobs — returns 200 for idempotent duplicate', async () => {
    const body = { type: 'invoice_generate', payload: { id: 'inv_test' }, idempotencyKey: 'inv_generate_test_123' };

    const r1 = await request(app)
      .post(`/api/v1/queues/${queueId}/jobs`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send(body);
    expect(r1.status).toBe(201);
    expect(r1.body.idempotent).toBe(false);

    const r2 = await request(app)
      .post(`/api/v1/queues/${queueId}/jobs`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send(body);
    expect(r2.status).toBe(200);
    expect(r2.body.idempotent).toBe(true);
    expect(r2.body.data.id).toBe(r1.body.data.id); // Same job returned
  });

  it('POST /queues/:queueId/jobs — creates scheduled (future) job', async () => {
    const runAt = new Date(Date.now() + 3600000).toISOString();
    const res = await request(app)
      .post(`/api/v1/queues/${queueId}/jobs`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ type: 'backup_create', payload: {}, runAt });

    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('scheduled');
  });

  it('POST /queues/:queueId/jobs — creates batch jobs', async () => {
    const res = await request(app)
      .post(`/api/v1/queues/${queueId}/jobs`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        jobs: [
          { type: 'email_send', payload: { to: 'a@example.com' } },
          { type: 'email_send', payload: { to: 'b@example.com' } },
          { type: 'email_send', payload: { to: 'c@example.com' } },
        ],
      });

    expect(res.status).toBe(201);
    expect(res.body.data.count).toBe(3);
    expect(res.body.data.batchId).toBeTruthy();
  });

  it('GET /queues/:queueId/jobs — returns paginated list with meta', async () => {
    const res = await request(app)
      .get(`/api/v1/queues/${queueId}/jobs`)
      .set('Authorization', `Bearer ${accessToken}`)
      .query({ page: 1, limit: 10 });

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.meta).toMatchObject({ page: 1, limit: 10 });
  });

  it('GET /queues/:queueId/jobs — filters by status', async () => {
    const res = await request(app)
      .get(`/api/v1/queues/${queueId}/jobs`)
      .set('Authorization', `Bearer ${accessToken}`)
      .query({ status: 'queued' });

    expect(res.status).toBe(200);
    res.body.data.forEach((j: { status: string }) => expect(j.status).toBe('queued'));
  });

  it('GET /jobs/:id — returns job detail', async () => {
    const res = await request(app)
      .get(`/api/v1/jobs/${jobId}`)
      .set('Authorization', `Bearer ${accessToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe(jobId);
  });

  it('POST /jobs/:id/cancel — cancels a queued job', async () => {
    const res = await request(app)
      .post(`/api/v1/jobs/${jobId}/cancel`)
      .set('Authorization', `Bearer ${accessToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('cancelled');
  });

  it('POST /jobs/:id/retry — requeues a cancelled job', async () => {
    const res = await request(app)
      .post(`/api/v1/jobs/${jobId}/retry`)
      .set('Authorization', `Bearer ${accessToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('queued');
    expect(res.body.data.attemptCount).toBe(0);
  });

  it('GET /jobs/:id — returns 404 for unknown job', async () => {
    const res = await request(app)
      .get('/api/v1/jobs/00000000-0000-0000-0000-000000000000')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(res.status).toBe(404);
  });
});

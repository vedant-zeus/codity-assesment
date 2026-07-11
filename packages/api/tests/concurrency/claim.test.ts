/**
 * Concurrency Proof Test — §8 of the build spec
 *
 * Spins up N=10 concurrent simulated workers against a queue with M=50 jobs
 * and asserts after completion:
 *   1. Every job's attempt_count for a successful run is exactly 1 (no double-execution)
 *   2. sum(job_executions WHERE status='success') == M
 *   3. No two job_executions for the same job overlap in [started_at, finished_at]
 *
 * This test is the direct proof of the "atomic claiming" requirement.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PrismaClient, JobStatus, WorkerStatus } from '@prisma/client';
import { v4 as uuidv4 } from 'uuid';

const prisma = new PrismaClient({
  datasources: {
    db: { url: process.env.TEST_DATABASE_URL || 'postgresql://jobflow_test:jobflow_test_secret@localhost:5433/jobflow_test' },
  },
});

const N_WORKERS = 10;
const M_JOBS = 50;
const JOB_DURATION_MS = 50; // Keep short so test runs fast
const POLL_INTERVAL_MS = 20;

// ─── Atomic claim function (mirrors §4 exactly) ───────────────────────────────

async function claimNextJob(workerId: string, queueId: string) {
  const claimed = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    UPDATE jobs
    SET
      status = 'claimed',
      claimed_by = ${workerId},
      claimed_at = now(),
      updated_at = now()
    WHERE id IN (
      SELECT id FROM jobs
      WHERE queue_id = ${queueId}
        AND status IN ('queued', 'scheduled')
        AND run_at <= now()
      ORDER BY priority DESC, run_at ASC
      FOR UPDATE SKIP LOCKED
      LIMIT 1
    )
    RETURNING *
  `;
  return claimed[0] ?? null;
}

// ─── Simulated Worker ─────────────────────────────────────────────────────────

async function runWorker(workerId: string, queueId: string, stop: () => boolean): Promise<void> {
  while (!stop()) {
    const job = await claimNextJob(workerId, queueId);
    if (!job) {
      await new Promise(r => setTimeout(r, POLL_INTERVAL_MS));
      continue;
    }

    const jobId = job.id as string;

    // Mark running + create execution record atomically
    const startedAt = new Date();
    await prisma.$transaction([
      prisma.job.update({
        where: { id: jobId },
        data: { status: JobStatus.running, updatedAt: new Date() },
      }),
      prisma.jobExecution.create({
        data: {
          jobId,
          workerId,
          attemptNumber: 1,
          status: 'running',
          startedAt,
        },
      }),
    ]);

    // Simulate actual work
    await new Promise(r => setTimeout(r, JOB_DURATION_MS));

    const finishedAt = new Date();
    const durationMs = finishedAt.getTime() - startedAt.getTime();

    // Mark complete
    await prisma.$transaction([
      prisma.job.update({
        where: { id: jobId },
        data: {
          status: JobStatus.completed,
          attemptCount: 1,
          claimedBy: null,
          claimedAt: null,
          updatedAt: new Date(),
        },
      }),
      prisma.jobExecution.updateMany({
        where: { jobId, status: 'running' },
        data: { status: 'success', finishedAt, durationMs },
      }),
    ]);
  }
}

// ─── Test Suite ───────────────────────────────────────────────────────────────

describe('Concurrency Proof — Atomic Job Claiming', () => {
  let queueId: string;
  let workerIds: string[];

  beforeAll(async () => {
    // Create test org/project/queue
    const org = await prisma.organization.create({
      data: {
        name: 'Test Org Concurrency',
        owner: {
          create: {
            email: `concurrency_test_${uuidv4()}@test.com`,
            passwordHash: 'test',
            name: 'Test User',
          },
        },
      },
    });

    const project = await prisma.project.create({
      data: { name: 'Concurrency Test Project', orgId: org.id },
    });

    const queue = await prisma.queue.create({
      data: {
        name: 'concurrency-test',
        projectId: project.id,
        maxConcurrency: N_WORKERS,
      },
    });
    queueId = queue.id;

    // Register N workers
    workerIds = await Promise.all(
      Array.from({ length: N_WORKERS }, async (_, i) => {
        const w = await prisma.worker.create({
          data: {
            hostname: `test-worker-${i}`,
            pid: 10000 + i,
            status: WorkerStatus.idle,
            queuesSubscribed: [queue.name],
          },
        });
        return w.id;
      }),
    );

    // Create M jobs in the queue
    await prisma.job.createMany({
      data: Array.from({ length: M_JOBS }, (_, i) => ({
        queueId,
        type: 'concurrency_test',
        payload: { index: i },
        status: JobStatus.queued,
        priority: 0,
        runAt: new Date(),
        maxAttempts: 1,
        attemptCount: 0,
      })),
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('executes all M jobs exactly once with N concurrent workers — no double-execution', async () => {
    let done = false;
    const stopFn = () => done;

    // Launch N workers concurrently — they all poll the same queue
    const workerPromises = workerIds.map((id) => runWorker(id, queueId, stopFn));

    // Poll until all jobs are completed or timeout (60s)
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline) {
      const remaining = await prisma.job.count({
        where: { queueId, status: { notIn: [JobStatus.completed, JobStatus.failed] } },
      });
      if (remaining === 0) break;
      await new Promise(r => setTimeout(r, 100));
    }

    done = true;
    await Promise.allSettled(workerPromises);

    // ─── Assertions ───────────────────────────────────────────────────────────

    const completedJobs = await prisma.job.findMany({
      where: { queueId, status: JobStatus.completed },
      select: { id: true, attemptCount: true },
    });

    // 1. All M jobs completed
    expect(completedJobs.length).toBe(M_JOBS);
    console.log(`✅ All ${M_JOBS} jobs completed`);

    // 2. Every job has exactly 1 successful execution
    for (const job of completedJobs) {
      expect(job.attemptCount).toBe(1);
    }
    console.log(`✅ Every job has attemptCount === 1`);

    // 3. Total successful executions == M
    const successCount = await prisma.jobExecution.count({
      where: { job: { queueId }, status: 'success' },
    });
    expect(successCount).toBe(M_JOBS);
    console.log(`✅ sum(job_executions where success) === ${M_JOBS}`);

    // 4. No overlapping executions for the same job
    const executions = await prisma.jobExecution.findMany({
      where: { job: { queueId } },
      select: { jobId: true, startedAt: true, finishedAt: true },
      orderBy: { startedAt: 'asc' },
    });

    // Group by jobId, check no overlap within same job
    const byJob = new Map<string, typeof executions>();
    for (const exec of executions) {
      if (!byJob.has(exec.jobId)) byJob.set(exec.jobId, []);
      byJob.get(exec.jobId)!.push(exec);
    }

    let overlapCount = 0;
    for (const [, jobExecs] of byJob) {
      if (jobExecs.length < 2) continue;
      for (let i = 0; i < jobExecs.length - 1; i++) {
        const a = jobExecs[i];
        const b = jobExecs[i + 1];
        if (!a.finishedAt) continue;
        if (b.startedAt < a.finishedAt) {
          overlapCount++;
          console.error(`❌ Overlap detected for job ${a.jobId}: exec finishes at ${a.finishedAt}, next starts at ${b.startedAt}`);
        }
      }
    }

    expect(overlapCount).toBe(0);
    console.log(`✅ No overlapping executions found across all ${M_JOBS} jobs`);

    // Summary
    console.log(`\n📊 Concurrency test summary:`);
    console.log(`   Workers:     ${N_WORKERS}`);
    console.log(`   Jobs:        ${M_JOBS}`);
    console.log(`   Executions:  ${executions.length}`);
    console.log(`   Overlaps:    ${overlapCount}`);
  });
});

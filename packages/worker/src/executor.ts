// Job executor — runs a claimed job, tracks execution, handles retry/DLQ logic.

import { PrismaClient, JobStatus, RetryStrategy, Prisma } from '@prisma/client';
import { getHandler, LogFn } from './handlers/index';
import logger from './lib/logger';

interface RetryPolicy {
  strategy: RetryStrategy;
  baseDelayMs: number;
  maxDelayMs: number;
  maxAttempts: number;
}

function calcRetryDelay(policy: RetryPolicy, attemptNumber: number): number {
  switch (policy.strategy) {
    case RetryStrategy.fixed:
      return policy.baseDelayMs;
    case RetryStrategy.linear:
      return Math.min(policy.baseDelayMs * attemptNumber, policy.maxDelayMs);
    case RetryStrategy.exponential: {
      const exp = Math.min(policy.baseDelayMs * Math.pow(2, attemptNumber - 1), policy.maxDelayMs);
      return Math.floor(Math.random() * exp); // Full jitter
    }
  }
}

export async function executeJob(
  prisma: PrismaClient,
  job: Record<string, unknown>,
  workerId: string,
): Promise<void> {
  const jobId = job.id as string;
  const jobType = job.type as string;
  const payload = job.payload as Record<string, unknown>;
  const attemptCount = (job.attempt_count as number) + 1;
  const maxAttempts = job.max_attempts as number;
  const queueId = job.queue_id as string;

  // ─── Idempotency guard ────────────────────────────────────────────────────────
  const idempotencyKey = job.idempotency_key as string | null;
  if (idempotencyKey) {
    const priorSuccess = await prisma.jobExecution.findFirst({
      where: {
        jobId,
        status: 'success',
      },
    });
    if (priorSuccess) {
      logger.info(`Job ${jobId} already completed (idempotency key: ${idempotencyKey}), skipping`);
      await prisma.job.update({
        where: { id: jobId },
        data: { status: JobStatus.completed },
      });
      return;
    }
  }

  // ─── Mark job running ─────────────────────────────────────────────────────────
  await prisma.job.update({
    where: { id: jobId },
    data: {
      status: JobStatus.running,
      attemptCount,
      updatedAt: new Date(),
    },
  });

  // Create execution record
  const execution = await prisma.jobExecution.create({
    data: {
      jobId,
      workerId,
      attemptNumber: attemptCount,
      status: 'running',
      startedAt: new Date(),
    },
  });

  const executionId = execution.id;
  const startedAt = Date.now();
  const pendingLogs: Array<{ level: 'info' | 'warn' | 'error'; message: string; timestamp: Date }> = [];

  const logFn: LogFn = (level, message) => {
    pendingLogs.push({ level, message, timestamp: new Date() });
    logger[level](`[Job ${jobId}] ${message}`);
  };

  // ─── Execute handler ──────────────────────────────────────────────────────────
  let handler = getHandler(jobType);
  if (!handler) {
    handler = getHandler('__default__')!;
    logFn('warn', `No handler for job type "${jobType}", using default`);
  }

  try {
    await handler(payload, logFn);

    const durationMs = Date.now() - startedAt;

    // ─── Success path ─────────────────────────────────────────────────────────
    await prisma.$transaction([
      prisma.job.update({
        where: { id: jobId },
        data: {
          status: JobStatus.completed,
          claimedBy: null,
          claimedAt: null,
          updatedAt: new Date(),
        },
      }),
      prisma.jobExecution.update({
        where: { id: executionId },
        data: {
          status: 'success',
          finishedAt: new Date(),
          durationMs,
        },
      }),
      prisma.jobLog.createMany({
        data: pendingLogs.map((l) => ({ jobExecutionId: executionId, ...l })),
      }),
    ]);

    logger.info(`✅ Job ${jobId} (${jobType}) completed in ${durationMs}ms`);

  } catch (err: unknown) {
    const error = err instanceof Error ? err : new Error(String(err));
    const durationMs = Date.now() - startedAt;
    logFn('error', `Job failed: ${error.message}`);

    // ─── Retry logic ──────────────────────────────────────────────────────────
    const retryPolicy = await prisma.retryPolicy.findFirst({
      where: { queueId },
      orderBy: { id: 'asc' },
    });

    const effectiveMaxAttempts = retryPolicy?.maxAttempts ?? maxAttempts;

    if (attemptCount < effectiveMaxAttempts) {
      // Schedule retry
      const policy = retryPolicy ?? {
        strategy: RetryStrategy.exponential,
        baseDelayMs: 1000,
        maxDelayMs: 30000,
        maxAttempts: 3,
      };
      const delayMs = calcRetryDelay(policy, attemptCount);
      const runAt = new Date(Date.now() + delayMs);

      await prisma.$transaction([
        prisma.job.update({
          where: { id: jobId },
          data: {
            status: JobStatus.queued,
            runAt,
            claimedBy: null,
            claimedAt: null,
            updatedAt: new Date(),
          },
        }),
        prisma.jobExecution.update({
          where: { id: executionId },
          data: {
            status: 'failure',
            finishedAt: new Date(),
            durationMs,
            errorMessage: error.message,
            errorStack: error.stack,
          },
        }),
        prisma.jobLog.createMany({
          data: pendingLogs.map((l) => ({ jobExecutionId: executionId, ...l })),
        }),
      ]);

      logger.warn(`⚠️ Job ${jobId} failed (attempt ${attemptCount}/${effectiveMaxAttempts}), retrying in ${delayMs}ms`);

    } else {
      // ─── Dead Letter Queue ────────────────────────────────────────────────────
      await prisma.$transaction([
        prisma.job.update({
          where: { id: jobId },
          data: {
            status: JobStatus.dead_letter,
            claimedBy: null,
            claimedAt: null,
            updatedAt: new Date(),
          },
        }),
        prisma.jobExecution.update({
          where: { id: executionId },
          data: {
            status: 'failure',
            finishedAt: new Date(),
            durationMs,
            errorMessage: error.message,
            errorStack: error.stack,
          },
        }),
        prisma.jobLog.createMany({
          data: pendingLogs.map((l) => ({ jobExecutionId: executionId, ...l })),
        }),
        prisma.deadLetterQueue.create({
          data: {
            jobId,
            finalError: error.message,
            attemptCount,
            originalPayload: payload as Prisma.InputJsonValue,
          },
        }),
      ]);

      logger.error(`💀 Job ${jobId} moved to DLQ after ${attemptCount} failed attempts`);
    }
  }
}

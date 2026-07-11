import { z } from 'zod';
import prisma from '../lib/prisma';
import { AppError } from '../middleware/errorHandler';
import { JobStatus, RetryStrategy } from '@prisma/client';
import { v4 as uuidv4 } from 'uuid';
import logger from '../lib/logger';

// ─── Validation Schemas ───────────────────────────────────────────────────────

export const CreateJobSchema = z.object({
  type: z.string().min(1).max(200),
  payload: z.record(z.unknown()).default({}),
  priority: z.number().int().min(0).max(100).default(0),
  runAt: z.coerce.date().optional(),
  cronExpression: z.string().optional(),
  maxAttempts: z.number().int().min(1).max(50).default(3),
  idempotencyKey: z.string().max(255).optional(),
  batchId: z.string().uuid().optional(),
  parentJobId: z.string().uuid().optional(),
});

export const BatchCreateJobSchema = z.object({
  jobs: z.array(CreateJobSchema).min(1).max(1000),
  batchId: z.string().uuid().optional(),
});

export const ListJobsSchema = z.object({
  status: z.nativeEnum(JobStatus).optional(),
  type: z.string().optional(),
  batchId: z.string().uuid().optional(),
  dateFrom: z.coerce.date().optional(),
  dateTo: z.coerce.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sort: z.enum(['created_at', 'run_at', 'priority', 'attempt_count']).default('created_at'),
  order: z.enum(['asc', 'desc']).default('desc'),
});

// ─── Retry Delay Calculation ──────────────────────────────────────────────────

export function calcRetryDelay(
  strategy: RetryStrategy,
  baseDelayMs: number,
  maxDelayMs: number,
  attemptNumber: number,
): number {
  switch (strategy) {
    case RetryStrategy.fixed:
      return baseDelayMs;

    case RetryStrategy.linear:
      return Math.min(baseDelayMs * attemptNumber, maxDelayMs);

    case RetryStrategy.exponential: {
      // Exponential with full jitter: delay = rand(0, min(cap, base * 2^attempt))
      const exp = Math.min(baseDelayMs * Math.pow(2, attemptNumber - 1), maxDelayMs);
      const jitter = Math.random() * exp;
      return Math.floor(jitter);
    }
  }
}

// ─── Queue Access Helper ──────────────────────────────────────────────────────

async function assertQueueAccess(queueId: string, userId?: string) {
  const queue = await prisma.queue.findUnique({
    where: { id: queueId },
    include: {
      project: {
        include: {
          organization: {
            include: { members: userId ? { where: { userId } } : true },
          },
        },
      },
      retryPolicies: { take: 1, orderBy: { id: 'asc' } },
    },
  });
  if (!queue) throw new AppError('NOT_FOUND', 'Queue not found', 404);
  if (userId && queue.project.organization.members.length === 0) {
    throw new AppError('FORBIDDEN', 'Access denied', 403);
  }
  return queue;
}

// ─── Service Methods ──────────────────────────────────────────────────────────

export async function createJob(
  queueId: string,
  data: z.infer<typeof CreateJobSchema>,
  userId: string,
) {
  const queue = await assertQueueAccess(queueId, userId);
  if (queue.isPaused) throw new AppError('QUEUE_PAUSED', 'Queue is paused', 409);

  // Idempotency check
  if (data.idempotencyKey) {
    const existing = await prisma.job.findFirst({
      where: { idempotencyKey: data.idempotencyKey, queueId },
    });
    if (existing) return { job: existing, idempotent: true };
  }

  const status = data.cronExpression
    ? JobStatus.scheduled
    : data.runAt && data.runAt > new Date()
    ? JobStatus.scheduled
    : JobStatus.queued;

  const job = await prisma.job.create({
    data: {
      queueId,
      type: data.type,
      payload: data.payload as object,
      status,
      priority: data.priority,
      runAt: data.runAt ?? new Date(),
      cronExpression: data.cronExpression,
      batchId: data.batchId,
      parentJobId: data.parentJobId,
      maxAttempts: data.maxAttempts,
      idempotencyKey: data.idempotencyKey,
    },
  });

  // If it's a cron job, create a scheduled_job entry too
  if (data.cronExpression) {
    const cronParser = await import('cron-parser');
    const interval = cronParser.parseExpression(data.cronExpression);
    await prisma.scheduledJob.create({
      data: {
        jobTemplate: { type: data.type, payload: data.payload as object, priority: data.priority, maxAttempts: data.maxAttempts },
        cronExpression: data.cronExpression,
        queueId,
        nextRunAt: interval.next().toDate(),
      },
    });
  }

  return { job, idempotent: false };
}

export async function createBatchJobs(
  queueId: string,
  data: z.infer<typeof BatchCreateJobSchema>,
  userId: string,
) {
  const queue = await assertQueueAccess(queueId, userId);
  if (queue.isPaused) throw new AppError('QUEUE_PAUSED', 'Queue is paused', 409);

  const batchId = data.batchId ?? uuidv4();

  const jobsData = data.jobs.map((job) => ({
    queueId,
    batchId,
    type: job.type,
    payload: job.payload as object,
    status: job.runAt && job.runAt > new Date() ? JobStatus.scheduled : JobStatus.queued,
    priority: job.priority,
    runAt: job.runAt ?? new Date(),
    maxAttempts: job.maxAttempts,
    idempotencyKey: job.idempotencyKey,
    parentJobId: job.parentJobId,
  }));

  const created = await prisma.job.createMany({ data: jobsData, skipDuplicates: true });

  return { batchId, count: created.count };
}

export async function listJobs(queueId: string, params: z.infer<typeof ListJobsSchema>, userId: string) {
  await assertQueueAccess(queueId, userId);

  const where = {
    queueId,
    ...(params.status ? { status: params.status } : {}),
    ...(params.type ? { type: params.type } : {}),
    ...(params.batchId ? { batchId: params.batchId } : {}),
    ...(params.dateFrom || params.dateTo
      ? { createdAt: { gte: params.dateFrom, lte: params.dateTo } }
      : {}),
  };

  const orderBy: Record<string, string> = {};
  orderBy[params.sort === 'created_at' ? 'createdAt' :
         params.sort === 'run_at' ? 'runAt' :
         params.sort === 'attempt_count' ? 'attemptCount' : 'priority'] = params.order;

  const [total, jobs] = await Promise.all([
    prisma.job.count({ where }),
    prisma.job.findMany({
      where,
      skip: (params.page - 1) * params.limit,
      take: params.limit,
      orderBy,
      include: {
        _count: { select: { executions: true } },
        claimer: { select: { id: true, hostname: true } },
      },
    }),
  ]);

  return { data: jobs, meta: { page: params.page, limit: params.limit, total } };
}

export async function getJob(jobId: string, userId: string) {
  const job = await prisma.job.findUnique({
    where: { id: jobId },
    include: {
      queue: {
        include: {
          project: {
            include: { organization: { include: { members: { where: { userId } } } } },
          },
        },
      },
      claimer: { select: { id: true, hostname: true, status: true } },
      _count: { select: { executions: true } },
    },
  });
  if (!job) throw new AppError('NOT_FOUND', 'Job not found', 404);
  if (job.queue.project.organization.members.length === 0) {
    throw new AppError('FORBIDDEN', 'Access denied', 403);
  }
  return job;
}

export async function getJobExecutions(jobId: string, userId: string) {
  await getJob(jobId, userId);
  return prisma.jobExecution.findMany({
    where: { jobId },
    orderBy: { attemptNumber: 'asc' },
    include: { worker: { select: { id: true, hostname: true } } },
  });
}

export async function getJobLogs(jobId: string, userId: string) {
  await getJob(jobId, userId);
  return prisma.jobLog.findMany({
    where: { execution: { jobId } },
    orderBy: { timestamp: 'asc' },
    include: { execution: { select: { id: true, attemptNumber: true } } },
  });
}

export async function retryJob(jobId: string, userId: string) {
  const job = await getJob(jobId, userId);
  if (!['failed', 'dead_letter', 'cancelled'].includes(job.status)) {
    throw new AppError('INVALID_STATE', `Cannot retry a job with status "${job.status}"`, 409);
  }

  return prisma.job.update({
    where: { id: jobId },
    data: {
      status: JobStatus.queued,
      runAt: new Date(),
      attemptCount: 0,
      claimedBy: null,
      claimedAt: null,
    },
  });
}

export async function cancelJob(jobId: string, userId: string) {
  const job = await getJob(jobId, userId);
  if (['completed', 'cancelled'].includes(job.status)) {
    throw new AppError('INVALID_STATE', `Cannot cancel a job with status "${job.status}"`, 409);
  }

  return prisma.job.update({
    where: { id: jobId },
    data: { status: JobStatus.cancelled, claimedBy: null, claimedAt: null },
  });
}

// ─── ATOMIC CLAIM QUERY (core correctness requirement) ────────────────────────
// Uses PostgreSQL FOR UPDATE SKIP LOCKED to guarantee no two workers
// ever claim the same job row, without needing a distributed lock service.

export async function claimJobs(
  queueId: string,
  workerId: string,
  batchSize: number,
): Promise<Array<Record<string, unknown>>> {
  // Single atomic UPDATE ... WHERE id IN (SELECT ... FOR UPDATE SKIP LOCKED)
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
      LIMIT ${batchSize}
    )
    RETURNING *
  `;

  if (claimed.length > 0) {
    logger.info(`Worker ${workerId} claimed ${claimed.length} jobs from queue ${queueId}`);
  }

  return claimed;
}

// ─── DLQ Methods ──────────────────────────────────────────────────────────────

export async function getDLQ(queueId: string, userId: string, page = 1, limit = 20) {
  await assertQueueAccess(queueId, userId);

  const where = { job: { queueId } };
  const [total, entries] = await Promise.all([
    prisma.deadLetterQueue.count({ where }),
    prisma.deadLetterQueue.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { movedAt: 'desc' },
      include: { job: { select: { id: true, type: true, queueId: true, attemptCount: true } } },
    }),
  ]);

  return { data: entries, meta: { page, limit, total } };
}

export async function replayDLQEntry(dlqId: string, userId: string) {
  const entry = await prisma.deadLetterQueue.findUnique({
    where: { id: dlqId },
    include: { job: { include: { queue: { include: { project: { include: { organization: { include: { members: { where: { userId } } } } } } } } } } },
  });
  if (!entry) throw new AppError('NOT_FOUND', 'DLQ entry not found', 404);
  if (entry.job.queue.project.organization.members.length === 0) {
    throw new AppError('FORBIDDEN', 'Access denied', 403);
  }

  // Reset job and remove from DLQ
  const [job] = await prisma.$transaction([
    prisma.job.update({
      where: { id: entry.jobId },
      data: { status: JobStatus.queued, attemptCount: 0, runAt: new Date(), claimedBy: null, claimedAt: null },
    }),
    prisma.deadLetterQueue.delete({ where: { id: dlqId } }),
  ]);

  return job;
}

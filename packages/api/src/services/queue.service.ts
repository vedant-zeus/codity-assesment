import { z } from 'zod';
import prisma from '../lib/prisma';
import { AppError } from '../middleware/errorHandler';
import { RetryStrategy } from '@prisma/client';

// ─── Validation Schemas ───────────────────────────────────────────────────────

export const RetryPolicySchema = z.object({
  strategy: z.nativeEnum(RetryStrategy).default('exponential'),
  baseDelayMs: z.number().int().min(100).max(3600000).default(1000),
  maxDelayMs: z.number().int().min(100).max(3600000).default(30000),
  maxAttempts: z.number().int().min(1).max(100).default(3),
});

export const CreateQueueSchema = z.object({
  name: z.string().min(1).max(100).regex(/^[a-z0-9_-]+$/, 'Queue name must be lowercase alphanumeric with _ or -'),
  priority: z.number().int().min(0).max(100).default(0),
  maxConcurrency: z.number().int().min(1).max(100).default(5),
  retryPolicy: RetryPolicySchema.optional(),
});

export const UpdateQueueSchema = z.object({
  priority: z.number().int().min(0).max(100).optional(),
  maxConcurrency: z.number().int().min(1).max(100).optional(),
  retryPolicy: RetryPolicySchema.optional(),
});

export const QueueStatsSchema = z.object({
  since: z.coerce.date().optional(),
});

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function assertProjectAccess(projectId: string, userId: string) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: { organization: { include: { members: { where: { userId } } } } },
  });
  if (!project) throw new AppError('NOT_FOUND', 'Project not found', 404);
  if (project.organization.members.length === 0) {
    throw new AppError('FORBIDDEN', 'Access denied', 403);
  }
  return project;
}

async function assertQueueAccess(queueId: string, userId: string) {
  const queue = await prisma.queue.findUnique({
    where: { id: queueId },
    include: { project: { include: { organization: { include: { members: { where: { userId } } } } } } },
  });
  if (!queue) throw new AppError('NOT_FOUND', 'Queue not found', 404);
  if (queue.project.organization.members.length === 0) {
    throw new AppError('FORBIDDEN', 'Access denied', 403);
  }
  return queue;
}

// ─── Service Methods ──────────────────────────────────────────────────────────

export async function createQueue(
  projectId: string,
  data: z.infer<typeof CreateQueueSchema>,
  userId: string,
) {
  await assertProjectAccess(projectId, userId);

  const retryPolicy = data.retryPolicy
    ? await prisma.retryPolicy.create({ data: { ...data.retryPolicy } })
    : null;

  const queue = await prisma.queue.create({
    data: {
      projectId,
      name: data.name,
      priority: data.priority,
      maxConcurrency: data.maxConcurrency,
      defaultRetryPolicyId: retryPolicy?.id,
    },
    include: { retryPolicies: true },
  });

  if (retryPolicy) {
    await prisma.retryPolicy.update({ where: { id: retryPolicy.id }, data: { queueId: queue.id } });
  }

  return queue;
}

export async function listQueues(projectId: string, userId: string) {
  await assertProjectAccess(projectId, userId);

  return prisma.queue.findMany({
    where: { projectId },
    include: {
      retryPolicies: true,
      _count: { select: { jobs: true } },
    },
    orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
  });
}

export async function updateQueue(
  queueId: string,
  data: z.infer<typeof UpdateQueueSchema>,
  userId: string,
) {
  const queue = await assertQueueAccess(queueId, userId);

  if (data.retryPolicy) {
    const existing = await prisma.retryPolicy.findFirst({ where: { queueId } });
    if (existing) {
      await prisma.retryPolicy.update({ where: { id: existing.id }, data: data.retryPolicy });
    } else {
      const rp = await prisma.retryPolicy.create({ data: { ...data.retryPolicy, queueId } });
      await prisma.queue.update({ where: { id: queueId }, data: { defaultRetryPolicyId: rp.id } });
    }
  }

  return prisma.queue.update({
    where: { id: queueId },
    data: {
      ...(data.priority !== undefined ? { priority: data.priority } : {}),
      ...(data.maxConcurrency !== undefined ? { maxConcurrency: data.maxConcurrency } : {}),
    },
    include: { retryPolicies: true },
  });
}

export async function pauseQueue(queueId: string, userId: string) {
  await assertQueueAccess(queueId, userId);
  return prisma.queue.update({ where: { id: queueId }, data: { isPaused: true } });
}

export async function resumeQueue(queueId: string, userId: string) {
  await assertQueueAccess(queueId, userId);
  return prisma.queue.update({ where: { id: queueId }, data: { isPaused: false } });
}

export async function getQueueStats(queueId: string, userId: string) {
  await assertQueueAccess(queueId, userId);

  const [statusCounts, recentExecutions, activeWorkers] = await Promise.all([
    // Job counts by status
    prisma.job.groupBy({
      by: ['status'],
      where: { queueId },
      _count: { id: true },
    }),

    // Throughput: jobs completed in last 60 minutes, grouped by minute
    prisma.$queryRaw<Array<{ minute: Date; count: bigint }>>`
      SELECT
        date_trunc('minute', finished_at) AS minute,
        COUNT(*)::bigint AS count
      FROM job_executions je
      JOIN jobs j ON je.job_id = j.id
      WHERE j.queue_id = ${queueId}
        AND je.status = 'success'
        AND je.finished_at >= NOW() - INTERVAL '1 hour'
      GROUP BY date_trunc('minute', finished_at)
      ORDER BY minute ASC
    `,

    // Active workers (heartbeat within 60s)
    prisma.worker.count({
      where: {
        queuesSubscribed: { has: queueId },
        status: { in: ['idle', 'busy'] },
        lastHeartbeatAt: { gte: new Date(Date.now() - 60000) },
      },
    }),
  ]);

  const statusMap = Object.fromEntries(statusCounts.map((s) => [s.status, s._count.id]));

  return {
    queueId,
    statusCounts: statusMap,
    throughput: recentExecutions.map((r) => ({
      minute: r.minute,
      count: Number(r.count),
    })),
    activeWorkers,
  };
}

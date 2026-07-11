import { z } from 'zod';
import prisma from '../lib/prisma';
import { AppError } from '../middleware/errorHandler';
import { parseExpression } from 'cron-parser';
import { JobStatus } from '@prisma/client';
import logger from '../lib/logger';

// Scheduler service — runs cron jobs and fires due scheduled_jobs as new job rows.
// Called periodically by the API on startup (every 30s).

export async function processScheduledJobs(): Promise<void> {
  const now = new Date();

  // Find all active scheduled jobs due to run
  const due = await prisma.scheduledJob.findMany({
    where: {
      isActive: true,
      nextRunAt: { lte: now },
    },
    include: { queue: { select: { id: true, isPaused: true } } },
  });

  if (due.length === 0) return;
  logger.info(`Scheduler: ${due.length} scheduled job(s) due`);

  for (const sj of due) {
    if (sj.queue.isPaused) continue;

    const template = sj.jobTemplate as Record<string, unknown>;

    // Fire the job
    await prisma.job.create({
      data: {
        queueId: sj.queueId,
        type: template.type as string,
        payload: (template.payload ?? {}) as object,
        status: JobStatus.queued,
        priority: (template.priority as number) ?? 0,
        runAt: now,
        maxAttempts: (template.maxAttempts as number) ?? 3,
        cronExpression: sj.cronExpression,
      },
    });

    // Advance next_run_at
    try {
      const interval = parseExpression(sj.cronExpression, { currentDate: now });
      await prisma.scheduledJob.update({
        where: { id: sj.id },
        data: { nextRunAt: interval.next().toDate(), lastRunAt: now },
      });
    } catch (err) {
      logger.error(`Failed to parse cron "${sj.cronExpression}":`, err);
    }
  }
}

// Start the scheduler loop
export function startScheduler(intervalMs = 30000): NodeJS.Timeout {
  logger.info(`Scheduler started (interval: ${intervalMs}ms)`);
  return setInterval(() => {
    processScheduledJobs().catch((err) => logger.error('Scheduler error:', err));
  }, intervalMs);
}

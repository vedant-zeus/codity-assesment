// Poller — runs the atomic claim loop for assigned queues.
// Uses FOR UPDATE SKIP LOCKED query to safely claim jobs without double-execution.

import { PrismaClient } from '@prisma/client';
import { Semaphore } from './semaphore';
import { executeJob } from './executor';
import logger from './lib/logger';

export class Poller {
  private running = false;
  private timers: NodeJS.Timeout[] = [];
  private semaphores = new Map<string, Semaphore>();

  constructor(
    private readonly prisma: PrismaClient,
    private readonly workerId: string,
    private readonly queueIds: string[],
    private readonly pollIntervalMs: number,
    private readonly batchSize: number,
  ) {}

  start(): void {
    this.running = true;
    logger.info(`Poller started for queues: ${this.queueIds.join(', ')}`);
    for (const queueId of this.queueIds) {
      this.schedulePoll(queueId);
    }
  }

  private schedulePoll(queueId: string): void {
    if (!this.running) return;
    const timer = setTimeout(async () => {
      await this.pollQueue(queueId).catch((err) => {
        logger.error(`Poll error for queue ${queueId}:`, err);
      });
      this.schedulePoll(queueId); // re-schedule after each poll
    }, this.pollIntervalMs);
    this.timers.push(timer);
  }

  private async pollQueue(queueId: string): Promise<void> {
    // Check if queue is paused
    const queue = await this.prisma.queue.findUnique({
      where: { id: queueId },
      select: { isPaused: true, maxConcurrency: true },
    });
    if (!queue || queue.isPaused) return;

    // Ensure semaphore exists for this queue
    if (!this.semaphores.has(queueId)) {
      this.semaphores.set(queueId, new Semaphore(queue.maxConcurrency));
    }
    const semaphore = this.semaphores.get(queueId)!;

    // How many slots are free?
    const available = semaphore.available;
    if (available <= 0) return;

    const claimCount = Math.min(available, this.batchSize);

    // ─── ATOMIC CLAIM QUERY ───────────────────────────────────────────────────
    // FOR UPDATE SKIP LOCKED guarantees no two workers claim the same row.
    const claimed = await this.prisma.$queryRaw<Array<Record<string, unknown>>>`
      UPDATE jobs
      SET
        status = 'claimed',
        claimed_by = ${this.workerId},
        claimed_at = now(),
        updated_at = now()
      WHERE id IN (
        SELECT id FROM jobs
        WHERE queue_id = ${queueId}
          AND status IN ('queued', 'scheduled')
          AND run_at <= now()
        ORDER BY priority DESC, run_at ASC
        FOR UPDATE SKIP LOCKED
        LIMIT ${claimCount}
      )
      RETURNING *
    `;

    if (claimed.length === 0) return;
    logger.info(`Claimed ${claimed.length} jobs from queue ${queueId}`);

    // Execute each claimed job respecting the semaphore
    for (const job of claimed) {
      await semaphore.acquire();
      // Fire and forget — executor releases semaphore when done
      executeJob(this.prisma, job, this.workerId)
        .catch((err) => logger.error(`Executor error for job ${job.id}:`, err))
        .finally(() => semaphore.release());
    }
  }

  async stop(): Promise<void> {
    this.running = false;
    this.timers.forEach(clearTimeout);
    this.timers = [];
    logger.info('Poller stopped');
  }

  get activeCount(): number {
    let total = 0;
    this.semaphores.forEach((s) => total += (s.waiting + (s.available > 0 ? 0 : 1)));
    return total;
  }
}

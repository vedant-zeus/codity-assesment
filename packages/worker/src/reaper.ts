// Reaper — detects stale workers (missed heartbeat) and requeues their orphaned jobs.
// Runs on a configurable interval (default: 30s).

import { PrismaClient, JobStatus, WorkerStatus } from '@prisma/client';
import logger from './lib/logger';

export class Reaper {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly intervalMs: number,
    private readonly staleThresholdMs: number,
  ) {}

  start(): void {
    logger.info(`Reaper started (interval: ${this.intervalMs}ms, stale threshold: ${this.staleThresholdMs}ms)`);
    this.timer = setInterval(() => this.reap().catch(logger.error), this.intervalMs);
    // Run immediately on start
    this.reap().catch(logger.error);
  }

  async reap(): Promise<void> {
    const staleThreshold = new Date(Date.now() - this.staleThresholdMs);

    // ─── Find stale workers ───────────────────────────────────────────────────
    const staleWorkers = await this.prisma.worker.findMany({
      where: {
        status: { in: [WorkerStatus.idle, WorkerStatus.busy] },
        lastHeartbeatAt: { lt: staleThreshold },
      },
      select: { id: true, hostname: true },
    });

    if (staleWorkers.length === 0) return;

    logger.warn(`Reaper found ${staleWorkers.length} stale worker(s): ${staleWorkers.map(w => w.hostname).join(', ')}`);

    for (const worker of staleWorkers) {
      // Mark worker offline
      await this.prisma.worker.update({
        where: { id: worker.id },
        data: { status: WorkerStatus.offline },
      });

      // Requeue orphaned claimed/running jobs
      const requeueResult = await this.prisma.job.updateMany({
        where: {
          claimedBy: worker.id,
          status: { in: [JobStatus.claimed, JobStatus.running] },
        },
        data: {
          status: JobStatus.queued,
          claimedBy: null,
          claimedAt: null,
          runAt: new Date(),
          updatedAt: new Date(),
        },
      });

      if (requeueResult.count > 0) {
        logger.warn(`Requeued ${requeueResult.count} orphaned jobs from stale worker ${worker.hostname} (${worker.id})`);
      }
    }
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    logger.info('Reaper stopped');
  }
}

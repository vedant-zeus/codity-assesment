// Heartbeat — sends periodic heartbeat to DB and API to signal worker liveness.

import { PrismaClient } from '@prisma/client';
import logger from './lib/logger';

export class Heartbeat {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly workerId: string,
    private readonly intervalMs: number,
    private readonly getActiveJobCount: () => number,
  ) {}

  start(): void {
    logger.info(`Heartbeat started (interval: ${this.intervalMs}ms)`);
    this.timer = setInterval(() => this.beat().catch(logger.error), this.intervalMs);
  }

  private async beat(): Promise<void> {
    const activeJobs = this.getActiveJobCount();
    const memUsage = process.memoryUsage();
    const memoryMb = memUsage.heapUsed / 1024 / 1024;

    // cpuLoad: use process.cpuUsage as a rough proxy
    const cpuUsage = process.cpuUsage();
    const cpuLoad = (cpuUsage.user + cpuUsage.system) / 1e9; // seconds of CPU time

    try {
      await this.prisma.$transaction([
        this.prisma.worker.update({
          where: { id: this.workerId },
          data: {
            lastHeartbeatAt: new Date(),
            status: activeJobs > 0 ? 'busy' : 'idle',
          },
        }),
        this.prisma.workerHeartbeat.create({
          data: {
            workerId: this.workerId,
            cpuLoad,
            activeJobs,
            memoryMb,
          },
        }),
      ]);
    } catch (err) {
      logger.error('Heartbeat failed:', err);
    }
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    logger.info('Heartbeat stopped');
  }
}

import { PrismaClient, WorkerStatus } from '@prisma/client';
import os from 'os';
import { Poller } from './poller';
import { Heartbeat } from './heartbeat';
import { Reaper } from './reaper';
import logger from './lib/logger';

// Load all handlers
import './handlers/index';

const prisma = new PrismaClient();

const POLL_INTERVAL_MS = parseInt(process.env.WORKER_POLL_INTERVAL_MS || '500');
const HEARTBEAT_INTERVAL_MS = parseInt(process.env.WORKER_HEARTBEAT_INTERVAL_MS || '10000');
const REAPER_INTERVAL_MS = parseInt(process.env.WORKER_REAPER_INTERVAL_MS || '30000');
const STALE_THRESHOLD_MS = parseInt(process.env.WORKER_STALE_THRESHOLD_MS || '60000');
const SHUTDOWN_GRACE_MS = parseInt(process.env.WORKER_SHUTDOWN_GRACE_MS || '15000');
const BATCH_SIZE = parseInt(process.env.WORKER_BATCH_SIZE || '5');

let poller: Poller | null = null;
let heartbeat: Heartbeat | null = null;
let reaper: Reaper | null = null;
let workerId: string | null = null;

async function bootstrap() {
  logger.info('🚀 JobFlow Worker starting...');

  // Register this worker in DB
  const worker = await prisma.worker.create({
    data: {
      hostname: os.hostname(),
      pid: process.pid,
      status: WorkerStatus.idle,
      queuesSubscribed: [], // Poller will populate after discovering queues
      lastHeartbeatAt: new Date(),
    },
  });
  workerId = worker.id;
  logger.info(`Worker registered: ${worker.id} (${worker.hostname}:${worker.pid})`);

  // Discover all active (non-paused) queues
  const queues = await prisma.queue.findMany({
    where: { isPaused: false },
    select: { id: true, name: true },
  });

  const queueIds = queues.map((q) => q.id);
  const queueNames = queues.map((q) => q.name);

  // Update subscribed queues
  await prisma.worker.update({
    where: { id: workerId },
    data: { queuesSubscribed: queueNames },
  });

  logger.info(`Subscribing to ${queues.length} queues: ${queueNames.join(', ')}`);

  // Start components
  poller = new Poller(prisma, workerId, queueIds, POLL_INTERVAL_MS, BATCH_SIZE);
  heartbeat = new Heartbeat(prisma, workerId, HEARTBEAT_INTERVAL_MS, () => poller?.activeCount ?? 0);
  reaper = new Reaper(prisma, REAPER_INTERVAL_MS, STALE_THRESHOLD_MS);

  poller.start();
  heartbeat.start();
  reaper.start();

  logger.info('✅ Worker fully started');
}

// ─── Graceful Shutdown ────────────────────────────────────────────────────────

async function shutdown(signal: string) {
  logger.info(`${signal} received — graceful shutdown started`);

  // Stop accepting new jobs
  await poller?.stop();
  heartbeat?.stop();
  reaper?.stop();

  // Wait for in-flight jobs to finish (up to grace period)
  const deadline = Date.now() + SHUTDOWN_GRACE_MS;
  while (poller && poller.activeCount > 0 && Date.now() < deadline) {
    logger.info(`Waiting for ${poller.activeCount} in-flight jobs to complete...`);
    await new Promise((r) => setTimeout(r, 1000));
  }

  if (poller && poller.activeCount > 0) {
    logger.warn(`Grace period exceeded — ${poller.activeCount} jobs will be requeued by reaper`);
  }

  // Mark worker offline
  if (workerId) {
    await prisma.worker.update({
      where: { id: workerId },
      data: { status: WorkerStatus.offline },
    }).catch(() => {}); // Best-effort
  }

  await prisma.$disconnect();
  logger.info('Worker shut down cleanly');
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

bootstrap().catch((err) => {
  logger.error('Worker bootstrap failed:', err);
  process.exit(1);
});

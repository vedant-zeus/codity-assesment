import { Router } from 'express';
import { asyncHandler } from '../middleware/errorHandler';
import { authenticate } from '../middleware/auth';
import prisma from '../lib/prisma';
import { AppError } from '../middleware/errorHandler';

const router = Router();

router.use(authenticate);

// GET /api/v1/workers
router.get('/', asyncHandler(async (req, res) => {
  const workers = await prisma.worker.findMany({
    orderBy: { lastHeartbeatAt: 'desc' },
    include: {
      _count: { select: { claimedJobs: true } },
      heartbeats: {
        take: 1,
        orderBy: { timestamp: 'desc' },
        select: { cpuLoad: true, activeJobs: true, memoryMb: true, timestamp: true },
      },
    },
  });
  res.json({ data: workers });
}));

// GET /api/v1/workers/:id
router.get('/:id', asyncHandler(async (req, res) => {
  const worker = await prisma.worker.findUnique({
    where: { id: req.params.id },
    include: {
      heartbeats: {
        take: 60,
        orderBy: { timestamp: 'desc' },
        select: { cpuLoad: true, activeJobs: true, memoryMb: true, timestamp: true },
      },
      claimedJobs: {
        where: { status: { in: ['running', 'claimed'] } },
        take: 10,
        select: { id: true, type: true, status: true, queueId: true },
      },
    },
  });
  if (!worker) throw new AppError('NOT_FOUND', 'Worker not found', 404);
  res.json({ data: worker });
}));

// POST /api/v1/workers/:id/heartbeat — internal, called by worker process
router.post('/:id/heartbeat', asyncHandler(async (req, res) => {
  const { cpuLoad, activeJobs, memoryMb } = req.body;

  const [worker] = await prisma.$transaction([
    prisma.worker.update({
      where: { id: req.params.id },
      data: {
        lastHeartbeatAt: new Date(),
        status: activeJobs > 0 ? 'busy' : 'idle',
      },
    }),
    prisma.workerHeartbeat.create({
      data: {
        workerId: req.params.id,
        cpuLoad: cpuLoad ?? null,
        activeJobs: activeJobs ?? 0,
        memoryMb: memoryMb ?? null,
      },
    }),
  ]);

  res.json({ data: { id: worker.id, status: worker.status, lastHeartbeatAt: worker.lastHeartbeatAt } });
}));

export default router;

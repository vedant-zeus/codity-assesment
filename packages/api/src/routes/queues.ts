import { Router } from 'express';
import { asyncHandler } from '../middleware/errorHandler';
import { authenticate } from '../middleware/auth';
import * as QueueService from '../services/queue.service';
import * as JobService from '../services/job.service';

const projectQueuesRouter = Router({ mergeParams: true });
const queuesRouter = Router();

// Auth required on all routes
projectQueuesRouter.use(authenticate);
queuesRouter.use(authenticate);

// POST /api/v1/projects/:projectId/queues
projectQueuesRouter.post('/', asyncHandler(async (req, res) => {
  const data = QueueService.CreateQueueSchema.parse(req.body);
  const queue = await QueueService.createQueue(req.params.projectId, data, req.user!.userId);
  res.status(201).json({ data: queue });
}));

// GET /api/v1/projects/:projectId/queues
projectQueuesRouter.get('/', asyncHandler(async (req, res) => {
  const queues = await QueueService.listQueues(req.params.projectId, req.user!.userId);
  res.json({ data: queues });
}));

// PATCH /api/v1/queues/:id
queuesRouter.patch('/:id', asyncHandler(async (req, res) => {
  const data = QueueService.UpdateQueueSchema.parse(req.body);
  const queue = await QueueService.updateQueue(req.params.id, data, req.user!.userId);
  res.json({ data: queue });
}));

// POST /api/v1/queues/:id/pause
queuesRouter.post('/:id/pause', asyncHandler(async (req, res) => {
  const queue = await QueueService.pauseQueue(req.params.id, req.user!.userId);
  res.json({ data: queue });
}));

// POST /api/v1/queues/:id/resume
queuesRouter.post('/:id/resume', asyncHandler(async (req, res) => {
  const queue = await QueueService.resumeQueue(req.params.id, req.user!.userId);
  res.json({ data: queue });
}));

// GET /api/v1/queues/:id/stats
queuesRouter.get('/:id/stats', asyncHandler(async (req, res) => {
  const stats = await QueueService.getQueueStats(req.params.id, req.user!.userId);
  res.json({ data: stats });
}));

// GET /api/v1/queues/:queueId/jobs
queuesRouter.get('/:queueId/jobs', asyncHandler(async (req, res) => {
  const params = JobService.ListJobsSchema.parse(req.query);
  const result = await JobService.listJobs(req.params.queueId, params, req.user!.userId);
  res.json(result);
}));

// POST /api/v1/queues/:queueId/jobs
queuesRouter.post('/:queueId/jobs', asyncHandler(async (req, res) => {
  // Support both single job and batch
  if (Array.isArray(req.body.jobs)) {
    const data = JobService.BatchCreateJobSchema.parse(req.body);
    const result = await JobService.createBatchJobs(req.params.queueId, data, req.user!.userId);
    res.status(201).json({ data: result });
  } else {
    const data = JobService.CreateJobSchema.parse(req.body);
    const result = await JobService.createJob(req.params.queueId, data, req.user!.userId);
    res.status(result.idempotent ? 200 : 201).json({ data: result.job, idempotent: result.idempotent });
  }
}));

// GET /api/v1/queues/:queueId/dlq
queuesRouter.get('/:queueId/dlq', asyncHandler(async (req, res) => {
  const page = parseInt(req.query.page as string || '1', 10);
  const limit = parseInt(req.query.limit as string || '20', 10);
  const result = await JobService.getDLQ(req.params.queueId, req.user!.userId, page, limit);
  res.json(result);
}));

export { projectQueuesRouter, queuesRouter };

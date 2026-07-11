import { Router } from 'express';
import { asyncHandler } from '../middleware/errorHandler';
import { authenticate } from '../middleware/auth';
import * as JobService from '../services/job.service';

const router = Router();

router.use(authenticate);

// GET /api/v1/jobs/:id
router.get('/:id', asyncHandler(async (req, res) => {
  const job = await JobService.getJob(req.params.id, req.user!.userId);
  res.json({ data: job });
}));

// GET /api/v1/jobs/:id/executions
router.get('/:id/executions', asyncHandler(async (req, res) => {
  const executions = await JobService.getJobExecutions(req.params.id, req.user!.userId);
  res.json({ data: executions });
}));

// GET /api/v1/jobs/:id/logs
router.get('/:id/logs', asyncHandler(async (req, res) => {
  const logs = await JobService.getJobLogs(req.params.id, req.user!.userId);
  res.json({ data: logs });
}));

// POST /api/v1/jobs/:id/retry
router.post('/:id/retry', asyncHandler(async (req, res) => {
  const job = await JobService.retryJob(req.params.id, req.user!.userId);
  res.json({ data: job });
}));

// POST /api/v1/jobs/:id/cancel
router.post('/:id/cancel', asyncHandler(async (req, res) => {
  const job = await JobService.cancelJob(req.params.id, req.user!.userId);
  res.json({ data: job });
}));

// POST /api/v1/dlq/:id/replay
router.post('/dlq/:id/replay', asyncHandler(async (req, res) => {
  const job = await JobService.replayDLQEntry(req.params.id, req.user!.userId);
  res.json({ data: job });
}));

export default router;

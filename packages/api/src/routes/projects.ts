import { Router } from 'express';
import { asyncHandler } from '../middleware/errorHandler';
import { authenticate } from '../middleware/auth';
import * as ProjectService from '../services/project.service';

const router = Router();

// All project routes require authentication
router.use(authenticate);

// POST /api/v1/projects
router.post('/', asyncHandler(async (req, res) => {
  const data = ProjectService.CreateProjectSchema.parse(req.body);
  const project = await ProjectService.createProject(data, req.user!.userId);
  res.status(201).json({ data: project });
}));

// GET /api/v1/projects
router.get('/', asyncHandler(async (req, res) => {
  const params = ProjectService.ListProjectsSchema.parse(req.query);
  const result = await ProjectService.listProjects(params, req.user!.userId);
  res.json(result);
}));

// GET /api/v1/projects/:id
router.get('/:id', asyncHandler(async (req, res) => {
  const project = await ProjectService.getProject(req.params.id, req.user!.userId);
  res.json({ data: project });
}));

// POST /api/v1/projects/:id/regenerate-key
router.post('/:id/regenerate-key', asyncHandler(async (req, res) => {
  const project = await ProjectService.regenerateApiKey(req.params.id, req.user!.userId);
  res.json({ data: { id: project.id, apiKey: project.apiKey } });
}));

export default router;

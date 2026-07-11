import { Router } from 'express';
import { asyncHandler } from '../middleware/errorHandler';
import * as AuthService from '../services/auth.service';

const router = Router();

// POST /api/v1/auth/register
router.post('/register', asyncHandler(async (req, res) => {
  const data = AuthService.RegisterSchema.parse(req.body);
  const result = await AuthService.register(data);
  res.status(201).json({ data: result });
}));

// POST /api/v1/auth/login
router.post('/login', asyncHandler(async (req, res) => {
  const data = AuthService.LoginSchema.parse(req.body);
  const result = await AuthService.login(data);
  res.json({ data: result });
}));

// POST /api/v1/auth/refresh
router.post('/refresh', asyncHandler(async (req, res) => {
  const data = AuthService.RefreshSchema.parse(req.body);
  const result = await AuthService.refresh(data);
  res.json({ data: result });
}));

export default router;

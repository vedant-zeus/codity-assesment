import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../lib/config';
import { AppError } from './errorHandler';
import prisma from '../lib/prisma';

export interface AuthPayload {
  userId: string;
  email: string;
  role: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthPayload;
    }
  }
}

export function authenticate(req: Request, _res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    throw new AppError('UNAUTHORIZED', 'Missing or invalid authorization header', 401);
  }

  const token = authHeader.slice(7);
  try {
    const payload = jwt.verify(token, config.jwt.accessSecret) as AuthPayload;
    req.user = payload;
    next();
  } catch {
    throw new AppError('UNAUTHORIZED', 'Invalid or expired access token', 401);
  }
}

// Middleware factory — require a specific role
export function requireRole(...roles: string[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) throw new AppError('UNAUTHORIZED', 'Not authenticated', 401);
    if (!roles.includes(req.user.role)) {
      throw new AppError('FORBIDDEN', 'Insufficient permissions', 403);
    }
    next();
  };
}

// Verify user exists in DB (for sensitive operations)
export async function verifyUserExists(req: Request, _res: Response, next: NextFunction): Promise<void> {
  if (!req.user) { next(new AppError('UNAUTHORIZED', 'Not authenticated', 401)); return; }
  const user = await prisma.user.findUnique({ where: { id: req.user.userId } });
  if (!user) { next(new AppError('UNAUTHORIZED', 'User no longer exists', 401)); return; }
  next();
}

import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { config } from '../lib/config';
import { AppError } from '../middleware/errorHandler';
import { UserRole } from '@prisma/client';

// ─── Validation Schemas ───────────────────────────────────────────────────────

export const RegisterSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  name: z.string().min(1),
});

export const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string(),
});

export const RefreshSchema = z.object({
  refreshToken: z.string(),
});

// ─── Token Helpers ────────────────────────────────────────────────────────────

function signAccessToken(userId: string, email: string, role: string): string {
  return jwt.sign(
    { userId, email, role },
    config.jwt.accessSecret,
    { expiresIn: config.jwt.accessExpiresIn } as jwt.SignOptions,
  );
}

function signRefreshToken(userId: string): string {
  return jwt.sign(
    { userId },
    config.jwt.refreshSecret,
    { expiresIn: config.jwt.refreshExpiresIn } as jwt.SignOptions,
  );
}

// ─── Service Methods ──────────────────────────────────────────────────────────

export async function register(data: z.infer<typeof RegisterSchema>) {
  const existing = await prisma.user.findUnique({ where: { email: data.email } });
  if (existing) throw new AppError('CONFLICT', 'Email already registered', 409);

  const passwordHash = await bcrypt.hash(data.password, 12);
  const refreshToken = signRefreshToken('temp'); // will be replaced below

  const user = await prisma.user.create({
    data: {
      email: data.email,
      passwordHash,
      name: data.name,
      role: UserRole.owner,
    },
  });

  const accessToken = signAccessToken(user.id, user.email, user.role);
  const newRefreshToken = signRefreshToken(user.id);
  const refreshTokenHash = await bcrypt.hash(newRefreshToken, 10);

  await prisma.user.update({
    where: { id: user.id },
    data: { refreshTokenHash },
  });

  // Auto-create a personal organization for new users
  const org = await prisma.organization.create({
    data: {
      name: `${user.name}'s Organization`,
      ownerId: user.id,
      members: { create: { userId: user.id, role: UserRole.owner } },
    },
  });

  return {
    accessToken,
    refreshToken: newRefreshToken,
    user: { id: user.id, email: user.email, name: user.name, role: user.role },
    organization: { id: org.id, name: org.name },
  };
}

export async function login(data: z.infer<typeof LoginSchema>) {
  const user = await prisma.user.findUnique({ where: { email: data.email } });
  if (!user) throw new AppError('UNAUTHORIZED', 'Invalid email or password', 401);

  const valid = await bcrypt.compare(data.password, user.passwordHash);
  if (!valid) throw new AppError('UNAUTHORIZED', 'Invalid email or password', 401);

  const accessToken = signAccessToken(user.id, user.email, user.role);
  const refreshToken = signRefreshToken(user.id);
  const refreshTokenHash = await bcrypt.hash(refreshToken, 10);

  await prisma.user.update({ where: { id: user.id }, data: { refreshTokenHash } });

  return {
    accessToken,
    refreshToken,
    user: { id: user.id, email: user.email, name: user.name, role: user.role },
  };
}

export async function refresh(data: z.infer<typeof RefreshSchema>) {
  let payload: { userId: string };
  try {
    payload = jwt.verify(data.refreshToken, config.jwt.refreshSecret) as { userId: string };
  } catch {
    throw new AppError('UNAUTHORIZED', 'Invalid or expired refresh token', 401);
  }

  const user = await prisma.user.findUnique({ where: { id: payload.userId } });
  if (!user?.refreshTokenHash) throw new AppError('UNAUTHORIZED', 'Refresh token revoked', 401);

  const valid = await bcrypt.compare(data.refreshToken, user.refreshTokenHash);
  if (!valid) throw new AppError('UNAUTHORIZED', 'Refresh token mismatch', 401);

  const accessToken = signAccessToken(user.id, user.email, user.role);
  const newRefreshToken = signRefreshToken(user.id);
  const newHash = await bcrypt.hash(newRefreshToken, 10);
  await prisma.user.update({ where: { id: user.id }, data: { refreshTokenHash: newHash } });

  return { accessToken, refreshToken: newRefreshToken };
}

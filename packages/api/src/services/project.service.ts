import { z } from 'zod';
import prisma from '../lib/prisma';
import { AppError } from '../middleware/errorHandler';

// ─── Validation Schemas ───────────────────────────────────────────────────────

export const CreateProjectSchema = z.object({
  name: z.string().min(1).max(100),
  orgId: z.string().uuid(),
});

export const ListProjectsSchema = z.object({
  orgId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

// ─── Service Methods ──────────────────────────────────────────────────────────

export async function createProject(data: z.infer<typeof CreateProjectSchema>, userId: string) {
  // Verify user belongs to org
  const membership = await prisma.orgMember.findUnique({
    where: { orgId_userId: { orgId: data.orgId, userId } },
  });
  if (!membership) throw new AppError('FORBIDDEN', 'Not a member of this organization', 403);
  if (!['owner', 'admin'].includes(membership.role)) {
    throw new AppError('FORBIDDEN', 'Only owners and admins can create projects', 403);
  }

  const project = await prisma.project.create({
    data: { name: data.name, orgId: data.orgId },
    include: { organization: { select: { id: true, name: true } } },
  });

  return project;
}

export async function listProjects(params: z.infer<typeof ListProjectsSchema>, userId: string) {
  // Find all orgs the user belongs to
  const memberships = await prisma.orgMember.findMany({ where: { userId }, select: { orgId: true } });
  const orgIds = memberships.map((m) => m.orgId);

  const where = {
    orgId: params.orgId ? { equals: params.orgId, in: orgIds } : { in: orgIds },
  };

  const [total, projects] = await Promise.all([
    prisma.project.count({ where }),
    prisma.project.findMany({
      where,
      skip: (params.page - 1) * params.limit,
      take: params.limit,
      orderBy: { createdAt: 'desc' },
      include: {
        organization: { select: { id: true, name: true } },
        _count: { select: { queues: true } },
      },
    }),
  ]);

  return { data: projects, meta: { page: params.page, limit: params.limit, total } };
}

export async function getProject(id: string, userId: string) {
  const project = await prisma.project.findUnique({
    where: { id },
    include: {
      organization: { select: { id: true, name: true, members: { where: { userId } } } },
      queues: {
        include: { _count: { select: { jobs: true } } },
        orderBy: { priority: 'desc' },
      },
    },
  });

  if (!project) throw new AppError('NOT_FOUND', 'Project not found', 404);
  if (project.organization.members.length === 0) {
    throw new AppError('FORBIDDEN', 'Access denied', 403);
  }

  return project;
}

export async function regenerateApiKey(id: string, userId: string) {
  const project = await getProject(id, userId);
  const updated = await prisma.project.update({
    where: { id: project.id },
    data: { apiKey: require('crypto').randomUUID() },
  });
  return updated;
}

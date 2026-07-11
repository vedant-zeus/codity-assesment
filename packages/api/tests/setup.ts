import { PrismaClient } from '@prisma/client';

// Use test DB URL
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgresql://jobflow_test:jobflow_test_secret@localhost:5435/jobflow_test';

const prisma = new PrismaClient();

// Clean DB before each test file
beforeAll(async () => {
  // Truncate all tables in correct dependency order
  await prisma.$executeRaw`TRUNCATE TABLE dead_letter_queue, job_logs, job_executions, scheduled_jobs, worker_heartbeats, jobs, queues, retry_policies, org_members, projects, organizations, workers, users RESTART IDENTITY CASCADE`;
  await prisma.$disconnect();
});

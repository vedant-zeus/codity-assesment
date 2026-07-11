import { PrismaClient, UserRole, RetryStrategy, JobStatus, WorkerStatus } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Seeding database...');

  // ─── Users ───────────────────────────────────────────────────────────────────
  const adminPassword = await bcrypt.hash('admin123!', 12);
  const memberPassword = await bcrypt.hash('member123!', 12);

  const adminUser = await prisma.user.upsert({
    where: { email: 'admin@jobflow.dev' },
    update: {},
    create: {
      id: 'usr_admin_seed',
      email: 'admin@jobflow.dev',
      passwordHash: adminPassword,
      name: 'Admin User',
      role: UserRole.owner,
    },
  });

  const memberUser = await prisma.user.upsert({
    where: { email: 'member@jobflow.dev' },
    update: {},
    create: {
      id: 'usr_member_seed',
      email: 'member@jobflow.dev',
      passwordHash: memberPassword,
      name: 'Jane Member',
      role: UserRole.member,
    },
  });

  console.log(`✅ Users created: ${adminUser.email}, ${memberUser.email}`);

  // ─── Organization ─────────────────────────────────────────────────────────────
  const org = await prisma.organization.upsert({
    where: { id: 'org_acme_seed' },
    update: {},
    create: {
      id: 'org_acme_seed',
      name: 'Acme Corp',
      ownerId: adminUser.id,
    },
  });

  // Org members
  await prisma.orgMember.upsert({
    where: { orgId_userId: { orgId: org.id, userId: adminUser.id } },
    update: {},
    create: { orgId: org.id, userId: adminUser.id, role: UserRole.owner },
  });
  await prisma.orgMember.upsert({
    where: { orgId_userId: { orgId: org.id, userId: memberUser.id } },
    update: {},
    create: { orgId: org.id, userId: memberUser.id, role: UserRole.member },
  });

  console.log(`✅ Organization: ${org.name}`);

  // ─── Project ──────────────────────────────────────────────────────────────────
  const project = await prisma.project.upsert({
    where: { id: 'proj_main_seed' },
    update: {},
    create: {
      id: 'proj_main_seed',
      orgId: org.id,
      name: 'Main Application',
      apiKey: 'jf_key_seed_demo_api_key_12345678',
    },
  });

  console.log(`✅ Project: ${project.name} (API Key: ${project.apiKey})`);

  // ─── Retry Policies ───────────────────────────────────────────────────────────
  const expRetry = await prisma.retryPolicy.upsert({
    where: { id: 'rp_exp_seed' },
    update: {},
    create: {
      id: 'rp_exp_seed',
      strategy: RetryStrategy.exponential,
      baseDelayMs: 1000,
      maxDelayMs: 30000,
      maxAttempts: 5,
    },
  });

  const fixedRetry = await prisma.retryPolicy.upsert({
    where: { id: 'rp_fixed_seed' },
    update: {},
    create: {
      id: 'rp_fixed_seed',
      strategy: RetryStrategy.fixed,
      baseDelayMs: 5000,
      maxDelayMs: 5000,
      maxAttempts: 3,
    },
  });

  const linearRetry = await prisma.retryPolicy.upsert({
    where: { id: 'rp_linear_seed' },
    update: {},
    create: {
      id: 'rp_linear_seed',
      strategy: RetryStrategy.linear,
      baseDelayMs: 2000,
      maxDelayMs: 20000,
      maxAttempts: 4,
    },
  });

  console.log(`✅ Retry policies created (exponential, fixed, linear)`);

  // ─── Queues ───────────────────────────────────────────────────────────────────
  const defaultQueue = await prisma.queue.upsert({
    where: { projectId_name: { projectId: project.id, name: 'default' } },
    update: {},
    create: {
      id: 'q_default_seed',
      projectId: project.id,
      name: 'default',
      priority: 0,
      maxConcurrency: 5,
      isPaused: false,
      defaultRetryPolicyId: expRetry.id,
    },
  });

  const priorityQueue = await prisma.queue.upsert({
    where: { projectId_name: { projectId: project.id, name: 'priority' } },
    update: {},
    create: {
      id: 'q_priority_seed',
      projectId: project.id,
      name: 'priority',
      priority: 10,
      maxConcurrency: 3,
      isPaused: false,
      defaultRetryPolicyId: fixedRetry.id,
    },
  });

  const emailQueue = await prisma.queue.upsert({
    where: { projectId_name: { projectId: project.id, name: 'emails' } },
    update: {},
    create: {
      id: 'q_email_seed',
      projectId: project.id,
      name: 'emails',
      priority: 5,
      maxConcurrency: 10,
      isPaused: false,
      defaultRetryPolicyId: linearRetry.id,
    },
  });

  console.log(`✅ Queues: default, priority, emails`);

  // ─── Workers ──────────────────────────────────────────────────────────────────
  const worker1 = await prisma.worker.upsert({
    where: { id: 'wkr_1_seed' },
    update: { lastHeartbeatAt: new Date(), status: WorkerStatus.idle },
    create: {
      id: 'wkr_1_seed',
      hostname: 'worker-node-01',
      pid: 12345,
      status: WorkerStatus.idle,
      queuesSubscribed: ['default', 'emails'],
      lastHeartbeatAt: new Date(),
    },
  });

  const worker2 = await prisma.worker.upsert({
    where: { id: 'wkr_2_seed' },
    update: { lastHeartbeatAt: new Date(Date.now() - 90000), status: WorkerStatus.offline },
    create: {
      id: 'wkr_2_seed',
      hostname: 'worker-node-02',
      pid: 12346,
      status: WorkerStatus.offline,
      queuesSubscribed: ['priority', 'default'],
      lastHeartbeatAt: new Date(Date.now() - 90000), // stale — 90s ago
    },
  });

  // Seed some heartbeat records
  await prisma.workerHeartbeat.createMany({
    data: Array.from({ length: 10 }, (_, i) => ({
      workerId: worker1.id,
      timestamp: new Date(Date.now() - i * 10000),
      cpuLoad: Math.random() * 0.8,
      activeJobs: Math.floor(Math.random() * 3),
      memoryMb: 128 + Math.random() * 64,
    })),
    skipDuplicates: true,
  });

  console.log(`✅ Workers: worker-node-01 (idle), worker-node-02 (offline)`);

  // ─── Jobs (mixed states) ───────────────────────────────────────────────────────
  const batchId = uuidv4();
  // Type-safe job definitions using explicit interface
  interface SeedJob {
    id: string;
    queueId: string;
    type: string;
    payload: object;
    status: JobStatus;
    priority: number;
    attemptCount: number;
    maxAttempts: number;
    batchId?: string;
    runAt?: Date;
    claimedBy?: string;
    claimedAt?: Date;
    idempotencyKey?: string;
  }

  const jobData: SeedJob[] = [
    // Completed jobs
    ...Array.from({ length: 5 }, (_, i): SeedJob => ({
      id: `job_completed_${i}_seed`,
      queueId: defaultQueue.id,
      type: 'email_send',
      payload: { to: `user${i}@example.com`, subject: 'Welcome!', body: 'Hello world' },
      status: JobStatus.completed,
      priority: 0,
      attemptCount: 1,
      maxAttempts: 3,
      batchId,
    })),
    // Queued jobs
    ...Array.from({ length: 4 }, (_, i): SeedJob => ({
      id: `job_queued_${i}_seed`,
      queueId: defaultQueue.id,
      type: 'report_generate',
      payload: { reportType: 'monthly', month: i + 1, year: 2024 },
      status: JobStatus.queued,
      priority: i,
      attemptCount: 0,
      maxAttempts: 3,
    })),
    // Failed job
    {
      id: 'job_failed_1_seed',
      queueId: priorityQueue.id,
      type: 'payment_process',
      payload: { orderId: 'ord_123', amount: 99.99 },
      status: JobStatus.failed,
      priority: 10,
      attemptCount: 3,
      maxAttempts: 3,
    },
    // DLQ job
    {
      id: 'job_dlq_1_seed',
      queueId: priorityQueue.id,
      type: 'webhook_dispatch',
      payload: { url: 'https://api.example.com/webhook', data: { event: 'order.paid' } },
      status: JobStatus.dead_letter,
      priority: 10,
      attemptCount: 5,
      maxAttempts: 5,
    },
    // Running job (claimed by worker 1)
    {
      id: 'job_running_1_seed',
      queueId: emailQueue.id,
      type: 'email_send',
      payload: { to: 'ceo@acme.com', subject: 'Quarterly Report', body: 'Please find attached...' },
      status: JobStatus.running,
      priority: 5,
      attemptCount: 1,
      maxAttempts: 3,
      claimedBy: worker1.id,
      claimedAt: new Date(),
    },
    // Scheduled job (future)
    {
      id: 'job_scheduled_1_seed',
      queueId: defaultQueue.id,
      type: 'backup_create',
      payload: { target: 's3://backups/daily', compress: true },
      status: JobStatus.scheduled,
      priority: 0,
      runAt: new Date(Date.now() + 3600000),
      attemptCount: 0,
      maxAttempts: 2,
    },
    // Idempotent job
    {
      id: 'job_idempotent_1_seed',
      queueId: defaultQueue.id,
      type: 'invoice_generate',
      payload: { invoiceId: 'inv_456' },
      status: JobStatus.queued,
      priority: 0,
      idempotencyKey: 'invoice_generate_inv_456',
      attemptCount: 0,
      maxAttempts: 3,
    },
  ];

  for (const job of jobData) {
    await prisma.job.upsert({
      where: { id: job.id },
      update: {},
      create: {
        id: job.id,
        queueId: job.queueId,
        type: job.type,
        payload: job.payload,
        status: job.status,
        priority: job.priority,
        attemptCount: job.attemptCount,
        maxAttempts: job.maxAttempts,
        batchId: job.batchId,
        runAt: job.runAt ?? new Date(),
        claimedBy: job.claimedBy,
        claimedAt: job.claimedAt,
        idempotencyKey: job.idempotencyKey,
      },
    });
  }

  console.log(`✅ Jobs seeded: 5 completed, 4 queued, 1 failed, 1 DLQ, 1 running, 1 scheduled, 1 idempotent`);

  // ─── Job Executions (for completed + failed jobs) ──────────────────────────────
  const execData = [
    ...Array.from({ length: 5 }, (_, i) => ({
      jobId: `job_completed_${i}_seed`,
      workerId: worker1.id,
      attemptNumber: 1,
      status: 'success' as const,
      startedAt: new Date(Date.now() - (i + 1) * 60000),
      finishedAt: new Date(Date.now() - i * 60000 - 5000),
      durationMs: 5000 + Math.random() * 10000,
    })),
    {
      jobId: 'job_failed_1_seed',
      workerId: worker1.id,
      attemptNumber: 3,
      status: 'failure' as const,
      startedAt: new Date(Date.now() - 300000),
      finishedAt: new Date(Date.now() - 295000),
      durationMs: 5000,
      errorMessage: 'Payment gateway timeout',
      errorStack: 'Error: Payment gateway timeout\n  at processPayment (payment.ts:42)\n  at execute (executor.ts:88)',
    },
  ];

  for (const exec of execData) {
    const created = await prisma.jobExecution.create({ data: exec });
    // Add some logs to executions
    await prisma.jobLog.createMany({
      data: [
        { jobExecutionId: created.id, level: 'info', message: 'Job execution started', timestamp: exec.startedAt },
        {
          jobExecutionId: created.id,
          level: exec.status === 'failure' ? 'error' : 'info',
          message: exec.status === 'failure' ? `Error: ${exec.errorMessage}` : 'Job completed successfully',
          timestamp: exec.finishedAt ?? new Date(),
        },
      ],
    });
  }

  // ─── DLQ entry ────────────────────────────────────────────────────────────────
  await prisma.deadLetterQueue.upsert({
    where: { jobId: 'job_dlq_1_seed' },
    update: {},
    create: {
      jobId: 'job_dlq_1_seed',
      finalError: 'Webhook endpoint returned 500 after 5 attempts',
      attemptCount: 5,
      originalPayload: { url: 'https://api.example.com/webhook', data: { event: 'order.paid' } },
    },
  });

  // ─── Scheduled Job (cron) ─────────────────────────────────────────────────────
  await prisma.scheduledJob.upsert({
    where: { id: 'sj_daily_report_seed' },
    update: {},
    create: {
      id: 'sj_daily_report_seed',
      jobTemplate: { type: 'report_generate', payload: { reportType: 'daily' }, priority: 0, maxAttempts: 3 },
      cronExpression: '0 8 * * *', // Every day at 8am
      queueId: defaultQueue.id,
      nextRunAt: new Date(new Date().setHours(8, 0, 0, 0) + 86400000),
      isActive: true,
    },
  });

  console.log(`✅ Job executions, logs, DLQ entry, and scheduled cron seeded`);
  console.log('\n🎉 Seed complete!\n');
  console.log('Login credentials:');
  console.log('  Admin: admin@jobflow.dev / admin123!');
  console.log('  Member: member@jobflow.dev / member123!');
}

main()
  .catch((e) => {
    console.error('❌ Seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

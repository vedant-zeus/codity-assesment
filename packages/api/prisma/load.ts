import { PrismaClient, JobStatus } from '@prisma/client';
import { v4 as uuidv4 } from 'uuid';

const prisma = new PrismaClient();

async function main() {
  const queues = await prisma.queue.findMany();
  if (queues.length === 0) throw new Error("No queues found");
  
  const defaultQueue = queues.find(q => q.name === 'default') || queues[0];
  const priorityQueue = queues.find(q => q.name === 'priority') || queues[0];
  const emailsQueue = queues.find(q => q.name === 'emails') || queues[0];

  const jobTypes = [
    { type: 'email_send', queue: emailsQueue, payload: () => ({ to: `user_${Math.floor(Math.random()*1000)}@example.com`, subject: 'Hello' }) },
    { type: 'report_generate', queue: defaultQueue, payload: () => ({ reportType: 'monthly', month: Math.ceil(Math.random()*12), year: 2024 }) },
    { type: 'payment_process', queue: priorityQueue, payload: () => ({ orderId: `ord_${Math.floor(Math.random()*10000)}`, amount: Math.floor(Math.random()*1000) }) },
    { type: 'webhook_dispatch', queue: defaultQueue, payload: () => ({ url: 'https://api.example.com/webhook', data: { event: 'user.login' } }) },
    { type: 'backup_create', queue: defaultQueue, payload: () => ({ target: 's3://backups/daily' }) },
    { type: 'invoice_generate', queue: priorityQueue, payload: () => ({ invoiceId: `inv_${Math.floor(Math.random()*1000)}` }) },
  ];

  console.log('Generating load... Press Ctrl+C to stop');
  
  // To get good throughput, we generate batches
  while (true) {
    const batchSize = Math.floor(Math.random() * 5) + 1;
    const batch = Array.from({ length: batchSize }).map(() => {
      const template = jobTypes[Math.floor(Math.random() * jobTypes.length)];
      return {
        id: uuidv4(),
        queueId: template.queue.id,
        type: template.type,
        payload: template.payload(),
        status: JobStatus.queued,
        priority: template.queue.priority,
        attemptCount: 0,
        maxAttempts: 3,
        runAt: new Date(),
      };
    });

    await prisma.job.createMany({ data: batch });
    
    // Sleep for 1-2 seconds
    await new Promise(r => setTimeout(r, 1000 + Math.random() * 1000));
  }
}

main().catch(console.error);

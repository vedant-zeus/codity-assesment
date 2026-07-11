// Job handler registry — maps job.type to async handler function.
// Handlers receive the job payload and a log function.

export type LogFn = (level: 'info' | 'warn' | 'error', message: string) => void;

export type JobHandler = (
  payload: Record<string, unknown>,
  log: LogFn,
) => Promise<void>;

const handlers = new Map<string, JobHandler>();

export function registerHandler(type: string, handler: JobHandler): void {
  handlers.set(type, handler);
}

export function getHandler(type: string): JobHandler | undefined {
  return handlers.get(type);
}

// ─── Demo Handlers ────────────────────────────────────────────────────────────
// These simulate real work with configurable delays and failure rates.

registerHandler('email_send', async (payload, log) => {
  log('info', `Sending email to ${payload.to} — subject: "${payload.subject}"`);
  await sleep(200 + Math.random() * 800);
  if (Math.random() < 0.05) throw new Error('SMTP connection refused'); // 5% failure
  log('info', 'Email delivered successfully');
});

registerHandler('report_generate', async (payload, log) => {
  log('info', `Generating ${payload.reportType} report for ${payload.year}-${payload.month}`);
  await sleep(1000 + Math.random() * 2000);
  if (Math.random() < 0.1) throw new Error('Report generation timeout'); // 10% failure
  log('info', `Report generated: report_${payload.reportType}_${payload.month}.pdf`);
});

registerHandler('payment_process', async (payload, log) => {
  log('info', `Processing payment for order ${payload.orderId} — $${payload.amount}`);
  await sleep(500 + Math.random() * 1000);
  // Higher failure rate for demo purposes
  if (Math.random() < 0.3) throw new Error('Payment gateway timeout');
  log('info', 'Payment processed successfully');
});

registerHandler('webhook_dispatch', async (payload, log) => {
  const { url, data } = payload as { url: string; data: unknown };
  log('info', `Dispatching webhook to ${url}`);
  await sleep(300 + Math.random() * 700);
  if (Math.random() < 0.4) throw new Error('Webhook endpoint returned 500');
  log('info', 'Webhook dispatched, got 200 OK');
});

registerHandler('backup_create', async (payload, log) => {
  log('info', `Creating backup to ${payload.target}`);
  await sleep(2000 + Math.random() * 3000);
  log('info', 'Backup completed');
});

registerHandler('invoice_generate', async (payload, log) => {
  log('info', `Generating invoice ${payload.invoiceId}`);
  await sleep(400 + Math.random() * 600);
  log('info', `Invoice ${payload.invoiceId} generated`);
});

// Test handler specifically for the "kill mid-job" reaper test
registerHandler('long_sleep', async (payload, log) => {
  log('info', `Test job started: Sleeping for 60 seconds... (kill the worker now!)`);
  await sleep(60000);
  log('info', `Test job finished`);
});

// Default handler for unknown job types
registerHandler('__default__', async (payload, log) => {
  log('warn', `No handler registered for this job type — payload: ${JSON.stringify(payload)}`);
  await sleep(100);
});

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

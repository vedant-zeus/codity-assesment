import express from 'express';
import http from 'http';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { config } from './lib/config';
import logger from './lib/logger';
import { errorHandler } from './middleware/errorHandler';
import { initSocketIO } from './ws/dashboard';

// Routes
import authRouter from './routes/auth';
import projectsRouter from './routes/projects';
import { projectQueuesRouter, queuesRouter } from './routes/queues';
import jobsRouter from './routes/jobs';
import workersRouter from './routes/workers';

const app = express();

// ─── Core Middleware ──────────────────────────────────────────────────────────

app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({
  origin: config.corsOrigin,
  credentials: true,
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(morgan('combined', {
  stream: { write: (msg) => logger.info(msg.trim()) },
  skip: (req) => req.url === '/health',
}));

// ─── Health ───────────────────────────────────────────────────────────────────

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), version: '1.0.0' });
});

// ─── API Routes ───────────────────────────────────────────────────────────────

const v1 = '/api/v1';
app.use(`${v1}/auth`, authRouter);
app.use(`${v1}/projects`, projectsRouter);
app.use(`${v1}/projects/:projectId/queues`, projectQueuesRouter);
app.use(`${v1}/queues`, queuesRouter);
app.use(`${v1}/jobs`, jobsRouter);
app.use(`${v1}/workers`, workersRouter);

// ─── OpenAPI Docs ─────────────────────────────────────────────────────────────

// Lazy-load swagger to avoid startup delay
app.get('/api/docs', (_req, res) => {
  res.redirect('/api/docs/');
});
app.use('/api/docs', (req, res, next) => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-explicit-any
    const swaggerUi = require('swagger-ui-express') as any;
    swaggerUi.serve(req, res, next);
  } catch {
    res.status(503).json({ message: 'API docs not available. Run: npm install swagger-ui-express' });
  }
});

// ─── 404 Handler ─────────────────────────────────────────────────────────────

app.use((_req, res) => {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } });
});

// ─── Global Error Handler ─────────────────────────────────────────────────────

app.use(errorHandler);

// ─── Server Bootstrap ─────────────────────────────────────────────────────────

const httpServer = http.createServer(app);
const io = initSocketIO(httpServer);

// Start cron scheduler
import('./services/scheduler.service').then(({ startScheduler }) => {
  startScheduler(30000);
}).catch((err) => logger.error('Scheduler failed to start:', err));

httpServer.listen(config.port, () => {
  logger.info(`🚀 JobFlow API listening on port ${config.port} [${config.nodeEnv}]`);
  logger.info(`📡 WebSocket ready at ws://localhost:${config.port}/ws`);
  logger.info(`📖 API docs at http://localhost:${config.port}/api/docs`);
});

// ─── Graceful Shutdown ───────────────────────────────────────────────────────

process.on('SIGTERM', async () => {
  logger.info('SIGTERM received, shutting down gracefully...');
  httpServer.close(async () => {
    const { default: prisma } = await import('./lib/prisma');
    await prisma.$disconnect();
    logger.info('Server shut down cleanly');
    process.exit(0);
  });
});

export { app, httpServer, io };

import { Server as SocketIOServer, Socket } from 'socket.io';
import { Server as HttpServer } from 'http';
import logger from '../lib/logger';

let io: SocketIOServer | null = null;

export function initSocketIO(httpServer: HttpServer): SocketIOServer {
  io = new SocketIOServer(httpServer, {
    cors: {
      origin: process.env.CORS_ORIGIN || 'http://localhost:5173',
      methods: ['GET', 'POST'],
      credentials: true,
    },
    path: '/ws',
    transports: ['websocket', 'polling'],
  });

  io.on('connection', (socket: Socket) => {
    logger.info(`WebSocket client connected: ${socket.id}`);

    // Client subscribes to a project's live feed
    socket.on('subscribe:project', (projectId: string) => {
      socket.join(`project:${projectId}`);
      logger.debug(`Socket ${socket.id} subscribed to project ${projectId}`);
    });

    socket.on('unsubscribe:project', (projectId: string) => {
      socket.leave(`project:${projectId}`);
    });

    socket.on('subscribe:queue', (queueId: string) => {
      socket.join(`queue:${queueId}`);
    });

    socket.on('disconnect', () => {
      logger.info(`WebSocket client disconnected: ${socket.id}`);
    });
  });

  return io;
}

export function getIO(): SocketIOServer {
  if (!io) throw new Error('Socket.IO not initialized');
  return io;
}

// ─── Event Emitters ───────────────────────────────────────────────────────────

export function emitJobUpdate(projectId: string, job: Record<string, unknown>) {
  if (!io) return;
  io.to(`project:${projectId}`).emit('job:updated', job);
  if (job.queueId) io.to(`queue:${job.queueId}`).emit('job:updated', job);
}

export function emitWorkerUpdate(worker: Record<string, unknown>) {
  if (!io) return;
  io.emit('worker:updated', worker);
}

export function emitThroughputTick(data: {
  projectId: string;
  queueId: string;
  completedPerMin: number;
  failedPerMin: number;
  timestamp: string;
}) {
  if (!io) return;
  io.to(`project:${data.projectId}`).emit('throughput:tick', data);
}

export function emitQueueUpdate(projectId: string, queue: Record<string, unknown>) {
  if (!io) return;
  io.to(`project:${projectId}`).emit('queue:updated', queue);
}

import { useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';

const WS_URL = import.meta.env.VITE_WS_URL || '';

interface UseSocketOptions {
  projectId?: string;
  onJobUpdate?: (job: unknown) => void;
  onWorkerUpdate?: (worker: unknown) => void;
  onThroughputTick?: (data: unknown) => void;
  onQueueUpdate?: (queue: unknown) => void;
}

export function useSocket(options: UseSocketOptions = {}) {
  const socketRef = useRef<Socket | null>(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const socket = io(WS_URL, {
      path: '/ws',
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 5,
      reconnectionDelay: 2000,
    });

    socketRef.current = socket;

    socket.on('connect', () => {
      setConnected(true);
      if (options.projectId) {
        socket.emit('subscribe:project', options.projectId);
      }
    });

    socket.on('disconnect', () => setConnected(false));
    socket.on('job:updated', options.onJobUpdate ?? (() => {}));
    socket.on('worker:updated', options.onWorkerUpdate ?? (() => {}));
    socket.on('throughput:tick', options.onThroughputTick ?? (() => {}));
    socket.on('queue:updated', options.onQueueUpdate ?? (() => {}));

    return () => { socket.disconnect(); };
  }, [options.projectId]);

  return { connected, socket: socketRef.current };
}

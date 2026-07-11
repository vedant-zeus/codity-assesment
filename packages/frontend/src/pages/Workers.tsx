import React, { useEffect, useState, useCallback } from 'react';
import { Server, RefreshCw, Wifi } from 'lucide-react';
import api from '../lib/api';
import { StatusBadge } from '../components/StatusBadge';
import { useSocket } from '../hooks/useSocket';
import { usePolling } from '../hooks/usePolling';
import { formatDistanceToNow, format } from 'date-fns';

interface Worker {
  id: string;
  hostname: string;
  pid: number;
  status: string;
  queuesSubscribed: string[];
  lastHeartbeatAt: string;
  startedAt: string;
  heartbeats: Array<{ cpuLoad: number; activeJobs: number; memoryMb: number; timestamp: string }>;
  _count: { claimedJobs: number };
}

export default function Workers() {
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchWorkers = useCallback(async () => {
    try {
      const { data } = await api.get('/workers');
      setWorkers(data.data);
    } catch {} finally { setLoading(false); }
  }, []);

  const { connected } = useSocket({
    onWorkerUpdate: () => fetchWorkers(),
  });

  usePolling(fetchWorkers, 5000, !connected);
  useEffect(() => { fetchWorkers(); }, [fetchWorkers]);

  const activeCount = workers.filter((w) => w.status !== 'offline').length;

  if (loading) return (
    <div className="flex items-center justify-center h-64">
      <RefreshCw className="animate-spin text-brand-400" size={24} />
    </div>
  );

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-surface-900 mb-1">Workers</h1>
          <p className="text-surface-800 text-base">{activeCount}/{workers.length} workers active</p>
        </div>
        <button onClick={fetchWorkers} className="btn-secondary flex items-center gap-2">
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {workers.length === 0 && (
        <div className="card text-center py-16">
          <Server size={40} className="text-surface-800/70 mx-auto mb-3" />
          <p className="text-surface-800">No workers registered. Start the worker process.</p>
          <code className="mt-3 block text-base text-brand-300 font-mono">npm run dev --workspace=packages/worker</code>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {workers.map((worker) => {
          const latest = worker.heartbeats?.[0];
          const isStale = new Date(worker.lastHeartbeatAt) < new Date(Date.now() - 60000);

          return (
            <div key={worker.id} className={`card border ${worker.status === 'offline' ? 'border-surface-200 border-2 opacity-60' : 'border-surface-300 border-2'} transition-all`}>
              {/* Header */}
              <div className="flex items-start justify-between mb-4">
                <div className="flex items-center gap-3">
                  <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${
                    worker.status === 'busy' ? 'bg-yellow-900/40' :
                    worker.status === 'idle' ? 'bg-green-900/40' : 'bg-surface-100'
                  }`}>
                    <Server size={18} className={
                      worker.status === 'busy' ? 'text-yellow-400' :
                      worker.status === 'idle' ? 'text-green-400' : 'text-surface-800/70'
                    } />
                  </div>
                  <div>
                    <h3 className="font-semibold text-surface-900">{worker.hostname}</h3>
                    <p className="text-base text-surface-800">PID {worker.pid}</p>
                  </div>
                </div>
                <StatusBadge status={worker.status} />
              </div>

              {/* Stats */}
              <div className="grid grid-cols-3 gap-3 mb-4">
                <div className="bg-surface-100 rounded-lg p-3 text-center">
                  <p className="text-lg font-bold text-surface-900">{latest?.activeJobs ?? 0}</p>
                  <p className="text-base text-surface-800">Active Jobs</p>
                </div>
                <div className="bg-surface-100 rounded-lg p-3 text-center">
                  <p className="text-lg font-bold text-surface-900">
                    {latest?.cpuLoad != null ? `${(latest.cpuLoad * 100).toFixed(0)}%` : '—'}
                  </p>
                  <p className="text-base text-surface-800">CPU</p>
                </div>
                <div className="bg-surface-100 rounded-lg p-3 text-center">
                  <p className="text-lg font-bold text-surface-900">
                    {latest?.memoryMb != null ? `${latest.memoryMb.toFixed(0)}MB` : '—'}
                  </p>
                  <p className="text-base text-surface-800">Memory</p>
                </div>
              </div>

              {/* Subscribed Queues */}
              <div className="mb-3">
                <p className="text-base text-surface-800 mb-1.5">Subscribed Queues</p>
                <div className="flex flex-wrap gap-1.5">
                  {worker.queuesSubscribed.length === 0
                    ? <span className="text-base text-surface-800/70">None</span>
                    : worker.queuesSubscribed.map((q) => (
                      <span key={q} className="bg-surface-100 text-surface-900 text-base px-2 py-0.5 rounded-full">{q}</span>
                    ))}
                </div>
              </div>

              {/* Heartbeat */}
              <div className="flex items-center justify-between text-base">
                <div className={`flex items-center gap-1.5 ${isStale ? 'text-red-400' : 'text-surface-800'}`}>
                  <Wifi size={12} />
                  Last heartbeat: {formatDistanceToNow(new Date(worker.lastHeartbeatAt), { addSuffix: true })}
                </div>
                <span className="text-surface-800/70">
                  Started {format(new Date(worker.startedAt), 'MMM d, HH:mm')}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

import React, { useEffect, useState, useCallback } from 'react';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, Area, AreaChart,
} from 'recharts';
import { Activity, CheckCircle, XCircle, Clock, Zap, Server } from 'lucide-react';
import api from '../lib/api';
import { useStore } from '../store';
import { useSocket } from '../hooks/useSocket';
import { usePolling } from '../hooks/usePolling';
import { StatusBadge } from '../components/StatusBadge';
import { formatDistanceToNow } from 'date-fns';

interface QueueStats {
  queueId: string;
  statusCounts: Record<string, number>;
  throughput: Array<{ minute: string; count: number }>;
  activeWorkers: number;
}

interface StatCardProps {
  label: string;
  value: string | number;
  icon: React.ElementType;
  color: string;
  trend?: string;
}

function StatCard({ label, value, icon: Icon, color, trend }: StatCardProps) {
  return (
    <div className="card card-glow">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-base text-surface-800 mb-1">{label}</p>
          <p className="text-3xl font-bold text-surface-900">{value}</p>
          {trend && <p className="text-base text-surface-800 mt-1">{trend}</p>}
        </div>
        <div className={`w-10 h-10 rounded-lg ${color} flex items-center justify-center`}>
          <Icon size={20} className="text-surface-900" />
        </div>
      </div>
    </div>
  );
}

const CustomTooltip = ({ active, payload, label }: { active?: boolean; payload?: Array<{ value: number }>; label?: string }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-surface-100 border border-surface-300 border-2 rounded-lg p-3 text-base">
      <p className="text-surface-800 mb-1">{label}</p>
      <p className="text-brand-300 font-medium">{payload[0]?.value} jobs/min</p>
    </div>
  );
};

export default function Overview() {
  const { selectedProject } = useStore();
  const [queues, setQueues] = useState<Array<{ id: string; name: string; _count: { jobs: number }; isPaused: boolean }>>([]);
  const [workers, setWorkers] = useState<Array<{ id: string; status: string; hostname: string }>>([]);
  const [throughputData, setThroughputData] = useState<Array<{ time: string; completed: number; failed: number }>>([]);
  const [stats, setStats] = useState({ total: 0, completed: 0, failed: 0, running: 0 });

  const fetchData = useCallback(async () => {
    if (!selectedProject) return;
    try {
      const [queueRes, workerRes] = await Promise.all([
        api.get(`/projects/${selectedProject.id}/queues`),
        api.get('/workers'),
      ]);
      setQueues(queueRes.data.data);
      setWorkers(workerRes.data.data);

      // Aggregate stats from first queue for demo
      if (queueRes.data.data.length > 0) {
        const statsRes = await api.get(`/queues/${queueRes.data.data[0].id}/stats`);
        const s = statsRes.data.data.statusCounts;
        setStats({
          total: Object.values(s).reduce((a: number, b) => a + (b as number), 0),
          completed: s.completed ?? 0,
          failed: (s.failed ?? 0) + (s.dead_letter ?? 0),
          running: s.running ?? 0,
        });
        setThroughputData(
          (statsRes.data.data.throughput as Array<{ minute: string; count: number }>).map((t) => ({
            time: new Date(t.minute).toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit' }),
            completed: t.count,
            failed: 0,
          })),
        );
      }
    } catch {}
  }, [selectedProject]);

  const { connected } = useSocket({
    projectId: selectedProject?.id,
    onThroughputTick: (data: unknown) => {
      const tick = data as { completedPerMin: number; failedPerMin: number; timestamp: string };
      setThroughputData((prev) => [
        ...prev.slice(-59),
        {
          time: new Date(tick.timestamp).toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit' }),
          completed: tick.completedPerMin,
          failed: tick.failedPerMin,
        },
      ]);
    },
  });

  usePolling(fetchData, 5000, !connected);
  useEffect(() => { fetchData(); }, [fetchData]);

  const activeWorkers = workers.filter((w) => w.status !== 'offline');
  const errorRate = stats.total > 0 ? ((stats.failed / stats.total) * 100).toFixed(1) : '0.0';

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold text-surface-900 mb-1">Overview</h1>
        <p className="text-surface-800 text-base">
          {selectedProject ? `Project: ${selectedProject.name}` : 'Select a project to view metrics'}
        </p>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Total Jobs" value={stats.total} icon={Activity} color="bg-brand-600" />
        <StatCard label="Completed" value={stats.completed} icon={CheckCircle} color="bg-green-700" trend="All time" />
        <StatCard label="Running" value={stats.running} icon={Zap} color="bg-blue-700" trend="Right now" />
        <StatCard label="Error Rate" value={`${errorRate}%`} icon={XCircle} color={parseFloat(errorRate) > 10 ? 'bg-red-700' : 'bg-surface-200'} />
      </div>

      {/* Throughput Chart */}
      <div className="card">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h2 className="text-lg font-semibold text-surface-900">Throughput</h2>
            <p className="text-base text-surface-800">Jobs completed per minute</p>
          </div>
          <div className={`flex items-center gap-2 text-base ${connected ? 'text-green-400' : 'text-surface-800'}`}>
            <span className={`w-2 h-2 rounded-full ${connected ? 'bg-green-400 animate-pulse' : 'bg-slate-600'}`} />
            {connected ? 'Live' : 'Polling (5s)'}
          </div>
        </div>
        <ResponsiveContainer width="100%" height={220}>
          <AreaChart data={throughputData} margin={{ top: 0, right: 0, left: -20, bottom: 0 }}>
            <defs>
              <linearGradient id="completedGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#0ea5e9" stopOpacity={0.3} />
                <stop offset="95%" stopColor="#0ea5e9" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
            <XAxis dataKey="time" tick={{ fill: '#64748b', fontSize: 11 }} tickLine={false} axisLine={false} />
            <YAxis tick={{ fill: '#64748b', fontSize: 11 }} tickLine={false} axisLine={false} />
            <Tooltip content={<CustomTooltip />} />
            <Area type="monotone" dataKey="completed" stroke="#0ea5e9" strokeWidth={2} fill="url(#completedGrad)" dot={false} />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Queues Summary */}
        <div className="card">
          <h2 className="text-lg font-semibold text-surface-900 mb-4">Queues</h2>
          <div className="space-y-3">
            {queues.length === 0 && <p className="text-surface-800 text-base">No queues found</p>}
            {queues.map((q) => (
              <div key={q.id} className="flex items-center justify-between py-2 border-b-2 border-surface-200 last:border-0">
                <div className="flex items-center gap-3">
                  <div className={`w-2 h-2 rounded-full ${q.isPaused ? 'bg-amber-400' : 'bg-green-400'}`} />
                  <span className="text-surface-900 text-base font-medium">{q.name}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-base text-surface-800">{q._count.jobs} jobs</span>
                  {q.isPaused && <StatusBadge status="paused" size="sm" />}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Workers Summary */}
        <div className="card">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold text-surface-900">Workers</h2>
            <span className="text-base text-surface-800">
              {activeWorkers.length}/{workers.length} active
            </span>
          </div>
          <div className="space-y-3">
            {workers.length === 0 && <p className="text-surface-800 text-base">No workers registered</p>}
            {workers.map((w) => (
              <div key={w.id} className="flex items-center justify-between py-2 border-b-2 border-surface-200 last:border-0">
                <div className="flex items-center gap-3">
                  <span className={`status-dot ${w.status}`} />
                  <div>
                    <p className="text-surface-900 text-base font-medium">{w.hostname}</p>
                  </div>
                </div>
                <StatusBadge status={w.status} size="sm" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

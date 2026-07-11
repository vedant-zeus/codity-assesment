import React, { useEffect, useState, useCallback } from 'react';
import { X, RefreshCw, XCircle, ChevronDown, ChevronRight, Clock, AlertTriangle } from 'lucide-react';
import api from '../lib/api';
import { useStore } from '../store';
import { StatusBadge } from '../components/StatusBadge';
import { useSocket } from '../hooks/useSocket';
import { usePolling } from '../hooks/usePolling';
import { formatDistanceToNow, format } from 'date-fns';

interface Job {
  id: string;
  type: string;
  status: string;
  priority: number;
  attemptCount: number;
  maxAttempts: number;
  createdAt: string;
  runAt: string;
  queueId: string;
  payload: Record<string, unknown>;
  idempotencyKey?: string;
  batchId?: string;
  _count: { executions: number };
}

interface Execution {
  id: string;
  attemptNumber: number;
  status: string;
  startedAt: string;
  finishedAt?: string;
  durationMs?: number;
  errorMessage?: string;
  worker: { hostname: string };
}

interface Log {
  id: string;
  level: string;
  message: string;
  timestamp: string;
  execution: { attemptNumber: number };
}

interface DrawerProps {
  job: Job;
  onClose: () => void;
  onAction: () => void;
}

function JobDrawer({ job, onClose, onAction }: DrawerProps) {
  const [executions, setExecutions] = useState<Execution[]>([]);
  const [logs, setLogs] = useState<Log[]>([]);
  const [activeTab, setActiveTab] = useState<'executions' | 'logs' | 'payload'>('executions');
  const [acting, setActing] = useState(false);

  useEffect(() => {
    Promise.all([
      api.get(`/jobs/${job.id}/executions`),
      api.get(`/jobs/${job.id}/logs`),
    ]).then(([execRes, logRes]) => {
      setExecutions(execRes.data.data);
      setLogs(logRes.data.data);
    });
  }, [job.id]);

  const doAction = async (action: 'retry' | 'cancel') => {
    setActing(true);
    try {
      await api.post(`/jobs/${job.id}/${action}`);
      onAction();
      onClose();
    } catch {} finally { setActing(false); }
  };

  const logLevelColor = (level: string) => {
    if (level === 'error') return 'text-red-400';
    if (level === 'warn') return 'text-yellow-400';
    return 'text-surface-800';
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end animate-fade-in">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-2xl bg-surface-50 border-l-2 border-surface-300 h-full overflow-y-auto animate-slide-in">
        {/* Header */}
        <div className="sticky top-0 bg-surface-50 border-b-2 border-surface-200 px-6 py-4 flex items-start justify-between z-10">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <StatusBadge status={job.status} />
              <span className="font-mono text-base text-surface-800">{job.id.slice(0, 8)}…</span>
            </div>
            <h2 className="text-lg font-semibold text-surface-900">{job.type}</h2>
          </div>
          <button onClick={onClose} className="text-surface-800 hover:text-surface-900 transition-colors mt-1">
            <X size={20} />
          </button>
        </div>

        {/* Meta */}
        <div className="px-6 py-4 border-b-2 border-surface-200 grid grid-cols-2 gap-3 text-base">
          {[
            ['Priority', job.priority],
            ['Attempts', `${job.attemptCount}/${job.maxAttempts}`],
            ['Created', formatDistanceToNow(new Date(job.createdAt), { addSuffix: true })],
            ['Run At', format(new Date(job.runAt), 'MMM d, HH:mm:ss')],
            job.idempotencyKey ? ['Idempotency Key', job.idempotencyKey] : null,
            job.batchId ? ['Batch ID', job.batchId.slice(0, 8) + '…'] : null,
          ].filter((x): x is [string, string | number] => Boolean(x)).map(([label, value]) => (
            <div key={String(label)}>
              <p className="text-surface-800 text-base mb-0.5">{label}</p>
              <p className="text-surface-900 font-mono text-base">{String(value)}</p>
            </div>
          ))}
        </div>

        {/* Actions */}
        <div className="px-6 py-3 border-b-2 border-surface-200 flex gap-2">
          {['failed', 'dead_letter', 'cancelled'].includes(job.status) && (
            <button onClick={() => doAction('retry')} disabled={acting} className="btn-primary flex items-center gap-2">
              <RefreshCw size={14} /> Retry Job
            </button>
          )}
          {!['completed', 'cancelled', 'dead_letter'].includes(job.status) && (
            <button onClick={() => doAction('cancel')} disabled={acting} className="btn-danger flex items-center gap-2">
              <XCircle size={14} /> Cancel
            </button>
          )}
        </div>

        {/* Tabs */}
        <div className="flex border-b-2 border-surface-200 px-6">
          {(['executions', 'logs', 'payload'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-4 py-3 text-base font-medium border-b-2 transition-colors capitalize ${
                activeTab === tab
                  ? 'border-brand-500 text-brand-300'
                  : 'border-transparent text-surface-800 hover:text-surface-900'
              }`}
            >
              {tab} {tab === 'executions' && executions.length > 0 && `(${executions.length})`}
            </button>
          ))}
        </div>

        {/* Tab Content */}
        <div className="px-6 py-4">
          {activeTab === 'executions' && (
            <div className="space-y-3">
              {executions.length === 0 && <p className="text-surface-800 text-base">No executions recorded</p>}
              {executions.map((exec) => (
                <div key={exec.id} className="bg-surface-100 rounded-lg p-4 border border-surface-300 border-2">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <StatusBadge status={exec.status} size="sm" />
                      <span className="text-base text-surface-800">Attempt #{exec.attemptNumber}</span>
                      <span className="text-base text-surface-800">on {exec.worker.hostname}</span>
                    </div>
                    {exec.durationMs && (
                      <span className="text-base text-surface-800">{exec.durationMs}ms</span>
                    )}
                  </div>
                  <div className="text-base text-surface-800">
                    {format(new Date(exec.startedAt), 'MMM d, HH:mm:ss')}
                    {exec.finishedAt && ` → ${format(new Date(exec.finishedAt), 'HH:mm:ss')}`}
                  </div>
                  {exec.errorMessage && (
                    <div className="mt-2 p-2 bg-red-950/30 rounded text-base text-red-300 font-mono">
                      {exec.errorMessage}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {activeTab === 'logs' && (
            <div className="font-mono text-base space-y-1 bg-surface-50 rounded-lg p-4 min-h-32">
              {logs.length === 0 && <p className="text-surface-800/70">No logs recorded</p>}
              {logs.map((log) => (
                <div key={log.id} className="flex gap-3">
                  <span className="text-surface-800/70 flex-shrink-0">
                    {format(new Date(log.timestamp), 'HH:mm:ss.SSS')}
                  </span>
                  <span className={`uppercase text-[10px] font-bold flex-shrink-0 mt-px ${logLevelColor(log.level)}`}>
                    {log.level}
                  </span>
                  <span className="text-surface-900 break-words">{log.message}</span>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'payload' && (
            <pre className="font-mono text-base text-surface-900 bg-surface-50 rounded-lg p-4 overflow-x-auto">
              {JSON.stringify(job.payload, null, 2)}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}

const STATUS_FILTERS = ['all', 'queued', 'scheduled', 'running', 'completed', 'failed', 'dead_letter', 'cancelled'];

export default function JobExplorer() {
  const { selectedProject } = useStore();
  const [queues, setQueues] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedQueue, setSelectedQueue] = useState<string>('');
  const [jobs, setJobs] = useState<Job[]>([]);
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const LIMIT = 20;

  const fetchQueues = useCallback(async () => {
    if (!selectedProject) return;
    const { data } = await api.get(`/projects/${selectedProject.id}/queues`);
    setQueues(data.data);
    if (!selectedQueue && data.data.length > 0) setSelectedQueue(data.data[0].id);
  }, [selectedProject]);

  const fetchJobs = useCallback(async () => {
    if (!selectedQueue) return;
    setLoading(true);
    try {
      const params: Record<string, unknown> = { page, limit: LIMIT };
      if (statusFilter !== 'all') params.status = statusFilter;
      const { data } = await api.get(`/queues/${selectedQueue}/jobs`, { params });
      setJobs(data.data);
      setTotal(data.meta.total);
    } catch {} finally { setLoading(false); }
  }, [selectedQueue, statusFilter, page]);

  const { connected } = useSocket({
    projectId: selectedProject?.id,
    onJobUpdate: () => fetchJobs(),
  });

  usePolling(fetchJobs, 5000, !connected);
  useEffect(() => { fetchQueues(); }, [fetchQueues]);
  useEffect(() => { fetchJobs(); }, [fetchJobs]);

  const totalPages = Math.ceil(total / LIMIT);

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold text-surface-900 mb-1">Job Explorer</h1>
        <p className="text-surface-800 text-base">{total} total jobs</p>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3 items-center">
        <select className="input !w-auto" value={selectedQueue} onChange={(e) => { setSelectedQueue(e.target.value); setPage(1); }}>
          {queues.map((q) => <option key={q.id} value={q.id}>{q.name}</option>)}
        </select>
        <div className="flex gap-1 bg-surface-100 p-1 rounded-lg flex-wrap">
          {STATUS_FILTERS.map((s) => (
            <button
              key={s}
              onClick={() => { setStatusFilter(s); setPage(1); }}
              className={`px-3 py-1.5 rounded-md text-base font-medium transition-colors capitalize ${
                statusFilter === s ? 'bg-brand-600 text-white' : 'text-surface-800 hover:text-surface-900'
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {/* Jobs Table */}
      <div className="card !p-0 overflow-hidden">
        <table className="w-full">
          <thead>
            <tr className="border-b-2 border-surface-200">
              {['Type', 'Status', 'Priority', 'Attempts', 'Created', 'Run At'].map((h) => (
                <th key={h} className="text-left text-base font-medium text-surface-800 px-4 py-3">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr><td colSpan={6} className="text-center py-12 text-surface-800">
                <RefreshCw className="animate-spin inline mr-2" size={16} /> Loading…
              </td></tr>
            )}
            {!loading && jobs.length === 0 && (
              <tr><td colSpan={6} className="text-center py-12 text-surface-800">No jobs found</td></tr>
            )}
            {jobs.map((job) => (
              <tr key={job.id} className="table-row" onClick={() => setSelectedJob(job)}>
                <td className="px-4 py-3">
                  <div className="font-medium text-surface-900 text-base">{job.type}</div>
                  <div className="text-base text-surface-800/70 font-mono">{job.id.slice(0, 8)}…</div>
                </td>
                <td className="px-4 py-3"><StatusBadge status={job.status} size="sm" /></td>
                <td className="px-4 py-3 text-base text-surface-900">{job.priority}</td>
                <td className="px-4 py-3 text-base text-surface-900">{job.attemptCount}/{job.maxAttempts}</td>
                <td className="px-4 py-3 text-base text-surface-800">
                  {formatDistanceToNow(new Date(job.createdAt), { addSuffix: true })}
                </td>
                <td className="px-4 py-3 text-base text-surface-800">
                  {format(new Date(job.runAt), 'MMM d, HH:mm')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t-2 border-surface-200">
            <span className="text-base text-surface-800">Page {page} of {totalPages}</span>
            <div className="flex gap-2">
              <button className="btn-secondary !py-1 !text-base" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</button>
              <button className="btn-secondary !py-1 !text-base" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>Next</button>
            </div>
          </div>
        )}
      </div>

      {selectedJob && (
        <JobDrawer job={selectedJob} onClose={() => setSelectedJob(null)} onAction={fetchJobs} />
      )}
    </div>
  );
}

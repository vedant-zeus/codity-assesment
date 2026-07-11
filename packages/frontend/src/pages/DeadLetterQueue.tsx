import React, { useEffect, useState, useCallback } from 'react';
import { AlertTriangle, RefreshCw, RotateCcw, X, ChevronDown } from 'lucide-react';
import api from '../lib/api';
import { useStore } from '../store';
import { formatDistanceToNow, format } from 'date-fns';

interface DLQEntry {
  id: string;
  jobId: string;
  finalError: string;
  attemptCount: number;
  movedAt: string;
  originalPayload: Record<string, unknown>;
  job: { id: string; type: string; queueId: string };
}

export default function DeadLetterQueue() {
  const { selectedProject } = useStore();
  const [queues, setQueues] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedQueue, setSelectedQueue] = useState<string>('');
  const [entries, setEntries] = useState<DLQEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [replaying, setReplaying] = useState<string | null>(null);
  const LIMIT = 20;

  const fetchQueues = useCallback(async () => {
    if (!selectedProject) return;
    const { data } = await api.get(`/projects/${selectedProject.id}/queues`);
    setQueues(data.data);
    if (!selectedQueue && data.data.length > 0) setSelectedQueue(data.data[0].id);
  }, [selectedProject]);

  const fetchDLQ = useCallback(async () => {
    if (!selectedQueue) return;
    setLoading(true);
    try {
      const { data } = await api.get(`/queues/${selectedQueue}/dlq`, { params: { page, limit: LIMIT } });
      setEntries(data.data);
      setTotal(data.meta.total);
    } catch {} finally { setLoading(false); }
  }, [selectedQueue, page]);

  useEffect(() => { fetchQueues(); }, [fetchQueues]);
  useEffect(() => { fetchDLQ(); }, [fetchDLQ]);

  const replay = async (entryId: string) => {
    setReplaying(entryId);
    try {
      await api.post(`/jobs/dlq/${entryId}/replay`);
      fetchDLQ();
    } catch {} finally { setReplaying(null); }
  };

  const totalPages = Math.ceil(total / LIMIT);

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold text-surface-900 mb-1">Dead Letter Queue</h1>
        <p className="text-surface-800 text-base">
          {total} failed job{total !== 1 ? 's' : ''} awaiting review
        </p>
      </div>

      {/* Queue selector */}
      <select className="input !w-auto" value={selectedQueue} onChange={(e) => { setSelectedQueue(e.target.value); setPage(1); }}>
        {queues.map((q) => <option key={q.id} value={q.id}>{q.name}</option>)}
      </select>

      {/* Empty state */}
      {!loading && entries.length === 0 && (
        <div className="card text-center py-16">
          <div className="w-16 h-16 bg-green-900/20 rounded-full flex items-center justify-center mx-auto mb-4">
            <AlertTriangle size={32} className="text-green-400" />
          </div>
          <h3 className="text-lg font-semibold text-surface-900 mb-2">Dead Letter Queue is empty</h3>
          <p className="text-surface-800 text-base">All jobs are processing normally.</p>
        </div>
      )}

      {/* DLQ entries */}
      <div className="space-y-3">
        {loading && (
          <div className="flex justify-center py-8">
            <RefreshCw className="animate-spin text-brand-400" size={24} />
          </div>
        )}
        {entries.map((entry) => (
          <div key={entry.id} className="card border border-red-900/30 hover:border-red-800/50 transition-colors">
            <div className="flex items-start justify-between gap-4">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <span className="bg-red-950/50 text-red-400 text-base font-medium px-2 py-0.5 rounded-full">
                    💀 Dead Letter
                  </span>
                  <span className="text-base text-surface-800">
                    {entry.attemptCount} attempts
                  </span>
                </div>
                <h3 className="font-semibold text-surface-900 mb-1">{entry.job.type}</h3>
                <p className="text-base text-red-300 mb-2 font-mono">{entry.finalError}</p>
                <p className="text-base text-surface-800">
                  Failed {formatDistanceToNow(new Date(entry.movedAt), { addSuffix: true })} —{' '}
                  {format(new Date(entry.movedAt), 'MMM d yyyy, HH:mm:ss')}
                </p>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                <button
                  onClick={() => setExpandedId(expandedId === entry.id ? null : entry.id)}
                  className="btn-secondary flex items-center gap-1.5 !px-3 !py-1.5 !text-base"
                >
                  <ChevronDown size={12} className={expandedId === entry.id ? 'rotate-180' : ''} />
                  Payload
                </button>
                <button
                  onClick={() => replay(entry.id)}
                  disabled={replaying === entry.id}
                  className="btn-primary flex items-center gap-1.5 !px-3 !py-1.5 !text-base"
                >
                  <RotateCcw size={12} className={replaying === entry.id ? 'animate-spin' : ''} />
                  Replay
                </button>
              </div>
            </div>

            {/* Expanded payload */}
            {expandedId === entry.id && (
              <div className="mt-4 pt-4 border-t-2 border-surface-200 animate-fade-in">
                <p className="text-base text-surface-800 mb-2">Original Payload</p>
                <pre className="font-mono text-base text-surface-900 bg-surface-50 rounded-lg p-3 overflow-x-auto">
                  {JSON.stringify(entry.originalPayload, null, 2)}
                </pre>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between">
          <span className="text-base text-surface-800">Page {page} of {totalPages}</span>
          <div className="flex gap-2">
            <button className="btn-secondary" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</button>
            <button className="btn-secondary" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>Next</button>
          </div>
        </div>
      )}
    </div>
  );
}

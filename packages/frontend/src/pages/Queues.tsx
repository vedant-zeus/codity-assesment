import React, { useEffect, useState, useCallback } from 'react';
import { Pause, Play, Settings, Layers, ChevronRight, RefreshCw } from 'lucide-react';
import api from '../lib/api';
import { useStore } from '../store';
import { StatusBadge } from '../components/StatusBadge';
import { usePolling } from '../hooks/usePolling';
import { useSocket } from '../hooks/useSocket';

interface RetryPolicy {
  id: string;
  strategy: string;
  baseDelayMs: number;
  maxDelayMs: number;
  maxAttempts: number;
}

interface Queue {
  id: string;
  name: string;
  priority: number;
  maxConcurrency: number;
  isPaused: boolean;
  retryPolicies: RetryPolicy[];
  _count: { jobs: number };
}

interface EditModalProps {
  queue: Queue;
  onClose: () => void;
  onSave: () => void;
}

function EditModal({ queue, onClose, onSave }: EditModalProps) {
  const [priority, setPriority] = useState(queue.priority);
  const [maxConcurrency, setMaxConcurrency] = useState(queue.maxConcurrency);
  const [strategy, setStrategy] = useState(queue.retryPolicies[0]?.strategy ?? 'exponential');
  const [baseDelay, setBaseDelay] = useState(queue.retryPolicies[0]?.baseDelayMs ?? 1000);
  const [maxDelay, setMaxDelay] = useState(queue.retryPolicies[0]?.maxDelayMs ?? 30000);
  const [maxAttempts, setMaxAttempts] = useState(queue.retryPolicies[0]?.maxAttempts ?? 3);
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      await api.patch(`/queues/${queue.id}`, {
        priority,
        maxConcurrency,
        retryPolicy: { strategy, baseDelayMs: baseDelay, maxDelayMs: maxDelay, maxAttempts },
      });
      onSave();
      onClose();
    } catch (e) {
      console.error(e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center animate-fade-in">
      <div className="bg-surface-50 border border-surface-300 border-2 rounded-2xl w-full max-w-md p-6 shadow-2xl animate-fade-in">
        <h3 className="text-lg font-semibold text-surface-900 mb-6">Edit Queue: <span className="text-brand-300">{queue.name}</span></h3>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-base text-surface-800 mb-1">Priority</label>
              <input type="number" className="input" value={priority} min={0} max={100} onChange={(e) => setPriority(+e.target.value)} />
            </div>
            <div>
              <label className="block text-base text-surface-800 mb-1">Max Concurrency</label>
              <input type="number" className="input" value={maxConcurrency} min={1} max={100} onChange={(e) => setMaxConcurrency(+e.target.value)} />
            </div>
          </div>

          <div className="pt-2 border-t-2 border-surface-200">
            <p className="text-base font-medium text-surface-900 mb-3">Retry Policy</p>
            <div className="space-y-3">
              <div>
                <label className="block text-base text-surface-800 mb-1">Strategy</label>
                <select className="input" value={strategy} onChange={(e) => setStrategy(e.target.value)}>
                  <option value="exponential">Exponential (with jitter)</option>
                  <option value="linear">Linear</option>
                  <option value="fixed">Fixed</option>
                </select>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-base text-surface-800 mb-1">Base Delay (ms)</label>
                  <input type="number" className="input" value={baseDelay} min={100} onChange={(e) => setBaseDelay(+e.target.value)} />
                </div>
                <div>
                  <label className="block text-base text-surface-800 mb-1">Max Delay (ms)</label>
                  <input type="number" className="input" value={maxDelay} min={100} onChange={(e) => setMaxDelay(+e.target.value)} />
                </div>
                <div>
                  <label className="block text-base text-surface-800 mb-1">Max Attempts</label>
                  <input type="number" className="input" value={maxAttempts} min={1} max={50} onChange={(e) => setMaxAttempts(+e.target.value)} />
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="flex gap-3 mt-6">
          <button onClick={onClose} className="btn-secondary flex-1">Cancel</button>
          <button onClick={handleSave} disabled={saving} className="btn-primary flex-1">
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function Queues() {
  const { selectedProject } = useStore();
  const [queues, setQueues] = useState<Queue[]>([]);
  const [loading, setLoading] = useState(true);
  const [editQueue, setEditQueue] = useState<Queue | null>(null);

  const fetchQueues = useCallback(async () => {
    if (!selectedProject) return;
    try {
      const { data } = await api.get(`/projects/${selectedProject.id}/queues`);
      setQueues(data.data);
    } catch {} finally { setLoading(false); }
  }, [selectedProject]);

  const { connected } = useSocket({
    projectId: selectedProject?.id,
    onQueueUpdate: () => fetchQueues(),
  });

  usePolling(fetchQueues, 5000, !connected);
  useEffect(() => { fetchQueues(); }, [fetchQueues]);

  const togglePause = async (queue: Queue) => {
    await api.post(`/queues/${queue.id}/${queue.isPaused ? 'resume' : 'pause'}`);
    fetchQueues();
  };

  if (loading) return (
    <div className="flex items-center justify-center h-64">
      <RefreshCw className="animate-spin text-brand-400" size={24} />
    </div>
  );

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-surface-900 mb-1">Queues</h1>
          <p className="text-surface-800 text-base">{queues.length} queues in {selectedProject?.name}</p>
        </div>
      </div>

      <div className="space-y-3">
        {queues.length === 0 && (
          <div className="card text-center py-16">
            <Layers size={40} className="text-surface-800/70 mx-auto mb-3" />
            <p className="text-surface-800">No queues yet. Create one from the API.</p>
          </div>
        )}
        {queues.map((queue) => {
          const policy = queue.retryPolicies[0];
          return (
            <div key={queue.id} className="card hover:border-surface-300 border-2 transition-colors">
              <div className="flex items-center gap-4">
                {/* Status dot */}
                <div className={`w-3 h-3 rounded-full flex-shrink-0 ${queue.isPaused ? 'bg-amber-400' : 'bg-green-400'}`} />

                {/* Queue info */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <h3 className="font-semibold text-surface-900">{queue.name}</h3>
                    {queue.isPaused && <StatusBadge status="paused" size="sm" />}
                  </div>
                  <div className="flex flex-wrap gap-4 text-base text-surface-800">
                    <span>Priority: <span className="text-surface-900">{queue.priority}</span></span>
                    <span>Concurrency: <span className="text-surface-900">{queue.maxConcurrency}</span></span>
                    <span>Jobs: <span className="text-surface-900">{queue._count.jobs}</span></span>
                    {policy && (
                      <span>Retry: <span className="text-surface-900 capitalize">{policy.strategy}</span> ×{policy.maxAttempts}</span>
                    )}
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => togglePause(queue)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-base font-medium transition-colors ${
                      queue.isPaused
                        ? 'bg-green-100 text-green-800 hover:bg-green-200'
                        : 'bg-amber-100 text-amber-800 hover:bg-amber-200'
                    }`}
                  >
                    {queue.isPaused ? <><Play size={12} /> Resume</> : <><Pause size={12} /> Pause</>}
                  </button>
                  <button
                    onClick={() => setEditQueue(queue)}
                    className="btn-secondary flex items-center gap-1.5 !px-3 !py-1.5 !text-base"
                  >
                    <Settings size={12} /> Edit
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {editQueue && (
        <EditModal queue={editQueue} onClose={() => setEditQueue(null)} onSave={fetchQueues} />
      )}
    </div>
  );
}

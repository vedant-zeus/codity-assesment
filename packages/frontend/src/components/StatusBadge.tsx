import React from 'react';

const STATUS_CONFIG: Record<string, { label: string; dot?: string }> = {
  queued:      { label: 'Queued',      dot: 'bg-slate-400' },
  scheduled:   { label: 'Scheduled',   dot: 'bg-indigo-400' },
  claimed:     { label: 'Claimed',     dot: 'bg-yellow-400' },
  running:     { label: 'Running',     dot: 'bg-blue-400 animate-pulse' },
  completed:   { label: 'Completed',   dot: 'bg-green-400' },
  failed:      { label: 'Failed',      dot: 'bg-red-400' },
  dead_letter: { label: 'Dead Letter', dot: 'bg-rose-500' },
  cancelled:   { label: 'Cancelled',   dot: 'bg-slate-600' },
  paused:      { label: 'Paused',      dot: 'bg-amber-400' },
  idle:        { label: 'Idle',        dot: 'bg-green-400' },
  busy:        { label: 'Busy',        dot: 'bg-yellow-400 animate-pulse' },
  offline:     { label: 'Offline',     dot: 'bg-slate-600' },
};

interface Props {
  status: string;
  size?: 'sm' | 'md';
}

export function StatusBadge({ status, size = 'md' }: Props) {
  const cfg = STATUS_CONFIG[status] ?? { label: status };
  const sizeClass = size === 'sm' ? 'text-base px-1.5 py-0.5' : 'text-base px-2 py-1';

  return (
    <span className={`badge status-${status} ${sizeClass}`}>
      {cfg.dot && <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} />}
      {cfg.label}
    </span>
  );
}

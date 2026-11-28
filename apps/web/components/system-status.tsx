'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchHealth } from '@/lib/api/health';

type RowState = 'checking' | 'connected' | 'unavailable';

function StatusRow({ label, state }: { label: string; state: RowState }) {
  const styles: Record<RowState, string> = {
    checking: 'bg-brand-lavender text-brand-violet',
    connected: 'bg-brand-mint text-slate-900',
    unavailable: 'bg-brand-lavender text-brand-indigo ring-2 ring-brand-indigo',
  };
  const text: Record<RowState, string> = {
    checking: 'Checking…',
    connected: 'Connected',
    unavailable: 'Unavailable',
  };
  return (
    <li className="flex items-center justify-between rounded-lg border border-brand-lavender px-4 py-3">
      <span className="font-medium">{label}</span>
      <span
        data-testid={`status-${label.toLowerCase()}`}
        className={`rounded-full px-3 py-1 text-sm font-semibold ${styles[state]}`}
      >
        {text[state]}
      </span>
    </li>
  );
}

export function SystemStatus() {
  const { data, isPending, isError } = useQuery({
    queryKey: ['health'],
    queryFn: () => fetchHealth(),
    retry: false,
  });

  const api: RowState = isPending ? 'checking' : isError ? 'unavailable' : 'connected';
  const database: RowState = isPending
    ? 'checking'
    : data?.checks.database === 'up'
      ? 'connected'
      : 'unavailable';

  return (
    <section aria-labelledby="system-status-heading" className="space-y-3">
      <h2 id="system-status-heading" className="text-sm font-semibold uppercase text-brand-sky">
        System status
      </h2>
      <ul className="space-y-2">
        <StatusRow label="Web" state="connected" />
        <StatusRow label="API" state={api} />
        <StatusRow label="Database" state={database} />
      </ul>
    </section>
  );
}

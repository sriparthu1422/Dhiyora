'use client';

import { Badge, Card, CardContent, CardHeader, CardTitle } from '@dhiyora/ui';
import { useQuery } from '@tanstack/react-query';
import { fetchHealth } from '@/lib/api/health';

type RowState = 'checking' | 'connected' | 'unavailable';

const BADGE: Record<RowState, { variant: 'info' | 'success' | 'error'; text: string }> = {
  checking: { variant: 'info', text: 'Checking…' },
  connected: { variant: 'success', text: 'Connected' },
  unavailable: { variant: 'error', text: 'Unavailable' },
};

function StatusRow({ label, state }: { label: string; state: RowState }) {
  return (
    <li className="flex items-center justify-between rounded-lg border border-border px-4 py-3">
      <span className="font-medium">{label}</span>
      <Badge variant={BADGE[state].variant} data-testid={`status-${label.toLowerCase()}`}>
        {BADGE[state].text}
      </Badge>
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
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Services</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="space-y-2">
          <StatusRow label="Web" state="connected" />
          <StatusRow label="API" state={api} />
          <StatusRow label="Database" state={database} />
        </ul>
      </CardContent>
    </Card>
  );
}

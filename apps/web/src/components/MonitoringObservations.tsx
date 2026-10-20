import { useQuery } from '@tanstack/react-query';
import { Alert, Stack, Typography } from '@mui/material';
import { api } from '../api/client';
import { formatDateTime } from '../lib/format';
export function MonitoringObservations({ kind, objectId }: { kind: string; objectId: number }) {
  const q = useQuery({ queryKey: ['monitoring-observations', kind, objectId], queryFn: async () => (await api.get<{ sourceName: string; observation: string; capturedAt: string; stale: boolean }[]>(`/integrations/observations/${kind}/${objectId}`)).data, enabled: ['switch', 'device'].includes(kind), refetchInterval: 60000 });
  if (!q.data?.length) return null;
  return <Stack spacing={1}>{q.data.map((r, i) => <Alert severity={r.stale ? 'warning' : 'info'} key={i}><Typography>{r.sourceName}: {r.observation}</Typography><Typography variant="caption">Abgerufen: {formatDateTime(r.capturedAt)}{r.stale ? ' · älter als 24 Stunden' : ''} · Externe Beobachtung; dokumentierter Status bleibt unverändert.</Typography></Alert>)}</Stack>;
}

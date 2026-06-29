import { useQuery } from '@tanstack/react-query';
import { Box, Chip, LinearProgress, Stack, Typography } from '@mui/material';
import { api } from '../api/client';
import type { AuditEntry } from '../types';

const ACTION_META: Record<string, { label: string; color: 'success' | 'info' | 'error' | 'default' }> = {
  CREATE: { label: 'Angelegt', color: 'success' },
  UPDATE: { label: 'Geändert', color: 'info' },
  DELETE: { label: 'Gelöscht', color: 'error' },
};

function formatValue(v: unknown): string {
  if (v === null || v === undefined) return '–';
  if (typeof v === 'object') return Array.isArray(v) ? `[${v.length}]` : '{…}';
  return String(v);
}

/** Geänderte Felder eines Eintrags kompakt darstellen (newValue, ohne interne Felder). */
function ChangedFields({ value }: { value: unknown }) {
  if (!value || typeof value !== 'object') return null;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([k]) => !['id', 'createdAt', 'updatedAt', 'tenantId'].includes(k));
  if (entries.length === 0) return null;
  return (
    <Box sx={{ pl: 1, mt: 0.25 }}>
      {entries.map(([k, v]) => (
        <Typography key={k} variant="caption" color="text.secondary" display="block">
          {k}: {formatValue(v)}
        </Typography>
      ))}
    </Box>
  );
}

/**
 * Änderungsverlauf eines Objekts (aus dem Auditlog). objectType = Controller-Name
 * (z.B. "Devices", "Outlets", "Racks", "Switches").
 */
export function HistoryPanel({ objectType, objectId }: { objectType: string; objectId: number | string }) {
  const { data, isLoading } = useQuery({
    queryKey: ['history', objectType, String(objectId)],
    queryFn: async () =>
      (await api.get<AuditEntry[]>('/audit/object', { params: { objectType, objectId } })).data,
  });

  if (isLoading) return <LinearProgress />;
  if (!data || data.length === 0) {
    return <Typography variant="body2" color="text.secondary">Keine Änderungen protokolliert.</Typography>;
  }

  return (
    <Stack spacing={1.5}>
      {data.map((e) => {
        const meta = ACTION_META[e.action] ?? { label: e.action, color: 'default' as const };
        return (
          <Box key={e.id} sx={{ borderLeft: '2px solid', borderColor: 'divider', pl: 1.5 }}>
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
              <Chip size="small" color={meta.color} label={meta.label} />
              <Typography variant="caption">{new Date(e.createdAt).toLocaleString()}</Typography>
              <Typography variant="caption" color="text.secondary">· {e.user?.name ?? 'System'}</Typography>
            </Stack>
            {e.action !== 'DELETE' && <ChangedFields value={e.newValue} />}
          </Box>
        );
      })}
    </Stack>
  );
}

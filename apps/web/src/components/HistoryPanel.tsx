import { useQuery } from '@tanstack/react-query';
import { Alert, Box, Chip, Skeleton, Stack, Typography } from '@mui/material';
import { api } from '../api/client';
import { queryKeys } from '../api/queries';
import { errorMessage, formatDateTime } from '../lib/format';
import { auditActionColor, auditActionLabel } from '../lib/labels';
import type { AuditEntry } from '../types';

function formatValue(v: unknown): string {
  if (v === null || v === undefined) return '–';
  if (typeof v === 'object') return Array.isArray(v) ? `[${v.length}]` : '{…}';
  return String(v);
}

/** Geänderte Felder eines Eintrags kompakt darstellen (newValue, ohne interne Felder). */
function ChangedFields({ value }: { value: unknown }) {
  if (!value || typeof value !== 'object') return null;
  const entries = Object.entries(value as Record<string, unknown>).filter(
    ([k]) => !['id', 'createdAt', 'updatedAt', 'tenantId'].includes(k),
  );
  if (entries.length === 0) return null;
  return (
    <Box sx={{ pl: 1, mt: 0.25 }}>
      {entries.map(([k, v]) => (
        <Typography
          key={k}
          variant="caption"
          sx={{
            color: 'text.secondary',
            display: 'block',
          }}
        >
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
  const { data, isLoading, isError, error } = useQuery({
    queryKey: queryKeys.audit.object(objectType, objectId),
    queryFn: async () => (await api.get<AuditEntry[]>('/audit/object', { params: { objectType, objectId } })).data,
  });

  if (isLoading) {
    return (
      <Stack spacing={1} aria-busy="true">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} variant="text" height={28} width={`${90 - i * 15}%`} />
        ))}
      </Stack>
    );
  }
  if (isError) {
    return <Alert severity="error">Verlauf konnte nicht geladen werden: {errorMessage(error)}</Alert>;
  }
  if (!data || data.length === 0) {
    return (
      <Typography
        variant="body2"
        sx={{
          color: 'text.secondary',
        }}
      >
        Keine Änderungen protokolliert.
      </Typography>
    );
  }

  return (
    <Stack spacing={1.5} component="ol" sx={{ listStyle: 'none', m: 0, p: 0 }}>
      {data.map((e) => (
        <Box key={e.id} component="li" sx={{ borderLeft: '2px solid', borderColor: 'divider', pl: 1.5 }}>
          <Stack
            direction="row"
            spacing={1}
            sx={{
              alignItems: 'center',
              flexWrap: 'wrap',
            }}
          >
            <Chip
              size="small"
              color={auditActionColor[e.action] ?? 'default'}
              label={auditActionLabel[e.action] ?? e.action}
            />
            <Typography variant="caption">{formatDateTime(e.createdAt)}</Typography>
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
              }}
            >
              · {e.user?.name ?? 'System'}
            </Typography>
          </Stack>
          {e.action !== 'DELETE' && <ChangedFields value={e.newValue} />}
        </Box>
      ))}
    </Stack>
  );
}

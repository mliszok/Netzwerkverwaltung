import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alert, Box, ButtonBase, Chip, Collapse, Skeleton, Stack, Typography } from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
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

export interface HistoryPanelProps {
  objectType: string;
  objectId: number | string;
  /**
   * Einklappbarer Modus: Das Panel bringt einen eigenen Kopf „Verlauf (n)" mit
   * und startet zu (`true`) oder offen (`false`). Ohne die Prop rendert es wie
   * bisher nur die Liste – die Überschrift setzt dann die Seite.
   */
  defaultCollapsed?: boolean;
}

/**
 * Änderungsverlauf eines Objekts (aus dem Auditlog). objectType = Controller-Name
 * (z.B. "Devices", "Outlets", "Racks", "Switches").
 */
export function HistoryPanel({ objectType, objectId, defaultCollapsed }: HistoryPanelProps) {
  const bodyId = useId();
  // Nur von Hand gesetzte Abweichung vom Standard – so springt der Zustand nicht,
  // wenn sich `defaultCollapsed` (z. B. durch Drehen des Geräts) ändert.
  const [openOverride, setOpenOverride] = useState<boolean | null>(null);
  const { data, isLoading, isError, error } = useQuery({
    queryKey: queryKeys.audit.object(objectType, objectId),
    queryFn: async () => (await api.get<AuditEntry[]>('/audit/object', { params: { objectType, objectId } })).data,
  });
  const list = <HistoryList data={data} isLoading={isLoading} isError={isError} error={error} />;

  if (defaultCollapsed === undefined) return list;

  const open = openOverride ?? !defaultCollapsed;
  const count = data?.length;
  return (
    <Box>
      <ButtonBase
        onClick={() => setOpenOverride(!open)}
        aria-expanded={open}
        aria-controls={bodyId}
        sx={{
          width: '100%',
          justifyContent: 'flex-start',
          gap: 1,
          textAlign: 'left',
          borderRadius: 1,
          mx: -1,
          px: 1,
          py: 0.5,
          '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
        }}
      >
        <ExpandMoreIcon
          fontSize="small"
          sx={{
            color: 'text.secondary',
            transform: open ? 'rotate(0deg)' : 'rotate(-90deg)',
            transition: 'transform .2s',
            '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
          }}
        />
        <Typography variant="h6" component="h2">
          Verlauf{' '}
          {count != null && (
            <Typography component="span" variant="body2" sx={{ color: 'text.secondary' }}>
              ({count})
            </Typography>
          )}
        </Typography>
      </ButtonBase>
      <Collapse in={open} id={bodyId}>
        <Box sx={{ pt: 1.5 }}>{list}</Box>
      </Collapse>
    </Box>
  );
}

/** Die eigentliche Liste (Lade-/Fehler-/Leerzustand + Einträge). */
function HistoryList({
  data,
  isLoading,
  isError,
  error,
}: {
  data: AuditEntry[] | undefined;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
}) {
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

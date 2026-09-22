import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Box, Button, Card, CardContent, Stack, Typography } from '@mui/material';
import { api } from '../../api/client';
import { queryKeys } from '../../api/queries';
import { errorMessage, formatDateTime } from '../../lib/format';
import { QueryState } from '../../components/QueryState';

interface RetentionStatus {
  retentionDays: number;
  total: number;
  oldestAt: string | null;
  lastPurge: { at: string; deleted: number } | null;
}

/** Tab „Audit" (Admin): Aufbewahrung des Änderungsprotokolls (Retention + manueller Purge). */
export default function AuditRetentionTab() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: queryKeys.audit.retention,
    queryFn: async () => (await api.get<RetentionStatus>('/audit/retention')).data,
  });
  const purge = useMutation({
    mutationFn: async () => (await api.post<{ deleted: number; retentionDays: number }>('/audit/purge')).data,
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.audit.retention }),
        qc.invalidateQueries({ queryKey: queryKeys.audit.all }),
      ]),
  });

  return (
    <Card sx={{ maxWidth: 640 }}>
      <CardContent>
        <Typography variant="h6" gutterBottom>
          Audit-Aufbewahrung
        </Typography>
        <QueryState query={q} inline>
          {(data) => (
            <Stack spacing={1.5} sx={{ mt: 1 }}>
              <Typography variant="body2">
                Aufbewahrungsfrist:{' '}
                <strong>{data.retentionDays > 0 ? `${data.retentionDays} Tage` : 'unbegrenzt'}</strong>
              </Typography>
              <Typography variant="body2">
                Einträge gesamt: <strong>{data.total}</strong>
              </Typography>
              <Typography variant="body2">
                Ältester Eintrag: <strong>{formatDateTime(data.oldestAt)}</strong>
              </Typography>
              <Typography variant="body2">
                Letzter Purge:{' '}
                <strong>
                  {data.lastPurge
                    ? `${formatDateTime(data.lastPurge.at)} (${data.lastPurge.deleted} gelöscht)`
                    : 'in dieser Laufzeit noch keiner'}
                </strong>
              </Typography>
              {purge.isError && <Alert severity="error">{errorMessage(purge.error)}</Alert>}
              {purge.isSuccess && (
                <Alert severity="success">
                  {purge.data.deleted} Einträge gelöscht (im Änderungsprotokoll vermerkt).
                </Alert>
              )}
              {data.retentionDays === 0 ? (
                <Alert severity="info">
                  Keine Aufbewahrungsfrist gesetzt – es werden keine Einträge automatisch gelöscht. Über die
                  Umgebungsvariable <code>AUDIT_RETENTION_DAYS</code> (z.&nbsp;B. 365) aktivierbar.
                </Alert>
              ) : (
                <Typography
                  variant="caption"
                  sx={{
                    color: 'text.secondary',
                  }}
                >
                  Der Purge läuft täglich automatisch (nachts). „Jetzt anwenden" startet ihn sofort.
                </Typography>
              )}
              <Box>
                <Button
                  variant="outlined"
                  onClick={() => purge.mutate()}
                  disabled={purge.isPending || data.retentionDays === 0}
                >
                  Jetzt anwenden
                </Button>
              </Box>
            </Stack>
          )}
        </QueryState>
      </CardContent>
    </Card>
  );
}

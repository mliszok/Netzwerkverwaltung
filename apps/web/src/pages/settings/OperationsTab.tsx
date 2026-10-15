import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  LinearProgress,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableRow,
  Typography,
} from '@mui/material';
import { api } from '../../api/client';
import { queryKeys } from '../../api/queries';
import { errorMessage, formatDateTime } from '../../lib/format';

interface HealthResult {
  status: 'ok' | 'degraded';
  db: 'up' | 'down';
  version: string;
  uptimeSeconds: number;
  timestamp: string;
}
interface MetricsSnapshot {
  since: string;
  uptimeSeconds: number;
  counters: Record<string, number>;
}
// Anzeige-Reihenfolge und -Beschriftung der Zähler (gruppiert).
const METRIC_GROUPS: { title: string; items: { key: string; label: string }[] }[] = [
  {
    title: 'Anmeldung',
    items: [
      { key: 'login_success', label: 'Erfolgreiche Anmeldungen' },
      { key: 'login_failure', label: 'Fehlgeschlagene Anmeldungen' },
    ],
  },
  {
    title: 'Topologie (SNMP)',
    items: [
      { key: 'snmp_scan', label: 'Topologie-Scans' },
      { key: 'snmp_scan_error', label: 'Scan-Fehler (Netzwerkgeräte)' },
    ],
  },
  {
    title: 'Import & Sicherung',
    items: [
      { key: 'import_run', label: 'CSV-Importe (echte Läufe)' },
      { key: 'import_error', label: 'CSV-Importfehler (Zeilen)' },
      { key: 'backup_export', label: 'Backup-Exporte' },
      { key: 'backup_import', label: 'Backup-Importe' },
    ],
  },
  {
    title: 'HTTP',
    items: [
      { key: 'http_requests_total', label: 'Anfragen gesamt' },
      { key: 'http_errors_total', label: 'Serverfehler (5xx)' },
    ],
  },
];

function formatUptime(seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const parts: string[] = [];
  if (d) parts.push(`${d} T`);
  if (h || d) parts.push(`${h} h`);
  parts.push(`${m} min`);
  return parts.join(' ');
}

/** Tab „Betrieb" (Admin): Health + Betriebsmetriken (Observability). */
export default function OperationsTab() {
  const qc = useQueryClient();
  const health = useQuery({
    queryKey: queryKeys.system.health,
    queryFn: async () => (await api.get<HealthResult>('/health')).data,
  });
  const metrics = useQuery({
    queryKey: queryKeys.system.metrics,
    queryFn: async () => (await api.get<MetricsSnapshot>('/health/metrics')).data,
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: queryKeys.system.health });
    qc.invalidateQueries({ queryKey: queryKeys.system.metrics });
  };

  return (
    <Stack spacing={2} sx={{ maxWidth: 640 }}>
      <Card>
        <CardContent>
          <Stack
            direction="row"
            sx={{
              justifyContent: 'space-between',
              alignItems: 'center',
              mb: 1,
            }}
          >
            <Typography variant="h6">Systemzustand</Typography>
            <Button size="small" onClick={refresh}>
              Aktualisieren
            </Button>
          </Stack>
          {health.isError && <Alert severity="error">{errorMessage(health.error)}</Alert>}
          {health.isLoading ? (
            <LinearProgress />
          ) : (
            health.data && (
              <Stack
                direction="row"
                spacing={1}
                useFlexGap
                sx={{
                  flexWrap: 'wrap',
                }}
              >
                <Chip
                  size="small"
                  color={health.data.status === 'ok' ? 'success' : 'error'}
                  label={`Status: ${health.data.status === 'ok' ? 'OK' : 'eingeschränkt'}`}
                />
                <Chip
                  size="small"
                  color={health.data.db === 'up' ? 'success' : 'error'}
                  label={`Datenbank: ${health.data.db === 'up' ? 'erreichbar' : 'nicht erreichbar'}`}
                />
                <Chip size="small" variant="outlined" label={`Laufzeit: ${formatUptime(health.data.uptimeSeconds)}`} />
                <Chip size="small" variant="outlined" label={`Version: ${health.data.version}`} />
              </Stack>
            )
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Typography variant="h6" gutterBottom>
            Betriebsmetriken
          </Typography>
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
              mb: 2,
            }}
          >
            Zähler seit dem letzten API-Start – nicht persistent, dienen der schnellen Betriebsübersicht.
          </Typography>
          {metrics.isError && <Alert severity="error">{errorMessage(metrics.error)}</Alert>}
          {metrics.isLoading ? (
            <LinearProgress />
          ) : (
            metrics.data && (
              <>
                <Typography
                  variant="caption"
                  sx={{
                    color: 'text.secondary',
                  }}
                >
                  Seit {formatDateTime(metrics.data.since)}
                </Typography>
                {METRIC_GROUPS.map((g) => (
                  <Box key={g.title} sx={{ mt: 2 }}>
                    <Typography
                      variant="subtitle2"
                      gutterBottom
                      sx={{
                        color: 'text.secondary',
                      }}
                    >
                      {g.title}
                    </Typography>
                    <Table size="small" aria-label={g.title}>
                      <TableBody>
                        {g.items.map((it) => (
                          <TableRow key={it.key}>
                            <TableCell sx={{ border: 0, py: 0.5 }}>{it.label}</TableCell>
                            <TableCell align="right" sx={{ border: 0, py: 0.5 }}>
                              <strong>{metrics.data!.counters[it.key] ?? 0}</strong>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </Box>
                ))}
              </>
            )
          )}
        </CardContent>
      </Card>
    </Stack>
  );
}

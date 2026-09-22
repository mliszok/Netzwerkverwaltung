import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  AlertTitle,
  Box,
  Button,
  Card,
  CardContent,
  List,
  ListItem,
  ListItemText,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import DownloadIcon from '@mui/icons-material/Download';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import { api } from '../../api/client';
import { queryKeys, useTenants } from '../../api/queries';
import { useTenant } from '../../store/tenant';
import { errorMessage, errorStatus, formatDateTime } from '../../lib/format';
import { downloadJson, today } from './password';

interface BackupPreview {
  valid: boolean;
  version?: number | null;
  tenantName?: string | null;
  exportedAt?: string | null;
  counts?: Record<string, number>;
  /** Befunde der Strukturprüfung („pfad: meldung"). */
  issues: string[];
}

/** Lesbare Bezeichnungen der Zähler in Vorschau und Import-Ergebnis. */
const COUNT_LABELS: Record<string, string> = {
  sites: 'Standorte',
  buildings: 'Gebäude',
  floors: 'Etagen',
  rooms: 'Räume',
  racks: 'Racks',
  rackDeviceCategories: 'Rack-Gerätekategorien',
  rackDevices: 'Rack-Geräte',
  vlans: 'VLANs',
  subnets: 'Subnetze',
  ipReservations: 'IP-Reservierungen',
  switches: 'Netzwerkknoten',
  ports: 'Ports',
  patchPanels: 'Patchfelder',
  patchPanelPorts: 'Patchfeld-Ports',
  outlets: 'Datendosen',
  devices: 'Geräte',
  patchPlans: 'Patchpläne',
  patchPlanItems: 'Patchplan-Positionen',
};
const countText = (counts?: Record<string, number>) =>
  Object.entries(counts ?? {})
    .filter(([, v]) => v > 0)
    .map(([k, v]) => `${v} ${COUNT_LABELS[k] ?? k}`)
    .join(', ');

/** Befunde aus einer 400-Antwort des Imports (`{ message, issues[] }`). */
function issuesFromError(e: unknown): string[] {
  const body = (e as { response?: { data?: { issues?: unknown } } }).response?.data;
  return errorStatus(e) === 400 && Array.isArray(body?.issues) ? (body!.issues as unknown[]).map(String) : [];
}

const MAX_ISSUES = 20;

/** Befundliste der Backup-Strukturprüfung (max. MAX_ISSUES Zeilen). */
function IssueList({ issues, severity }: { issues: string[]; severity: 'error' | 'warning' }) {
  return (
    <Alert severity={severity} sx={{ mt: 1 }}>
      <AlertTitle>{issues.length} Befund(e) in der Backup-Datei</AlertTitle>
      <List dense disablePadding sx={{ maxHeight: 220, overflow: 'auto' }}>
        {issues.slice(0, MAX_ISSUES).map((m, i) => (
          <ListItem key={i} disablePadding>
            <ListItemText
              primary={m}
              slotProps={{
                primary: { variant: 'body2' },
              }}
            />
          </ListItem>
        ))}
      </List>
      {issues.length > MAX_ISSUES && (
        <Typography variant="caption">… und {issues.length - MAX_ISSUES} weitere.</Typography>
      )}
    </Alert>
  );
}

/** Tab „Sicherung" (Admin): Mandanten-Backup als JSON exportieren / geführt importieren. */
export default function BackupTab() {
  const qc = useQueryClient();
  const reloadTenants = useTenant((s) => s.load);
  const { data: tenants } = useTenants();

  const [exportId, setExportId] = useState('');
  const [error, setError] = useState<string>();
  const [errorIssues, setErrorIssues] = useState<string[]>([]);
  const [info, setInfo] = useState<string>();
  const fileRef = useRef<HTMLInputElement>(null);
  // Geführter Import: erst Vorschau, dann bestätigen.
  const [preview, setPreview] = useState<{ backup: unknown; data: BackupPreview } | null>(null);

  const onPickFile = async (file: File) => {
    setError(undefined);
    setErrorIssues([]);
    setInfo(undefined);
    setPreview(null);
    try {
      const backup = JSON.parse(await file.text());
      const data = (await api.post<BackupPreview>('/backup/preview', { backup })).data;
      setPreview({ backup, data: { ...data, issues: data.issues ?? [] } });
    } catch (e) {
      setError(e instanceof SyntaxError ? 'Die Datei ist kein gültiges JSON.' : errorMessage(e));
      setErrorIssues(issuesFromError(e));
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const doExport = async () => {
    setError(undefined);
    setErrorIssues([]);
    setInfo(undefined);
    const id = exportId || (tenants?.[0] && String(tenants[0].id)) || '';
    if (!id) {
      setError('Kein Mandant ausgewählt.');
      return;
    }
    try {
      const { data } = await api.get<{ tenant: { name: string } }>(`/backup/tenant/${id}/export`);
      const tenantName = data.tenant?.name ?? `tenant-${id}`;
      const safe = tenantName.replace(/[^\w.-]+/g, '_');
      downloadJson(`backup-${safe}-${today()}.json`, data);
      setInfo(`Sicherung von „${tenantName}" heruntergeladen (der Export wird im Änderungsprotokoll vermerkt).`);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const importMut = useMutation({
    mutationFn: async (backup: unknown) =>
      (await api.post<{ name: string; counts: Record<string, number> }>('/backup/import', { backup })).data,
    onSuccess: async (res) => {
      setError(undefined);
      setErrorIssues([]);
      setPreview(null);
      setInfo(`Mandant „${res.name}" importiert (${countText(res.counts) || 'keine Datensätze'}).`);
      await qc.invalidateQueries({ queryKey: queryKeys.tenants.all });
      await reloadTenants();
    },
    onError: (e) => {
      setInfo(undefined);
      setError(errorMessage(e));
      setErrorIssues(issuesFromError(e));
    },
  });

  return (
    <Card sx={{ maxWidth: 640 }}>
      <CardContent>
        <Typography variant="h6" gutterBottom>
          Sicherung
        </Typography>
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
            mb: 2,
          }}
        >
          Exportiert bzw. importiert einen kompletten Mandanten als JSON-Datei (Standorte, Hardware, VLANs, Subnetze,
          IP-Reservierungen, Verkabelung, Patchpläne). Benutzer, Änderungsprotokoll und Rack-Fotos sind nicht enthalten.
          Ein Import legt stets einen <strong>neuen</strong> Mandanten an.
        </Typography>

        {error && (
          <Alert
            severity="error"
            sx={{ mb: 2 }}
            onClose={() => {
              setError(undefined);
              setErrorIssues([]);
            }}
            role="alert"
          >
            {error}
          </Alert>
        )}
        {errorIssues.length > 0 && (
          <Box sx={{ mb: 2 }}>
            <IssueList issues={errorIssues} severity="error" />
          </Box>
        )}
        {info && (
          <Alert severity="success" sx={{ mb: 2 }} onClose={() => setInfo(undefined)}>
            {info}
          </Alert>
        )}

        <Typography variant="subtitle2" sx={{ mb: 1 }}>
          Exportieren
        </Typography>
        <Stack direction="row" spacing={2} sx={{ mb: 3 }}>
          <TextField
            select
            size="small"
            label="Mandant"
            sx={{ minWidth: 220 }}
            value={exportId || (tenants?.[0] ? String(tenants[0].id) : '')}
            onChange={(e) => setExportId(e.target.value)}
          >
            {tenants?.map((t) => (
              <MenuItem key={t.id} value={String(t.id)}>
                {t.name}
              </MenuItem>
            ))}
          </TextField>
          <Button startIcon={<DownloadIcon />} variant="contained" onClick={doExport} disabled={!tenants?.length}>
            Exportieren
          </Button>
        </Stack>

        <Typography variant="subtitle2" sx={{ mb: 1 }}>
          Importieren
        </Typography>
        <Button startIcon={<UploadFileIcon />} disabled={importMut.isPending} onClick={() => fileRef.current?.click()}>
          Backup-Datei wählen
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          aria-label="Backup-Datei wählen"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onPickFile(f);
          }}
        />

        {preview && (
          <Box sx={{ mt: 2, p: 2, border: 1, borderColor: 'divider', borderRadius: 1 }}>
            <Typography variant="subtitle2" gutterBottom>
              Vorschau
            </Typography>
            <Typography variant="body2">
              Mandant: <strong>{preview.data.tenantName ?? '—'}</strong>
              {preview.data.version != null && ` · Version ${preview.data.version}`}
              {preview.data.exportedAt && ` · exportiert ${formatDateTime(preview.data.exportedAt)}`}
            </Typography>
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
                mt: 0.5,
              }}
            >
              {countText(preview.data.counts) || 'Keine Datensätze'}
            </Typography>
            {preview.data.issues.length > 0 && (
              <IssueList issues={preview.data.issues} severity={preview.data.valid ? 'warning' : 'error'} />
            )}
            <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
              <Button
                variant="contained"
                disabled={!preview.data.valid || importMut.isPending}
                onClick={() => importMut.mutate(preview.backup)}
              >
                {importMut.isPending ? 'Importiere …' : 'Als neuen Mandanten importieren'}
              </Button>
              <Button onClick={() => setPreview(null)} disabled={importMut.isPending}>
                Abbrechen
              </Button>
            </Stack>
          </Box>
        )}
      </CardContent>
    </Card>
  );
}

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
import { downloadExport } from '../../lib/download';
import { today } from './password';

interface BackupPreview {
  valid: boolean;
  version?: number | null;
  tenantName?: string | null;
  exportedAt?: string | null;
  counts?: Record<string, number>;
  /** Rack-Fotos im Archiv (`assignable` = einem Rack der Sicherung zuordenbar). */
  photos?: { total: number; assignable: number };
  /** Befunde der Strukturprüfung („pfad: meldung"). */
  issues: string[];
  /** Hinweise, die den Import nicht verhindern (übersprungene Archiv-Einträge). */
  notes?: string[];
}

/** Lesbare Bezeichnungen der Zähler in Vorschau und Import-Ergebnis. */
const COUNT_LABELS: Record<string, string> = {
  equipmentTypes: 'Gerätetypen', equipmentProfiles: 'Geräteprofile', equipmentEndpoints: 'Geräteanschlüsse', equipmentConnections: 'Geräteverbindungen',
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
  documentationRecords: 'Prüfstände', documentationEvents: 'Prüfereignisse', walkthroughDrafts: 'Begehungszwischenstände', savedViews: 'gespeicherte Ansichten', objectResources: 'Anhänge / Kabeldaten / Abgleichquellen', issueWorkflows: 'Hinweiszuständigkeiten', floorPlans: 'Etagenpläne', floorPlanAreas: 'Raumflächen',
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

/** Für Dateinamen entschärfter Mandantenname (wie serverseitig). */
const safeName = (name: string) => name.replace(/[^\w.-]+/g, '_');

/** Tab „Sicherung" (Admin): Mandanten-Backup als ZIP exportieren / geführt importieren. */
export default function BackupTab() {
  const qc = useQueryClient();
  const reloadTenants = useTenant((s) => s.load);
  const currentTenantId = useTenant((s) => s.currentId);
  const { data: tenants } = useTenants();

  // Export-Mandant: manuell gewählt hat Vorrang; sonst der aktive Mandant, damit
  // ein schneller Klick auf „Exportieren" nicht den falschen Mandanten sichert.
  // Abgeleitet statt per Effekt gesetzt – so folgt die Vorbelegung einem Wechsel
  // des aktiven Mandanten, solange der Nutzer das Feld nicht selbst angefasst hat.
  const [chosenExportId, setChosenExportId] = useState<string | null>(null);
  const preferredExportId = chosenExportId ?? (currentTenantId != null ? String(currentTenantId) : '');
  // Nur Werte aus der geladenen Liste anzeigen (sonst warnt das Select); Fallback erster Mandant.
  const exportId = tenants?.some((t) => String(t.id) === preferredExportId)
    ? preferredExportId
    : tenants?.[0]
      ? String(tenants[0].id)
      : '';
  const [error, setError] = useState<string>();
  const [exportBusy, setExportBusy] = useState(false);
  const [errorIssues, setErrorIssues] = useState<string[]>([]);
  const [info, setInfo] = useState<string>();
  const fileRef = useRef<HTMLInputElement>(null);
  // Geführter Import: erst Vorschau, dann bestätigen. Die gewählte Datei bleibt
  // erhalten – der Import lädt dieselbe Datei erneut hoch (das Archiv wird
  // bewusst nicht im Browser entpackt).
  const [preview, setPreview] = useState<{ file: File; data: BackupPreview } | null>(null);

  const onPickFile = async (file: File) => {
    if (file.size > 64 * 1024 * 1024) { setError("Die Sicherung ist größer als 64 MB. Bitte ein Datenbankbackup verwenden."); return; }
    setError(undefined);
    setErrorIssues([]);
    setInfo(undefined);
    setPreview(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const data = (await api.post<BackupPreview>('/backup/preview', form)).data;
      setPreview({ file, data: { ...data, issues: data.issues ?? [] } });
    } catch (e) {
      setError(errorMessage(e));
      setErrorIssues(issuesFromError(e));
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const doExport = async () => {
    if (exportBusy) return;
    setError(undefined);
    setErrorIssues([]);
    setInfo(undefined);
    const id = exportId;
    if (!id) {
      setError('Kein Mandant ausgewählt.');
      return;
    }
    const tenantName = tenants?.find((t) => String(t.id) === id)?.name ?? `tenant-${id}`;
    setExportBusy(true);
    try {
      // Antwort ist ein ZIP-Archiv (backup.json + Rack-Fotos), daher als Datei.
      await downloadExport(`/backup/tenant/${id}/export`, `backup-${safeName(tenantName)}-${today()}.zip`);
      setInfo(`Sicherung von „${tenantName}" heruntergeladen (der Export wird im Änderungsprotokoll vermerkt).`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setExportBusy(false);
    }
  };

  const importMut = useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return (
        await api.post<{
          name: string;
          counts: Record<string, number>;
          skipped?: Record<string, number>;
          photos?: { imported: number; skipped: number };
        }>('/backup/import', form)
      ).data;
    },
    onSuccess: async (res) => {
      setError(undefined);
      setErrorIssues([]);
      setPreview(null);
      const fotos = res.photos?.imported
        ? `, ${res.photos.imported} Rack-Foto(s)`
        : res.photos?.skipped
          ? ', keine Rack-Fotos'
          : '';
      const skipped = countText(res.skipped);
      setInfo(`Mandant „${res.name}" importiert (${countText(res.counts) || 'keine Datensätze'}${fotos}).${skipped ? ` Nicht zuordenbar oder nicht wiederherstellbar: ${skipped}.` : ''}`);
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
          Exportiert bzw. importiert einen kompletten Mandanten als ZIP-Archiv: <code>backup.json</code> (Standorte,
          Hardware, VLANs, Subnetze, IP-Reservierungen, Verkabelung, Patchpläne, Prüfverlauf, Begehungszwischenstände,
          Ansichten, Anhänge, Kabeldaten und Abgleichquellen) und die Rack-Fotos unter{' '}
          <code>photos/</code>. Benutzer und Änderungsprotokoll sind nicht enthalten. Ältere Sicherungen im reinen
          JSON-Format können weiterhin eingelesen werden. Ein Import legt stets einen <strong>neuen</strong> Mandanten
          an.
        </Typography>

        <Alert severity="info" sx={{ mb: 2 }}>
          <AlertTitle>Große Sicherungen und Systembackup</AlertTitle>
          Der Browserimport verarbeitet Dateien bis 64 MB. Größere Bestände sichert der Betrieb direkt aus PostgreSQL
          mit <code>pg_dump</code> und stellt sie mit <code>pg_restore</code> wieder her. Zusätzlich gehören Rack-Fotos,
          Konfiguration und der Verschlüsselungsschlüssel in die Systemsicherung. Die genaue Anleitung steht in
          <code> BACKUP.md</code> im Projekt. Ein Datenbankbackup enthält auch Benutzer und Auditdaten und ersetzt
          die gesamte Datenbank; der Mandantenimport hier legt einen neuen Mandanten an.
        </Alert>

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
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mb: 3, alignItems: 'flex-start' }}>
          <TextField
            select
            size="small"
            label="Mandant"
            sx={{ minWidth: 220 }}
            value={exportId}
            onChange={(e) => setChosenExportId(e.target.value)}
            helperText="Vorbelegt mit dem aktiven Mandanten."
          >
            {tenants?.map((t) => (
              <MenuItem key={t.id} value={String(t.id)}>
                {t.name}
              </MenuItem>
            ))}
          </TextField>
          <Button startIcon={<DownloadIcon />} variant="contained" onClick={doExport} disabled={exportBusy || !tenants?.length}>
            {exportBusy ? 'Export läuft …' : 'Exportieren'}
          </Button>
        </Stack>

        <Typography variant="subtitle2" sx={{ mb: 1 }}>
          Importieren
        </Typography>
        <Button startIcon={<UploadFileIcon />} disabled={importMut.isPending} onClick={() => fileRef.current?.click()}>
          Backup-Datei wählen (ZIP oder JSON)
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".zip,.json,application/zip,application/json"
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
              {preview.data.photos && preview.data.photos.total > 0 && (
                <>
                  {' · '}
                  {preview.data.photos.assignable} von {preview.data.photos.total} Rack-Foto(s) werden übernommen
                </>
              )}
            </Typography>
            {preview.data.issues.length > 0 && (
              <IssueList issues={preview.data.issues} severity={preview.data.valid ? 'warning' : 'error'} />
            )}
            {/* Hinweise (übersprungene Archiv-Einträge) verhindern den Import nicht. */}
            {(preview.data.notes?.length ?? 0) > 0 && (
              <Alert severity="info" sx={{ mt: 1 }}>
                <List dense disablePadding sx={{ maxHeight: 160, overflow: 'auto' }}>
                  {preview.data.notes!.slice(0, MAX_ISSUES).map((m, i) => (
                    <ListItem key={i} disablePadding>
                      <ListItemText primary={m} slotProps={{ primary: { variant: 'body2' } }} />
                    </ListItem>
                  ))}
                </List>
              </Alert>
            )}
            <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
              <Button
                variant="contained"
                disabled={!preview.data.valid || importMut.isPending}
                onClick={() => importMut.mutate(preview.file)}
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

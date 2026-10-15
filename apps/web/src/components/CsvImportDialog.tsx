import { useRef, useState, type ReactNode } from 'react';
import {
  Alert,
  AlertTitle,
  Box,
  Checkbox,
  FormControlLabel,
  MenuItem,
  Stack,
  TextField,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Link,
  List,
  ListItem,
  ListItemText,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import DownloadIcon from '@mui/icons-material/Download';
import { api } from '../api/client';
import { errorMessage } from '../lib/format';
import type { ImportMessage, ImportResult } from '../types';

export interface CsvImportDialogProps {
  open: boolean;
  onClose: () => void;
  /** Dialogtitel, z. B. „Geräte aus CSV importieren". */
  title: string;
  /** Import-Endpunkt (POST, Body `{ csv, dryRun: preview, columnMap: mapping, updateExisting, allowMissingRoom }`), z. B. `/import/devices`, `/import/outlets`, `/import/connections`. */
  endpoint: string;
  /** Vorlagen-Endpunkt (GET → `{ filename, csv }`), z. B. `/import/devices/template`. Ohne Angabe kein Vorlagen-Button. */
  templateEndpoint?: string;
  /** Kurzbeschreibung der erwarteten Spalten (unter dem Einleitungstext), z. B. „switch;port;patchfeld;panelport;dose;raum". */
  columnsHint?: ReactNode;
  /** Eigener Einleitungstext (ersetzt den Standardtext). */
  description?: ReactNode;
  /** Nach einem echten Import mit mindestens einer Änderung (nicht im Probelauf). */
  onImported?: (result: ImportResult) => void;
  /** @deprecated Alias für `endpoint` (ältere Aufrufer). */
  importPath?: string;
  /** @deprecated Alias für `templateEndpoint` (ältere Aufrufer). */
  templatePath?: string;
}

/** Zeilenangabe: `line` 0 ist eine Meldung für den gesamten Lauf. */
const lineLabel = (m: ImportMessage) => (m.line > 0 ? `Zeile ${m.line}: ` : 'Gesamt: ');

/**
 * Generischer CSV-Import-Dialog für alle Import-Endpunkte (Geräte, Datendosen,
 * Verbindungen …): lädt optional eine Vorlage herunter, liest eine CSV-Datei im
 * Browser ein und schickt sie als Text an den Endpunkt – wahlweise als Probelauf.
 *
 * Antwortformat (s. types.ts `ImportResult`): total/created/dryRun, errors[]/warnings[]
 * mit `line` (0 = Gesamtmeldung, z. B. abgebrochene Transaktion), auditIds[] und
 * – beim Verbindungs-Import – createdOutlets.
 *
 *   <CsvImportDialog open title="Verbindungen importieren" endpoint="/import/connections"
 *     templateEndpoint="/import/connections/template"
 *     columnsHint="switch;port;patchfeld;panelport;dose;raum" onImported={() => qc.invalidateQueries(...)} />
 */
export function CsvImportDialog({
  open,
  onClose,
  title,
  endpoint,
  templateEndpoint,
  columnsHint,
  description,
  onImported,
  importPath,
  templatePath,
}: CsvImportDialogProps) {
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));
  const postTo = endpoint || importPath || '';
  const templateFrom = templateEndpoint ?? templatePath;
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<ImportResult | null>(null);
  // Welcher Modus beim nächsten Dateidialog gilt: Probelauf oder echter Import.
  const [dryRun, setDryRun] = useState(true);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [columnMap, setColumnMap] = useState<Record<string, string>>({});
  const [updateExisting, setUpdateExisting] = useState(false);
  const [allowMissingRoom, setAllowMissingRoom] = useState(false);
  const fields = postTo.endsWith('/devices') ? ['id', 'name', 'type', 'typekey', 'equipmentvalues', 'ipaddress', 'macaddress', 'serialnumber', 'site', 'building', 'floor', 'room', 'roomid'] : postTo.endsWith('/outlets') ? ['label', 'raum', 'beschreibung'] : ['switch', 'port', 'patchfeld', 'panelport', 'dose', 'raum'];
  const headerOf = (csv: string) => {
    const delimiter = csv.split('\n')[0].includes(';') ? ';' : ',';
    const cells: string[] = []; let cell = ''; let quoted = false;
    for (let i = 0; i < csv.length; i++) { const c = csv[i]; if (c === '"') { if (quoted && csv[i + 1] === '"') { cell += c; i++; } else quoted = !quoted; } else if (!quoted && (c === delimiter || c === '\n' || c === '\r')) { cells.push(cell.trim().replace(/^\uFEFF/, '')); cell = ''; if (c !== delimiter) return cells; } else cell += c; }
    return [...cells, cell.trim()];
  };
  const exportMessages = () => {
    const escape = (s: string) => '"' + s.replace(/"/g, '""') + '"';
    const csv = 'Typ;Zeile;Meldung\n' + [...(result?.errors ?? []).map((m) => ['Fehler', m]), ...(result?.warnings ?? []).map((m) => ['Hinweis', m])].map(([kind, msg]) => { const m = msg as ImportMessage; return [kind as string, String(m.line), m.message].map(escape).join(';'); }).join('\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' })); const a = document.createElement('a'); a.href = url; a.download = 'import-meldungen.csv'; a.click(); URL.revokeObjectURL(url);
  };

  const reset = () => {
    setUpdateExisting(false);
    setAllowMissingRoom(false);
    setError(undefined);
    setResult(null);
    setBusy(false);
    setSelectedFile(null); setHeaders([]); setColumnMap({});
  };

  const pickFile = (asDryRun: boolean) => {
    setDryRun(asDryRun);
    fileRef.current?.click();
  };

  const downloadTemplate = async () => {
    if (!templateFrom) return;
    try {
      const { data } = await api.get<{ filename: string; csv: string }>(templateFrom);
      const url = URL.createObjectURL(new Blob([data.csv], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = data.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const onFile = async (file: File, preview = true, mapping = columnMap) => {
    setDryRun(preview);
    setError(undefined);
    setResult(null);
    setBusy(true);
    try {
      const csv = await file.text();
      const { data } = await api.post<ImportResult>(postTo, { csv, dryRun: preview, columnMap: mapping, updateExisting, allowMissingRoom });
      setResult(data);
      // Nur beim echten Import die übergeordneten Listen aktualisieren.
      if (!data.dryRun && (data.created > 0 || (data.updated ?? 0) > 0 || (data.createdOutlets ?? 0) > 0)) onImported?.(data);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const close = () => {
    reset();
    onClose();
  };

  // Gesamtmeldungen (line 0) getrennt und hervorgehoben anzeigen.
  const globalErrors = result?.errors.filter((m) => m.line === 0) ?? [];
  const rowErrors = result?.errors.filter((m) => m.line > 0) ?? [];
  const globalWarnings = result?.warnings.filter((m) => m.line === 0) ?? [];
  const rowWarnings = result?.warnings.filter((m) => m.line > 0) ?? [];

  return (
    <Dialog
      open={open}
      onClose={busy ? undefined : close}
      maxWidth="sm"
      fullWidth
      fullScreen={fullScreen}
      aria-labelledby="csv-import-title"
    >
      <DialogTitle id="csv-import-title">{title}</DialogTitle>
      <DialogContent>
        <Typography
          variant="body2"
          component="div"
          sx={{
            color: 'text.secondary',
            mb: columnsHint ? 1 : 2,
          }}
        >
          {description ?? (
            <>
              CSV-Datei mit Kopfzeile hochladen (Trennzeichen „;" oder „,"). Die Spaltenreihenfolge ist egal; unbekannte
              Spalten werden ignoriert.
              {templateFrom && (
                <>
                  {' '}
                  Bei Bedarf zuerst die{' '}
                  <Link component="button" type="button" onClick={downloadTemplate}>
                    Vorlage
                  </Link>{' '}
                  herunterladen.
                </>
              )}
            </>
          )}
        </Typography>
        {columnsHint && (
          <Typography
            variant="caption"
            component="div"
            sx={{
              color: 'text.secondary',
              mb: 2,
            }}
          >
            Spalten:{' '}
            <Box component="code" sx={{ fontFamily: 'monospace' }}>
              {columnsHint}
            </Box>
          </Typography>
        )}

        <Typography variant="body2" sx={{ mb: 2 }} aria-live="polite">Datei → Spaltenzuordnung → Vorschau → Ausführen → Ergebnis. Aktueller Schritt: {!selectedFile ? 'Datei wählen' : !result ? 'Spalten zuordnen und Vorschau prüfen' : result.dryRun ? 'Vorschau kontrollieren' : 'Import-Ergebnis'}</Typography>
        <Box sx={{ display: 'flex', gap: 1, mb: 2, flexWrap: 'wrap' }}>
          {templateFrom && (
            <Button startIcon={<DownloadIcon />} onClick={downloadTemplate} size="small">
              Vorlage herunterladen
            </Button>
          )}
          <Button startIcon={<UploadFileIcon />} size="small" disabled={busy} onClick={() => selectedFile ? void onFile(selectedFile) : pickFile(true)}>
            {busy && dryRun ? 'Prüfe …' : selectedFile ? 'Vorschau prüfen' : 'Datei wählen und prüfen'}
          </Button>
          <Button
            variant="contained"
            startIcon={<UploadFileIcon />}
            size="small"
            disabled={busy || !selectedFile || !result?.dryRun || result.errors.some((e) => e.line === 0)}
            onClick={() => selectedFile && void onFile(selectedFile, false)}
          >
            {busy && !dryRun ? 'Importiere …' : 'CSV-Datei importieren'}
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv,text/plain"
            hidden
            aria-label="CSV-Datei wählen"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void f.text().then((csv) => {
                const columns = headerOf(csv); const mapping = Object.fromEntries(fields.filter((field) => columns.some((h) => h.toLowerCase() === field)).map((field) => [field, columns.find((h) => h.toLowerCase() === field)!]));
                setSelectedFile(f); setHeaders(columns); setColumnMap(mapping); void onFile(f, true, mapping);
              });
            }}
          />
        </Box>

        {selectedFile && <Stack spacing={1} sx={{ mb: 2 }}>
          <Typography variant="body2">Datei: {selectedFile.name} · dieselbe Datei wird nach der Vorschau importiert.</Typography>
          <Button size="small" onClick={() => pickFile(true)} disabled={busy}>Andere Datei wählen</Button>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1 }}>
            {fields.map((field) => <TextField key={field} size="small" select label={'Spalte für ' + field} value={columnMap[field] ?? ''} disabled={busy} onChange={(e) => { setColumnMap((m) => { const next = { ...m }; if (e.target.value) next[field] = e.target.value; else delete next[field]; return next; }); setResult(null); }}><MenuItem value="">Automatisch / nicht angegeben</MenuItem>{headers.map((h) => <MenuItem key={h} value={h}>{h}</MenuItem>)}</TextField>)}
          </Box>
          {postTo.endsWith('/devices') && <><FormControlLabel control={<Checkbox checked={updateExisting} disabled={busy} onChange={(e) => { setUpdateExisting(e.target.checked); setResult(null); }} />} label="Eindeutig erkannte Geräte aktualisieren (sonst überspringen)" /><FormControlLabel control={<Checkbox checked={allowMissingRoom} disabled={busy} onChange={(e) => { setAllowMissingRoom(e.target.checked); setResult(null); }} />} label="Nicht zuordenbare Räume ausdrücklich ohne Raum importieren" /></>}
        </Stack>}
        {error && (
          <Alert severity="error" sx={{ mb: 2 }} role="alert">
            {error}
          </Alert>
        )}

        {result && (
          <Box>
            <Typography variant="body2">Neu: {result.created} · Aktualisiert: {result.updated ?? 0} · Übersprungen: {result.skipped ?? 0} · Konflikte: {result.errors.length}</Typography>
            {(result.errors.length > 0 || result.warnings.length > 0) && <Button startIcon={<DownloadIcon />} onClick={exportMessages}>Meldungen herunterladen</Button>}
            <Alert severity={result.errors.length > 0 ? 'warning' : result.dryRun ? 'info' : 'success'} sx={{ mb: 1 }}>
              {result.dryRun
                ? `Probelauf: ${result.created + (result.updated ?? 0)} von ${result.total} Zeilen würden übernommen`
                : `${result.created + (result.updated ?? 0)} von ${result.total} Zeilen übernommen`}
              {result.errors.length > 0 ? `, ${result.errors.length} Fehler` : ''}
              {result.warnings.length > 0 ? `, ${result.warnings.length} Hinweis(e)` : ''}.
              {result.createdOutlets != null && result.createdOutlets > 0
                ? ` ${result.dryRun ? 'Dabei würden' : 'Dabei wurden'} ${result.createdOutlets} Datendose(n) neu angelegt.`
                : ''}
              {result.dryRun ? ' Es wurde nichts geändert.' : ''}
            </Alert>
            {globalErrors.map((m, i) => (
              <Alert key={`ge${i}`} severity="error" sx={{ mb: 1 }}>
                <AlertTitle>Import abgebrochen</AlertTitle>
                {m.message}
              </Alert>
            ))}
            {globalWarnings.map((m, i) => (
              <Alert key={`gw${i}`} severity="warning" sx={{ mb: 1 }}>
                {m.message}
              </Alert>
            ))}
            {(rowErrors.length > 0 || rowWarnings.length > 0) && (
              <List dense sx={{ maxHeight: 260, overflow: 'auto' }} aria-label="Meldungen je Zeile">
                {rowErrors.map((m, i) => (
                  <ListItem key={`e${i}`} disablePadding>
                    <ListItemText
                      primary={`${lineLabel(m)}${m.message}`}
                      slotProps={{
                        primary: { color: 'error', variant: 'body2' },
                      }}
                    />
                  </ListItem>
                ))}
                {rowWarnings.map((m, i) => (
                  <ListItem key={`w${i}`} disablePadding>
                    <ListItemText
                      primary={`${lineLabel(m)}${m.message}`}
                      slotProps={{
                        primary: { color: 'warning.main', variant: 'body2' },
                      }}
                    />
                  </ListItem>
                ))}
              </List>
            )}
            {!result.dryRun && (result.auditIds?.length ?? 0) > 0 && (
              <Typography
                variant="caption"
                sx={{
                  color: 'text.secondary',
                  display: 'block',
                  mt: 1,
                }}
              >
                {result.auditIds!.length} Objekt(e) angelegt bzw. geändert – Einzelheiten im Änderungsprotokoll.
              </Typography>
            )}
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={busy}>
          Schließen
        </Button>
      </DialogActions>
    </Dialog>
  );
}

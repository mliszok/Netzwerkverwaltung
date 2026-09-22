import { useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import DownloadIcon from '@mui/icons-material/Download';
import PlaylistAddCheckIcon from '@mui/icons-material/PlaylistAddCheck';
import { api } from '../../api/client';
import { errorMessage } from '../../lib/format';
import { toast } from '../../lib/toast';

/** Antwort von POST /import/outlets (lokal, bis types.ts erweitert ist). `line: 0` = Gesamtlauf. */
export interface OutletImportResult {
  total: number;
  created: number;
  dryRun: boolean;
  errors: { line: number; message: string }[];
  warnings: { line: number; message: string }[];
  auditIds: string[];
}

const IMPORT_PATH = '/import/outlets';
const TEMPLATE_PATH = '/import/outlets/template';

const lineLabel = (line: number) => (line === 0 ? 'Gesamt' : `Zeile ${line}`);

/**
 * CSV-Import für Datendosen (`label;raum;beschreibung`): Vorlage herunterladen
 * (GET), Datei wählen oder Text einfügen, Probelauf (nichts wird angelegt) und
 * anschließend Import. Fehler mit `line: 0` betreffen den ganzen Lauf.
 */
export function OutletImportDialog({
  open,
  onClose,
  onImported,
}: {
  open: boolean;
  onClose: () => void;
  /** Nach erfolgreichem (echtem) Import mit mindestens einer neuen Datendose. */
  onImported: () => void;
}) {
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));
  const fileRef = useRef<HTMLInputElement>(null);
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState<string>();
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<OutletImportResult | null>(null);

  const reset = () => {
    setCsv('');
    setFileName(undefined);
    setError(undefined);
    setResult(null);
  };
  const close = () => {
    reset();
    onClose();
  };

  const downloadTemplate = async () => {
    try {
      const { data } = await api.get<{ filename: string; csv: string }>(TEMPLATE_PATH);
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

  const onFile = async (file: File) => {
    setError(undefined);
    setResult(null);
    try {
      setCsv(await file.text());
      setFileName(file.name);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const run = useMutation({
    mutationFn: async (dryRun: boolean) => (await api.post<OutletImportResult>(IMPORT_PATH, { csv, dryRun })).data,
    onSuccess: (data) => {
      setError(undefined);
      setResult(data);
      if (!data.dryRun && data.created > 0) {
        toast.success(`${data.created} Datendose(n) importiert.`);
        onImported();
      }
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const start = (dryRun: boolean) => {
    if (!csv.trim()) {
      setError('Bitte eine CSV-Datei wählen oder CSV-Text einfügen.');
      return;
    }
    run.mutate(dryRun);
  };
  const busy = run.isPending;
  const issues = result
    ? [
        ...result.errors.map((e) => ({ ...e, kind: 'error' as const })),
        ...result.warnings.map((w) => ({ ...w, kind: 'warning' as const })),
      ].sort((a, b) => a.line - b.line)
    : [];

  return (
    <Dialog
      open={open}
      onClose={busy ? undefined : close}
      maxWidth="md"
      fullWidth
      fullScreen={fullScreen}
      aria-labelledby="outlet-import-title"
    >
      <DialogTitle id="outlet-import-title">Datendosen importieren (CSV)</DialogTitle>
      <DialogContent>
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
            mb: 2,
          }}
        >
          Kopfzeile <code>label;raum;beschreibung</code> (Semikolon-getrennt; Aliasse „bezeichnung", „room",
          „description"). Der Raum wird über seinen Namen gefunden – bei mehrdeutigen Namen bitte Gebäude/Etage
          ergänzen, z. B. „Raum 101 (Haus A, 1. OG)". Ohne Raum wird die Datendose ohne Raum angelegt. Doppelte
          Bezeichnungen im selben Raum werden abgewiesen. Empfehlung: erst Probelauf.
        </Typography>
        {error && (
          <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(undefined)}>
            {error}
          </Alert>
        )}

        <Stack
          direction="row"
          spacing={1}
          useFlexGap
          sx={{
            flexWrap: 'wrap',
            mb: 2,
          }}
        >
          <Button startIcon={<DownloadIcon />} size="small" onClick={downloadTemplate}>
            Vorlage herunterladen
          </Button>
          <Button startIcon={<UploadFileIcon />} size="small" disabled={busy} onClick={() => fileRef.current?.click()}>
            CSV-Datei wählen
          </Button>
          {fileName && (
            <Chip
              size="small"
              label={fileName}
              onDelete={() => {
                setCsv('');
                setFileName(undefined);
                setResult(null);
              }}
            />
          )}
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv,text/plain"
            hidden
            aria-label="CSV-Datei"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void onFile(f);
            }}
          />
        </Stack>

        <TextField
          label="CSV-Inhalt"
          value={csv}
          multiline
          minRows={6}
          maxRows={14}
          fullWidth
          placeholder={'label;raum;beschreibung\nD-101-01;Raum 101;Dose links neben der Tür'}
          onChange={(e) => {
            setCsv(e.target.value);
            setResult(null);
          }}
          helperText="Dateiinhalt – hier auch direkt einfügbar oder korrigierbar"
          slotProps={{
            htmlInput: {
              spellCheck: false,
              style: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 13 },
            },
          }}
        />

        {result && (
          <Box sx={{ mt: 2 }}>
            <Alert severity={result.errors.length > 0 ? 'warning' : result.dryRun ? 'info' : 'success'} sx={{ mb: 1 }}>
              {result.dryRun
                ? `Probelauf: ${result.created} von ${result.total} Zeile(n) würden importiert`
                : `${result.created} von ${result.total} Zeile(n) importiert`}
              {result.errors.length > 0 ? `, ${result.errors.length} Fehler` : ''}
              {result.warnings.length > 0 ? `, ${result.warnings.length} Hinweis(e)` : ''}.
              {result.dryRun ? ' Es wurde nichts angelegt.' : ''}
              {!result.dryRun && result.errors.length > 0 && result.created === 0
                ? ' Fehlerhafte Läufe werden komplett verworfen – bitte korrigieren und erneut importieren.'
                : ''}
            </Alert>
            {issues.length > 0 && (
              <Box sx={{ maxHeight: 260, overflow: 'auto' }}>
                <Table size="small" stickyHeader aria-label="Meldungen des Imports">
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ width: 100 }}>Zeile</TableCell>
                      <TableCell sx={{ width: 110 }}>Art</TableCell>
                      <TableCell>Meldung</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {issues.map((i, k) => (
                      <TableRow key={k}>
                        <TableCell>{lineLabel(i.line)}</TableCell>
                        <TableCell>
                          <Chip
                            size="small"
                            label={i.kind === 'error' ? 'Fehler' : 'Hinweis'}
                            color={i.kind === 'error' ? 'error' : 'warning'}
                            variant="outlined"
                          />
                        </TableCell>
                        <TableCell>{i.message}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Box>
            )}
          </Box>
        )}
      </DialogContent>
      <DialogActions sx={{ gap: 1, px: 3, pb: 2 }}>
        <Button onClick={close} disabled={busy}>
          Schließen
        </Button>
        <Box sx={{ flex: 1 }} />
        <Button startIcon={<PlaylistAddCheckIcon />} disabled={busy || !csv.trim()} onClick={() => start(true)}>
          {busy && run.variables === true ? 'Prüfe …' : 'Probelauf'}
        </Button>
        <Button
          variant="contained"
          startIcon={<UploadFileIcon />}
          disabled={busy || !csv.trim()}
          onClick={() => start(false)}
        >
          {busy && run.variables === false ? 'Importiere …' : 'Importieren'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

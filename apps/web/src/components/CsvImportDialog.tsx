import { useRef, useState } from 'react';
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Link, List, ListItem,
  ListItemText, Typography,
} from '@mui/material';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import DownloadIcon from '@mui/icons-material/Download';
import { api } from '../api/client';
import { errorMessage } from '../lib/format';
import type { ImportResult } from '../types';

/**
 * Generischer CSV-Import-Dialog: lädt eine Vorlage herunter, liest eine
 * CSV-Datei im Browser ein und schickt sie als Text an den Import-Endpunkt.
 */
export function CsvImportDialog({
  open, onClose, title, importPath, templatePath, onImported,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  importPath: string; // z.B. /import/devices
  templatePath: string; // z.B. /import/devices/template
  onImported: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<ImportResult | null>(null);
  // Welcher Modus beim nächsten Dateidialog gilt: Probelauf oder echter Import.
  const [dryRun, setDryRun] = useState(false);

  const reset = () => { setError(undefined); setResult(null); setBusy(false); };

  const pickFile = (asDryRun: boolean) => { setDryRun(asDryRun); fileRef.current?.click(); };

  const downloadTemplate = async () => {
    try {
      const { data } = await api.post<{ filename: string; csv: string }>(templatePath, {});
      const url = URL.createObjectURL(new Blob([data.csv], { type: 'text/csv' }));
      const a = document.createElement('a');
      a.href = url; a.download = data.filename;
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const onFile = async (file: File) => {
    setError(undefined);
    setResult(null);
    setBusy(true);
    try {
      const csv = await file.text();
      const { data } = await api.post<ImportResult>(importPath, { csv, dryRun });
      setResult(data);
      // Nur beim echten Import die übergeordnete Liste aktualisieren.
      if (!data.dryRun && data.created > 0) onImported();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const close = () => { reset(); onClose(); };

  return (
    <Dialog open={open} onClose={close} maxWidth="sm" fullWidth>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          CSV-Datei mit Kopfzeile hochladen. Die Spaltenreihenfolge ist egal; unbekannte Spalten
          werden ignoriert. Lade dir bei Bedarf zuerst die{' '}
          <Link component="button" type="button" onClick={downloadTemplate}>Vorlage</Link> herunter.
        </Typography>

        <Box sx={{ display: 'flex', gap: 1, mb: 2 }}>
          <Button startIcon={<DownloadIcon />} onClick={downloadTemplate} size="small">
            Vorlage herunterladen
          </Button>
          <Button
            startIcon={<UploadFileIcon />}
            size="small"
            disabled={busy}
            onClick={() => pickFile(true)}
          >
            {busy && dryRun ? 'Prüfe …' : 'Probelauf (Vorschau)'}
          </Button>
          <Button
            variant="contained"
            startIcon={<UploadFileIcon />}
            size="small"
            disabled={busy}
            onClick={() => pickFile(false)}
          >
            {busy && !dryRun ? 'Importiere …' : 'CSV-Datei importieren'}
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            hidden
            onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); }}
          />
        </Box>

        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

        {result && (
          <Box>
            <Alert severity={result.errors.length > 0 ? 'warning' : (result.dryRun ? 'info' : 'success')} sx={{ mb: 1 }}>
              {result.dryRun
                ? `Probelauf: ${result.created} von ${result.total} Zeilen würden importiert`
                : `${result.created} von ${result.total} Zeilen importiert`}
              {result.errors.length > 0 ? `, ${result.errors.length} Fehler` : ''}
              {result.warnings.length > 0 ? `, ${result.warnings.length} Hinweis(e)` : ''}.
              {result.dryRun ? ' Es wurde nichts angelegt.' : ''}
            </Alert>
            {(result.errors.length > 0 || result.warnings.length > 0) && (
              <List dense sx={{ maxHeight: 220, overflow: 'auto' }}>
                {result.errors.map((e, i) => (
                  <ListItem key={`e${i}`} disablePadding>
                    <ListItemText
                      primaryTypographyProps={{ color: 'error', variant: 'body2' }}
                      primary={`Zeile ${e.line}: ${e.message}`}
                    />
                  </ListItem>
                ))}
                {result.warnings.map((w, i) => (
                  <ListItem key={`w${i}`} disablePadding>
                    <ListItemText
                      primaryTypographyProps={{ color: 'warning.main', variant: 'body2' }}
                      primary={`Zeile ${w.line}: ${w.message}`}
                    />
                  </ListItem>
                ))}
              </List>
            )}
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={close}>Schließen</Button>
      </DialogActions>
    </Dialog>
  );
}

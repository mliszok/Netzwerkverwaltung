import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Box,
  Alert,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  GlobalStyles,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import PrintIcon from '@mui/icons-material/Print';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';

export interface QrLabel {
  id: string | number;
  title: string;
  sub?: string;
  /** Pfad zur Detailseite, z.B. /outlets/12 – wird zur absoluten URL erweitert. */
  path: string;
}

// Nur der Etikettenbereich wird gedruckt; der Rest der Seite wird ausgeblendet.
const printStyles = (
  <GlobalStyles
    styles={{
      '@media print': {
        'body *': { visibility: 'hidden' },
        '.qr-print-area, .qr-print-area *': { visibility: 'visible' },
        '.qr-print-area': { position: 'absolute', left: 0, top: 0, width: '100%' },
        '.qr-no-print': { display: 'none !important' },
      },
    }}
  />
);

/**
 * Druckdialog für QR-Etiketten. Die Etiketten sind bewusst schwarz auf weiß
 * (Papier), unabhängig vom App-Farbmodus.
 */
export function QrLabelsDialog({
  open,
  onClose,
  title,
  labels,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  labels: QrLabel[];
}) {
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const base = useQuery({ queryKey: ['label-base'], queryFn: async () => (await api.get<{ url: string }>('/search/label-base')).data, enabled: open });
  const labelUrl = (path: string) => {
    const url = new URL('/go', base.data?.url || origin);
    url.searchParams.set('path', path);
    return url.toString();
  };
  // Auswahl, welche Etiketten gedruckt werden (standardmäßig alle).
  const [selected, setSelected] = useState<Set<string>>(new Set());

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Auswahl beim Öffnen auf alle Etiketten setzen; der Dialog bleibt gemountet
    if (open) setSelected(new Set(labels.map((l) => String(l.id))));
  }, [open, labels]);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const allSelected = labels.length > 0 && selected.size === labels.length;
  const setAll = (on: boolean) => setSelected(on ? new Set(labels.map((l) => String(l.id))) : new Set());

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="md"
      fullWidth
      fullScreen={fullScreen}
      aria-labelledby="qr-dialog-title"
    >
      {printStyles}
      <DialogTitle id="qr-dialog-title" className="qr-no-print">
        {title}
      </DialogTitle>
      <DialogContent dividers>
        {base.isError && <Alert severity="error">Etikettenadresse konnte nicht geladen werden.<Button onClick={() => void base.refetch()}>Erneut versuchen</Button></Alert>}
        <Box className="qr-no-print" sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
          <Button size="small" onClick={() => setAll(!allSelected)}>
            {allSelected ? 'Keine auswählen' : 'Alle auswählen'}
          </Button>
          <Typography
            variant="body2"
            aria-live="polite"
            sx={{
              color: 'text.secondary',
            }}
          >
            {selected.size} von {labels.length} ausgewählt
          </Typography>
        </Box>
        <Box
          className="qr-print-area"
          sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, justifyContent: 'flex-start' }}
        >
          {labels.map((l) => {
            const id = String(l.id);
            const isSel = selected.has(id);
            return (
              <Box
                key={l.id}
                className={isSel ? undefined : 'qr-no-print'}
                sx={{
                  position: 'relative',
                  width: 150,
                  p: 1,
                  border: '1px solid',
                  borderColor: 'divider',
                  borderRadius: 1,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  textAlign: 'center',
                  // Etikettenfarben = Papier (schwarz auf weiß), bewusst nicht themeabhängig.
                  bgcolor: '#fff',
                  color: '#000',
                  breakInside: 'avoid',
                  opacity: isSel ? 1 : 0.45,
                }}
              >
                <Checkbox
                  className="qr-no-print"
                  size="small"
                  checked={isSel}
                  onChange={() => toggle(id)}
                  sx={{ position: 'absolute', top: 2, right: 2, p: 0.25 }}
                  slotProps={{
                    input: { 'aria-label': `Etikett ${l.title} drucken` },
                  }}
                />
                <QRCodeSVG value={labelUrl(l.path)} size={104} level="M" aria-label={`QR-Code für ${l.title}`} />
                <Typography
                  variant="caption"
                  sx={{ fontWeight: 700, mt: 0.5, lineHeight: 1.15, wordBreak: 'break-word' }}
                >
                  {l.title}
                </Typography>
                {l.sub && (
                  <Typography variant="caption" sx={{ fontSize: 10, color: '#555', wordBreak: 'break-word' }}>
                    {l.sub}
                  </Typography>
                )}
              </Box>
            );
          })}
        </Box>
      </DialogContent>
      <DialogActions className="qr-no-print">
        <Button onClick={onClose}>Schließen</Button>
        <Button
          variant="contained"
          startIcon={<PrintIcon />}
          onClick={() => window.print()}
          disabled={selected.size === 0 || !base.isSuccess}
        >
          Drucken ({selected.size})
        </Button>
      </DialogActions>
    </Dialog>
  );
}

import { QRCodeSVG } from 'qrcode.react';
import {
  Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, GlobalStyles, Typography,
} from '@mui/material';
import PrintIcon from '@mui/icons-material/Print';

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

export function QrLabelsDialog({
  open, onClose, title, labels,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  labels: QrLabel[];
}) {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      {printStyles}
      <DialogTitle className="qr-no-print">{title}</DialogTitle>
      <DialogContent dividers>
        <Box
          className="qr-print-area"
          sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, justifyContent: 'flex-start' }}
        >
          {labels.map((l) => (
            <Box
              key={l.id}
              sx={{
                width: 150, p: 1, border: '1px solid', borderColor: 'divider', borderRadius: 1,
                display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center',
                bgcolor: '#fff', color: '#000', breakInside: 'avoid',
              }}
            >
              <QRCodeSVG value={`${origin}${l.path}`} size={104} level="M" />
              <Typography variant="caption" sx={{ fontWeight: 700, mt: 0.5, lineHeight: 1.15, wordBreak: 'break-word' }}>
                {l.title}
              </Typography>
              {l.sub && (
                <Typography variant="caption" sx={{ fontSize: 10, color: '#555', wordBreak: 'break-word' }}>
                  {l.sub}
                </Typography>
              )}
            </Box>
          ))}
        </Box>
      </DialogContent>
      <DialogActions className="qr-no-print">
        <Button onClick={onClose}>Schließen</Button>
        <Button variant="contained" startIcon={<PrintIcon />} onClick={() => window.print()} disabled={labels.length === 0}>
          Drucken
        </Button>
      </DialogActions>
    </Dialog>
  );
}

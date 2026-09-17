import type { FormEvent, ReactNode } from 'react';
import {
  Dialog, DialogTitle, DialogContent, DialogActions, Button, Alert, CircularProgress, Box,
  useMediaQuery, useTheme, type Breakpoint,
} from '@mui/material';

interface FormDialogProps {
  open: boolean;
  title: string;
  onSubmit: () => Promise<void> | void;
  onCancel: () => void;
  loading?: boolean;
  error?: string;
  children: ReactNode;
  submitLabel?: string;
  cancelLabel?: string;
  /** Dialogbreite (Standard `sm`). */
  maxWidth?: Breakpoint;
  /** Weitere Aktionen links neben „Abbrechen" (z. B. Löschen). */
  secondaryActions?: ReactNode;
  /** Absenden-Button ausblenden (reine Anzeige-Dialoge). */
  hideSubmit?: boolean;
}

/**
 * Formular-Dialog: rendert ein echtes `<form>`, d. h. Enter in einem Textfeld
 * sendet ab (mehrzeilige Felder ausgenommen), der Speichern-Button ist
 * `type="submit"`. Unter `sm` wird der Dialog bildschirmfüllend.
 *
 * Hinweis für Aufrufer: Buttons im Inhalt sind bei MUI standardmäßig
 * `type="button"` und lösen kein Absenden aus. Verschachtelte FormDialogs
 * (z. B. „+ Raum anlegen" im RoomPicker) stoppen die Ereignis-Weitergabe selbst.
 */
export function FormDialog({
  open, title, onSubmit, onCancel, loading = false, error, children,
  submitLabel = 'Speichern', cancelLabel = 'Abbrechen', maxWidth = 'sm', secondaryActions, hideSubmit = false,
}: FormDialogProps) {
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // React reicht Submit-Events durch Portale an äußere Formulare weiter – hier stoppen.
    e.stopPropagation();
    if (!loading) void onSubmit();
  };

  return (
    <Dialog
      open={open}
      onClose={loading ? undefined : onCancel}
      maxWidth={maxWidth}
      fullWidth
      fullScreen={fullScreen}
      PaperProps={{ component: 'form', onSubmit: handleSubmit, noValidate: true }}
      aria-labelledby="form-dialog-title"
    >
      <DialogTitle id="form-dialog-title">{title}</DialogTitle>
      <DialogContent sx={{ pt: 2 }}>
        {error && <Alert severity="error" sx={{ mb: 2 }} role="alert">{error}</Alert>}
        {children}
      </DialogContent>
      <DialogActions sx={{ gap: 1, px: 3, pb: 2 }}>
        {secondaryActions}
        <Box sx={{ flex: 1 }} />
        <Button type="button" onClick={onCancel} disabled={loading}>{cancelLabel}</Button>
        {!hideSubmit && (
          <Box sx={{ position: 'relative', display: 'inline-block' }}>
            <Button type="submit" variant="contained" disabled={loading}>
              {submitLabel}
            </Button>
            {loading && (
              <CircularProgress
                size={24}
                sx={{
                  position: 'absolute',
                  top: '50%',
                  left: '50%',
                  marginTop: '-12px',
                  marginLeft: '-12px',
                }}
              />
            )}
          </Box>
        )}
      </DialogActions>
    </Dialog>
  );
}

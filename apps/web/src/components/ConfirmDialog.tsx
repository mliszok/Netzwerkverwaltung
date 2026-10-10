import { useId } from 'react';
import { Dialog, DialogTitle, DialogContent, DialogActions, Button, Alert, CircularProgress, Box } from '@mui/material';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  onConfirm: () => Promise<void> | void;
  onCancel: () => void;
  loading?: boolean;
  error?: string;
  destructive?: boolean;
  confirmLabel?: string;
  cancelLabel?: string;
}

/**
 * Bestätigungsdialog. Der Fokus liegt beim Öffnen auf „Abbrechen", damit ein
 * versehentliches Enter keine (destruktive) Aktion auslöst.
 */
export function ConfirmDialog({
  open,
  title,
  message,
  onConfirm,
  onCancel,
  loading = false,
  error,
  destructive = false,
  confirmLabel = 'Bestätigen',
  cancelLabel = 'Abbrechen',
}: ConfirmDialogProps) {
  const id = useId();
  return (
    <Dialog
      open={open}
      onClose={loading ? undefined : onCancel}
      maxWidth="sm"
      aria-labelledby={id + '-title'}
      aria-describedby={id + '-message'}
    >
      <DialogTitle id={id + '-title'}>{title}</DialogTitle>
      <DialogContent sx={{ pt: 1 }}>
        {error && (
          <Alert severity="error" sx={{ mb: 2 }} role="alert">
            {error}
          </Alert>
        )}
        <Alert severity={destructive ? 'warning' : 'info'} id={id + '-message'}>
          {message}
        </Alert>
      </DialogContent>
      <DialogActions sx={{ gap: 1, px: 3, pb: 2 }}>
        <Button
          onClick={onCancel}
          disabled={loading}
          // eslint-disable-next-line jsx-a11y/no-autofocus -- gewollt: „Abbrechen" ist die sichere Vorauswahl im Bestätigungsdialog
          autoFocus
        >
          {cancelLabel}
        </Button>
        <Box sx={{ position: 'relative', display: 'inline-block' }}>
          <Button
            variant="contained"
            color={destructive ? 'error' : 'primary'}
            onClick={() => { void Promise.resolve().then(onConfirm).catch(() => undefined); }}
            disabled={loading}
          >
            {confirmLabel}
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
      </DialogActions>
    </Dialog>
  );
}

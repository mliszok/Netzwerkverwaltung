import { ReactNode } from 'react';
import {
  Dialog, DialogTitle, DialogContent, DialogActions, Button, Alert, CircularProgress, Box,
} from '@mui/material';

interface FormDialogProps {
  open: boolean;
  title: string;
  onSubmit: () => Promise<void>;
  onCancel: () => void;
  loading?: boolean;
  error?: string;
  children: ReactNode;
  submitLabel?: string;
  cancelLabel?: string;
}

export function FormDialog({
  open, title, onSubmit, onCancel, loading = false, error, children,
  submitLabel = 'Speichern', cancelLabel = 'Abbrechen',
}: FormDialogProps) {
  return (
    <Dialog open={open} onClose={onCancel} maxWidth="sm" fullWidth>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent sx={{ pt: 2 }}>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        {children}
      </DialogContent>
      <DialogActions sx={{ gap: 1 }}>
        <Button onClick={onCancel} disabled={loading}>{cancelLabel}</Button>
        <Box sx={{ position: 'relative', display: 'inline-block' }}>
          <Button
            variant="contained"
            onClick={onSubmit}
            disabled={loading}
          >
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
      </DialogActions>
    </Dialog>
  );
}

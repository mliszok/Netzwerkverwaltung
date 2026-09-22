import { useEffect, useState, type ReactNode } from 'react';
import { Alert, Snackbar } from '@mui/material';
import { setToastHandler, type ToastSeverity } from '../lib/toast';

interface ToastState {
  key: number;
  message: string;
  severity: ToastSeverity;
}

/**
 * Zeigt App-weite Toasts an. Registriert den globalen Toast-Handler, sodass auch
 * Code außerhalb des React-Baums (`toast.error(...)`) Meldungen auslösen kann.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<ToastState | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setToastHandler((message, severity) => {
      setCurrent({ key: Date.now(), message, severity });
      setOpen(true);
    });
    return () => setToastHandler(null);
  }, []);

  return (
    <>
      {children}
      <Snackbar
        key={current?.key}
        open={open}
        autoHideDuration={5000}
        onClose={(_, reason) => {
          if (reason !== 'clickaway') setOpen(false);
        }}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        {current ? (
          <Alert severity={current.severity} variant="filled" onClose={() => setOpen(false)} sx={{ width: '100%' }}>
            {current.message}
          </Alert>
        ) : undefined}
      </Snackbar>
    </>
  );
}

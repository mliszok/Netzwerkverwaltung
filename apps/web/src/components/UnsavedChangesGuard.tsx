import { useEffect, useState, useSyncExternalStore } from 'react';
import { useBlocker } from 'react-router-dom';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material';
import { errorMessage } from '../lib/format';
import { unsavedChanges } from '../lib/unsavedChanges';

export function UnsavedChangesGuard() {
  useSyncExternalStore(unsavedChanges.subscribe, unsavedChanges.getSnapshot);
  const blocker = useBlocker(unsavedChanges.shouldBlock);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const entries = [...unsavedChanges.activeEntries.values()];
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (unsavedChanges.entries.size) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);
  const cancel = () => {
    unsavedChanges.cancel();
    if (blocker.state === 'blocked') blocker.reset();
    setError(undefined);
  };
  const proceed = () => {
    if (blocker.state === 'blocked') {
      unsavedChanges.cancel();
      blocker.proceed();
    } else unsavedChanges.proceed();
    setError(undefined);
  };
  const save = async () => {
    setBusy(true);
    setError(undefined);
    try {
      for (const entry of entries) await entry.save?.();
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      if (unsavedChanges.activeEntries.size) setError('Bitte die markierten Eingaben prüfen und speichern.');
      else proceed();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={blocker.state === 'blocked' || unsavedChanges.pending}
      onClose={busy ? undefined : cancel}
      aria-labelledby="unsaved-title"
    >
      <DialogTitle id="unsaved-title">Ungespeicherte Änderungen</DialogTitle>
      <DialogContent>
        {[...new Set(entries.map((entry) => entry.label))].join(', ')}: Änderungen vor dem Verlassen speichern?
        {error && <Alert severity="error">{error}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button disabled={busy} onClick={cancel}>
          Weiterbearbeiten
        </Button>
        <Button disabled={busy} color="warning" onClick={proceed}>
          Verwerfen
        </Button>
        <Button disabled={busy || entries.some((entry) => !entry.save)} variant="contained" onClick={() => void save()}>
          Speichern
        </Button>
      </DialogActions>
    </Dialog>
  );
}

import { useCallback, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { requestLeave, useUnsavedChanges } from '../lib/unsavedChanges';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  Alert,
  CircularProgress,
  Box,
  useMediaQuery,
  useTheme,
  type Breakpoint,
  type DialogProps,
} from '@mui/material';

interface FormDialogProps {
  open: boolean;
  title: string;
  onSubmit: () => Promise<void> | void;
  onCancel: () => void;
  loading?: boolean;
  dirty?: boolean;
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
  open,
  title,
  onSubmit,
  onCancel,
  loading = false,
  dirty,
  error,
  children,
  submitLabel = 'Speichern',
  cancelLabel = 'Abbrechen',
  maxWidth = 'sm',
  secondaryActions,
  hideSubmit = false,
}: FormDialogProps) {
  const [changed, setChanged] = useState(false);
  const paperRef = useRef<HTMLFormElement>(null);
  const baseline = useRef('');
  const initialized = useRef(false);
  const titleId = useId();
  const snapshot = useCallback(() =>
    JSON.stringify(
      Array.from(paperRef.current?.querySelectorAll<HTMLInputElement>('input, textarea, select') ?? []).map((el) => [
        el.name,
        el.value,
        el.checked,
      ]),
    ), []);
  const owner = useUnsavedChanges(open && !hideSubmit && (dirty ?? changed), title, onSubmit);
  const cancel = () => requestLeave(onCancel, owner);
  useLayoutEffect(() => {
    if (!open) { initialized.current = false; return; }
    if (initialized.current && dirty === undefined) {
      // Auch programmatische Vorbelegungen lösen einen neuen Render aus.
      const next = snapshot() !== baseline.current;
      if (next !== changed) setChanged(next);
    }
  }, [open, dirty, changed, children, snapshot]);
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));

  // Der Paper-Slot des Dialogs ist als <div> typisiert, auch wenn er ueber
  // `component: 'form'` als Formular gerendert wird. Seit MUI 9 passt der
  // Handler deshalb nicht mehr auf FormEvent<HTMLFormElement>. Wir brauchen vom
  // Ereignis ohnehin nur preventDefault und stopPropagation.
  const handleSubmit = async (e: FormEvent<HTMLElement>) => {
    e.preventDefault();
    // React reicht Submit-Events durch Portale an äußere Formulare weiter – hier stoppen.
    e.stopPropagation();
    if (!loading) {
      try { await onSubmit(); } catch { /* Aufrufer zeigt den Formular-/Mutationsfehler. */ }
    }
  };

  // Der Dialog rendert seine Flaeche als Formular, damit Enter absendet. MUI
  // typisiert diesen Slot aber fest als <div>, sodass `onSubmit` und
  // `noValidate` dort unbekannt sind. Die Zusicherung haelt das an einer Stelle
  // fest, statt sie ueber die Aufrufstellen zu verteilen.
  const paperAlsFormular = {
    component: 'form',
    ref: paperRef,
    onChangeCapture: () => queueMicrotask(() => setChanged(snapshot() !== baseline.current)),
    onSubmit: handleSubmit,
    noValidate: true,
  } as NonNullable<DialogProps['slotProps']>['paper'];

  return (
    <Dialog
      open={open}
      onClose={loading ? undefined : cancel}
      maxWidth={maxWidth}
      fullWidth
      fullScreen={fullScreen}
      aria-labelledby={titleId}
      slotProps={{
        paper: paperAlsFormular,
        transition: {
          onEnter: () => {
            baseline.current = snapshot();
            initialized.current = true;
            setChanged(false);
          },
        },
      }}
    >
      <DialogTitle id={titleId}>{title}</DialogTitle>
      <DialogContent sx={{ pt: 2 }}>
        {error && (
          <Alert severity="error" sx={{ mb: 2 }} role="alert">
            {error}
          </Alert>
        )}
        {children}
      </DialogContent>
      <DialogActions sx={{ gap: 1, px: 3, pb: 2 }}>
        {secondaryActions}
        <Box sx={{ flex: 1 }} />
        <Button type="button" onClick={cancel} disabled={loading}>
          {cancelLabel}
        </Button>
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

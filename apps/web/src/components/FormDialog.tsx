import {
  createContext,
  Fragment,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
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
  /** Inhalt in den gemeinsamen Dialog eines Anlageassistenten einsetzen. */
  hosted?: boolean;
  open: boolean;
  title: string;
  onSubmit: () => Promise<void> | void;
  onCancel: () => void;
  loading?: boolean;
  dirty?: boolean;
  error?: string;
  children: ReactNode;
  submitLabel?: string;
  submitDisabled?: boolean;
  cancelLabel?: string;
  /** Dialogbreite (Standard `sm`). */
  maxWidth?: Breakpoint;
  /** Weitere Aktionen links neben „Abbrechen" (z. B. Löschen). */
  secondaryActions?: ReactNode;
  /** Absenden-Button ausblenden (reine Anzeige-Dialoge). */
  hideSubmit?: boolean;
}

const DialogHostContext = createContext<((props: FormDialogProps & { resetKey: string }) => void) | null>(null);

/** Behält Dialog, Fokusfalle und Animation beim Wechsel des Formulars bei. */
export function FormDialogHost({ children }: { children: ReactNode }) {
  const [dialog, setDialog] = useState<FormDialogProps & { resetKey: string }>();
  return (
    <DialogHostContext.Provider value={setDialog}>
      {children}
      {/* Unterdialoge im Formular behalten ihren eigenen Dialog und ihre eigene Abbruchwarnung. */}
      <DialogHostContext.Provider value={null}>{dialog && <FormDialogFrame {...dialog} />}</DialogHostContext.Provider>
    </DialogHostContext.Provider>
  );
}

function HostedFormDialog({
  publish,
  ...props
}: FormDialogProps & {
  publish: (props: FormDialogProps & { resetKey: string }) => void;
}) {
  const resetKey = useId();
  useLayoutEffect(() => {
    publish({ ...props, resetKey });
  }, [publish, props, resetKey]);
  return null;
}

export function FormDialog(props: FormDialogProps) {
  const host = useContext(DialogHostContext);
  return props.hosted && host ? <HostedFormDialog {...props} publish={host} /> : <FormDialogFrame {...props} />;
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
function FormDialogFrame({
  open,
  title,
  onSubmit,
  onCancel,
  loading = false,
  dirty,
  error,
  children,
  submitLabel = 'Speichern',
  submitDisabled = false,
  cancelLabel = 'Abbrechen',
  maxWidth = 'sm',
  secondaryActions,
  hideSubmit = false,
  resetKey,
}: FormDialogProps & { resetKey?: string }) {
  const [changes, setChanges] = useState({ key: resetKey, changed: false });
  const changed = changes.key === resetKey && changes.changed;
  const setChanged = useCallback((next: boolean) => setChanges({ key: resetKey, changed: next }), [resetKey]);
  const paperRef = useRef<HTMLFormElement>(null);
  const baseline = useRef('');
  const initialized = useRef(false);
  const titleId = useId();
  const snapshot = useCallback(
    () =>
      JSON.stringify(
        Array.from(paperRef.current?.querySelectorAll<HTMLInputElement>('input, textarea, select') ?? []).map((el) => [
          el.name,
          el.value,
          el.checked,
        ]),
      ),
    [],
  );
  const owner = useUnsavedChanges(open && !hideSubmit && (dirty ?? changed), title, onSubmit);
  const cancel = () => requestLeave(onCancel, owner);
  useLayoutEffect(() => {
    if (resetKey !== undefined) {
      baseline.current = snapshot();
      initialized.current = true;
    }
  }, [resetKey, snapshot]);
  useLayoutEffect(() => {
    if (!open) {
      initialized.current = false;
      return;
    }
    if (initialized.current && dirty === undefined) {
      // Auch programmatische Vorbelegungen lösen einen neuen Render aus.
      const next = snapshot() !== baseline.current;
      if (next !== changed) setChanged(next);
    }
  }, [open, dirty, changed, children, snapshot, setChanged]);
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
    if (!loading && !submitDisabled) {
      try {
        await onSubmit();
      } catch {
        /* Aufrufer zeigt den Formular-/Mutationsfehler. */
      }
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
        {/* Typabhängige Feldgruppen behalten keine internen Werte oder Aufklappzustände des vorherigen Typs. */}
        <Fragment key={resetKey}>{children}</Fragment>
      </DialogContent>
      <DialogActions sx={{ gap: 1, px: 3, pb: 2 }}>
        {secondaryActions}
        <Box sx={{ flex: 1 }} />
        <Button type="button" onClick={cancel} disabled={loading}>
          {cancelLabel}
        </Button>
        {!hideSubmit && (
          <Box sx={{ position: 'relative', display: 'inline-block' }}>
            <Button type="submit" variant="contained" disabled={loading || submitDisabled}>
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

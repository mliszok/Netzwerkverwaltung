import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { api } from '../../api/client';
import { errorMessage, errorStatus } from '../../lib/format';
import { toast } from '../../lib/toast';
import { FormDialog } from '../FormDialog';
import type { SwitchModel } from '../../types';
import {
  DEFAULT_PORT_PATTERN,
  PORT_PATTERN_MAX_LENGTH,
  PORT_PATTERN_PRESETS,
  applyPortPattern,
  isDataPort,
  isValidPortPattern,
  switchInvalidationKeys,
} from './portUtils';

/** Antwort von PATCH /switches/:id/ports/rename. */
interface RenamePortsResult {
  renamed: number;
  ports: { id: number; oldName: string; name: string }[];
}

const CUSTOM = 'custom';

export interface PortRenameDialogProps {
  open: boolean;
  onClose: () => void;
  sw: SwitchModel;
}

/**
 * Alle Daten-Ports eines Netzwerkgerätes nach einem Namensschema umbenennen
 * (WAN-Ports der SD-RED bleiben unverändert). Vorlagen + freies Muster mit {n},
 * Startnummer, Vorschau der ersten Namen; 409 (doppelte Namen) wird inline gezeigt.
 */
export function PortRenameDialog({ open, onClose, sw }: PortRenameDialogProps) {
  const qc = useQueryClient();
  const [preset, setPreset] = useState<string>(CUSTOM);
  const [pattern, setPattern] = useState('');
  const [startIndex, setStartIndex] = useState('1');
  const [error, setError] = useState<string>();

  const dataPorts = useMemo(() => (sw.ports ?? []).filter((p) => isDataPort(sw, p)), [sw]);

  useEffect(() => {
    if (!open) return;
    const initial = DEFAULT_PORT_PATTERN[sw.kind ?? 'SWITCH'];
    const match = PORT_PATTERN_PRESETS.find((p) => p.pattern === initial);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Formular beim Öffnen zurücksetzen; der Dialog bleibt gemountet
    setPreset(match?.key ?? CUSTOM);
    setPattern(initial);
    setStartIndex('1');
    setError(undefined);
  }, [open, sw.kind]);

  const start = Number(startIndex);
  const validStart = Number.isInteger(start) && start >= 0;
  const validPattern = isValidPortPattern(pattern);
  const preview =
    validPattern && validStart
      ? dataPorts.slice(0, 3).map((p, i) => ({ from: p.name, to: applyPortPattern(pattern, start + i) }))
      : [];
  const unchanged =
    validPattern && validStart && dataPorts.every((p, i) => p.name === applyPortPattern(pattern, start + i));

  const rename = useMutation({
    mutationFn: async () =>
      (
        await api.patch<RenamePortsResult>(`/switches/${sw.id}/ports/rename`, {
          pattern: pattern.trim(),
          startIndex: start,
        })
      ).data,
    onSuccess: async (r) => {
      await Promise.all(switchInvalidationKeys(sw.id).map((k) => qc.invalidateQueries({ queryKey: k })));
      toast.success(
        r.renamed === 0
          ? 'Alle Ports hießen bereits so.'
          : `${r.renamed} ${r.renamed === 1 ? 'Port' : 'Ports'} umbenannt.`,
      );
      onClose();
    },
    onError: (e) => {
      setError(
        errorStatus(e) === 409
          ? `Umbenennen nicht möglich – es entstünden doppelte Portnamen: ${errorMessage(e)}`
          : errorMessage(e),
      );
    },
  });

  const submit = async () => {
    setError(undefined);
    if (!validPattern) {
      setError(`Das Namensschema muss den Platzhalter {n} enthalten (max. ${PORT_PATTERN_MAX_LENGTH} Zeichen).`);
      return;
    }
    if (!validStart) {
      setError('Die Startnummer muss eine ganze Zahl ≥ 0 sein.');
      return;
    }
    if (dataPorts.length === 0) {
      setError('Dieser Netzwerkgeräte hat keine Daten-Ports.');
      return;
    }
    try {
      await rename.mutateAsync();
    } catch {
      /* Meldung steht in error */
    }
  };

  return (
    <FormDialog
      open={open}
      title={`Ports umbenennen – ${sw.hostname}`}
      onSubmit={submit}
      onCancel={onClose}
      loading={rename.isPending}
      error={error}
      submitLabel={`${dataPorts.length} Ports umbenennen`}
    >
      <Stack spacing={2} sx={{ mt: 1 }}>
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
          }}
        >
          Alle {dataPorts.length} Daten-Ports werden in der bestehenden Reihenfolge neu benannt
          {sw.kind === 'SD_RED' ? ' (WAN-Ports bleiben unverändert)' : ''}. Verbindungen, VLANs und Beschreibungen
          bleiben erhalten. Hinweis: Die Topologieerkennung (LLDP/CDP) ordnet Nachbarn über den Portnamen zu – das Schema
          sollte den Namen auf dem Gerät entsprechen.
        </Typography>

        <TextField
          select
          fullWidth
          label="Vorlage"
          value={preset}
          onChange={(e) => {
            const key = e.target.value;
            setPreset(key);
            const p = PORT_PATTERN_PRESETS.find((x) => x.key === key);
            if (p) setPattern(p.pattern);
          }}
        >
          {PORT_PATTERN_PRESETS.map((p) => (
            <MenuItem key={p.key} value={p.key}>
              {p.label}
            </MenuItem>
          ))}
          <MenuItem value={CUSTOM}>Frei (eigenes Muster)</MenuItem>
        </TextField>

        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            fullWidth
            label="Namensschema"
            value={pattern}
            required
            // eslint-disable-next-line jsx-a11y/no-autofocus -- gewollt: Fokus ins erste Feld des gerade geöffneten Dialogs
            autoFocus={preset === CUSTOM}
            error={pattern !== '' && !validPattern}
            helperText={'Platzhalter {n} = Portnummer, z. B. „Gi1/0/{n}" oder „1/1/{n}"'}
            onChange={(e) => {
              setPattern(e.target.value);
              setPreset(CUSTOM);
            }}
            slotProps={{
              htmlInput: { maxLength: PORT_PATTERN_MAX_LENGTH, spellCheck: false },
            }}
          />
          <TextField
            label="Startnummer"
            type="number"
            value={startIndex}
            sx={{ width: { sm: 160 } }}
            error={!validStart}
            helperText="Erste Portnummer (meist 1)"
            onChange={(e) => setStartIndex(e.target.value)}
            slotProps={{
              htmlInput: { min: 0 },
            }}
          />
        </Stack>

        {preview.length > 0 && (
          <Alert severity={unchanged ? 'info' : 'success'} icon={false}>
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
                display: 'block',
              }}
            >
              Vorschau
            </Typography>
            {preview.map((p) => (
              <Typography key={p.from} variant="body2" component="div">
                <span style={{ opacity: 0.7 }}>{p.from}</span> → <strong>{p.to}</strong>
              </Typography>
            ))}
            {dataPorts.length > 3 && (
              <Typography
                variant="body2"
                sx={{
                  color: 'text.secondary',
                }}
              >
                … bis {applyPortPattern(pattern, start + dataPorts.length - 1)}
              </Typography>
            )}
            {unchanged && (
              <Typography variant="body2" sx={{ mt: 0.5 }}>
                Die Ports heißen bereits so.
              </Typography>
            )}
          </Alert>
        )}
      </Stack>
    </FormDialog>
  );
}

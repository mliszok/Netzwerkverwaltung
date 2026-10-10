import { useState, type FormEvent } from 'react';
import { useUnsavedChanges } from '../../lib/unsavedChanges';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, Box, Button, MenuItem, Stack, TextField, Typography } from '@mui/material';
import SaveIcon from '@mui/icons-material/Save';
import { api } from '../../api/client';
import { errorMessage, errorStatus } from '../../lib/format';
import { toast } from '../../lib/toast';
import type { Port } from '../../types';
import { DUPLEX_OPTIONS, SPEED_OPTIONS, switchInvalidationKeys } from './portUtils';

interface PortEditForm {
  name: string;
  description: string;
  speed: string;
  duplex: string;
}

const toForm = (p: Port): PortEditForm => ({
  name: p.name,
  description: p.description ?? '',
  speed: p.speed ?? '',
  duplex: p.duplex ?? '',
});

export interface PortEditorProps {
  port: Port;
  /** Nach erfolgreichem Speichern. */
  onSaved?: (port: Port) => void;
}

/**
 * Stammdaten eines Ports: Name, Beschreibung, Geschwindigkeit, Duplex
 * (PATCH /ports/:id). Enter speichert; ein doppelter Name (409) erscheint direkt
 * am Namensfeld. Der Aufrufer setzt `key={port.id}`, damit das Formular beim
 * Portwechsel neu befüllt wird.
 */
export function PortEditor({ port, onSaved }: PortEditorProps) {
  const qc = useQueryClient();
  const [form, setForm] = useState<PortEditForm>(() => toForm(port));
  const [nameError, setNameError] = useState<string>();
  const [error, setError] = useState<string>();
  const speedListId = `port-speed-options-${port.id}`;

  const [initial, setInitial] = useState(() => toForm(port));
  const [version, setVersion] = useState(port.updatedAt);
  const [conflict, setConflict] = useState<Port>();
  const dirty = (Object.keys(form) as (keyof PortEditForm)[]).some((k) => form[k] !== initial[k]);

  const save = useMutation({
    mutationFn: async () => {
      const body = {
        expectedUpdatedAt: version,
        name: form.name.trim(),
        description: form.description.trim() === '' ? null : form.description.trim(),
        speed: form.speed.trim() === '' ? null : form.speed.trim(),
        duplex: form.duplex === '' ? null : form.duplex,
      };
      return (await api.patch<Port>(`/ports/${port.id}`, body)).data;
    },
    onSuccess: async (saved) => {
      setInitial(toForm(saved));
      setVersion(saved.updatedAt);
      setForm(toForm(saved));
      await Promise.all(switchInvalidationKeys(port.switchId).map((k) => qc.invalidateQueries({ queryKey: k })));
      toast.success(`Port ${saved.name} gespeichert.`);
      setNameError(undefined);
      setError(undefined);
      setConflict(undefined);
      onSaved?.(saved);
    },
    onError: async (e) => {
      if (errorStatus(e) === 409) {
        try {
          const current = (await api.get<Port>(`/ports/${port.id}`)).data;
          if (current.updatedAt !== version) { setConflict(current); setError(errorMessage(e)); return; }
        } catch { /* Ursprünglichen Konflikt anzeigen. */ }
        setNameError(errorMessage(e));
      } else setError(errorMessage(e));
    },
  });

  useUnsavedChanges(dirty, 'Port ' + port.name, async () => { if (!form.name.trim()) throw new Error('Portname fehlt.'); await save.mutateAsync(); });

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setNameError(undefined);
    setError(undefined);
    if (!form.name.trim()) {
      setNameError('Der Portname darf nicht leer sein.');
      return;
    }
    if (!dirty || save.isPending) return;
    save.mutate();
  };

  return (
    <Box component="form" onSubmit={submit} noValidate aria-label={`Port ${port.name} bearbeiten`}>
      <Stack spacing={1.5}>
        {conflict && <Alert severity="warning">
          <Typography variant="body2">Der Port wurde inzwischen geändert. Vergleiche den aktuellen Stand mit deinem Entwurf.</Typography>
          {(Object.keys(form) as (keyof PortEditForm)[]).filter(key => toForm(conflict)[key] !== form[key]).map(key => <Typography key={key} variant="body2">{({ name: 'Name', description: 'Beschreibung', speed: 'Geschwindigkeit', duplex: 'Duplex' })[key]}: Server „{toForm(conflict)[key] || 'leer'}“ · Entwurf „{form[key] || 'leer'}“</Typography>)}
          <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', mt: 1 }} spacing={1}>
            <Button onClick={() => {
              const current = toForm(conflict);
              const merged = { ...current };
              for (const key of Object.keys(form) as (keyof PortEditForm)[]) if (form[key] !== initial[key]) merged[key] = form[key];
              setInitial(current); setForm(merged); setVersion(conflict.updatedAt); setConflict(undefined); setError(undefined);
            }}>Eigene Änderungen auf aktuellen Stand übertragen</Button>
            <Button onClick={() => { setInitial(toForm(conflict)); setForm(toForm(conflict)); setVersion(conflict.updatedAt); setConflict(undefined); setError(undefined); }}>Serverstand laden</Button>
          </Stack>
        </Alert>}
        {error && (
          <Alert severity="error" onClose={() => setError(undefined)}>
            {error}
          </Alert>
        )}
        <TextField
          size="small"
          fullWidth
          required
          label="Name"
          value={form.name}
          error={!!nameError}
          helperText={nameError}
          onChange={(e) => {
            setForm((f) => ({ ...f, name: e.target.value }));
            setNameError(undefined);
          }}
          slotProps={{
            htmlInput: { maxLength: 100, spellCheck: false },
          }}
        />
        <TextField
          size="small"
          fullWidth
          label="Beschreibung"
          value={form.description}
          placeholder="z. B. Büro 214 links"
          onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
          slotProps={{
            htmlInput: { maxLength: 1000 },
          }}
        />
        <Stack direction="row" spacing={1.5}>
          <TextField
            size="small"
            fullWidth
            label="Geschwindigkeit"
            value={form.speed}
            placeholder="z. B. 1G"
            onChange={(e) => setForm((f) => ({ ...f, speed: e.target.value }))}
            slotProps={{
              htmlInput: { list: speedListId, maxLength: 200, autoComplete: 'off' },
            }}
          />
          <datalist id={speedListId}>
            {SPEED_OPTIONS.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
          <TextField
            size="small"
            fullWidth
            select
            label="Duplex"
            value={form.duplex}
            onChange={(e) => setForm((f) => ({ ...f, duplex: e.target.value }))}
          >
            {DUPLEX_OPTIONS.map((o) => (
              <MenuItem key={o.value} value={o.value}>
                {o.label}
              </MenuItem>
            ))}
          </TextField>
        </Stack>
        <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1 }}>
          {dirty && (
            <Button
              size="small"
              type="button"
              onClick={() => {
                setForm(initial);
                setNameError(undefined);
                setError(undefined);
              }}
            >
              Zurücksetzen
            </Button>
          )}
          <Button
            size="small"
            type="submit"
            variant="contained"
            startIcon={<SaveIcon />}
            disabled={!dirty || save.isPending || !!conflict}
          >
            {save.isPending ? 'Speichere …' : 'Speichern'}
          </Button>
        </Box>
      </Stack>
    </Box>
  );
}

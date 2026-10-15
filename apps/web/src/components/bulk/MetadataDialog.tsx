import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Checkbox, FormControlLabel, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { api } from '../../api/client';
import { queryKeys } from '../../api/queries';
import { queryScope } from '../../api/queryScope';
import { errorMessage } from '../../lib/format';
import { toast } from '../../lib/toast';
import { FormDialog } from '../FormDialog';
import type { BulkUpdateResult } from '../../types';

export type Kind = 'outlets' | 'racks' | 'patchpanels';
export type Item = { id: number; name?: string; label?: string };
const names = { outlets: 'Datendosen', racks: 'Racks', patchpanels: 'Patchfelder' };
const singular = { outlets: 'Datendose', racks: 'Rack', patchpanels: 'Patchfeld' };
const label = (item: Item) => item.label ?? item.name ?? String(item.id);

export function MetadataDialog({ kind, items, onClose, onDone }: { kind: Kind; items: Item[]; onClose: () => void; onDone: () => void }) {
  const qc = useQueryClient();
  const scope = queryScope.epoch;
  const [withDescription, setWithDescription] = useState(false);
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState<string>();
  const save = useMutation({
    mutationFn: async () => (await api.patch<BulkUpdateResult>('/' + kind + '/bulk', {
      ids: items.map(item => item.id),
      data: {
        ...(withDescription ? { description: description.trim() || null } : {}),
        ...(kind === 'outlets' && status !== '' ? { defective: status === 'defective' } : {}),
      },
    })).data,
    onSuccess: async result => {
      if (queryScope.epoch !== scope) return;
      const keys = [queryKeys.outlets.all, queryKeys.outlets.details, queryKeys.racks.all, queryKeys.racks.details,
        queryKeys.patchpanels.all, queryKeys.patchpanels.details, queryKeys.rooms.details, queryKeys.devices.all,
        queryKeys.devices.details, queryKeys.switches.details, queryKeys.sites.all, queryKeys.dashboard.stats,
        ['documentation'], ['consistency'], ['audit']];
      await Promise.all(keys.map(queryKey => qc.invalidateQueries({ queryKey })));
      if (queryScope.epoch !== scope) return;
      toast.success(`${result.updated} ${result.updated === 1 ? 'Eintrag' : 'Einträge'} aktualisiert.`);
      onDone();
      onClose();
    },
    onError: failure => setError(errorMessage(failure)),
  });
  const submit = async () => {
    if (!withDescription && status === '') { setError('Bitte mindestens ein Feld ändern.'); return; }
    setError(undefined);
    try { await save.mutateAsync(); } catch { /* Fehler bleibt im Dialog. */ }
  };
  return <FormDialog open title={`Sammelbearbeitung – ${items.length} ${items.length === 1 ? singular[kind] : names[kind]}`} onSubmit={submit} onCancel={onClose} loading={save.isPending} error={error} submitLabel="Anwenden">
    <Stack spacing={2} sx={{ mt: 1 }}>
      <Typography variant="body2">Nur gesetzte Felder ändern sich. Die Auswahl umfasst die gefilterten Einträge, auch in eingeklappten Gruppen.</Typography>
      <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{items.slice(0, 10).map(label).join(', ')}{items.length > 10 ? ` und ${items.length - 10} weitere` : ''}</Typography>
      {kind === 'outlets' && <TextField select label="Funktionsstatus" value={status} onChange={event => setStatus(event.target.value)} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
        <MenuItem value="">Unverändert</MenuItem><MenuItem value="working">Funktionsfähig</MenuItem><MenuItem value="defective">Defekt</MenuItem>
      </TextField>}
      <FormControlLabel label="Beschreibung setzen" control={<Checkbox checked={withDescription} onChange={event => setWithDescription(event.target.checked)} />} />
      {withDescription && <TextField label="Beschreibung" multiline minRows={2} value={description} onChange={event => setDescription(event.target.value)} slotProps={{ htmlInput: { maxLength: 1000 } }} helperText="Leer lassen, um die vorhandenen Beschreibungen zu löschen." />}
    </Stack>
  </FormDialog>;
}

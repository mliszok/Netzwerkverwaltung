import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import { errorMessage } from '../../lib/format';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Alert, Box, Button, Chip, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import { useSearchParams } from 'react-router-dom';
import { QueryState } from '../../components/QueryState';
import { TypeBuilder } from '../../components/equipment/TypeBuilder';
import { EquipmentIcon } from '../../components/equipment/EquipmentIcon';
import { useEquipmentTypes } from '../../components/equipment/queries';
import { TARGET_LABELS, type EquipmentType } from '../../components/equipment/types';
export default function EquipmentTypesTab() {
  const [params] = useSearchParams();
  const [target, setTarget] = useState<EquipmentType['target'] | ''>(['device', 'switch', 'rackdevice'].includes(params.get('target') ?? '') ? params.get('target') as EquipmentType['target'] : '');
  const q = useEquipmentTypes(),
    [edit, setEdit] = useState<EquipmentType | null | undefined>(),
    [search, setSearch] = useState('');
  const [remove, setRemove] = useState<EquipmentType>();
  const qc = useQueryClient();
  const del = useMutation({
    mutationFn: (t: EquipmentType) => api.delete(`/equipment-types/${t.id}`),
    onSuccess: async () => {
      setRemove(undefined);
      await qc.invalidateQueries({ queryKey: ['equipment-types'] });
    },
  });
  return (
    <Stack spacing={2}>
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 2, justifyContent: 'space-between' }}>
        <Box>
          <Typography variant="h6">Gerätetypen & Vorlagen</Typography>
          <Typography color="text.secondary">
            Netzwerkgeräte, Endgeräte und Rackzubehör · aktueller Mandant
          </Typography>
        </Box>
        <Button variant="contained" onClick={() => setEdit(null)}>
          Gerätetyp anlegen
        </Button>
      </Stack>
      <Alert severity="info">
        Vorlagen bestimmen die Felder und Funktionen bei der Geräteerfassung. Bereits vorhandene Geräte behalten ihre
        Anschlüsse und Zuordnungen.
      </Alert>
      <TextField label="Gerätetypen durchsuchen" value={search} onChange={(e) => setSearch(e.target.value)} />
      <TextField select label="Erfassungsbereich" value={target} onChange={event => setTarget(event.target.value as EquipmentType['target'] | '')}><MenuItem value="">Alle Bereiche</MenuItem>{Object.entries(TARGET_LABELS).map(([key, label]) => <MenuItem key={key} value={key}>{label}</MenuItem>)}</TextField>
      <QueryState query={q}>
        {(types) => (
          <Stack spacing={1}>
            {types
              .filter((t) => (!target || t.target === target) && t.name.toLowerCase().includes(search.toLowerCase()))
              .map((t) => (
                <Paper key={t.id} variant="outlined" sx={{ p: 2 }}>
                  <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
                    <EquipmentIcon icon={t.icon} color={t.color} />
                    <Box sx={{ flex: '1 1 180px' }}>
                      <Typography sx={{ fontWeight: 600 }}>{t.name}</Typography>
                      <Typography variant="body2" color="text.secondary">
                        {TARGET_LABELS[t.target]} · {t.fields.filter((f) => !f.archived).length} Felder ·{' '}
                        {t._count?.profiles ?? 0} Geräte
                      </Typography>
                    </Box>
                    {t.builtin && <Chip label="Standardvorlage" size="small" />}
                    {t.archived && <Chip label="Deaktiviert" size="small" />}
                    <Button onClick={() => setEdit(t)}>Bearbeiten</Button>
                    {!t.builtin && !t._count?.profiles && (
                      <Button color="error" onClick={() => setRemove(t)}>
                        Löschen
                      </Button>
                    )}
                  </Stack>
                </Paper>
              ))}
          </Stack>
        )}
      </QueryState>
      {edit !== undefined && <TypeBuilder value={edit} initialTarget={target || undefined} onClose={() => setEdit(undefined)} />}
      <ConfirmDialog
        open={!!remove}
        title="Gerätetyp löschen?"
        message={`Die unbenutzte Vorlage „${remove?.name ?? ''}“ wird gelöscht.`}
        onCancel={() => setRemove(undefined)}
        onConfirm={() => del.mutateAsync(remove!).then(() => undefined)}
        loading={del.isPending}
        error={del.isError ? errorMessage(del.error) : undefined}
        destructive
      />
    </Stack>
  );
}

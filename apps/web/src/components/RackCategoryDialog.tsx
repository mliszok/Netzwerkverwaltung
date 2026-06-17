import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, IconButton,
  Stack, TextField, Tooltip, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import SaveIcon from '@mui/icons-material/Save';
import DeleteIcon from '@mui/icons-material/Delete';
import { api } from '../api/client';
import { errorMessage } from '../lib/format';
import type { RackDeviceCategory } from '../types';

function CategoryRow({ cat, onError }: { cat: RackDeviceCategory; onError: (m: string) => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(cat.name);
  const [color, setColor] = useState(cat.color);
  const dirty = name.trim() !== cat.name || color !== cat.color;
  const refresh = () => qc.invalidateQueries({ queryKey: ['rackDeviceCategories'] });

  const save = useMutation({
    mutationFn: async () => { await api.patch(`/rack-device-categories/${cat.id}`, { name: name.trim(), color }); },
    onSuccess: refresh,
    onError: (e) => onError(errorMessage(e)),
  });
  const del = useMutation({
    mutationFn: async () => { await api.delete(`/rack-device-categories/${cat.id}`); },
    onSuccess: refresh,
    onError: (e) => onError(errorMessage(e)),
  });

  return (
    <Stack direction="row" alignItems="center" spacing={1}>
      <TextField type="color" value={color} onChange={(e) => setColor(e.target.value)} sx={{ width: 56 }} size="small" />
      <TextField value={name} onChange={(e) => setName(e.target.value)} size="small" sx={{ flex: 1 }} />
      {cat.isBuiltin && <Chip size="small" label="Standard" variant="outlined" />}
      <Typography variant="caption" color="text.secondary" sx={{ minWidth: 56, textAlign: 'right' }}>
        {cat._count?.devices ?? 0} Geräte
      </Typography>
      <Tooltip title="Speichern">
        <span>
          <IconButton size="small" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
            <SaveIcon fontSize="small" />
          </IconButton>
        </span>
      </Tooltip>
      <Tooltip title={cat.isBuiltin ? 'Standard-Kategorien sind nicht löschbar' : 'Löschen'}>
        <span>
          <IconButton size="small" color="error" disabled={cat.isBuiltin || del.isPending} onClick={() => del.mutate()}>
            <DeleteIcon fontSize="small" />
          </IconButton>
        </span>
      </Tooltip>
    </Stack>
  );
}

export function RackCategoryDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [error, setError] = useState<string>();
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState('#607d8b');

  const { data } = useQuery({
    queryKey: ['rackDeviceCategories'],
    queryFn: async () => (await api.get<RackDeviceCategory[]>('/rack-device-categories')).data,
    enabled: open,
  });

  const add = useMutation({
    mutationFn: async () => { await api.post('/rack-device-categories', { name: newName.trim(), color: newColor }); },
    onSuccess: () => { setNewName(''); setNewColor('#607d8b'); qc.invalidateQueries({ queryKey: ['rackDeviceCategories'] }); },
    onError: (e) => setError(errorMessage(e)),
  });

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Kategorien verwalten</DialogTitle>
      <DialogContent>
        {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(undefined)}>{error}</Alert>}
        <Stack spacing={1.5} sx={{ mt: 1 }}>
          {data?.map((c) => <CategoryRow key={c.id} cat={c} onError={setError} />)}
          <Box sx={{ borderTop: '1px solid', borderColor: 'divider', pt: 1.5 }}>
            <Typography variant="subtitle2" sx={{ mb: 1 }}>Neue Kategorie</Typography>
            <Stack direction="row" alignItems="center" spacing={1}>
              <TextField type="color" value={newColor} onChange={(e) => setNewColor(e.target.value)} sx={{ width: 56 }} size="small" />
              <TextField placeholder="Name" value={newName} onChange={(e) => setNewName(e.target.value)} size="small" sx={{ flex: 1 }} />
              <Button startIcon={<AddIcon />} variant="contained" disabled={!newName.trim() || add.isPending}
                onClick={() => add.mutate()}>
                Hinzufügen
              </Button>
            </Stack>
          </Box>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Schließen</Button>
      </DialogActions>
    </Dialog>
  );
}

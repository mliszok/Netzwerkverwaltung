import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Skeleton,
  Stack,
  TextField,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import SaveIcon from '@mui/icons-material/Save';
import DeleteIcon from '@mui/icons-material/Delete';
import { api } from '../api/client';
import { queryKeys, useRackDeviceCategories } from '../api/queries';
import { errorMessage } from '../lib/format';
import { toast } from '../lib/toast';
import { statusColors } from '../theme';
import type { RackDeviceCategory } from '../types';

function CategoryRow({ cat, onError }: { cat: RackDeviceCategory; onError: (m: string) => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(cat.name);
  const [color, setColor] = useState(cat.color);
  const dirty = name.trim() !== cat.name || color !== cat.color;
  // Kategoriefarben stecken auch in den Rack-Ansichten – deren Details mit aktualisieren.
  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: queryKeys.rackDeviceCategories.all }),
      qc.invalidateQueries({ queryKey: queryKeys.racks.details }),
    ]);

  const save = useMutation({
    mutationFn: async () => {
      await api.patch(`/rack-device-categories/${cat.id}`, { name: name.trim(), color });
    },
    onSuccess: () => {
      refresh();
      toast.success(`Kategorie „${name.trim()}" gespeichert.`);
    },
    onError: (e) => onError(errorMessage(e)),
  });
  const del = useMutation({
    mutationFn: async () => {
      await api.delete(`/rack-device-categories/${cat.id}`);
    },
    onSuccess: () => {
      refresh();
      toast.success(`Kategorie „${cat.name}" gelöscht.`);
    },
    onError: (e) => onError(errorMessage(e)),
  });

  return (
    <Stack
      direction="row"
      spacing={1}
      component="form"
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty) save.mutate();
      }}
      sx={{
        alignItems: 'center',
      }}
    >
      <TextField
        type="color"
        value={color}
        onChange={(e) => setColor(e.target.value)}
        sx={{ width: 56 }}
        size="small"
        slotProps={{
          htmlInput: { 'aria-label': `Farbe der Kategorie ${cat.name}` },
        }}
      />
      <TextField
        value={name}
        onChange={(e) => setName(e.target.value)}
        size="small"
        sx={{ flex: 1 }}
        slotProps={{
          htmlInput: { 'aria-label': `Name der Kategorie ${cat.name}` },
        }}
      />
      {cat.isBuiltin && <Chip size="small" label="Standard" variant="outlined" />}
      <Typography
        variant="caption"
        sx={{
          color: 'text.secondary',
          minWidth: 56,
          textAlign: 'right',
        }}
      >
        {cat._count?.devices ?? 0} Geräte
      </Typography>
      <Tooltip title="Speichern">
        <span>
          <IconButton
            size="small"
            type="submit"
            aria-label={`Kategorie ${cat.name} speichern`}
            disabled={!dirty || save.isPending}
          >
            <SaveIcon fontSize="small" />
          </IconButton>
        </span>
      </Tooltip>
      <Tooltip title={cat.isBuiltin ? 'Standard-Kategorien sind nicht löschbar' : 'Löschen'}>
        <span>
          <IconButton
            size="small"
            color="error"
            aria-label={`Kategorie ${cat.name} löschen`}
            disabled={cat.isBuiltin || del.isPending}
            onClick={() => del.mutate()}
          >
            <DeleteIcon fontSize="small" />
          </IconButton>
        </span>
      </Tooltip>
    </Stack>
  );
}

export function RackCategoryDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));
  const [error, setError] = useState<string>();
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState<string>(statusColors.defaultCategory);

  const { data, isLoading, isError, error: loadError } = useRackDeviceCategories({ enabled: open });

  const add = useMutation({
    mutationFn: async () => {
      await api.post('/rack-device-categories', { name: newName.trim(), color: newColor });
    },
    onSuccess: () => {
      setNewName('');
      setNewColor(statusColors.defaultCategory);
      qc.invalidateQueries({ queryKey: queryKeys.rackDeviceCategories.all });
      toast.success('Kategorie angelegt.');
    },
    onError: (e) => setError(errorMessage(e)),
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="sm"
      fullWidth
      fullScreen={fullScreen}
      aria-labelledby="rack-category-title"
    >
      <DialogTitle id="rack-category-title">Kategorien verwalten</DialogTitle>
      <DialogContent>
        {error && (
          <Alert severity="error" role="alert" sx={{ mb: 2 }} onClose={() => setError(undefined)}>
            {error}
          </Alert>
        )}
        {isError && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {errorMessage(loadError)}
          </Alert>
        )}
        <Stack spacing={1.5} sx={{ mt: 1 }}>
          {isLoading && [0, 1, 2].map((i) => <Skeleton key={i} variant="rounded" height={40} />)}
          {data?.map((c) => (
            <CategoryRow key={c.id} cat={c} onError={setError} />
          ))}
          <Box
            component="form"
            onSubmit={(e) => {
              e.preventDefault();
              if (newName.trim()) add.mutate();
            }}
            sx={{ borderTop: '1px solid', borderColor: 'divider', pt: 1.5 }}
          >
            <Typography variant="subtitle2" component="h3" sx={{ mb: 1 }}>
              Neue Kategorie
            </Typography>
            <Stack
              direction="row"
              spacing={1}
              sx={{
                alignItems: 'center',
              }}
            >
              <TextField
                type="color"
                value={newColor}
                onChange={(e) => setNewColor(e.target.value)}
                sx={{ width: 56 }}
                size="small"
                slotProps={{
                  htmlInput: { 'aria-label': 'Farbe der neuen Kategorie' },
                }}
              />
              <TextField
                placeholder="Name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                size="small"
                sx={{ flex: 1 }}
                slotProps={{
                  htmlInput: { 'aria-label': 'Name der neuen Kategorie' },
                }}
              />
              <Button
                type="submit"
                startIcon={<AddIcon />}
                variant="contained"
                disabled={!newName.trim() || add.isPending}
              >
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

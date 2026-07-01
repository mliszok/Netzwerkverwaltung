import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Box, Button, Card, CardContent, Chip, IconButton, LinearProgress, Stack, Table, TableBody,
  TableCell, TableHead, TableRow, TextField, Tooltip, Typography,
} from '@mui/material';
import { ScrollTable } from '../components/ScrollTable';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import { api } from '../api/client';
import { useRole } from '../lib/useRole';
import { FormDialog } from '../components/FormDialog';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { errorMessage } from '../lib/format';
import type { Vlan } from '../types';

interface VlanForm {
  vlanId: string;
  name: string;
  color: string;
  description: string;
}

const EMPTY: VlanForm = { vlanId: '', name: '', color: '#1976d2', description: '' };

function toForm(v: Vlan): VlanForm {
  return {
    vlanId: String(v.vlanId),
    name: v.name,
    color: v.color ?? '#1976d2',
    description: v.description ?? '',
  };
}

export function Vlans() {
  const navigate = useNavigate();
  const { canWrite, canDelete } = useRole();
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['vlans'],
    queryFn: async () => (await api.get<Vlan[]>('/vlans')).data,
  });

  // null = Dialog geschlossen, sonst Bearbeiten (mit id) oder Neu (id undefined)
  const [editing, setEditing] = useState<{ id?: number } | null>(null);
  const [form, setForm] = useState<VlanForm>(EMPTY);
  const [formError, setFormError] = useState<string>();
  const [toDelete, setToDelete] = useState<Vlan | null>(null);
  const [deleteError, setDeleteError] = useState<string>();

  const openCreate = () => {
    setForm(EMPTY);
    setFormError(undefined);
    setEditing({});
  };
  const openEdit = (v: Vlan) => {
    setForm(toForm(v));
    setFormError(undefined);
    setEditing({ id: v.id });
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        vlanId: Number(form.vlanId),
        name: form.name.trim(),
        color: form.color,
        description: form.description.trim() || undefined,
      };
      if (editing?.id) {
        await api.patch(`/vlans/${editing.id}`, payload);
      } else {
        await api.post('/vlans', payload);
      }
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['vlans'] });
      setEditing(null);
    },
    onError: (e) => setFormError(errorMessage(e)),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      await api.delete(`/vlans/${id}`);
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['vlans'] });
      setToDelete(null);
    },
    onError: (e) => setDeleteError(errorMessage(e)),
  });

  const handleSubmit = async () => {
    setFormError(undefined);
    if (!form.vlanId.trim() || !form.name.trim()) {
      setFormError('VLAN-ID und Name sind erforderlich.');
      return;
    }
    const id = Number(form.vlanId);
    if (!Number.isInteger(id) || id < 1 || id > 4094) {
      setFormError('VLAN-ID muss zwischen 1 und 4094 liegen.');
      return;
    }
    await saveMutation.mutateAsync();
  };

  return (
    <Box>
      <Stack direction={{ xs: 'column', sm: 'row' }} alignItems={{ xs: 'stretch', sm: 'center' }}
        sx={{ mb: 2, flexWrap: 'wrap', gap: 1 }}>
        <Typography variant="h5">VLANs</Typography>
        <Box sx={{ flex: 1 }} />
        {canWrite && (
          <Button variant="contained" startIcon={<AddIcon />} onClick={openCreate}>
            Neues VLAN
          </Button>
        )}
      </Stack>
      <Card>
        <CardContent>
          {isLoading ? (
            <LinearProgress />
          ) : (
            <ScrollTable size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Farbe</TableCell>
                  <TableCell>VLAN-ID</TableCell>
                  <TableCell>Name</TableCell>
                  <TableCell>Beschreibung</TableCell>
                  <TableCell align="right">Ports</TableCell>
                  {canWrite && <TableCell align="right">Aktionen</TableCell>}
                </TableRow>
              </TableHead>
              <TableBody>
                {data?.map((v) => (
                  <TableRow key={v.id} hover sx={{ cursor: 'pointer' }}
                    onClick={() => navigate(`/vlans/${v.id}`)}>
                    <TableCell>
                      <Box sx={{ width: 20, height: 20, borderRadius: '50%', bgcolor: v.color }} />
                    </TableCell>
                    <TableCell>{v.vlanId}</TableCell>
                    <TableCell>{v.name}</TableCell>
                    <TableCell>{v.description}</TableCell>
                    <TableCell align="right"><Chip size="small" label={v._count?.ports ?? 0} /></TableCell>
                    {canWrite && (
                      <TableCell align="right" onClick={(e) => e.stopPropagation()}>
                        <Tooltip title="Bearbeiten">
                          <IconButton size="small" onClick={() => openEdit(v)}>
                            <EditIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                        {canDelete && (
                          <Tooltip title="Löschen">
                            <IconButton
                              size="small"
                              color="error"
                              onClick={() => { setDeleteError(undefined); setToDelete(v); }}
                            >
                              <DeleteIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </ScrollTable>
          )}
        </CardContent>
      </Card>

      <FormDialog
        open={editing !== null}
        title={editing?.id ? 'VLAN bearbeiten' : 'Neues VLAN'}
        onSubmit={handleSubmit}
        onCancel={() => setEditing(null)}
        loading={saveMutation.isPending}
        error={formError}
      >
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField
            label="VLAN-ID"
            type="number"
            value={form.vlanId}
            onChange={(e) => setForm((f) => ({ ...f, vlanId: e.target.value }))}
            inputProps={{ min: 1, max: 4094 }}
            required
            fullWidth
            autoFocus
          />
          <TextField
            label="Name"
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            required
            fullWidth
          />
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <TextField
              label="Farbe"
              type="color"
              value={form.color}
              onChange={(e) => setForm((f) => ({ ...f, color: e.target.value }))}
              sx={{ width: 80 }}
            />
            <Typography variant="body2" color="text.secondary">{form.color}</Typography>
          </Box>
          <TextField
            label="Beschreibung"
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            multiline
            minRows={2}
            fullWidth
          />
        </Stack>
      </FormDialog>

      <ConfirmDialog
        open={toDelete !== null}
        title="VLAN löschen"
        message={
          toDelete
            ? `VLAN ${toDelete.vlanId} (${toDelete.name}) wirklich löschen?` +
              (toDelete._count?.ports ? ` Es sind noch ${toDelete._count.ports} Ports zugeordnet.` : '')
            : ''
        }
        destructive
        confirmLabel="Löschen"
        loading={deleteMutation.isPending}
        error={deleteError}
        onConfirm={async () => { if (toDelete) await deleteMutation.mutateAsync(toDelete.id); }}
        onCancel={() => setToDelete(null)}
      />
    </Box>
  );
}

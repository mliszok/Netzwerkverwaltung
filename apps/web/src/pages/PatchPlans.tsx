import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Box, Button, Card, CardContent, Chip, IconButton, LinearProgress, Stack, Table,
  TableBody, TableCell, TableHead, TableRow, TextField, Tooltip, Typography,
} from '@mui/material';
import { ScrollTable } from '../components/ScrollTable';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import { api } from '../api/client';
import { useAuth } from '../store/auth';
import { FormDialog } from '../components/FormDialog';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { errorMessage } from '../lib/format';
import type { PatchPlan, PatchPlanStatus } from '../types';

export const STATUS_META: Record<PatchPlanStatus, { label: string; color: 'default' | 'info' | 'success' }> = {
  DRAFT: { label: 'Entwurf', color: 'default' },
  APPROVED: { label: 'Genehmigt', color: 'info' },
  IMPLEMENTED: { label: 'Umgesetzt', color: 'success' },
};

export function PatchPlans() {
  const navigate = useNavigate();
  const role = useAuth((s) => s.user?.role);
  const canWrite = role === 'ADMIN' || role === 'TECHNICIAN';
  const canDelete = role === 'ADMIN';
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['patchplans'],
    queryFn: async () => (await api.get<PatchPlan[]>('/patchplans')).data,
  });

  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState<string>();
  const [toDelete, setToDelete] = useState<PatchPlan | null>(null);
  const [deleteError, setDeleteError] = useState<string>();

  const create = useMutation({
    mutationFn: async () => (await api.post<PatchPlan>('/patchplans', {
      title: title.trim(), description: description.trim() || undefined,
    })).data,
    onSuccess: async (plan) => {
      await qc.invalidateQueries({ queryKey: ['patchplans'] });
      setCreating(false); setTitle(''); setDescription('');
      navigate(`/patchplans/${plan.id}`);
    },
    onError: (e) => setFormError(errorMessage(e)),
  });

  const del = useMutation({
    mutationFn: async (id: number) => { await api.delete(`/patchplans/${id}`); },
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['patchplans'] }); setToDelete(null); },
    onError: (e) => setDeleteError(errorMessage(e)),
  });

  return (
    <Box>
      <Stack direction={{ xs: 'column', sm: 'row' }} alignItems={{ xs: 'stretch', sm: 'center' }}
        sx={{ mb: 2, flexWrap: 'wrap', gap: 1 }}>
        <Typography variant="h5">Patchplanung</Typography>
        <Box sx={{ flex: 1 }} />
        {canWrite && (
          <Button variant="contained" startIcon={<AddIcon />}
            onClick={() => { setTitle(''); setDescription(''); setFormError(undefined); setCreating(true); }}>
            Neuer Plan
          </Button>
        )}
      </Stack>
      <Card>
        <CardContent>
          {isLoading ? (
            <LinearProgress />
          ) : (data?.length ?? 0) === 0 ? (
            <Typography variant="body2" color="text.secondary">Noch keine Patchpläne angelegt.</Typography>
          ) : (
            <ScrollTable size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Titel</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell align="right">Positionen</TableCell>
                  <TableCell>Erstellt von</TableCell>
                  <TableCell align="right">Aktionen</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {data?.map((p) => (
                  <TableRow key={p.id} hover sx={{ cursor: 'pointer' }} onClick={() => navigate(`/patchplans/${p.id}`)}>
                    <TableCell>{p.title}</TableCell>
                    <TableCell><Chip size="small" label={STATUS_META[p.status].label} color={STATUS_META[p.status].color} /></TableCell>
                    <TableCell align="right">{p._count?.items ?? 0}</TableCell>
                    <TableCell>{p.createdBy?.name ?? '-'}</TableCell>
                    <TableCell align="right" onClick={(e) => e.stopPropagation()}>
                      {canDelete && (
                        <Tooltip title="Löschen">
                          <IconButton size="small" color="error" onClick={() => { setDeleteError(undefined); setToDelete(p); }}>
                            <DeleteIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </ScrollTable>
          )}
        </CardContent>
      </Card>

      <FormDialog
        open={creating}
        title="Neuer Patchplan"
        onSubmit={async () => {
          setFormError(undefined);
          if (!title.trim()) { setFormError('Titel ist erforderlich.'); return; }
          await create.mutateAsync();
        }}
        onCancel={() => setCreating(false)}
        loading={create.isPending}
        error={formError}
      >
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField label="Titel" value={title} required fullWidth autoFocus
            onChange={(e) => setTitle(e.target.value)} />
          <TextField label="Beschreibung" value={description} multiline minRows={2} fullWidth
            onChange={(e) => setDescription(e.target.value)} />
        </Stack>
      </FormDialog>

      <ConfirmDialog
        open={toDelete !== null}
        title="Patchplan löschen"
        message={toDelete ? `Patchplan „${toDelete.title}" wirklich löschen?` : ''}
        destructive
        confirmLabel="Löschen"
        loading={del.isPending}
        error={deleteError}
        onConfirm={async () => { if (toDelete) await del.mutateAsync(toDelete.id); }}
        onCancel={() => setToDelete(null)}
      />
    </Box>
  );
}

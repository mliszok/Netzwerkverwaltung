import { Fragment, useCallback, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  Box, Button, Card, CardContent, Chip, FormControlLabel, IconButton, LinearProgress,
  Stack, Switch, Table, TableBody, TableCell, TableHead, TableRow, TextField, ToggleButton,
  ToggleButtonGroup, Tooltip, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import QrCode2Icon from '@mui/icons-material/QrCode2';
import ReportProblemIcon from '@mui/icons-material/ReportProblem';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import { api } from '../api/client';
import { useAuth } from '../store/auth';
import { FormDialog } from '../components/FormDialog';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { QrLabelsDialog, type QrLabel } from '../components/QrLabelsDialog';
import { LocationFilter, useSiteFilter } from '../components/LocationFilter';
import { RoomPicker } from '../components/RoomPicker';
import { BulkOutletFields, type BulkOutletData } from '../components/BulkOutletFields';
import { errorMessage } from '../lib/format';
import { groupByFloor, matchesSite } from '../lib/location';
import type { Outlet, Room } from '../types';

const outletLabel = (o: Outlet): QrLabel => ({ id: o.id, title: o.label, sub: o.room?.name, path: `/outlets/${o.id}` });

interface OutletForm {
  label: string;
  roomId: string;
  description: string;
  defective: boolean;
}
const EMPTY: OutletForm = { label: '', roomId: '', description: '', defective: false };

function toForm(o: Outlet): OutletForm {
  return {
    label: o.label,
    roomId: o.roomId != null ? String(o.roomId) : '',
    description: o.description ?? '',
    defective: o.defective,
  };
}

export function Outlets() {
  const navigate = useNavigate();
  const role = useAuth((s) => s.user?.role);
  const canWrite = role === 'ADMIN' || role === 'TECHNICIAN';
  const canDelete = role === 'ADMIN';
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['outlets'],
    queryFn: async () => (await api.get<Outlet[]>('/outlets')).data,
  });
  const { data: rooms } = useQuery({
    queryKey: ['rooms'],
    queryFn: async () => (await api.get<Room[]>('/rooms')).data,
    enabled: canWrite,
  });

  const [editing, setEditing] = useState<{ id?: number } | null>(null);
  const [form, setForm] = useState<OutletForm>(EMPTY);
  const [formError, setFormError] = useState<string>();
  const [toDelete, setToDelete] = useState<Outlet | null>(null);
  const [deleteError, setDeleteError] = useState<string>();
  const [qr, setQr] = useState<{ title: string; labels: QrLabel[] } | null>(null);
  const [defectiveOnly, setDefectiveOnly] = useState(false);
  // Anlege-Modus: einzeln oder mehrere (Muster-Generator).
  const [createMode, setCreateMode] = useState<'single' | 'multi'>('single');
  const [bulkData, setBulkData] = useState<BulkOutletData | null>(null);
  const handleBulkChange = useCallback((d: BulkOutletData) => setBulkData(d), []);
  const { siteId, setSiteId } = useSiteFilter('nv_filter_outlets');

  const visible = (data ?? [])
    .filter((o) => (defectiveOnly ? o.defective : true))
    .filter((o) => matchesSite(o.room, siteId));
  const groups = groupByFloor(visible, (o) => o.room);
  const defectiveCount = data?.filter((o) => o.defective).length ?? 0;

  const openCreate = () => {
    setForm(EMPTY); setFormError(undefined); setCreateMode('single'); setBulkData(null); setEditing({});
  };
  const openEdit = (o: Outlet) => { setForm(toForm(o)); setFormError(undefined); setCreateMode('single'); setEditing({ id: o.id }); };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        label: form.label.trim(),
        roomId: form.roomId.trim() === '' ? undefined : Number(form.roomId),
        description: form.description.trim() || undefined,
        defective: form.defective,
      };
      if (editing?.id) await api.patch(`/outlets/${editing.id}`, payload);
      else await api.post('/outlets', payload);
    },
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['outlets'] }); setEditing(null); },
    onError: (e) => setFormError(errorMessage(e)),
  });

  const bulkSaveMutation = useMutation({
    mutationFn: async () => {
      await api.post('/outlets/bulk', {
        labels: bulkData?.labels ?? [],
        roomId: bulkData?.roomId ? Number(bulkData.roomId) : undefined,
        description: bulkData?.description.trim() || undefined,
      });
    },
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['outlets'] }); setEditing(null); },
    onError: (e) => setFormError(errorMessage(e)),
  });

  const toggleDefectiveMutation = useMutation({
    mutationFn: async (o: Outlet) => { await api.patch(`/outlets/${o.id}`, { defective: !o.defective }); },
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['outlets'] }); },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => { await api.delete(`/outlets/${id}`); },
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['outlets'] }); setToDelete(null); },
    onError: (e) => setDeleteError(errorMessage(e)),
  });

  const handleSubmit = async () => {
    setFormError(undefined);
    if (!editing?.id && createMode === 'multi') {
      if (!bulkData?.roomId) { setFormError('Bitte einen Raum wählen.'); return; }
      if (!bulkData.labels.length) { setFormError('Bitte mindestens eine Bezeichnung angeben.'); return; }
      await bulkSaveMutation.mutateAsync();
      return;
    }
    if (!form.label.trim()) { setFormError('Bezeichnung ist erforderlich.'); return; }
    await saveMutation.mutateAsync();
  };

  return (
    <Box>
      <Stack direction="row" alignItems="center" spacing={2} sx={{ mb: 2 }}>
        <Typography variant="h5">Datendosen</Typography>
        <LocationFilter siteId={siteId} onChange={setSiteId} />
        <Box sx={{ flex: 1 }} />
        <Chip
          icon={<ReportProblemIcon />}
          label={`Nur defekte${defectiveCount ? ` (${defectiveCount})` : ''}`}
          color={defectiveOnly ? 'error' : 'default'}
          variant={defectiveOnly ? 'filled' : 'outlined'}
          onClick={() => setDefectiveOnly((v) => !v)}
          sx={{ mr: 1 }}
        />
        <Button startIcon={<QrCode2Icon />} sx={{ mr: 1 }} disabled={!data?.length}
          onClick={() => setQr({ title: 'QR-Etiketten – Datendosen', labels: (data ?? []).map(outletLabel) })}>
          Etiketten drucken
        </Button>
        {canWrite && (
          <Button variant="contained" startIcon={<AddIcon />} onClick={openCreate}>Neue Datendose</Button>
        )}
      </Stack>
      <Card>
        <CardContent>
          {isLoading ? (
            <LinearProgress />
          ) : (
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Bezeichnung</TableCell>
                  <TableCell>Raum</TableCell>
                  <TableCell>Patchfeld-Port</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell align="right">Geräte</TableCell>
                  <TableCell align="right">Aktionen</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {groups.length === 0 && (
                  <TableRow><TableCell colSpan={6}>Keine Datendosen.</TableCell></TableRow>
                )}
                {groups.map((g) => (
                  <Fragment key={g.key}>
                    <TableRow>
                      <TableCell colSpan={6} sx={{ bgcolor: 'action.hover', fontWeight: 600 }}>
                        {g.label} ({g.items.length})
                      </TableCell>
                    </TableRow>
                    {g.items.map((o) => (
                  <TableRow key={o.id} hover sx={{ cursor: 'pointer' }} onClick={() => navigate(`/outlets/${o.id}`)}>
                    <TableCell sx={o.defective ? { textDecoration: 'line-through', color: 'text.disabled' } : undefined}>{o.label}</TableCell>
                    <TableCell>{o.room?.name ?? '-'}</TableCell>
                    <TableCell>
                      {o.patchPanelPort
                        ? `${o.patchPanelPort.patchPanel?.name ?? 'Patchfeld'} · Port ${o.patchPanelPort.number}`
                        : '-'}
                    </TableCell>
                    <TableCell>
                      {o.defective
                        ? <Chip size="small" color="error" icon={<ReportProblemIcon />} label="Defekt" />
                        : <Chip size="small" color="success" variant="outlined" label="OK" />}
                    </TableCell>
                    <TableCell align="right"><Chip size="small" label={o.devices?.length ?? 0} /></TableCell>
                    <TableCell align="right" onClick={(e) => e.stopPropagation()}>
                      <Tooltip title="QR-Etikett">
                        <IconButton size="small" onClick={() => setQr({ title: `QR-Etikett – ${o.label}`, labels: [outletLabel(o)] })}>
                          <QrCode2Icon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      {canWrite && (
                        <Tooltip title={o.defective ? 'Als funktionsfähig markieren' : 'Als defekt markieren'}>
                          <IconButton size="small" color={o.defective ? 'success' : 'warning'}
                            disabled={toggleDefectiveMutation.isPending}
                            onClick={() => toggleDefectiveMutation.mutate(o)}>
                            {o.defective ? <CheckCircleIcon fontSize="small" /> : <ReportProblemIcon fontSize="small" />}
                          </IconButton>
                        </Tooltip>
                      )}
                      {canWrite && (
                        <Tooltip title="Bearbeiten">
                          <IconButton size="small" onClick={() => openEdit(o)}><EditIcon fontSize="small" /></IconButton>
                        </Tooltip>
                      )}
                      {canDelete && (
                        <Tooltip title="Löschen">
                          <IconButton size="small" color="error" onClick={() => { setDeleteError(undefined); setToDelete(o); }}>
                            <DeleteIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      )}
                    </TableCell>
                  </TableRow>
                    ))}
                  </Fragment>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <FormDialog
        open={editing !== null}
        title={editing?.id ? 'Datendose bearbeiten' : createMode === 'multi' ? 'Mehrere Datendosen anlegen' : 'Neue Datendose'}
        onSubmit={handleSubmit}
        onCancel={() => setEditing(null)}
        loading={saveMutation.isPending || bulkSaveMutation.isPending}
        error={formError}
      >
        <Stack spacing={2} sx={{ mt: 1 }}>
          {!editing?.id && (
            <ToggleButtonGroup
              exclusive size="small" color="primary" value={createMode}
              onChange={(_, v) => { if (v) setCreateMode(v); }}
            >
              <ToggleButton value="single">Einzeln</ToggleButton>
              <ToggleButton value="multi">Mehrere</ToggleButton>
            </ToggleButtonGroup>
          )}
          {!editing?.id && createMode === 'multi' ? (
            <BulkOutletFields rooms={rooms ?? []} onChange={handleBulkChange} />
          ) : (
            <>
              <TextField label="Bezeichnung" value={form.label} required fullWidth autoFocus
                onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))} />
              <RoomPicker
                rooms={rooms ?? []}
                value={form.roomId}
                onChange={(roomId) => setForm((f) => ({ ...f, roomId }))}
              />
              <TextField label="Beschreibung" value={form.description} multiline minRows={2} fullWidth
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
              {/* „Defekt" nur beim Bearbeiten – neue Dosen sind nicht defekt; der
                  Status wird sonst über den Schnell-Umschalter in der Liste gesetzt. */}
              {editing?.id && (
                <FormControlLabel
                  control={<Switch color="error" checked={form.defective}
                    onChange={(e) => setForm((f) => ({ ...f, defective: e.target.checked }))} />}
                  label="Als defekt markiert" />
              )}
            </>
          )}
        </Stack>
      </FormDialog>

      <ConfirmDialog
        open={toDelete !== null}
        title="Datendose löschen"
        message={toDelete
          ? `Datendose „${toDelete.label}" wirklich löschen?` +
            (toDelete.devices?.length ? ` Es sind noch ${toDelete.devices.length} Gerät(e) zugeordnet.` : '')
          : ''}
        destructive
        confirmLabel="Löschen"
        loading={deleteMutation.isPending}
        error={deleteError}
        onConfirm={async () => { if (toDelete) await deleteMutation.mutateAsync(toDelete.id); }}
        onCancel={() => setToDelete(null)}
      />

      <QrLabelsDialog
        open={qr !== null}
        title={qr?.title ?? ''}
        labels={qr?.labels ?? []}
        onClose={() => setQr(null)}
      />
    </Box>
  );
}

import { Fragment, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Box, Button, Card, CardContent, Chip, IconButton, LinearProgress, MenuItem, Stack, Table,
  TableBody, TableCell, TableHead, TableRow, TextField, Tooltip, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import ViewModuleIcon from '@mui/icons-material/ViewModule';
import QrCode2Icon from '@mui/icons-material/QrCode2';
import UnfoldMoreIcon from '@mui/icons-material/UnfoldMore';
import UnfoldLessIcon from '@mui/icons-material/UnfoldLess';
import { api } from '../api/client';
import { useAuth } from '../store/auth';
import { FormDialog } from '../components/FormDialog';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { QrLabelsDialog, type QrLabel } from '../components/QrLabelsDialog';
import { LocationFilter, useSiteFilter } from '../components/LocationFilter';
import { GroupRow } from '../components/GroupRow';
import { errorMessage, roomLabel } from '../lib/format';
import { allGroupKeys, groupBySiteThenFloor, matchesSite } from '../lib/location';
import { useCollapse } from '../lib/useCollapse';
import type { Rack, Room } from '../types';

const rackLabel = (r: Rack): QrLabel => ({
  id: r.id, title: r.name, sub: r.room ? roomLabel(r.room) : undefined, path: `/racks/${r.id}`,
});

interface RackForm {
  name: string;
  heightUnits: string;
  roomId: string;
  description: string;
}
const EMPTY: RackForm = { name: '', heightUnits: '42', roomId: '', description: '' };

function toForm(r: Rack): RackForm {
  return {
    name: r.name,
    heightUnits: String(r.heightUnits),
    roomId: r.roomId != null ? String(r.roomId) : '',
    description: r.description ?? '',
  };
}

export function Racks() {
  const role = useAuth((s) => s.user?.role);
  const canWrite = role === 'ADMIN' || role === 'TECHNICIAN';
  const canDelete = role === 'ADMIN';
  const qc = useQueryClient();
  const navigate = useNavigate();

  const { data, isLoading } = useQuery({
    queryKey: ['racks'],
    queryFn: async () => (await api.get<Rack[]>('/racks')).data,
  });
  const { data: rooms } = useQuery({
    queryKey: ['rooms'],
    queryFn: async () => (await api.get<Room[]>('/rooms')).data,
    enabled: canWrite,
  });

  const { siteId, setSiteId } = useSiteFilter('nv_filter_racks');

  const [editing, setEditing] = useState<{ id?: number } | null>(null);
  const [form, setForm] = useState<RackForm>(EMPTY);
  const [formError, setFormError] = useState<string>();
  const [toDelete, setToDelete] = useState<Rack | null>(null);
  const [deleteError, setDeleteError] = useState<string>();
  const [qr, setQr] = useState<{ title: string; labels: QrLabel[] } | null>(null);

  // Racks ohne Raum haben keinen Standort und würden vom Standortfilter sonst
  // verschwinden (frisch angelegtes Rack scheinbar „weg"). Sie bleiben daher in
  // der Gruppe „Nicht zugeordnet" immer sichtbar.
  const groups = groupBySiteThenFloor((data ?? []).filter((r) => !r.room || matchesSite(r.room, siteId)), (r) => r.room);
  const groupKeys = allGroupKeys(groups);
  const { isOpen, toggle, allOpen, toggleAll } = useCollapse();

  const openCreate = () => { setForm(EMPTY); setFormError(undefined); setEditing({}); };
  const openEdit = (r: Rack) => { setForm(toForm(r)); setFormError(undefined); setEditing({ id: r.id }); };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        name: form.name.trim(),
        heightUnits: form.heightUnits.trim() === '' ? undefined : Number(form.heightUnits),
        roomId: form.roomId.trim() === '' ? undefined : Number(form.roomId),
        description: form.description.trim() || undefined,
      };
      if (editing?.id) await api.patch(`/racks/${editing.id}`, payload);
      else await api.post('/racks', payload);
    },
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['racks'] }); setEditing(null); },
    onError: (e) => setFormError(errorMessage(e)),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => { await api.delete(`/racks/${id}`); },
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['racks'] }); setToDelete(null); },
    onError: (e) => setDeleteError(errorMessage(e)),
  });

  const handleSubmit = async () => {
    setFormError(undefined);
    if (!form.name.trim()) { setFormError('Name ist erforderlich.'); return; }
    if (form.heightUnits.trim() !== '' && (!Number.isInteger(Number(form.heightUnits)) || Number(form.heightUnits) < 1)) {
      setFormError('Höheneinheiten müssen eine positive ganze Zahl sein.');
      return;
    }
    await saveMutation.mutateAsync();
  };

  return (
    <Box>
      <Stack direction="row" alignItems="center" spacing={2} sx={{ mb: 2 }}>
        <Typography variant="h5">Racks</Typography>
        <LocationFilter siteId={siteId} onChange={setSiteId} />
        <Box sx={{ flex: 1 }} />
        <Button startIcon={allOpen ? <UnfoldLessIcon /> : <UnfoldMoreIcon />} sx={{ mr: 1 }}
          disabled={groups.length === 0} onClick={() => toggleAll(groupKeys)}>
          {allOpen ? 'Alle einklappen' : 'Alle ausklappen'}
        </Button>
        <Button startIcon={<QrCode2Icon />} sx={{ mr: 1 }} disabled={!data?.length}
          onClick={() => setQr({ title: 'QR-Etiketten – Racks', labels: (data ?? []).map(rackLabel) })}>
          Etiketten drucken
        </Button>
        {canWrite && (
          <Button variant="contained" startIcon={<AddIcon />} onClick={openCreate}>Neues Rack</Button>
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
                  <TableCell>Name</TableCell>
                  <TableCell>Raum</TableCell>
                  <TableCell align="right">HE</TableCell>
                  <TableCell align="right">Switches</TableCell>
                  <TableCell align="right">Patchfelder</TableCell>
                  <TableCell align="right">Aktionen</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {groups.length === 0 && (
                  <TableRow><TableCell colSpan={6}>Keine Racks.</TableCell></TableRow>
                )}
                {groups.map((site) => (
                  <Fragment key={site.key}>
                    <GroupRow colSpan={6} label={site.siteName} count={site.count}
                      open={isOpen(site.key)} level={0} onToggle={() => toggle(site.key)} />
                    {isOpen(site.key) && site.floors.map((fl) => (
                      <Fragment key={fl.key}>
                        <GroupRow colSpan={6} label={fl.label} count={fl.items.length}
                          open={isOpen(fl.key)} level={1} onToggle={() => toggle(fl.key)} />
                        {isOpen(fl.key) && fl.items.map((r) => (
                      <TableRow key={r.id} hover sx={{ cursor: 'pointer' }} onClick={() => navigate(`/racks/${r.id}`)}>
                        <TableCell>{r.name}</TableCell>
                        <TableCell>{r.room?.name ?? '-'}</TableCell>
                        <TableCell align="right">{r.heightUnits}</TableCell>
                        <TableCell align="right"><Chip size="small" label={r._count?.switches ?? 0} /></TableCell>
                        <TableCell align="right"><Chip size="small" label={r._count?.patchPanels ?? 0} /></TableCell>
                        <TableCell align="right" onClick={(e) => e.stopPropagation()}>
                          <Tooltip title="Rack-Ansicht öffnen">
                            <IconButton size="small" onClick={() => navigate(`/racks/${r.id}`)}><ViewModuleIcon fontSize="small" /></IconButton>
                          </Tooltip>
                          <Tooltip title="QR-Etikett">
                            <IconButton size="small" onClick={() => setQr({ title: `QR-Etikett – ${r.name}`, labels: [rackLabel(r)] })}>
                              <QrCode2Icon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                          {canWrite && (
                            <Tooltip title="Bearbeiten">
                              <IconButton size="small" onClick={() => openEdit(r)}><EditIcon fontSize="small" /></IconButton>
                            </Tooltip>
                          )}
                          {canDelete && (
                            <Tooltip title="Löschen">
                              <IconButton size="small" color="error" onClick={() => { setDeleteError(undefined); setToDelete(r); }}>
                                <DeleteIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          )}
                        </TableCell>
                      </TableRow>
                        ))}
                      </Fragment>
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
        title={editing?.id ? 'Rack bearbeiten' : 'Neues Rack'}
        onSubmit={handleSubmit}
        onCancel={() => setEditing(null)}
        loading={saveMutation.isPending}
        error={formError}
      >
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField label="Name" value={form.name} required fullWidth autoFocus
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
          <TextField label="Höheneinheiten (HE)" type="number" value={form.heightUnits} fullWidth
            onChange={(e) => setForm((f) => ({ ...f, heightUnits: e.target.value }))} />
          <TextField select label="Raum" value={form.roomId} fullWidth
            onChange={(e) => setForm((f) => ({ ...f, roomId: e.target.value }))}>
            <MenuItem value="">— keiner —</MenuItem>
            {rooms?.map((r) => <MenuItem key={r.id} value={String(r.id)}>{roomLabel(r)}</MenuItem>)}
          </TextField>
          <TextField label="Beschreibung" value={form.description} multiline minRows={2} fullWidth
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
        </Stack>
      </FormDialog>

      <ConfirmDialog
        open={toDelete !== null}
        title="Rack löschen"
        message={toDelete
          ? `Rack „${toDelete.name}" wirklich löschen?` +
            ((toDelete._count?.switches || toDelete._count?.patchPanels)
              ? ` Enthält ${toDelete._count?.switches ?? 0} Switch(es) und ${toDelete._count?.patchPanels ?? 0} Patchfeld(er) — deren Rack-Zuordnung wird entfernt.`
              : '')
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

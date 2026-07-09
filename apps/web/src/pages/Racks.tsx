import { Fragment, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Box, Button, Card, CardContent, Chip, IconButton, LinearProgress, MenuItem, Stack, Table,
  TableBody, TableCell, TableHead, TableRow, TextField, Tooltip, Typography,
} from '@mui/material';
import { ScrollTable } from '../components/ScrollTable';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import ViewModuleIcon from '@mui/icons-material/ViewModule';
import QrCode2Icon from '@mui/icons-material/QrCode2';
import UnfoldMoreIcon from '@mui/icons-material/UnfoldMore';
import UnfoldLessIcon from '@mui/icons-material/UnfoldLess';
import { api } from '../api/client';
import { useRole } from '../lib/useRole';
import { FormDialog } from '../components/FormDialog';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { QrLabelsDialog, type QrLabel } from '../components/QrLabelsDialog';
import { LocationFilter, useSiteFilter } from '../components/LocationFilter';
import { GroupRow } from '../components/GroupRow';
import { errorMessage, roomLabel } from '../lib/format';
import { allGroupKeys, groupBySiteThenFloor, matchesSite } from '../lib/location';
import { useCollapse } from '../lib/useCollapse';
import type { Building, Floor, Rack, Room } from '../types';

const rackLabel = (r: Rack): QrLabel => ({
  id: r.id, title: r.name, sub: r.room ? roomLabel(r.room) : undefined, path: `/racks/${r.id}`,
});

interface RackForm {
  name: string;
  heightUnits: string;
  // Gebäude/Geschoss dienen nur der kaskadierenden Raumauswahl (nicht gespeichert).
  buildingId: string;
  floorId: string;
  roomId: string;
  description: string;
}
const EMPTY: RackForm = { name: '', heightUnits: '42', buildingId: '', floorId: '', roomId: '', description: '' };

function toForm(r: Rack): RackForm {
  return {
    name: r.name,
    heightUnits: String(r.heightUnits),
    buildingId: r.room?.floor?.buildingId != null ? String(r.room.floor.buildingId) : '',
    floorId: r.room?.floorId != null ? String(r.room.floorId) : '',
    roomId: r.roomId != null ? String(r.roomId) : '',
    description: r.description ?? '',
  };
}

export function Racks() {
  const { canWrite, canDelete } = useRole();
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
  const { isOpen, toggle, allOpen, toggleAll } = useCollapse('nv_collapse_racks');

  const openCreate = () => { setForm(EMPTY); setFormError(undefined); setEditing({}); };
  const openEdit = (r: Rack) => { setForm(toForm(r)); setFormError(undefined); setEditing({ id: r.id }); };

  // Standort für die Raumauswahl: beim Anlegen aus dem Übersichtsfilter, beim
  // Bearbeiten aus dem bestehenden Raum des Racks (damit es filterunabhängig geht).
  const editingRack = editing?.id != null ? (data ?? []).find((r) => r.id === editing.id) : undefined;
  const dialogSiteId = editing?.id
    ? (editingRack?.room?.floor?.building?.siteId ?? siteId)
    : siteId;

  // Kaskade Gebäude -> Geschoss -> Raum, abgeleitet aus der Raumliste.
  const dialogBuildings = useMemo(() => {
    const m = new Map<number, Building>();
    for (const r of rooms ?? []) {
      const b = r.floor?.building;
      if (b && dialogSiteId != null && b.siteId === dialogSiteId) m.set(b.id, b);
    }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [rooms, dialogSiteId]);

  const dialogFloors = useMemo(() => {
    const m = new Map<number, Floor>();
    for (const r of rooms ?? []) {
      const fl = r.floor;
      if (fl && form.buildingId !== '' && fl.buildingId === Number(form.buildingId)) m.set(fl.id, fl);
    }
    return [...m.values()].sort((a, b) => (a.level ?? 0) - (b.level ?? 0) || a.name.localeCompare(b.name));
  }, [rooms, form.buildingId]);

  const dialogRooms = useMemo(() => (
    (rooms ?? [])
      .filter((r) => form.floorId !== '' && r.floorId === Number(form.floorId))
      .sort((a, b) => a.name.localeCompare(b.name))
  ), [rooms, form.floorId]);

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
      <Box sx={{ display: 'flex', flexDirection: { xs: 'column', lg: 'row' }, alignItems: { xs: 'stretch', lg: 'flex-start' }, justifyContent: 'space-between', gap: 1, mb: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', columnGap: 2, rowGap: 1, flexWrap: 'wrap', minWidth: 0, flex: { xs: '0 1 auto', lg: '1 1 320px' }, width: { xs: '100%', lg: 'auto' } }}>
          <Typography variant="h5" sx={{ flexShrink: 0 }}>Racks</Typography>
          <LocationFilter siteId={siteId} onChange={setSiteId} />
        </Box>
        <Box sx={{
          display: 'flex', alignItems: 'center', justifyContent: { xs: 'flex-start', lg: 'flex-end' },
          width: { xs: '100%', lg: 'auto' },
          gap: 1, flexWrap: 'wrap', maxWidth: '100%', '& .MuiButton-root': { flexShrink: 0 },
        }}>
          <Button startIcon={allOpen ? <UnfoldLessIcon /> : <UnfoldMoreIcon />}
            disabled={groups.length === 0} onClick={() => toggleAll(groupKeys)}>
            {allOpen ? 'Alle einklappen' : 'Alle ausklappen'}
          </Button>
          <Button startIcon={<QrCode2Icon />} disabled={!data?.length}
            onClick={() => setQr({ title: 'QR-Etiketten – Racks', labels: (data ?? []).map(rackLabel) })}>
            Etiketten drucken
          </Button>
          {canWrite && (
            <Tooltip title={siteId == null ? 'Erst oben einen Standort wählen' : ''}>
              <Box component="span" sx={{ display: 'inline-flex' }}>
                <Button variant="contained" startIcon={<AddIcon />} disabled={siteId == null} onClick={openCreate}>
                  Neues Rack
                </Button>
              </Box>
            </Tooltip>
          )}
        </Box>
      </Box>
      <Card>
        <CardContent>
          {isLoading ? (
            <LinearProgress />
          ) : (
            <ScrollTable size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Name</TableCell>
                  <TableCell>Raum</TableCell>
                  <TableCell align="right">HE</TableCell>
                  <TableCell align="right">Netzwerkknoten</TableCell>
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
            </ScrollTable>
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
          <TextField select label="Gebäude" value={form.buildingId} fullWidth
            disabled={dialogSiteId == null}
            helperText={dialogSiteId == null ? 'Erst in der Übersicht einen Standort wählen' : undefined}
            onChange={(e) => setForm((f) => ({ ...f, buildingId: e.target.value, floorId: '', roomId: '' }))}>
            <MenuItem value="">— keines —</MenuItem>
            {dialogBuildings.map((b) => <MenuItem key={b.id} value={String(b.id)}>{b.name}</MenuItem>)}
          </TextField>
          <TextField select label="Geschoss" value={form.floorId} fullWidth
            disabled={form.buildingId === ''}
            onChange={(e) => setForm((f) => ({ ...f, floorId: e.target.value, roomId: '' }))}>
            <MenuItem value="">— keines —</MenuItem>
            {dialogFloors.map((fl) => <MenuItem key={fl.id} value={String(fl.id)}>{fl.name}</MenuItem>)}
          </TextField>
          <TextField select label="Raum" value={form.roomId} fullWidth
            disabled={form.floorId === ''}
            onChange={(e) => setForm((f) => ({ ...f, roomId: e.target.value }))}>
            <MenuItem value="">— keiner —</MenuItem>
            {dialogRooms.map((r) => <MenuItem key={r.id} value={String(r.id)}>{r.name}</MenuItem>)}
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
              ? ` Enthält ${toDelete._count?.switches ?? 0} Netzwerkknoten und ${toDelete._count?.patchPanels ?? 0} Patchfeld(er) — deren Rack-Zuordnung wird entfernt.`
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

import { Fragment, useCallback, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  Box, Button, Card, CardContent, Chip, FormControlLabel, IconButton, LinearProgress,
  Stack, Switch, Table, TableBody, TableCell, TableHead, TableRow, TextField, ToggleButton,
  ToggleButtonGroup, Tooltip, Typography,
} from '@mui/material';
import { ScrollTable } from '../components/ScrollTable';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import ReportProblemIcon from '@mui/icons-material/ReportProblem';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ComputerIcon from '@mui/icons-material/Computer';
import UnfoldMoreIcon from '@mui/icons-material/UnfoldMore';
import UnfoldLessIcon from '@mui/icons-material/UnfoldLess';
import { api } from '../api/client';
import { useRole } from '../lib/useRole';
import { FormDialog } from '../components/FormDialog';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { LocationFilter, useSiteFilter } from '../components/LocationFilter';
import { TableSearch, matchesSearch } from '../components/TableSearch';
import { RoomPicker } from '../components/RoomPicker';
import { BulkOutletFields, type BulkOutletData } from '../components/BulkOutletFields';
import { GroupRow } from '../components/GroupRow';
import { errorMessage } from '../lib/format';
import { allGroupKeys, groupBySiteThenFloor, matchesSite } from '../lib/location';
import { useCollapse } from '../lib/useCollapse';
import { usePersistentState } from '../lib/usePersistentState';
import type { Outlet, Room } from '../types';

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
  const { canWrite, canDelete } = useRole();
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
  // Filter bleiben (wie der Standortfilter) über Besuche hinweg erhalten.
  const [defectiveOnly, setDefectiveOnly] = usePersistentState('nv_defective_outlets', false);
  const [connectedOnly, setConnectedOnly] = usePersistentState('nv_connected_outlets', false);
  const [search, setSearch] = usePersistentState<string>('nv_search_outlets', '');
  // Klapp-Zustand der Standort-/Etagengruppen (standardmäßig alles offen).
  const { isOpen, toggle, allOpen, toggleAll } = useCollapse('nv_collapse_outlets');
  // Anlege-Modus: einzeln oder mehrere (Muster-Generator).
  const [createMode, setCreateMode] = useState<'single' | 'multi'>('single');
  const [bulkData, setBulkData] = useState<BulkOutletData | null>(null);
  const handleBulkChange = useCallback((d: BulkOutletData) => setBulkData(d), []);
  const { siteId, setSiteId } = useSiteFilter('nv_filter_outlets');

  const visible = (data ?? [])
    .filter((o) => (defectiveOnly ? o.defective : true))
    .filter((o) => (connectedOnly ? (o.devices?.length ?? 0) > 0 : true))
    .filter((o) => matchesSite(o.room, siteId))
    .filter((o) => matchesSearch(search, [o.label, o.description, o.room?.name,
      o.room?.floor?.name, o.room?.floor?.building?.name, o.room?.floor?.building?.site?.name,
      o.patchPanelPort?.patchPanel?.name,
      o.patchPanelPort ? `Port ${o.patchPanelPort.number}` : undefined,
      o.defective ? 'defekt' : 'ok funktionsfaehig',
      ...(o.devices ?? []).flatMap((d) => [d.name, d.ipAddress, d.macAddress]),
    ]));
  const groups = groupBySiteThenFloor(visible, (o) => o.room);
  const groupKeys = allGroupKeys(groups);
  const defectiveCount = data?.filter((o) => o.defective).length ?? 0;
  const connectedCount = data?.filter((o) => (o.devices?.length ?? 0) > 0).length ?? 0;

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
      <Box sx={{ display: 'flex', flexDirection: { xs: 'column', lg: 'row' }, alignItems: { xs: 'stretch', lg: 'flex-start' }, justifyContent: 'space-between', gap: 1, mb: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', columnGap: 2, rowGap: 1, flexWrap: 'wrap', minWidth: 0, flex: { xs: '0 1 auto', lg: '1 1 560px' }, width: { xs: '100%', lg: 'auto' } }}>
          <Typography variant="h5" sx={{ flexShrink: 0 }}>Datendosen</Typography>
          <LocationFilter siteId={siteId} onChange={setSiteId} />
          <TableSearch value={search} onChange={setSearch} placeholder="Dose, Raum, Standort, Gerät…" />
        </Box>
        <Box sx={{
          display: 'flex', alignItems: 'center', justifyContent: { xs: 'flex-start', lg: 'flex-end' },
          width: { xs: '100%', lg: 'auto' },
          gap: 1, flexWrap: 'wrap', maxWidth: '100%',
          '& .MuiButton-root, & .MuiChip-root': { flexShrink: 0 },
        }}>
          <Chip
            icon={<ReportProblemIcon />}
            label={`Nur defekte${defectiveCount ? ` (${defectiveCount})` : ''}`}
            color={defectiveOnly ? 'error' : 'default'}
            variant={defectiveOnly ? 'filled' : 'outlined'}
            onClick={() => setDefectiveOnly(!defectiveOnly)}
          />
          <Chip
            icon={<ComputerIcon />}
            label={`Nur mit Gerät${connectedCount ? ` (${connectedCount})` : ''}`}
            color={connectedOnly ? 'primary' : 'default'}
            variant={connectedOnly ? 'filled' : 'outlined'}
            onClick={() => setConnectedOnly(!connectedOnly)}
          />
          <Button startIcon={allOpen ? <UnfoldLessIcon /> : <UnfoldMoreIcon />}
            disabled={groups.length === 0} onClick={() => toggleAll(groupKeys)}>
            {allOpen ? 'Alle einklappen' : 'Alle ausklappen'}
          </Button>
          {canWrite && (
            <Button variant="contained" startIcon={<AddIcon />} onClick={openCreate}>Neue Datendose</Button>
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
                {groups.map((site) => (
                  <Fragment key={site.key}>
                    <GroupRow colSpan={6} label={site.siteName} count={site.count}
                      open={isOpen(site.key)} level={0} onToggle={() => toggle(site.key)} />
                    {isOpen(site.key) && site.floors.map((f) => (
                      <Fragment key={f.key}>
                        <GroupRow colSpan={6} label={f.label} count={f.items.length}
                          open={isOpen(f.key)} level={1} onToggle={() => toggle(f.key)} />
                        {isOpen(f.key) && f.items.map((o) => (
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
                  </Fragment>
                ))}
              </TableBody>
            </ScrollTable>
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
              <RoomPicker
                rooms={rooms ?? []}
                value={form.roomId}
                onChange={(roomId) => setForm((f) => ({ ...f, roomId }))}
              />
              <TextField label="Bezeichnung" value={form.label} required fullWidth
                onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))} />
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
    </Box>
  );
}

import { Fragment, useCallback, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  Box, Button, Card, CardContent, Chip, Divider, IconButton, LinearProgress, MenuItem, Stack, Table,
  TableBody, TableCell, TableHead, TableRow, TextField, Tooltip, Typography,
} from '@mui/material';
import { ScrollTable } from '../components/ScrollTable';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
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
import { EntitySelect } from '../components/EntitySelect';
import { PanelOutletFields, type PanelOutletInput } from '../components/PanelOutletFields';
import { errorMessage } from '../lib/format';
import { allGroupKeys, groupBySiteThenFloor, matchesSite } from '../lib/location';
import { useCollapse } from '../lib/useCollapse';
import type { Outlet, PatchPanel, PatchPanelMedium, Rack, Room } from '../types';

const MEDIUM_LABEL: Record<PatchPanelMedium, string> = { COPPER: 'Kupfer', FIBER: 'Glasfaser' };

const panelLabel = (p: PatchPanel): QrLabel => ({
  id: p.id, title: p.name, sub: [p.rack?.name, p.rack?.room?.name].filter(Boolean).join(' · '), path: `/patchpanels/${p.id}`,
});

interface PanelForm {
  name: string;
  description: string;
  medium: PatchPanelMedium;
  rackId: string;
  rackPosition: string;
  rackUnits: string;
  portCount: string;
}
const EMPTY: PanelForm = {
  name: '', description: '', medium: 'COPPER', rackId: '', rackPosition: '', rackUnits: '1', portCount: '24',
};

function toForm(p: PatchPanel): PanelForm {
  return {
    name: p.name,
    description: p.description ?? '',
    medium: p.medium ?? 'COPPER',
    rackId: p.rackId != null ? String(p.rackId) : '',
    rackPosition: p.rackPosition != null ? String(p.rackPosition) : '',
    rackUnits: String(p.rackUnits ?? 1),
    portCount: String(p.portCount),
  };
}

export function PatchPanels() {
  const navigate = useNavigate();
  const { canWrite, canDelete } = useRole();
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['patchpanels'],
    queryFn: async () => (await api.get<PatchPanel[]>('/patchpanels')).data,
  });
  const { data: racks } = useQuery({
    queryKey: ['racks'],
    queryFn: async () => (await api.get<Rack[]>('/racks')).data,
    enabled: canWrite,
  });
  // Räume & Dosen nur für den Anlegedialog (direkt Dosen mit anlegen/verknüpfen).
  const { data: rooms } = useQuery({
    queryKey: ['rooms'],
    queryFn: async () => (await api.get<Room[]>('/rooms')).data,
    enabled: canWrite,
  });
  const { data: outlets } = useQuery({
    queryKey: ['outlets'],
    queryFn: async () => (await api.get<Outlet[]>('/outlets')).data,
    enabled: canWrite,
  });

  const { siteId, setSiteId } = useSiteFilter('nv_filter_patchpanels');

  const [editing, setEditing] = useState<{ id?: number } | null>(null);
  const [form, setForm] = useState<PanelForm>(EMPTY);
  const [panelOutlets, setPanelOutlets] = useState<PanelOutletInput[]>([]);
  const handlePanelOutletsChange = useCallback((o: PanelOutletInput[]) => setPanelOutlets(o), []);
  const [formError, setFormError] = useState<string>();
  const [toDelete, setToDelete] = useState<PatchPanel | null>(null);
  const [deleteError, setDeleteError] = useState<string>();
  const [qr, setQr] = useState<{ title: string; labels: QrLabel[] } | null>(null);

  const getRoom = (p: PatchPanel) => p.rack?.room;
  const groups = groupBySiteThenFloor((data ?? []).filter((p) => matchesSite(getRoom(p), siteId)), getRoom);
  const groupKeys = allGroupKeys(groups);
  const { isOpen, toggle, allOpen, toggleAll } = useCollapse('nv_collapse_patchpanels');
  const colCount = canWrite ? 8 : 7;
  const editingPanel = editing?.id != null ? (data ?? []).find((p) => p.id === editing.id) : undefined;
  const dialogSiteId = editing?.id != null
    ? (editingPanel?.rack?.room?.floor?.building?.site?.id ?? siteId)
    : siteId;
  const dialogRacks = (racks ?? []).filter((r) => matchesSite(r.room, dialogSiteId));
  const dialogRooms = (rooms ?? []).filter((r) => matchesSite(r, dialogSiteId));
  const dialogOutlets = (outlets ?? []).filter((o) => matchesSite(o.room, dialogSiteId));

  const openCreate = () => {
    if (siteId == null) return;
    setForm(EMPTY); setPanelOutlets([]); setFormError(undefined); setEditing({});
  };
  const openEdit = (p: PatchPanel) => { setForm(toForm(p)); setFormError(undefined); setEditing({ id: p.id }); };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const num = (s: string) => (s.trim() === '' ? undefined : Number(s));
      const payload: Record<string, unknown> = {
        name: form.name.trim(),
        description: form.description.trim() || null,
        medium: form.medium,
        rackId: num(form.rackId),
        rackPosition: num(form.rackPosition),
        rackUnits: num(form.rackUnits),
      };
      payload.portCount = num(form.portCount);
      if (editing?.id) {
        await api.patch(`/patchpanels/${editing.id}`, payload);
      } else {
        if (panelOutlets.length) payload.outlets = panelOutlets;
        await api.post('/patchpanels', payload);
      }
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['patchpanels'] }),
        qc.invalidateQueries({ queryKey: ['outlets'] }),
      ]);
      setEditing(null);
    },
    onError: (e) => setFormError(errorMessage(e)),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => { await api.delete(`/patchpanels/${id}`); },
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['patchpanels'] }); setToDelete(null); },
    onError: (e) => setDeleteError(errorMessage(e)),
  });

  const handleSubmit = async () => {
    setFormError(undefined);
    if (!form.name.trim()) { setFormError('Name ist erforderlich.'); return; }
    await saveMutation.mutateAsync();
  };

  return (
    <Box>
      <Box sx={{ display: 'flex', flexDirection: { xs: 'column', lg: 'row' }, alignItems: { xs: 'stretch', lg: 'flex-start' }, justifyContent: 'space-between', gap: 1, mb: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', columnGap: 2, rowGap: 1, flexWrap: 'wrap', minWidth: 0, flex: { xs: '0 1 auto', lg: '1 1 320px' }, width: { xs: '100%', lg: 'auto' } }}>
          <Typography variant="h5" sx={{ flexShrink: 0 }}>Patchfelder</Typography>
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
            onClick={() => setQr({ title: 'QR-Etiketten – Patchfelder', labels: (data ?? []).map(panelLabel) })}>
            Etiketten drucken
          </Button>
          {canWrite && (
            <Tooltip title={siteId == null ? 'Erst oben einen Standort wählen' : ''}>
              <Box component="span" sx={{ display: 'inline-flex' }}>
                <Button variant="contained" startIcon={<AddIcon />} disabled={siteId == null} onClick={openCreate}>
                  Neues Patchfeld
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
                  <TableCell>Bemerkung</TableCell>
                  <TableCell>Typ</TableCell>
                  <TableCell>Rack</TableCell>
                  <TableCell>Raum</TableCell>
                  <TableCell align="right" sx={{ display: { xs: 'none', md: 'table-cell' } }}>Position (HE)</TableCell>
                  <TableCell align="right">Ports</TableCell>
                  {canWrite && <TableCell align="right">Aktionen</TableCell>}
                </TableRow>
              </TableHead>
              <TableBody>
                {groups.length === 0 && (
                  <TableRow><TableCell colSpan={colCount}>Keine Patchfelder.</TableCell></TableRow>
                )}
                {groups.map((site) => (
                  <Fragment key={site.key}>
                    <GroupRow colSpan={colCount} label={site.siteName} count={site.count}
                      open={isOpen(site.key)} level={0} onToggle={() => toggle(site.key)} />
                    {isOpen(site.key) && site.floors.map((fl) => (
                      <Fragment key={fl.key}>
                        <GroupRow colSpan={colCount} label={fl.label} count={fl.items.length}
                          open={isOpen(fl.key)} level={1} onToggle={() => toggle(fl.key)} />
                        {isOpen(fl.key) && fl.items.map((p) => (
                      <TableRow key={p.id} hover sx={{ cursor: 'pointer' }} onClick={() => navigate(`/patchpanels/${p.id}`)}>
                        <TableCell>{p.name}</TableCell>
                        <TableCell>
                          <Typography variant="body2" color="text.secondary" noWrap sx={{ maxWidth: 260 }}>
                            {p.description ?? ''}
                          </Typography>
                        </TableCell>
                        <TableCell>
                          <Chip size="small" variant="outlined"
                            color={p.medium === 'FIBER' ? 'info' : 'default'}
                            label={MEDIUM_LABEL[p.medium ?? 'COPPER']} />
                        </TableCell>
                        <TableCell>{p.rack?.name ?? '-'}</TableCell>
                        <TableCell>{p.rack?.room?.name ?? '-'}</TableCell>
                        <TableCell align="right" sx={{ display: { xs: 'none', md: 'table-cell' } }}>{p.rackPosition ?? '-'}</TableCell>
                        <TableCell align="right"><Chip size="small" label={p._count?.ports ?? p.portCount} /></TableCell>
                        {canWrite && (
                          <TableCell align="right" onClick={(e) => e.stopPropagation()}>
                            <Tooltip title="Bearbeiten">
                              <IconButton size="small" onClick={() => openEdit(p)}><EditIcon fontSize="small" /></IconButton>
                            </Tooltip>
                            {canDelete && (
                              <Tooltip title="Löschen">
                                <IconButton size="small" color="error" onClick={() => { setDeleteError(undefined); setToDelete(p); }}>
                                  <DeleteIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                            )}
                          </TableCell>
                        )}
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
        title={editing?.id ? 'Patchfeld bearbeiten' : 'Neues Patchfeld'}
        onSubmit={handleSubmit}
        onCancel={() => setEditing(null)}
        loading={saveMutation.isPending}
        error={formError}
      >
        <Stack spacing={2} sx={{ mt: 1 }}>
          <Stack direction="row" spacing={2}>
            <TextField label="Name" value={form.name} required fullWidth autoFocus
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
            <TextField select label="Typ" value={form.medium} sx={{ minWidth: 150 }}
              onChange={(e) => setForm((f) => ({ ...f, medium: e.target.value as PatchPanelMedium }))}>
              <MenuItem value="COPPER">Kupfer</MenuItem>
              <MenuItem value="FIBER">Glasfaser</MenuItem>
            </TextField>
          </Stack>
          <TextField label="Bemerkung" value={form.description} multiline minRows={2} fullWidth
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
          <Stack direction="row" spacing={2}>
            <EntitySelect
              label="Rack"
              value={form.rackId === '' ? '' : Number(form.rackId)}
              onChange={(id) => setForm((f) => ({ ...f, rackId: id === '' ? '' : String(id) }))}
              options={dialogRacks.map((r) => ({ id: r.id, label: r.name, sub: r.room?.name ?? undefined }))}
            />
            <TextField label="Position (HE)" type="number" value={form.rackPosition} fullWidth
              onChange={(e) => setForm((f) => ({ ...f, rackPosition: e.target.value }))} />
            <TextField label="Höhe (HE)" type="number" value={form.rackUnits} fullWidth
              onChange={(e) => setForm((f) => ({ ...f, rackUnits: e.target.value }))} />
          </Stack>
          <TextField label="Port-Anzahl" type="number" value={form.portCount} fullWidth
            helperText={editing?.id
              ? 'Erhöhen legt neue Ports an, Verringern entfernt nur freie Ports am Ende'
              : 'Legt die Ports beim Anlegen an'}
            onChange={(e) => setForm((f) => ({ ...f, portCount: e.target.value }))} />
          {!editing?.id && (
            <>
              <Divider />
              <PanelOutletFields
                portCount={Number(form.portCount) || 0}
                rooms={dialogRooms}
                outlets={dialogOutlets}
                onChange={handlePanelOutletsChange}
              />
            </>
          )}
        </Stack>
      </FormDialog>

      <ConfirmDialog
        open={toDelete !== null}
        title="Patchfeld löschen"
        message={toDelete
          ? `Patchfeld „${toDelete.name}" mit ${toDelete._count?.ports ?? toDelete.portCount} Ports wirklich löschen? Alle Ports und deren Verbindungen werden mit entfernt.`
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

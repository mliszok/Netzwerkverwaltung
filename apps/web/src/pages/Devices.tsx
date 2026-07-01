import { Fragment, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  Box, Button, Card, CardContent, Chip, IconButton, LinearProgress, MenuItem, Stack, Table,
  TableBody, TableCell, TableHead, TableRow, TextField, Tooltip, Typography,
} from '@mui/material';
import { ScrollTable } from '../components/ScrollTable';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import QrCode2Icon from '@mui/icons-material/QrCode2';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import UnfoldMoreIcon from '@mui/icons-material/UnfoldMore';
import UnfoldLessIcon from '@mui/icons-material/UnfoldLess';
import { api } from '../api/client';
import { useAuth } from '../store/auth';
import { FormDialog } from '../components/FormDialog';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { CsvImportDialog } from '../components/CsvImportDialog';
import { QrLabelsDialog, type QrLabel } from '../components/QrLabelsDialog';
import { LocationFilter, useSiteFilter } from '../components/LocationFilter';
import { TableSearch, matchesSearch } from '../components/TableSearch';
import { GroupRow } from '../components/GroupRow';
import { RoomPicker } from '../components/RoomPicker';
import { EntitySelect } from '../components/EntitySelect';
import { errorMessage } from '../lib/format';
import { allGroupKeys, groupBySiteThenFloor, matchesSite } from '../lib/location';
import { useCollapse } from '../lib/useCollapse';
import type { Device, DeviceType, Outlet, Room } from '../types';

const TYPES: { value: DeviceType; label: string }[] = [
  { value: 'PC', label: 'PC' },
  { value: 'NOTEBOOK', label: 'Notebook' },
  { value: 'PRINTER', label: 'Drucker' },
  { value: 'PHONE', label: 'Telefon' },
  { value: 'ACCESS_POINT', label: 'Access Point' },
  { value: 'CAMERA', label: 'Kamera' },
  { value: 'SERVER', label: 'Server' },
  { value: 'NAS', label: 'NAS' },
  { value: 'IOT', label: 'IoT-Gerät' },
  { value: 'OTHER', label: 'Sonstiges' },
];
const typeLabel = (t: DeviceType) => TYPES.find((x) => x.value === t)?.label ?? t;
const deviceLabel = (d: Device): QrLabel => ({
  id: d.id, title: d.name, sub: [typeLabel(d.type), d.ipAddress].filter(Boolean).join(' · '), path: `/devices/${d.id}`,
});

interface DeviceForm {
  name: string;
  type: DeviceType;
  ipAddress: string;
  macAddress: string;
  roomId: string;
  outletId: string;
}
const EMPTY: DeviceForm = { name: '', type: 'PC', ipAddress: '', macAddress: '', roomId: '', outletId: '' };

function toForm(d: Device): DeviceForm {
  return {
    name: d.name,
    type: d.type,
    ipAddress: d.ipAddress ?? '',
    macAddress: d.macAddress ?? '',
    roomId: d.roomId != null ? String(d.roomId) : '',
    outletId: d.outletId != null ? String(d.outletId) : '',
  };
}


export function Devices() {
  const navigate = useNavigate();
  const role = useAuth((s) => s.user?.role);
  const canWrite = role === 'ADMIN' || role === 'TECHNICIAN';
  const canDelete = role === 'ADMIN';
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['devices'],
    queryFn: async () => (await api.get<Device[]>('/devices')).data,
  });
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

  const { siteId, setSiteId } = useSiteFilter('nv_filter_devices');
  const [search, setSearch] = useState('');

  const [editing, setEditing] = useState<{ id?: number } | null>(null);
  const [form, setForm] = useState<DeviceForm>(EMPTY);
  const [formError, setFormError] = useState<string>();
  const [toDelete, setToDelete] = useState<Device | null>(null);
  const [deleteError, setDeleteError] = useState<string>();
  const [qr, setQr] = useState<{ title: string; labels: QrLabel[] } | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const groups = groupBySiteThenFloor(
    (data ?? [])
      .filter((d) => matchesSite(d.room, siteId))
      .filter((d) => matchesSearch(search, [d.name, d.ipAddress, d.macAddress, d.room?.name, d.outlet?.label, typeLabel(d.type)])),
    (d) => d.room,
  );
  const groupKeys = allGroupKeys(groups);
  const { isOpen, toggle, allOpen, toggleAll } = useCollapse();

  const openCreate = () => {
    setForm(EMPTY);
    setFormError(undefined);
    setEditing({});
  };
  const openEdit = (d: Device) => {
    setForm(toForm(d));
    setFormError(undefined);
    setEditing({ id: d.id });
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const str = (s: string) => (s.trim() === '' ? undefined : s.trim());
      const num = (s: string) => (s.trim() === '' ? undefined : Number(s));
      const payload = {
        name: form.name.trim(),
        type: form.type,
        ipAddress: str(form.ipAddress),
        macAddress: str(form.macAddress),
        roomId: num(form.roomId),
        outletId: num(form.outletId),
      };
      if (editing?.id) {
        await api.patch(`/devices/${editing.id}`, payload);
      } else {
        await api.post('/devices', payload);
      }
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['devices'] });
      setEditing(null);
    },
    onError: (e) => setFormError(errorMessage(e)),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      await api.delete(`/devices/${id}`);
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['devices'] });
      setToDelete(null);
    },
    onError: (e) => setDeleteError(errorMessage(e)),
  });

  const handleSubmit = async () => {
    setFormError(undefined);
    if (!form.name.trim()) {
      setFormError('Name ist erforderlich.');
      return;
    }
    await saveMutation.mutateAsync();
  };

  return (
    <Box>
      <Stack direction={{ xs: 'column', sm: 'row' }} alignItems={{ xs: 'stretch', sm: 'center' }}
        spacing={2} sx={{ mb: 2, flexWrap: 'wrap' }}>
        <Typography variant="h5">Geräte</Typography>
        <LocationFilter siteId={siteId} onChange={setSiteId} />
        <TableSearch value={search} onChange={setSearch} placeholder="Name, IP, MAC, Raum…" />
        <Box sx={{ flex: 1 }} />
        <Button startIcon={allOpen ? <UnfoldLessIcon /> : <UnfoldMoreIcon />} sx={{ mr: 1 }}
          disabled={groups.length === 0} onClick={() => toggleAll(groupKeys)}>
          {allOpen ? 'Alle einklappen' : 'Alle ausklappen'}
        </Button>
        <Button startIcon={<QrCode2Icon />} sx={{ mr: 1 }} disabled={!data?.length}
          onClick={() => setQr({ title: 'QR-Etiketten – Geräte', labels: (data ?? []).map(deviceLabel) })}>
          Etiketten drucken
        </Button>
        {canWrite && (
          <Button startIcon={<UploadFileIcon />} sx={{ mr: 1 }} onClick={() => setImportOpen(true)}>
            CSV-Import
          </Button>
        )}
        {canWrite && (
          <Button variant="contained" startIcon={<AddIcon />} onClick={openCreate}>
            Neues Gerät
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
                  <TableCell>Name</TableCell>
                  <TableCell>Typ</TableCell>
                  <TableCell>IP-Adresse</TableCell>
                  <TableCell>MAC-Adresse</TableCell>
                  <TableCell>Raum</TableCell>
                  <TableCell>Datendose</TableCell>
                  <TableCell align="right">Aktionen</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {groups.length === 0 && (
                  <TableRow><TableCell colSpan={7}>Keine Geräte.</TableCell></TableRow>
                )}
                {groups.map((site) => (
                  <Fragment key={site.key}>
                    <GroupRow colSpan={7} label={site.siteName} count={site.count}
                      open={isOpen(site.key)} level={0} onToggle={() => toggle(site.key)} />
                    {isOpen(site.key) && site.floors.map((fl) => (
                      <Fragment key={fl.key}>
                        <GroupRow colSpan={7} label={fl.label} count={fl.items.length}
                          open={isOpen(fl.key)} level={1} onToggle={() => toggle(fl.key)} />
                        {isOpen(fl.key) && fl.items.map((d) => (
                  <TableRow
                    key={d.id}
                    hover
                    sx={{ cursor: 'pointer' }}
                    onClick={() => navigate(`/devices/${d.id}`)}
                  >
                    <TableCell>{d.name}</TableCell>
                    <TableCell><Chip size="small" label={typeLabel(d.type)} /></TableCell>
                    <TableCell>{d.ipAddress ?? '-'}</TableCell>
                    <TableCell>{d.macAddress ?? '-'}</TableCell>
                    <TableCell>{d.room?.name ?? '-'}</TableCell>
                    <TableCell>{d.outlet?.label ?? '-'}</TableCell>
                    <TableCell align="right" onClick={(e) => e.stopPropagation()}>
                      <Tooltip title="QR-Etikett">
                        <IconButton size="small" onClick={() => setQr({ title: `QR-Etikett – ${d.name}`, labels: [deviceLabel(d)] })}>
                          <QrCode2Icon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      {canWrite && (
                        <Tooltip title="Bearbeiten">
                          <IconButton size="small" onClick={() => openEdit(d)}>
                            <EditIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      )}
                      {canDelete && (
                        <Tooltip title="Löschen">
                          <IconButton
                            size="small"
                            color="error"
                            onClick={() => { setDeleteError(undefined); setToDelete(d); }}
                          >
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
        title={editing?.id ? 'Gerät bearbeiten' : 'Neues Gerät'}
        onSubmit={handleSubmit}
        onCancel={() => setEditing(null)}
        loading={saveMutation.isPending}
        error={formError}
      >
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField
            label="Name"
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            required
            fullWidth
            autoFocus
          />
          <TextField
            select
            label="Typ"
            value={form.type}
            onChange={(e) => setForm((f) => ({ ...f, type: e.target.value as DeviceType }))}
            fullWidth
          >
            {TYPES.map((t) => (
              <MenuItem key={t.value} value={t.value}>{t.label}</MenuItem>
            ))}
          </TextField>
          <Stack direction="row" spacing={2}>
            <TextField
              label="IP-Adresse"
              value={form.ipAddress}
              onChange={(e) => setForm((f) => ({ ...f, ipAddress: e.target.value }))}
              fullWidth
            />
            <TextField
              label="MAC-Adresse"
              value={form.macAddress}
              onChange={(e) => setForm((f) => ({ ...f, macAddress: e.target.value }))}
              fullWidth
            />
          </Stack>
          {/* Standort → Gebäude → Etage → Raum; Raumwechsel setzt die Dose zurück. */}
          <RoomPicker
            rooms={rooms ?? []}
            value={form.roomId}
            onChange={(roomId) => setForm((f) => ({ ...f, roomId, outletId: '' }))}
          />
          {/* Nur Dosen des gewählten Raums (plus die aktuell zugeordnete beim Bearbeiten). */}
          <EntitySelect
            label="Datendose"
            disabled={form.roomId === ''}
            value={form.outletId === '' ? '' : Number(form.outletId)}
            onChange={(id) => setForm((f) => ({ ...f, outletId: id === '' ? '' : String(id) }))}
            placeholder="suchen…"
            options={(outlets ?? [])
              .filter((o) => (form.roomId !== '' && String(o.roomId) === form.roomId) || String(o.id) === form.outletId)
              .map((o) => ({
                id: o.id,
                label: o.label,
                // Defekte Dosen sind nicht wählbar (Backend lehnt sie ab) – außer der
                // aktuell zugeordneten, damit Bearbeiten möglich bleibt.
                sub: o.defective ? 'defekt' : undefined,
                disabled: o.defective && String(o.id) !== form.outletId,
              }))}
          />
        </Stack>
      </FormDialog>

      <ConfirmDialog
        open={toDelete !== null}
        title="Gerät löschen"
        message={toDelete ? `Gerät „${toDelete.name}" wirklich löschen?` : ''}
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

      <CsvImportDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Geräte aus CSV importieren"
        importPath="/import/devices"
        templatePath="/import/devices/template"
        onImported={() => qc.invalidateQueries({ queryKey: ['devices'] })}
      />
    </Box>
  );
}

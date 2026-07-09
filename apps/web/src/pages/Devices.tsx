import { Fragment, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  Alert, Box, Button, Card, CardContent, Checkbox, Chip, Divider, IconButton, InputAdornment, LinearProgress, MenuItem,
  Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Tooltip, Typography,
} from '@mui/material';
import { ScrollTable } from '../components/ScrollTable';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import ClearIcon from '@mui/icons-material/Clear';
import QrCode2Icon from '@mui/icons-material/QrCode2';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import UnfoldMoreIcon from '@mui/icons-material/UnfoldMore';
import UnfoldLessIcon from '@mui/icons-material/UnfoldLess';
import DoneAllIcon from '@mui/icons-material/DoneAll';
import { api } from '../api/client';
import { useRole } from '../lib/useRole';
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
import { toast } from '../lib/toast';
import { allGroupKeys, groupBySiteThenFloor, matchesSite } from '../lib/location';
import { useCollapse } from '../lib/useCollapse';
import { usePersistentState } from '../lib/usePersistentState';
import { deviceStatusColor, deviceStatusLabel } from '../theme';
import type { Device, DeviceStatus, DeviceType, Outlet, Room } from '../types';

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
const STATUSES: DeviceStatus[] = ['PLANNED', 'ACTIVE', 'MAINTENANCE', 'DEFECTIVE', 'REPLACED', 'RETIRED'];
const typeLabel = (t: DeviceType) => TYPES.find((x) => x.value === t)?.label ?? t;
const deviceLabel = (d: Device): QrLabel => ({
  id: d.id, title: d.name, sub: [typeLabel(d.type), d.ipAddress].filter(Boolean).join(' · '), path: `/devices/${d.id}`,
});

// Farbiger Chip für den Lebenszyklus-Status.
function StatusChip({ status }: { status: DeviceStatus }) {
  return (
    <Chip
      size="small"
      label={deviceStatusLabel[status]}
      sx={{ bgcolor: deviceStatusColor[status], color: '#fff' }}
    />
  );
}

interface DeviceForm {
  name: string;
  type: DeviceType;
  status: DeviceStatus;
  ipAddress: string;
  macAddress: string;
  roomId: string;
  outletId: string;
  serialNumber: string;
  commissionedAt: string;
  decommissionedAt: string;
  warrantyUntil: string;
  replacedById: string;
}
const EMPTY: DeviceForm = {
  name: '', type: 'PC', status: 'ACTIVE', ipAddress: '', macAddress: '', roomId: '', outletId: '',
  serialNumber: '', commissionedAt: '', decommissionedAt: '', warrantyUntil: '', replacedById: '',
};

// ISO-Datum (evtl. mit Uhrzeit) auf das reine yyyy-mm-dd für <input type="date"> kürzen.
const dateInput = (v?: string | null) => (v ? v.slice(0, 10) : '');

function toForm(d: Device): DeviceForm {
  return {
    name: d.name,
    type: d.type,
    status: d.status,
    ipAddress: d.ipAddress ?? '',
    macAddress: d.macAddress ?? '',
    roomId: d.roomId != null ? String(d.roomId) : '',
    outletId: d.outletId != null ? String(d.outletId) : '',
    serialNumber: d.serialNumber ?? '',
    commissionedAt: dateInput(d.commissionedAt),
    decommissionedAt: dateInput(d.decommissionedAt),
    warrantyUntil: dateInput(d.warrantyUntil),
    replacedById: d.replacedById != null ? String(d.replacedById) : '',
  };
}


export function Devices() {
  const navigate = useNavigate();
  const { canWrite, canDelete } = useRole();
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
  // Suche und Statusfilter bleiben (wie der Standortfilter) über Besuche hinweg erhalten.
  const [search, setSearch] = usePersistentState<string>('nv_search_devices', '');
  const [statusFilter, setStatusFilter] = usePersistentState<DeviceStatus | ''>('nv_status_devices', '');

  const [editing, setEditing] = useState<{ id?: number } | null>(null);
  const [form, setForm] = useState<DeviceForm>(EMPTY);
  const [formError, setFormError] = useState<string>();
  const [toDelete, setToDelete] = useState<Device | null>(null);
  const [deleteError, setDeleteError] = useState<string>();
  const [qr, setQr] = useState<{ title: string; labels: QrLabel[] } | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  // Sammelbearbeitung: Auswahl per Checkbox, gemeinsame Felder in einem Rutsch setzen.
  const [bulkIds, setBulkIds] = useState<Set<number>>(new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkForm, setBulkForm] = useState<{ status: DeviceStatus | ''; type: DeviceType | ''; roomId: string }>(
    { status: '', type: '', roomId: '' },
  );
  const [bulkError, setBulkError] = useState<string>();

  const groups = groupBySiteThenFloor(
    (data ?? [])
      .filter((d) => matchesSite(d.room, siteId))
      .filter((d) => statusFilter === '' || d.status === statusFilter)
      .filter((d) => matchesSearch(search, [d.name, d.ipAddress, d.macAddress, d.room?.name, d.outlet?.label, typeLabel(d.type)])),
    (d) => d.room,
  );
  const groupKeys = allGroupKeys(groups);
  const { isOpen, toggle, allOpen, toggleAll } = useCollapse('nv_collapse_devices');

  // Aktuell sichtbare (gefilterte) Geräte – Bezugsmenge für „alle auswählen".
  const visibleDevices = groups.flatMap((site) => site.floors.flatMap((fl) => fl.items));
  const allChecked = visibleDevices.length > 0 && visibleDevices.every((d) => bulkIds.has(d.id));
  const someChecked = visibleDevices.some((d) => bulkIds.has(d.id));
  const toggleBulk = (devId: number) => setBulkIds((prev) => {
    const next = new Set(prev);
    if (next.has(devId)) next.delete(devId); else next.add(devId);
    return next;
  });
  const toggleBulkAll = () => setBulkIds(allChecked ? new Set() : new Set(visibleDevices.map((d) => d.id)));
  // Checkbox-Spalte nur für Schreibrollen; Spaltenzahl für GroupRows/Leerzeile.
  const colCount = canWrite ? 9 : 8;

  const bulkMutation = useMutation({
    mutationFn: async () => {
      const payload: Record<string, unknown> = {};
      if (bulkForm.status !== '') payload.status = bulkForm.status;
      if (bulkForm.type !== '') payload.type = bulkForm.type;
      // Raumwechsel löst die Datendose (sie gehört zum alten Raum).
      if (bulkForm.roomId !== '') { payload.roomId = Number(bulkForm.roomId); payload.outletId = null; }
      await Promise.all([...bulkIds].map((devId) => api.patch(`/devices/${devId}`, payload)));
      return bulkIds.size;
    },
    onSuccess: async (n) => {
      await qc.invalidateQueries({ queryKey: ['devices'] });
      setBulkOpen(false);
      setBulkIds(new Set());
      toast.success(`${n} ${n === 1 ? 'Gerät' : 'Geräte'} aktualisiert.`);
    },
    onError: (e) => setBulkError(errorMessage(e)),
  });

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
      // Für die Lifecycle-Felder null senden, damit ein Leeren beim Bearbeiten
      // das Feld tatsächlich löscht (undefined würde von Prisma ignoriert).
      const strOrNull = (s: string) => (s.trim() === '' ? null : s.trim());
      const payload = {
        name: form.name.trim(),
        type: form.type,
        status: form.status,
        ipAddress: str(form.ipAddress),
        macAddress: str(form.macAddress),
        roomId: num(form.roomId),
        outletId: num(form.outletId),
        serialNumber: strOrNull(form.serialNumber),
        commissionedAt: strOrNull(form.commissionedAt),
        decommissionedAt: strOrNull(form.decommissionedAt),
        warrantyUntil: strOrNull(form.warrantyUntil),
        replacedById: form.replacedById === '' ? null : Number(form.replacedById),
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
      <Box sx={{ display: 'flex', flexDirection: { xs: 'column', lg: 'row' }, alignItems: { xs: 'stretch', lg: 'flex-start' }, justifyContent: 'space-between', gap: 1, mb: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', columnGap: 2, rowGap: 1, flexWrap: 'wrap', minWidth: 0, flex: { xs: '0 1 auto', lg: '1 1 720px' }, width: { xs: '100%', lg: 'auto' } }}>
          <Typography variant="h5" sx={{ flexShrink: 0 }}>Geräte</Typography>
          <LocationFilter siteId={siteId} onChange={setSiteId} />
          <TextField
            select size="small" label="Status" value={statusFilter} sx={{ minWidth: 150 }}
            onChange={(e) => setStatusFilter(e.target.value as DeviceStatus | '')}
          >
            <MenuItem value="">Alle Status</MenuItem>
            {STATUSES.map((s) => (
              <MenuItem key={s} value={s}>{deviceStatusLabel[s]}</MenuItem>
            ))}
          </TextField>
          <TableSearch value={search} onChange={setSearch} placeholder="Name, IP, MAC, Raum…" />
        </Box>
        <Box sx={{
          display: 'flex', alignItems: 'center', justifyContent: { xs: 'flex-start', lg: 'flex-end' },
          width: { xs: '100%', lg: 'auto' },
          gap: 1, flexWrap: 'wrap', maxWidth: '100%', '& .MuiButton-root': { flexShrink: 0 },
        }}>
          {canWrite && bulkIds.size > 0 && (
            <>
              <Button variant="contained" color="secondary" startIcon={<DoneAllIcon />}
                onClick={() => { setBulkForm({ status: '', type: '', roomId: '' }); setBulkError(undefined); setBulkOpen(true); }}>
                Sammelbearbeitung ({bulkIds.size})
              </Button>
              <Button onClick={() => setBulkIds(new Set())}>
                Auswahl aufheben
              </Button>
            </>
          )}
          <Button startIcon={allOpen ? <UnfoldLessIcon /> : <UnfoldMoreIcon />}
            disabled={groups.length === 0} onClick={() => toggleAll(groupKeys)}>
            {allOpen ? 'Alle einklappen' : 'Alle ausklappen'}
          </Button>
          <Button startIcon={<QrCode2Icon />} disabled={!data?.length}
            onClick={() => setQr({ title: 'QR-Etiketten – Geräte', labels: (data ?? []).map(deviceLabel) })}>
            Etiketten drucken
          </Button>
          {canWrite && (
            <Button startIcon={<UploadFileIcon />} onClick={() => setImportOpen(true)}>
              CSV-Import
            </Button>
          )}
          {canWrite && (
            <Button variant="contained" startIcon={<AddIcon />} onClick={openCreate}>
              Neues Gerät
            </Button>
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
                  {canWrite && (
                    <TableCell padding="checkbox">
                      <Checkbox
                        size="small"
                        checked={allChecked}
                        indeterminate={someChecked && !allChecked}
                        onChange={toggleBulkAll}
                        inputProps={{ 'aria-label': 'Alle sichtbaren Geräte auswählen' }}
                      />
                    </TableCell>
                  )}
                  <TableCell>Name</TableCell>
                  <TableCell>Typ</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell>IP-Adresse</TableCell>
                  <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>MAC-Adresse</TableCell>
                  <TableCell>Raum</TableCell>
                  <TableCell>Datendose</TableCell>
                  <TableCell align="right">Aktionen</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {groups.length === 0 && (
                  <TableRow><TableCell colSpan={colCount}>Keine Geräte.</TableCell></TableRow>
                )}
                {groups.map((site) => (
                  <Fragment key={site.key}>
                    <GroupRow colSpan={colCount} label={site.siteName} count={site.count}
                      open={isOpen(site.key)} level={0} onToggle={() => toggle(site.key)} />
                    {isOpen(site.key) && site.floors.map((fl) => (
                      <Fragment key={fl.key}>
                        <GroupRow colSpan={colCount} label={fl.label} count={fl.items.length}
                          open={isOpen(fl.key)} level={1} onToggle={() => toggle(fl.key)} />
                        {isOpen(fl.key) && fl.items.map((d) => (
                  <TableRow
                    key={d.id}
                    hover
                    sx={{ cursor: 'pointer' }}
                    onClick={() => navigate(`/devices/${d.id}`)}
                  >
                    {canWrite && (
                      <TableCell padding="checkbox" onClick={(e) => e.stopPropagation()}>
                        <Checkbox
                          size="small"
                          checked={bulkIds.has(d.id)}
                          onChange={() => toggleBulk(d.id)}
                          inputProps={{ 'aria-label': `${d.name} auswählen` }}
                        />
                      </TableCell>
                    )}
                    <TableCell>{d.name}</TableCell>
                    <TableCell><Chip size="small" label={typeLabel(d.type)} /></TableCell>
                    <TableCell><StatusChip status={d.status} /></TableCell>
                    <TableCell>{d.ipAddress ?? '-'}</TableCell>
                    <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>{d.macAddress ?? '-'}</TableCell>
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
          <Stack direction="row" spacing={2}>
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
            <TextField
              select
              label="Status"
              value={form.status}
              onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as DeviceStatus }))}
              fullWidth
            >
              {STATUSES.map((s) => (
                <MenuItem key={s} value={s}>{deviceStatusLabel[s]}</MenuItem>
              ))}
            </TextField>
          </Stack>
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
              .filter((o) => {
                const current = String(o.id) === form.outletId;
                const inRoom = form.roomId !== '' && String(o.roomId) === form.roomId;
                const usedByOtherDevice = (o.devices ?? []).some((d) => d.id !== editing?.id);
                return (inRoom || current) && (!usedByOtherDevice || current);
              })
              .map((o) => ({
                id: o.id,
                label: o.label,
                // Defekte Dosen sind nicht wählbar (Backend lehnt sie ab) – außer der
                // aktuell zugeordneten, damit Bearbeiten möglich bleibt.
                sub: o.defective ? 'defekt' : undefined,
                disabled: o.defective && String(o.id) !== form.outletId,
              }))}
          />

          <Divider textAlign="left">
            <Typography variant="caption" color="text.secondary">Lebenszyklus / Inventar</Typography>
          </Divider>
          <TextField
            label="Seriennummer"
            value={form.serialNumber}
            onChange={(e) => setForm((f) => ({ ...f, serialNumber: e.target.value }))}
            fullWidth
          />
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              type="date" label="In Betrieb seit" InputLabelProps={{ shrink: true }} fullWidth
              value={form.commissionedAt}
              onChange={(e) => setForm((f) => ({ ...f, commissionedAt: e.target.value }))}
            />
            <TextField
              type="date" label="Außer Betrieb am" InputLabelProps={{ shrink: true }} fullWidth
              value={form.decommissionedAt}
              onChange={(e) => setForm((f) => ({ ...f, decommissionedAt: e.target.value }))}
            />
            <TextField
              type="date" label="Garantie bis" InputLabelProps={{ shrink: true }} fullWidth
              value={form.warrantyUntil}
              onChange={(e) => setForm((f) => ({ ...f, warrantyUntil: e.target.value }))}
              InputProps={{
                endAdornment: form.warrantyUntil ? (
                  <InputAdornment position="end">
                    <IconButton
                      size="small"
                      edge="end"
                      aria-label="Garantie-Datum entfernen"
                      onClick={() => setForm((f) => ({ ...f, warrantyUntil: '' }))}
                    >
                      <ClearIcon fontSize="small" />
                    </IconButton>
                  </InputAdornment>
                ) : null,
              }}
            />
          </Stack>
          {/* Nachfolgegerät (Selbst-Referenz); das aktuelle Gerät ist ausgeschlossen. */}
          <EntitySelect
            label="Ersetzt durch (Nachfolgegerät)"
            value={form.replacedById === '' ? '' : Number(form.replacedById)}
            onChange={(id) => setForm((f) => ({ ...f, replacedById: id === '' ? '' : String(id) }))}
            placeholder="Gerät suchen…"
            options={(data ?? [])
              .filter((o) => o.id !== editing?.id)
              .map((o) => ({
                id: o.id,
                label: o.name,
                sub: [typeLabel(o.type), o.ipAddress].filter(Boolean).join(' · ') || undefined,
              }))}
          />
        </Stack>
      </FormDialog>

      {/* Sammelbearbeitung: leere Felder bleiben unverändert. */}
      <FormDialog
        open={bulkOpen}
        title={`Sammelbearbeitung – ${bulkIds.size} ${bulkIds.size === 1 ? 'Gerät' : 'Geräte'}`}
        submitLabel="Anwenden"
        onSubmit={async () => {
          setBulkError(undefined);
          if (bulkForm.status === '' && bulkForm.type === '' && bulkForm.roomId === '') {
            setBulkError('Bitte mindestens ein Feld zum Ändern wählen.');
            return;
          }
          await bulkMutation.mutateAsync();
        }}
        onCancel={() => setBulkOpen(false)}
        loading={bulkMutation.isPending}
        error={bulkError}
      >
        <Stack spacing={2} sx={{ mt: 1 }}>
          <Typography variant="body2" color="text.secondary">
            Die gewählten Werte werden auf alle ausgewählten Geräte angewendet.
            Felder auf „unverändert" bleiben wie sie sind.
          </Typography>
          <TextField
            select label="Status" fullWidth value={bulkForm.status}
            onChange={(e) => setBulkForm((f) => ({ ...f, status: e.target.value as DeviceStatus | '' }))}
          >
            <MenuItem value=""><em>unverändert</em></MenuItem>
            {STATUSES.map((s) => (
              <MenuItem key={s} value={s}>{deviceStatusLabel[s]}</MenuItem>
            ))}
          </TextField>
          <TextField
            select label="Typ" fullWidth value={bulkForm.type}
            onChange={(e) => setBulkForm((f) => ({ ...f, type: e.target.value as DeviceType | '' }))}
          >
            <MenuItem value=""><em>unverändert</em></MenuItem>
            {TYPES.map((t) => (
              <MenuItem key={t.value} value={t.value}>{t.label}</MenuItem>
            ))}
          </TextField>
          <RoomPicker
            rooms={rooms ?? []}
            value={bulkForm.roomId}
            onChange={(roomId) => setBulkForm((f) => ({ ...f, roomId }))}
          />
          {bulkForm.roomId !== '' && (
            <Alert severity="info">
              Der Raumwechsel entfernt eine ggf. zugeordnete Datendose (sie gehört zum alten Raum).
            </Alert>
          )}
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

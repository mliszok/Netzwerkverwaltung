import { Fragment, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  IconButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Stack,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import QrCode2Icon from '@mui/icons-material/QrCode2';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import UnfoldMoreIcon from '@mui/icons-material/UnfoldMore';
import UnfoldLessIcon from '@mui/icons-material/UnfoldLess';
import DoneAllIcon from '@mui/icons-material/DoneAll';
import DevicesIcon from '@mui/icons-material/Devices';
import CableIcon from '@mui/icons-material/Cable';
import { api } from '../api/client';
import { queryKeys, useDevices, useRooms, useSites } from '../api/queries';
import { useEquipmentTypes } from '../components/equipment/queries';
import { endpointTypeKeys } from '../components/equipment/catalog';
import { useRole } from '../lib/useRole';
import { useCrudDialog } from '../lib/useCrudDialog';
import { toast } from '../lib/toast';
import { errorMessage } from '../lib/format';
import { portPath } from '../lib/chain';
import { DEVICE_STATUSES, deviceStatusLabel, labelDeviceType } from '../lib/labels';
import { allGroupKeys, groupBySiteThenFloor, matchesSite } from '../lib/location';
import { shouldStartExpanded, useCollapse } from '../lib/useCollapse';
import { useUrlFilters } from '../lib/useUrlFilters';
import { deviceStatusColor } from '../theme';
import { ScrollTable } from '../components/ScrollTable';
import { FormDialog } from '../components/FormDialog';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { CsvImportDialog } from '../components/CsvImportDialog';
import { QrLabelsDialog, type QrLabel } from '../components/QrLabelsDialog';
import { LocationFilter, useSiteFilter } from '../components/LocationFilter';
import { TableSearch, matchesSearch } from '../components/TableSearch';
import { SavedViews, viewId, viewText } from '../components/SavedViews';
import { GroupRow } from '../components/GroupRow';
import { RoomPicker } from '../components/RoomPicker';
import { PageHeader, type ActiveFilter, type HeaderAction } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { EmptyState } from '../components/EmptyState';
import { EntityLink } from '../components/EntityLink';
import { OutletOccupancy } from '../components/outlet/OutletOccupancy';
import { StatusChip } from '../components/StatusChip';
import { DeviceFormDialog, type DeviceFormValues } from '../components/device/DeviceFormDialog';
import type { BulkUpdateResult, Device, DeviceStatus } from '../types';
import { DeviceConnection } from '../components/ConnectionStatus';

const deviceLabel = (d: Device): QrLabel => ({
  id: d.id,
  title: d.name,
  sub: [labelDeviceType(d), d.ipAddress].filter(Boolean).join(' · '),
  path: `/devices/${d.id}`,
});

/** Anschluss eines Geräts: Datendose ODER direkter Switch-Port (als Link). */
function ConnectionCell({ d }: { d: Device }) {
  if (d.port) {
    const sw = d.port.switch;
    const label = `${sw?.hostname ?? 'Netzwerkgeräte'} · ${d.port.name}`;
    return sw ? (
      <EntityLink to={portPath(sw.id, d.port.id)} title="Direkt am Switch-Port">
        {label}
      </EntityLink>
    ) : (
      <>{label}</>
    );
  }
  if (d.outlet) {
    return (
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
      <EntityLink to={`/outlets/${d.outlet.id}`} title="Datendose">
        {d.outlet.label}
      </EntityLink>
      <OutletOccupancy outlet={d.outlet} onlyShared compact />
      </Stack>
    );
  }
  return (
    <Typography
      variant="body2"
      component="span"
      sx={{
        color: 'text.disabled',
      }}
    >
      –
    </Typography>
  );
}

type ImportKind = 'devices' | 'connections' | null;

export function Devices() {
  const navigate = useNavigate();
  const { canWrite, canDelete, isAdmin } = useRole();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();

  const q = useDevices();
  const { data: rooms } = useRooms({ enabled: canWrite });
  // Nur für die Beschriftung des aktiven Standortfilters (gleicher Cache wie der LocationFilter).
  const { data: sites } = useSites();

  const { siteId, setSiteId } = useSiteFilter('nv_filter_devices');
  // Suche und Statusfilter bleiben (wie der Standortfilter) über Besuche hinweg erhalten.
  const [filters, updateFilters] = useUrlFilters('nv_list_devices', { q: '', type: '', status: '', connection: '' });
  const connectionFilter = filters.connection;
  const search = filters.q;
  const setSearch = (q: string) => updateFilters({ q }, true);
  const deferredSearch = useDeferredValue(search);
  const equipmentTypes = useEquipmentTypes();
  const typeFilter = filters.type;
  const setTypeFilter = (type: string) => updateFilters({ type });
  const statusFilter = DEVICE_STATUSES.includes(filters.status as DeviceStatus) ? filters.status as DeviceStatus : '';
  const setStatusFilter = (status: DeviceStatus | '') => updateFilters({ status });

  // Geräteformular (eigener Dialog): Anlegen mit Vorbelegung oder Bearbeiten.
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Device | null>(null);
  const [preset, setPreset] = useState<Partial<DeviceFormValues>>();
  const openCreate = (initial?: Partial<DeviceFormValues>) => {
    setEditing(null);
    setPreset(initial);
    setFormOpen(true);
  };
  const openEdit = (d: Device) => {
    setEditing(d);
    setPreset(undefined);
    setFormOpen(true);
  };

  // Löschen über das CRUD-Gerüst (nur Bestätigung + DELETE).
  const crud = useCrudDialog<Device, Record<string, never>>({
    endpoint: '/devices',
    invalidate: [
      queryKeys.devices.all,
      queryKeys.devices.details,
      queryKeys.outlets.all,
      queryKeys.outlets.details,
      queryKeys.switches.details,
      queryKeys.rooms.details,
      queryKeys.dashboard.stats,
    ],
    empty: {},
    toForm: () => ({}),
    toPayload: () => ({}),
    entityLabel: 'Gerät',
  });

  const [qr, setQr] = useState<{ title: string; labels: QrLabel[] } | null>(null);
  const [importKind, setImportKind] = useState<ImportKind>(null);
  // Das Import-Menü wird aus einer HeaderAction geöffnet (ohne Klick-Ereignis, auf schmalen
  // Bildschirmen aus dem ⋮-Menü) und hängt deshalb am Seitenkopf statt am Knopf.
  const [importMenuOpen, setImportMenuOpen] = useState(false);
  const [headerEl, setHeaderEl] = useState<HTMLElement | null>(null);

  // Deep-Link aus der Raum-Detailseite: /devices?roomId=12 öffnet den Dialog mit vorbelegtem Raum.
  const presetRoomId = params.get('roomId');
  const presetOutletId = params.get('outletId');
  useEffect(() => {
    if ((!presetRoomId && !presetOutletId) || !canWrite) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Deep-Link ?roomId= öffnet den Dialog einmalig und räumt den Parameter ab
    openCreate({ roomId: presetRoomId ?? '', ...(presetOutletId ? { outletId: presetOutletId, connection: 'outlet' as const } : {}) });
    setParams(
      (p) => {
        p.delete('roomId');
        p.delete('outletId');
        return p;
      },
      { replace: true },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetRoomId, presetOutletId, canWrite]);

  // Sammelbearbeitung: Auswahl per Checkbox, gemeinsame Felder in einem Rutsch setzen.
  const [bulkIds, setBulkIds] = useState<Set<number>>(new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkForm, setBulkForm] = useState<{ status: DeviceStatus | ''; type: string; roomId: string }>({
    status: '',
    type: '',
    roomId: '',
  });
  const [bulkError, setBulkError] = useState<string>();

  const filtered = useMemo(
    () =>
      (q.data ?? [])
        .filter((d) => matchesSite(d.room, siteId))
        .filter((d) => statusFilter === '' || d.status === statusFilter)
        .filter(d => !connectionFilter || (connectionFilter === 'NO_SWITCH'
          ? (d.connectionPorts?.length ?? 0) === 0 && d.connectionStatus?.state !== 'NOT_REQUIRED'
          : d.connectionStatus?.state === connectionFilter))
        .filter(d => !typeFilter || String(d.equipmentProfile?.typeId ?? equipmentTypes.data?.find(type => type.key === endpointTypeKeys[d.type])?.id) === typeFilter)
        .filter((d) =>
          matchesSearch(deferredSearch, [
            d.name,
            d.ipAddress,
            d.macAddress,
            d.serialNumber,
            d.room?.name,
            d.outlet?.label,
            d.port?.switch?.hostname,
            d.port?.name,
            labelDeviceType(d),
          ]),
        ),
    [q.data, siteId, statusFilter, typeFilter, equipmentTypes.data, deferredSearch, connectionFilter],
  );
  const groups = useMemo(() => groupBySiteThenFloor(filtered, (d) => d.room), [filtered]);
  const groupKeys = useMemo(() => allGroupKeys(groups), [groups]);
  // Kleine Bestände starten aufgeklappt (Gruppen und Zeilen sind hier schon berechnet).
  const { isOpen, toggle, allOpen, toggleAll } = useCollapse('nv_collapse_devices', {
    defaultOpen: shouldStartExpanded(groups.length, filtered.length),
  });
  const filterActive = siteId != null || typeFilter !== '' || statusFilter !== '' || connectionFilter !== '' || deferredSearch.trim() !== '';
  const resetFilters = () => {
    setSiteId(null);
    setStatusFilter('');
    setTypeFilter('');
    setSearch('');
    updateFilters({ connection: '' });
  };

  // Aktuell sichtbare (gefilterte) Geräte – Bezugsmenge für „alle auswählen".
  const allChecked = filtered.length > 0 && filtered.every((d) => bulkIds.has(d.id));
  const someChecked = filtered.some((d) => bulkIds.has(d.id));
  const toggleBulk = (devId: number) =>
    setBulkIds((prev) => {
      const next = new Set(prev);
      if (next.has(devId)) next.delete(devId);
      else next.add(devId);
      return next;
    });
  const toggleBulkAll = () => setBulkIds(allChecked ? new Set() : new Set(filtered.map((d) => d.id)));
  // Checkbox-Spalte nur für Schreibrollen; Spaltenzahl für GroupRows.
  const colCount = canWrite ? 9 : 8;

  // Ein Aufruf statt N Einzel-PATCHes (Transaktion im Backend, ein Fehler = nichts geändert).
  const bulkMutation = useMutation({
    mutationFn: async () => {
      const data: Record<string, unknown> = {};
      if (bulkForm.status !== '') data.status = bulkForm.status;
      if (bulkForm.type !== '') data.equipmentTypeId = Number(bulkForm.type);
      // Raumwechsel löst die Datendose (sie gehört zum alten Raum).
      if (bulkForm.roomId !== '') {
        data.roomId = Number(bulkForm.roomId);
        data.outletId = null;
      }
      return (await api.patch<BulkUpdateResult>('/devices/bulk', { ids: [...bulkIds], data })).data;
    },
    onSuccess: async (res) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.devices.all }),
        qc.invalidateQueries({ queryKey: queryKeys.devices.details }),
        qc.invalidateQueries({ queryKey: queryKeys.outlets.all }),
        qc.invalidateQueries({ queryKey: queryKeys.rooms.details }),
      ]);
      setBulkOpen(false);
      setBulkIds(new Set());
      toast.success(`${res.updated} ${res.updated === 1 ? 'Gerät' : 'Geräte'} aktualisiert.`);
    },
    onError: (e) => setBulkError(errorMessage(e)),
  });

  const invalidateAfterImport = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: queryKeys.devices.all }),
      qc.invalidateQueries({ queryKey: queryKeys.outlets.all }),
      qc.invalidateQueries({ queryKey: queryKeys.patchpanels.details }),
      qc.invalidateQueries({ queryKey: queryKeys.switches.details }),
      qc.invalidateQueries({ queryKey: queryKeys.rooms.details }),
      qc.invalidateQueries({ queryKey: queryKeys.dashboard.stats }),
    ]);

  // Gesetzte Filter für Zähler und Chips im Seitenkopf (die Suche bleibt ohnehin sichtbar).
  const activeFilters: ActiveFilter[] = [];
  if (siteId != null) {
    activeFilters.push({
      key: 'site',
      label: `Standort: ${sites?.find((s) => s.id === siteId)?.name ?? siteId}`,
      onClear: () => setSiteId(null),
    });
  }
  if (typeFilter) activeFilters.push({ key: 'type', label: `Typ: ${equipmentTypes.data?.find(type => String(type.id) === typeFilter)?.name ?? typeFilter}`, onClear: () => setTypeFilter('') });
  if (connectionFilter) activeFilters.push({ key: 'connection', label: `Anschluss: ${{ NO_SWITCH: 'Ohne Switch-Verbindung', CONNECTED: 'Mit Switch verbunden', INCOMPLETE: 'Unvollständige Strecke', FREE: 'Nicht zugeordnet', ERROR: 'Gestört', NOT_REQUIRED: 'Nicht vorgesehen' }[connectionFilter] ?? connectionFilter}`, onClear: () => updateFilters({ connection: '' }) });
  if (statusFilter !== '') {
    activeFilters.push({
      key: 'status',
      label: `Status: ${deviceStatusLabel[statusFilter]}`,
      onClear: () => setStatusFilter(''),
    });
  }

  // Aktionen im Seitenkopf; auf schmalen Bildschirmen bleiben nur Hauptaktion und
  // laufende Sammelbearbeitung sichtbar, der Rest wandert ins ⋮-Menü.
  const actionItems: HeaderAction[] = [];
  if (canWrite && bulkIds.size > 0) {
    actionItems.push(
      {
        key: 'bulk',
        label: `Sammelbearbeitung (${bulkIds.size})`,
        icon: <DoneAllIcon />,
        keepVisible: true,
        variant: 'contained',
        color: 'secondary',
        onClick: () => {
          setBulkForm({ status: '', type: '', roomId: '' });
          setBulkError(undefined);
          setBulkOpen(true);
        },
      },
      { key: 'bulk-clear', label: 'Auswahl aufheben', variant: 'text', onClick: () => setBulkIds(new Set()) },
    );
  }
  actionItems.push(
    {
      key: 'toggle-all',
      label: allOpen ? 'Alle einklappen' : 'Alle ausklappen',
      icon: allOpen ? <UnfoldLessIcon /> : <UnfoldMoreIcon />,
      disabled: groups.length === 0,
      disabledReason: 'Keine Gruppen in der Liste',
      onClick: () => toggleAll(groupKeys),
    },
    {
      key: 'labels',
      label: 'Etiketten drucken',
      icon: <QrCode2Icon />,
      disabled: !filtered.length,
      disabledReason: 'Keine Geräte in der Liste',
      onClick: () => setQr({ title: 'QR-Etiketten – Geräte', labels: filtered.map(deviceLabel) }),
    },
  );
  if (canWrite) {
    actionItems.push(
      { key: 'import', label: 'CSV-Import', icon: <UploadFileIcon />, onClick: () => setImportMenuOpen(true) },
      { key: 'create', label: 'Neues Gerät', icon: <AddIcon />, primary: true, onClick: () => openCreate() },
    );
  }
  if (isAdmin) actionItems.push({ key: 'types', label: 'Endgerätetypen verwalten', onClick: () => navigate('/settings?tab=equipment-types&target=device') });

  return (
    <Box>
      <Box ref={setHeaderEl}>
        <PageHeader
          title="Endgeräte"
          meta={
            q.data && (
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                {filtered.length} von {q.data.length}
              </Typography>
            )
          }
          search={
            <TableSearch
              value={search}
              onChange={setSearch}
              placeholder="Name, IP, MAC, Seriennummer, Raum, Anschluss …"
              label="Geräte durchsuchen"
            />
          }
          filters={
            <>
              <LocationFilter siteId={siteId} onChange={setSiteId} />
              <TextField
                select
                size="small"
                label="Betriebsstatus"
                value={statusFilter}
                sx={{ minWidth: 150 }}
                onChange={(e) => setStatusFilter(e.target.value as DeviceStatus | '')}
              >
                <MenuItem value="">Alle Status</MenuItem>
                {DEVICE_STATUSES.map((s) => (
                  <MenuItem key={s} value={s}>
                    {deviceStatusLabel[s]}
                  </MenuItem>
                ))}
              </TextField>
              <TextField select size="small" label="Gerätetyp" value={typeFilter} onChange={e => setTypeFilter(e.target.value)} sx={{ minWidth: 170 }}><MenuItem value="">Alle Gerätetypen</MenuItem>{(equipmentTypes.data ?? []).filter(type => type.target === 'device').map(type => <MenuItem key={type.id} value={String(type.id)}>{type.name}{type.archived ? ' (deaktiviert)' : ''}</MenuItem>)}</TextField>
              <SavedViews
                scope="devices"
                fields={{
                  site: viewId(siteId, setSiteId),
                  search: viewText(search, setSearch),
                  type: viewText(typeFilter, setTypeFilter),
                  status: viewText(statusFilter, (v) => setStatusFilter(v as DeviceStatus | '')),
                  connection: viewText(connectionFilter, value => updateFilters({ connection: value })),
                }}
              />
              <TextField select size="small" label="Anschlussstatus" value={connectionFilter} onChange={e => updateFilters({ connection: e.target.value })} sx={{ minWidth: 205 }}>
                <MenuItem value="">Alle Anschlussstatus</MenuItem>
                <MenuItem value="CONNECTED">Mit Switch verbunden</MenuItem>
                <MenuItem value="NO_SWITCH">Ohne Switch-Verbindung</MenuItem>
                <MenuItem value="INCOMPLETE">Unvollständige Strecke</MenuItem>
                <MenuItem value="FREE">Nicht zugeordnet</MenuItem>
                <MenuItem value="ERROR">Anschluss gestört</MenuItem>
                <MenuItem value="NOT_REQUIRED">Kein Kabelanschluss vorgesehen</MenuItem>
              </TextField>
            </>
          }
          activeFilters={activeFilters}
          actionItems={actionItems}
          exportContext={{ kind: 'devices', visibleIds: filtered.map(d => d.id), selectedIds: [...bulkIds] }}
        />
      </Box>
      {/* Import-Auswahl: am Seitenkopf verankert, weil die auslösende HeaderAction auf
          schmalen Bildschirmen im ⋮-Menü liegt und kein eigenes Element bietet. */}
      {canWrite && (
        <Menu
          open={importMenuOpen && headerEl != null}
          anchorEl={headerEl}
          anchorOrigin={{ vertical: 'top', horizontal: 'right' }}
          transformOrigin={{ vertical: 'top', horizontal: 'right' }}
          onClose={() => setImportMenuOpen(false)}
        >
          <MenuItem
            onClick={() => {
              setImportMenuOpen(false);
              setImportKind('devices');
            }}
          >
            <ListItemIcon>
              <DevicesIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText primary="Geräte importieren" secondary="name, type, ipAddress, macAddress, room" />
          </MenuItem>
          <MenuItem
            onClick={() => {
              setImportMenuOpen(false);
              setImportKind('connections');
            }}
          >
            <ListItemIcon>
              <CableIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText primary="Verbindungen importieren" secondary="Switch-Port ↔ Patchfeld-Port ↔ Datendose" />
          </MenuItem>
        </Menu>
      )}
      <Card>
        <CardContent>
          <QueryState query={q}>
            {(devices) =>
              devices.length === 0 ? (
                <EmptyState
                  icon={<DevicesIcon fontSize="inherit" />}
                  title="Noch keine Geräte"
                  description="Endgeräte (PCs, Drucker, Telefone, Access Points …) mit IP/MAC, Raum und Anschluss an Datendose oder Switch-Port."
                  action={
                    canWrite && (
                      <>
                        <Button variant="contained" startIcon={<AddIcon />} onClick={() => openCreate()}>
                          Neues Gerät
                        </Button>
                        <Button startIcon={<UploadFileIcon />} onClick={() => setImportKind('devices')}>
                          CSV-Import
                        </Button>
                      </>
                    )
                  }
                />
              ) : groups.length === 0 ? (
                <EmptyState variant="filtered" onResetFilter={resetFilters} />
              ) : (
                <ScrollTable scope="devices" size="small" aria-label="Geräte">
                  <TableHead>
                    <TableRow>
                      {canWrite && (
                        <TableCell padding="checkbox">
                          <Checkbox
                            size="small"
                            checked={allChecked}
                            indeterminate={someChecked && !allChecked}
                            onChange={toggleBulkAll}
                            slotProps={{
                              input: { 'aria-label': 'Alle sichtbaren Geräte auswählen' },
                            }}
                          />
                        </TableCell>
                      )}
                      <TableCell>Name</TableCell>
                      <TableCell>Typ</TableCell>
                      <TableCell>Betriebsstatus</TableCell>
                      <TableCell>IP-Adresse</TableCell>
                      <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>MAC-Adresse</TableCell>
                      <TableCell>Raum</TableCell>
                      <TableCell>Anschluss</TableCell>
                      <TableCell align="right">Aktionen</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {groups.map((site) => (
                      <Fragment key={site.key}>
                        <GroupRow
                          colSpan={colCount}
                          label={site.siteName}
                          count={site.count}
                          open={isOpen(site.key)}
                          level={0}
                          onToggle={() => toggle(site.key)}
                        />
                        {isOpen(site.key) &&
                          site.floors.map((fl) => (
                            <Fragment key={fl.key}>
                              <GroupRow
                                colSpan={colCount}
                                label={fl.label}
                                count={fl.items.length}
                                open={isOpen(fl.key)}
                                level={1}
                                onToggle={() => toggle(fl.key)}
                              />
                              {isOpen(fl.key) &&
                                fl.items.map((d) => (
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
                                          slotProps={{
                                            input: { 'aria-label': `${d.name} auswählen` },
                                          }}
                                        />
                                      </TableCell>
                                    )}
                                    <TableCell>
                                      <EntityLink to={`/devices/${d.id}`} fontWeight={600}>
                                        {d.name}
                                      </EntityLink>
                                    </TableCell>
                                    <TableCell>
                                      <Chip size="small" label={labelDeviceType(d)} />
                                    </TableCell>
                                    <TableCell>
                                      <StatusChip
                                        label={deviceStatusLabel[d.status]}
                                        color={deviceStatusColor[d.status]}
                                      />
                                    </TableCell>
                                    <TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>
                                      {d.ipAddress ?? '-'}
                                    </TableCell>
                                    <TableCell
                                      sx={{
                                        display: { xs: 'none', md: 'table-cell' },
                                        fontFamily: 'monospace',
                                        fontSize: 13,
                                      }}
                                    >
                                      {d.macAddress ?? '-'}
                                    </TableCell>
                                    <TableCell>
                                      {d.room ? <EntityLink to={`/rooms/${d.room.id}`}>{d.room.name}</EntityLink> : '-'}
                                    </TableCell>
                                    <TableCell>
                                      <Stack spacing={0.5} sx={{ alignItems: 'flex-start' }}><DeviceConnection device={d} /><ConnectionCell d={d} /></Stack>
                                    </TableCell>
                                    <TableCell align="right" onClick={(e) => e.stopPropagation()}>
                                      <Tooltip title="QR-Etikett">
                                        <IconButton
                                          size="small"
                                          aria-label={`QR-Etikett für ${d.name}`}
                                          onClick={() =>
                                            setQr({ title: `QR-Etikett – ${d.name}`, labels: [deviceLabel(d)] })
                                          }
                                        >
                                          <QrCode2Icon fontSize="small" />
                                        </IconButton>
                                      </Tooltip>
                                      {canWrite && (
                                        <Tooltip title="Bearbeiten">
                                          <IconButton
                                            size="small"
                                            aria-label={`Gerät ${d.name} bearbeiten`}
                                            onClick={() => openEdit(d)}
                                          >
                                            <EditIcon fontSize="small" />
                                          </IconButton>
                                        </Tooltip>
                                      )}
                                      {canDelete && (
                                        <Tooltip title="Löschen">
                                          <IconButton
                                            size="small"
                                            color="error"
                                            aria-label={`Gerät ${d.name} löschen`}
                                            onClick={() => crud.askRemove(d)}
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
              )
            }
          </QueryState>
          {filterActive && groups.length > 0 && (
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
                display: 'block',
                mt: 1,
              }}
            >
              Filter aktiv – {filtered.length} Geräte angezeigt.
            </Typography>
          )}
        </CardContent>
      </Card>

      <DeviceFormDialog open={formOpen} onClose={() => setFormOpen(false)} device={editing} initial={preset} />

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
          try {
            await bulkMutation.mutateAsync();
          } catch {
            /* Meldung steht in bulkError */
          }
        }}
        onCancel={() => setBulkOpen(false)}
        loading={bulkMutation.isPending}
        error={bulkError}
      >
        <Stack spacing={2} sx={{ mt: 1 }}>
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
            }}
          >
            Die gewählten Werte werden auf alle ausgewählten Geräte angewendet – in einem Schritt (alles oder nichts).
            Felder auf „unverändert" bleiben wie sie sind.
          </Typography>
          <TextField
            select
            label="Status"
            fullWidth
            value={bulkForm.status}
            onChange={(e) => setBulkForm((f) => ({ ...f, status: e.target.value as DeviceStatus | '' }))}
          >
            <MenuItem value="">
              <em>unverändert</em>
            </MenuItem>
            {DEVICE_STATUSES.map((s) => (
              <MenuItem key={s} value={s}>
                {deviceStatusLabel[s]}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            label="Typ"
            fullWidth
            value={bulkForm.type}
            onChange={(e) => setBulkForm((f) => ({ ...f, type: e.target.value }))}
          >
            <MenuItem value="">
              <em>unverändert</em>
            </MenuItem>
            {(equipmentTypes.data ?? []).filter(type => type.target === 'device' && !type.archived).map(type => <MenuItem key={type.id} value={String(type.id)}>{type.name}</MenuItem>)}
          </TextField>
          <RoomPicker
            rooms={rooms ?? []}
            value={bulkForm.roomId}
            onChange={(roomId) => setBulkForm((f) => ({ ...f, roomId }))}
            allowCreate={canWrite}
          />
          {bulkForm.roomId !== '' && (
            <Alert severity="info">
              Der Raumwechsel entfernt eine ggf. zugeordnete Datendose (sie gehört zum alten Raum). Direkt am
              Switch-Port angeschlossene Geräte behalten ihren Port.
            </Alert>
          )}
        </Stack>
      </FormDialog>

      <ConfirmDialog
        {...crud.confirmProps}
        title="Gerät löschen"
        confirmLabel="Löschen"
        message={crud.toDelete ? `Gerät „${crud.toDelete.name}" wirklich löschen?` : ''}
      />

      <QrLabelsDialog
        open={qr !== null}
        title={qr?.title ?? ''}
        labels={qr?.labels ?? []}
        onClose={() => setQr(null)}
      />

      <CsvImportDialog
        open={importKind === 'devices'}
        onClose={() => setImportKind(null)}
        title="Geräte aus CSV importieren"
        endpoint="/import/devices"
        templateEndpoint="/import/devices/template"
        columnsHint="name;type;ipAddress;macAddress;room"
        onImported={invalidateAfterImport}
      />
      <CsvImportDialog
        open={importKind === 'connections'}
        onClose={() => setImportKind(null)}
        title="Verbindungen aus CSV importieren"
        endpoint="/import/connections"
        templateEndpoint="/import/connections/template"
        columnsHint="switch;port;patchfeld;panelport;dose;raum"
        description={
          <>
            Je Zeile eine Patchverbindung: Switch-Port → Patchfeld-Port → Datendose (mit Raum). Pflicht sind Patchfeld
            und Panel-Port; Switch und Port nur gemeinsam. Fehlende Datendosen werden angelegt, wenn ein Raum angegeben
            ist. Gültige Zeilen werden in einer Transaktion geschrieben – bei Fehlern wird nichts geändert. Zuerst den
            Probelauf nutzen.
          </>
        }
        onImported={invalidateAfterImport}
      />
    </Box>
  );
}

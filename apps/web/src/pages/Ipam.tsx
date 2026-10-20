import { Fragment, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Collapse,
  IconButton,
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
import ExpandMore from '@mui/icons-material/ExpandMore';
import ChevronRight from '@mui/icons-material/ChevronRight';
import SettingsEthernetIcon from '@mui/icons-material/SettingsEthernet';
import BookmarkBorderIcon from '@mui/icons-material/BookmarkBorder';
import DevicesIcon from '@mui/icons-material/Devices';
import { queryKeys, useDetail, useIpReservations, useSubnets, useVlans } from '../api/queries';
import { useRole } from '../lib/useRole';
import { numberOrNull, useCrudDialog, type CrudDialog } from '../lib/useCrudDialog';
import { usePersistentState } from '../lib/usePersistentState';
import { ScrollTable } from '../components/ScrollTable';
import { TableSearch, matchesSearch } from '../components/TableSearch';
import { SavedViews, viewText } from '../components/SavedViews';
import { FormDialog } from '../components/FormDialog';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { PageHeader, type HeaderAction } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { EmptyState } from '../components/EmptyState';
import { EntityLink } from '../components/EntityLink';
import { DeviceFormDialog, type DeviceFormValues } from '../components/device/DeviceFormDialog';
import type { IpReservation, Subnet, SubnetAddress, SubnetDetail } from '../types';

// Beschriftung des Adress-„Besitzers" in der Belegungs-/Konfliktliste.
const kindLabel: Record<SubnetAddress['kind'], string> = {
  switch: 'Netzwerkgeräte',
  device: 'Gerät',
  rackdevice: 'Infrastruktur / Rack-Gerät',
  reservation: 'Reservierung',
};

/** Route des Adress-Inhabers (Reservierungen werden im Bearbeiten-Dialog geöffnet). */
const kindPath = (u: SubnetAddress): string | null =>
  u.kind === 'switch' ? `/switches/${u.id}` : u.kind === 'device' ? `/devices/${u.id}` : u.kind === 'rackdevice' ? `/equipment/object/rackdevice/${u.id}` : null;

interface SubnetForm {
  name: string;
  cidr: string;
  gateway: string;
  description: string;
  vlanId: string;
}
const EMPTY: SubnetForm = { name: '', cidr: '', gateway: '', description: '', vlanId: '' };

function toForm(s: Subnet): SubnetForm {
  return {
    name: s.name,
    cidr: s.cidr,
    gateway: s.gateway ?? '',
    description: s.description ?? '',
    vlanId: s.vlanId != null ? String(s.vlanId) : '',
  };
}

interface ReservationForm {
  macAddress: string;
  ipAddress: string;
  hostname: string;
  description: string;
}
const EMPTY_RES: ReservationForm = { ipAddress: '', hostname: '', macAddress: '', description: '' };
type ReservationCrud = CrudDialog<IpReservation, ReservationForm>;

function SubnetDetailRow({
  subnetId,
  open,
  onEditReservation,
}: {
  subnetId: number;
  open: boolean;
  /** Reservierung (per ID) im Bearbeiten-Dialog öffnen. */
  onEditReservation: (id: number) => void;
}) {
  const { canWrite } = useRole();
  const q = useDetail<SubnetDetail>(queryKeys.subnets.detail(subnetId), `/subnets/${subnetId}`, { enabled: open });
  if (!open) return null;
  return (
    <Box sx={{ py: 1 }}>
      <QueryState query={q} inline>
        {(data) => (
          <>
            <SavedViews scope="ipam-occupancy" fields={{}} />
            {data.conflicts.length > 0 && (
              <Alert severity="warning" sx={{ mb: 1 }}>
                {data.conflicts.length} doppelt vergebene IP-Adresse(n):{' '}
                {data.conflicts.map((c) => `${c.ip} (${c.owners.map((o) => o.label).join(', ')})`).join('; ')}
              </Alert>
            )}
            {data.used.length === 0 ? (
              <Typography
                variant="body2"
                sx={{
                  color: 'text.secondary',
                }}
              >
                Keine belegten Adressen in diesem Netz.
              </Typography>
            ) : (
              <ScrollTable scope="ipam-occupancy" size="small" aria-label="Belegte Adressen">
                <TableHead>
                  <TableRow>
                    <TableCell>IP-Adresse</TableCell>
                    <TableCell>Objekt</TableCell>
                    <TableCell>Typ</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {data.used.map((u) => {
                    const to = kindPath(u);
                    const editable = u.kind === 'reservation' && canWrite;
                    return (
                      <TableRow
                        key={`${u.kind}-${u.id}-${u.ip}`}
                        hover
                        sx={{ cursor: editable ? 'pointer' : undefined }}
                        onClick={editable ? () => onEditReservation(u.id) : undefined}
                      >
                        <TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>{u.ip}</TableCell>
                        <TableCell>
                          {to ? (
                            <EntityLink to={to}>{u.label}</EntityLink>
                          ) : editable ? (
                            <Button
                              size="small"
                              variant="text"
                              sx={{ p: 0, minWidth: 0, textTransform: 'none', fontWeight: 400 }}
                              onClick={(e) => {
                                e.stopPropagation();
                                onEditReservation(u.id);
                              }}
                              aria-label={`Reservierung ${u.ip} bearbeiten`}
                            >
                              {u.label}
                            </Button>
                          ) : (
                            u.label
                          )}
                        </TableCell>
                        <TableCell>
                          <Chip size="small" label={kindLabel[u.kind]} variant="outlined" />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </ScrollTable>
            )}
          </>
        )}
      </QueryState>
    </Box>
  );
}

// Eigenständiger Abschnitt für fest vorgemerkte IP-Adressen (Reservierungen).
function ReservationsCard({
  crud,
  onCreateDevice,
}: {
  crud: ReservationCrud;
  /** „Gerät aus Reservierung anlegen" – öffnet das Geräteformular vorbelegt. */
  onCreateDevice: (r: IpReservation) => void;
}) {
  const { canWrite, canDelete } = useRole();
  const q = useIpReservations();
  const { form, patch } = crud;

  return (
    <Box component="section" aria-labelledby="reservations-title" sx={{ mt: 4 }}>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        sx={{
          alignItems: { xs: 'stretch', sm: 'center' },
          mb: 2,
          flexWrap: 'wrap',
          gap: 1,
        }}
      >
        <Typography id="reservations-title" variant="h6" component="h2">
          IP-Reservierungen
        </Typography>
        <Box sx={{ flex: 1 }} />
        {canWrite && (
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => crud.open()}>
            Neue Reservierung
          </Button>
        )}
      </Stack>
      <SavedViews scope="ipam-reservations" fields={{}} />
      <Card>
        <CardContent>
          <QueryState query={q} inline>
            {(reservations) =>
              reservations.length === 0 ? (
                <EmptyState
                  compact
                  icon={<BookmarkBorderIcon fontSize="inherit" />}
                  title="Noch keine Reservierungen"
                  description="Reservierte Adressen fließen in die Belegungs- und Konfliktanzeige der Subnetze ein."
                  action={
                    canWrite && (
                      <Button startIcon={<AddIcon />} onClick={() => crud.open()}>
                        Neue Reservierung
                      </Button>
                    )
                  }
                />
              ) : (
                <ScrollTable scope="ipam-reservations" size="small" aria-label="IP-Reservierungen">
                  <TableHead>
                    <TableRow>
                      <TableCell>IP-Adresse</TableCell>
                      <TableCell>Hostname / Zweck</TableCell>
                      <TableCell>Beschreibung</TableCell>
                      <TableCell>Konflikt</TableCell>
                      {canWrite && <TableCell align="right">Aktionen</TableCell>}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {reservations.map((r) => (
                      <TableRow key={r.id} id={'reservation-' + r.id} hover>
                        <TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>{r.ipAddress}</TableCell>
                        <TableCell>{r.hostname ?? '-'}</TableCell>
                        <TableCell>{r.description ?? '-'}</TableCell>
                        <TableCell>
                          {r.conflictWith ? (
                            <Chip size="small" color="warning" label={`belegt: ${r.conflictWith}`} />
                          ) : (
                            <Chip size="small" color="success" variant="outlined" label="frei" />
                          )}
                        </TableCell>
                        {canWrite && (
                          <TableCell align="right">
                            {!r.conflictWith && (
                              <Tooltip title="Gerät mit dieser IP anlegen">
                                <IconButton
                                  size="small"
                                  aria-label={`Gerät aus Reservierung ${r.ipAddress} anlegen`}
                                  onClick={() => onCreateDevice(r)}
                                >
                                  <DevicesIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                            )}
                            <Tooltip title="Bearbeiten">
                              <IconButton
                                size="small"
                                aria-label={`Reservierung ${r.ipAddress} bearbeiten`}
                                onClick={() => crud.openEdit(r)}
                              >
                                <EditIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                            {canDelete && (
                              <Tooltip title="Löschen">
                                <IconButton
                                  size="small"
                                  color="error"
                                  aria-label={`Reservierung ${r.ipAddress} löschen`}
                                  onClick={() => crud.askRemove(r)}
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
              )
            }
          </QueryState>
        </CardContent>
      </Card>

      {/* 409 (Adresse bereits reserviert) erscheint inline im Dialog (useCrudDialog.onError). */}
      <FormDialog {...crud.dialogProps} title={crud.isEdit ? 'Reservierung bearbeiten' : 'Neue Reservierung'}>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField
            label="IP-Adresse"
            value={form.ipAddress}
            required
            fullWidth
            // eslint-disable-next-line jsx-a11y/no-autofocus -- gewollt: Fokus ins erste Feld des gerade geöffneten Dialogs
            autoFocus
            placeholder="192.168.10.50"
            onChange={(e) => patch({ ipAddress: e.target.value })}
            slotProps={{
              htmlInput: { inputMode: 'decimal' },
            }}
          />
          <TextField
            label="Hostname / Zweck (optional)"
            value={form.hostname}
            fullWidth
            onChange={(e) => patch({ hostname: e.target.value })}
          />
          <TextField label="MAC-Adresse (für DHCP-Reservierung, optional)" value={form.macAddress} onChange={e => patch({ macAddress: e.target.value })} fullWidth />
          <TextField
            label="Beschreibung"
            value={form.description}
            multiline
            minRows={2}
            fullWidth
            onChange={(e) => patch({ description: e.target.value })}
          />
        </Stack>
      </FormDialog>

      <ConfirmDialog
        {...crud.confirmProps}
        title="Reservierung löschen"
        confirmLabel="Löschen"
        message={crud.toDelete ? `Reservierung für ${crud.toDelete.ipAddress} wirklich löschen?` : ''}
      />
    </Box>
  );
}

export function Ipam() {
  const [params] = useSearchParams();
  const { canWrite, canDelete } = useRole();
  const q = useSubnets();
  const reservations = useIpReservations();
  const { data: vlans } = useVlans({ enabled: canWrite });
  const [open, setOpen] = useState<number | null>(null);

  // Freitextsuche über die Subnetzliste (wie auf den übrigen Listenseiten) –
  // zugleich der Filterzustand, den eine gespeicherte Ansicht festhält.
  const [search, setSearch] = usePersistentState<string>('nv_search_ipam', '');
  useEffect(() => {
    const target = Number(params.get('subnet'));
    if (Number.isSafeInteger(target) && target > 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Suchtreffer öffnet das Subnetz
      setOpen(target); setSearch('');
    }
  }, [params, setSearch]);
  const deferredSearch = useDeferredValue(search);
  const filtered = useMemo(
    () =>
      (q.data ?? []).filter((s) =>
        matchesSearch(deferredSearch, [s.name, s.cidr, s.gateway, s.description, s.vlan?.name]),
      ),
    [q.data, deferredSearch],
  );

  const crud = useCrudDialog<Subnet, SubnetForm>({
    endpoint: '/subnets',
    invalidate: [queryKeys.subnets.all, queryKeys.subnets.details],
    empty: EMPTY,
    toForm,
    toPayload: (f) => ({
      name: f.name,
      cidr: f.cidr,
      gateway: f.gateway,
      description: f.description,
      vlanId: numberOrNull(f.vlanId),
    }),
    validate: (f) => {
      if (!f.name.trim()) return 'Name ist erforderlich.';
      if (!f.cidr.trim()) return 'CIDR ist erforderlich (z.B. 192.168.10.0/24).';
      return null;
    },
    entityLabel: 'Subnetz',
  });
  const { form, patch } = crud;

  // Reservierungs-CRUD liegt hier, damit auch Belegungszeilen der Subnetze den Dialog öffnen können.
  const resCrud = useCrudDialog<IpReservation, ReservationForm>({
    endpoint: '/ip-reservations',
    // Konflikte hängen auch an Subnetzen – deren Listen/Detailansichten mit aktualisieren.
    invalidate: [queryKeys.ipReservations.all, queryKeys.subnets.all, queryKeys.subnets.details],
    empty: EMPTY_RES,
    toForm: (r) => ({ ipAddress: r.ipAddress, hostname: r.hostname ?? '', macAddress: r.macAddress ?? '', description: r.description ?? '' }),
    toPayload: (f) => ({ ipAddress: f.ipAddress, hostname: f.hostname, macAddress: f.macAddress, description: f.description }),
    validate: (f) => (!f.ipAddress.trim() ? 'IP-Adresse ist erforderlich.' : null),
    entityLabel: 'Reservierung',
  });
  const editReservation = (id: number) => {
    const r = reservations.data?.find((x) => x.id === id);
    if (r) resCrud.openEdit(r);
  };

  // „Gerät aus Reservierung anlegen": Formular vorbelegt; danach Angebot, die Reservierung zu entfernen.
  const [deviceFrom, setDeviceFrom] = useState<{
    reservation: IpReservation;
    initial: Partial<DeviceFormValues>;
  } | null>(null);

  const actionItems: HeaderAction[] = canWrite
    ? [{ key: 'create', label: 'Neues Subnetz', icon: <AddIcon />, primary: true, onClick: () => crud.open() }]
    : [];

  return (
    <Box>
      <PageHeader
        title="IP-Adressen"
        subtitle="Subnetze mit Belegung und Konflikten sowie fest reservierte Adressen"
        meta={
          q.data && (
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              {filtered.length} von {q.data.length} Subnetzen
            </Typography>
          )
        }
        search={
          <TableSearch
            value={search}
            onChange={setSearch}
            placeholder="Name, CIDR, Gateway, VLAN …"
            label="Subnetze durchsuchen"
          />
        }
        filters={<SavedViews scope="ipam" fields={{ search: viewText(search, setSearch) }} />}
        actionItems={actionItems}
      />
      <Card>
        <CardContent>
          <QueryState query={q}>
            {(subnets) =>
              subnets.length === 0 ? (
                <EmptyState
                  icon={<SettingsEthernetIcon fontSize="inherit" />}
                  title="Noch keine Subnetze"
                  description="Subnetze (z. B. 192.168.10.0/24) zeigen die Belegung durch Netzwerkgeräte, Geräte und Reservierungen sowie doppelt vergebene Adressen."
                  action={
                    canWrite && (
                      <Button variant="contained" startIcon={<AddIcon />} onClick={() => crud.open()}>
                        Neues Subnetz
                      </Button>
                    )
                  }
                />
              ) : filtered.length === 0 ? (
                <EmptyState variant="filtered" onResetFilter={() => setSearch('')} />
              ) : (
                <ScrollTable scope="ipam" size="small" aria-label="Subnetze">
                  <TableHead>
                    <TableRow>
                      <TableCell padding="checkbox" />
                      <TableCell>Name</TableCell>
                      <TableCell>CIDR</TableCell>
                      <TableCell>VLAN</TableCell>
                      <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>Gateway</TableCell>
                      <TableCell align="right">Belegt</TableCell>
                      <TableCell align="right">Frei</TableCell>
                      {canWrite && <TableCell align="right">Aktionen</TableCell>}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {filtered.map((s) => {
                      const expanded = open === s.id;
                      return (
                        <Fragment key={s.id}>
                          <TableRow
                            id={'subnet-' + s.id}
                            hover
                            sx={{ cursor: 'pointer' }}
                            onClick={() => setOpen((o) => (o === s.id ? null : s.id))}
                          >
                            <TableCell padding="checkbox">
                              <IconButton
                                size="small"
                                aria-expanded={expanded}
                                aria-label={
                                  expanded ? `Belegung von ${s.name} ausblenden` : `Belegung von ${s.name} anzeigen`
                                }
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOpen((o) => (o === s.id ? null : s.id));
                                }}
                              >
                                {expanded ? <ExpandMore /> : <ChevronRight />}
                              </IconButton>
                            </TableCell>
                            <TableCell sx={{ fontWeight: 600 }}>{s.name}</TableCell>
                            <TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>
                              {s.cidr}
                              {s.valid === false && <Chip size="small" color="error" label="ungültig" sx={{ ml: 1 }} />}
                            </TableCell>
                            <TableCell>
                              {s.vlan ? (
                                <EntityLink to={`/vlans/${s.vlan.id}`}>
                                  VLAN {s.vlan.vlanId} – {s.vlan.name}
                                </EntityLink>
                              ) : (
                                '-'
                              )}
                            </TableCell>
                            <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>{s.gateway ?? '-'}</TableCell>
                            <TableCell align="right">
                              {s.usedCount ?? 0} / {s.usableHosts ?? 0}
                            </TableCell>
                            <TableCell align="right">{s.freeCount ?? 0}</TableCell>
                            {canWrite && (
                              <TableCell align="right" onClick={(e) => e.stopPropagation()}>
                                <Tooltip title="Bearbeiten">
                                  <IconButton
                                    size="small"
                                    aria-label={`Subnetz ${s.name} bearbeiten`}
                                    onClick={() => crud.openEdit(s)}
                                  >
                                    <EditIcon fontSize="small" />
                                  </IconButton>
                                </Tooltip>
                                {canDelete && (
                                  <Tooltip title="Löschen">
                                    <IconButton
                                      size="small"
                                      color="error"
                                      aria-label={`Subnetz ${s.name} löschen`}
                                      onClick={() => crud.askRemove(s)}
                                    >
                                      <DeleteIcon fontSize="small" />
                                    </IconButton>
                                  </Tooltip>
                                )}
                              </TableCell>
                            )}
                          </TableRow>
                          <TableRow>
                            <TableCell colSpan={canWrite ? 8 : 7} sx={{ py: 0, border: 0 }}>
                              <Collapse in={expanded} unmountOnExit>
                                <SubnetDetailRow subnetId={s.id} open={expanded} onEditReservation={editReservation} />
                              </Collapse>
                            </TableCell>
                          </TableRow>
                        </Fragment>
                      );
                    })}
                  </TableBody>
                </ScrollTable>
              )
            }
          </QueryState>
        </CardContent>
      </Card>

      <ReservationsCard
        crud={resCrud}
        onCreateDevice={(r) =>
          setDeviceFrom({
            reservation: r,
            initial: { ipAddress: r.ipAddress, name: r.hostname ?? '' },
          })
        }
      />

      {/* 409 (CIDR bereits vorhanden) erscheint inline im Dialog (useCrudDialog.onError). */}
      <FormDialog {...crud.dialogProps} title={crud.isEdit ? 'Subnetz bearbeiten' : 'Neues Subnetz'}>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField
            label="Name"
            value={form.name}
            required
            fullWidth
            // eslint-disable-next-line jsx-a11y/no-autofocus -- gewollt: Fokus ins erste Feld des gerade geöffneten Dialogs
            autoFocus
            onChange={(e) => patch({ name: e.target.value })}
          />
          <TextField
            label="CIDR"
            value={form.cidr}
            required
            fullWidth
            placeholder="192.168.10.0/24"
            helperText="IPv4-Netz in CIDR-Notation (wird auf die Netzadresse normalisiert)"
            onChange={(e) => patch({ cidr: e.target.value })}
          />
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              label="Gateway (optional)"
              value={form.gateway}
              fullWidth
              onChange={(e) => patch({ gateway: e.target.value })}
            />
            <TextField
              select
              label="VLAN (optional)"
              value={form.vlanId}
              fullWidth
              onChange={(e) => patch({ vlanId: e.target.value })}
            >
              <MenuItem value="">— keins —</MenuItem>
              {vlans?.map((v) => (
                <MenuItem key={v.id} value={String(v.id)}>
                  VLAN {v.vlanId} – {v.name}
                </MenuItem>
              ))}
            </TextField>
          </Stack>
          <TextField
            label="Beschreibung"
            value={form.description}
            multiline
            minRows={2}
            fullWidth
            onChange={(e) => patch({ description: e.target.value })}
          />
        </Stack>
      </FormDialog>

      <ConfirmDialog
        {...crud.confirmProps}
        title="Subnetz löschen"
        confirmLabel="Löschen"
        message={crud.toDelete ? `Subnetz „${crud.toDelete.name}" (${crud.toDelete.cidr}) wirklich löschen?` : ''}
      />

      <DeviceFormDialog
        open={deviceFrom != null}
        onClose={() => setDeviceFrom(null)}
        initial={deviceFrom?.initial}
        reservationId={deviceFrom?.reservation.id}
      />

    </Box>
  );
}

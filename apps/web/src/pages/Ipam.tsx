import { Fragment, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Box, Button, Card, CardContent, Chip, Collapse, IconButton, LinearProgress, MenuItem,
  Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Tooltip, Typography,
} from '@mui/material';
import { ScrollTable } from '../components/ScrollTable';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import ExpandMore from '@mui/icons-material/ExpandMore';
import ChevronRight from '@mui/icons-material/ChevronRight';
import { api } from '../api/client';
import { useRole } from '../lib/useRole';
import { FormDialog } from '../components/FormDialog';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { errorMessage } from '../lib/format';
import type { IpReservation, Subnet, SubnetAddress, SubnetDetail, Vlan } from '../types';

// Beschriftung des Adress-„Besitzers" in der Belegungs-/Konfliktliste.
const kindLabel: Record<SubnetAddress['kind'], string> = {
  switch: 'Switch',
  device: 'Gerät',
  reservation: 'Reservierung',
};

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

function SubnetDetailRow({ subnetId, open }: { subnetId: number; open: boolean }) {
  const { data, isLoading } = useQuery({
    queryKey: ['subnet', subnetId],
    queryFn: async () => (await api.get<SubnetDetail>(`/subnets/${subnetId}`)).data,
    enabled: open,
  });
  if (!open) return null;
  if (isLoading || !data) return <LinearProgress />;
  return (
    <Box sx={{ py: 1 }}>
      {data.conflicts.length > 0 && (
        <Alert severity="warning" sx={{ mb: 1 }}>
          {data.conflicts.length} doppelt vergebene IP-Adresse(n):{' '}
          {data.conflicts.map((c) => `${c.ip} (${c.owners.map((o) => o.label).join(', ')})`).join('; ')}
        </Alert>
      )}
      {data.used.length === 0 ? (
        <Typography variant="body2" color="text.secondary">Keine belegten Adressen in diesem Netz.</Typography>
      ) : (
        <ScrollTable size="small">
          <TableHead>
            <TableRow>
              <TableCell>IP-Adresse</TableCell>
              <TableCell>Objekt</TableCell>
              <TableCell>Typ</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {data.used.map((u) => (
              <TableRow key={`${u.kind}-${u.id}-${u.ip}`}>
                <TableCell>{u.ip}</TableCell>
                <TableCell>{u.label}</TableCell>
                <TableCell>
                  <Chip size="small" label={kindLabel[u.kind]} variant="outlined" />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </ScrollTable>
      )}
    </Box>
  );
}

interface ReservationForm {
  ipAddress: string;
  hostname: string;
  description: string;
}
const EMPTY_RES: ReservationForm = { ipAddress: '', hostname: '', description: '' };

// Eigenständiger Abschnitt für fest vorgemerkte IP-Adressen (Reservierungen).
function ReservationsCard() {
  const { canWrite, canDelete } = useRole();
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['ip-reservations'],
    queryFn: async () => (await api.get<IpReservation[]>('/ip-reservations')).data,
  });

  const [editing, setEditing] = useState<{ id?: number } | null>(null);
  const [form, setForm] = useState<ReservationForm>(EMPTY_RES);
  const [formError, setFormError] = useState<string>();
  const [toDelete, setToDelete] = useState<IpReservation | null>(null);
  const [deleteError, setDeleteError] = useState<string>();

  const openCreate = () => { setForm(EMPTY_RES); setFormError(undefined); setEditing({}); };
  const openEdit = (r: IpReservation) => {
    setForm({ ipAddress: r.ipAddress, hostname: r.hostname ?? '', description: r.description ?? '' });
    setFormError(undefined);
    setEditing({ id: r.id });
  };

  const save = useMutation({
    mutationFn: async () => {
      const str = (v: string) => (v.trim() === '' ? undefined : v.trim());
      const payload = {
        ipAddress: form.ipAddress.trim(),
        hostname: str(form.hostname),
        description: str(form.description),
      };
      if (editing?.id) await api.patch(`/ip-reservations/${editing.id}`, payload);
      else await api.post('/ip-reservations', payload);
    },
    onSuccess: async () => {
      // Konflikte hängen auch an Subnetzen – deren Detailansichten mit aktualisieren.
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['ip-reservations'] }),
        qc.invalidateQueries({ queryKey: ['subnets'] }),
        qc.invalidateQueries({ queryKey: ['subnet'] }),
      ]);
      setEditing(null);
    },
    onError: (e) => setFormError(errorMessage(e)),
  });

  const del = useMutation({
    mutationFn: async (id: number) => { await api.delete(`/ip-reservations/${id}`); },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['ip-reservations'] }),
        qc.invalidateQueries({ queryKey: ['subnets'] }),
        qc.invalidateQueries({ queryKey: ['subnet'] }),
      ]);
      setToDelete(null);
    },
    onError: (e) => setDeleteError(errorMessage(e)),
  });

  const handleSubmit = async () => {
    setFormError(undefined);
    if (!form.ipAddress.trim()) { setFormError('IP-Adresse ist erforderlich.'); return; }
    await save.mutateAsync();
  };

  return (
    <>
      <Stack direction={{ xs: 'column', sm: 'row' }} alignItems={{ xs: 'stretch', sm: 'center' }}
        sx={{ mt: 4, mb: 2, flexWrap: 'wrap', gap: 1 }}>
        <Typography variant="h5">IP-Reservierungen</Typography>
        <Box sx={{ flex: 1 }} />
        {canWrite && (
          <Button variant="contained" startIcon={<AddIcon />} onClick={openCreate}>Neue Reservierung</Button>
        )}
      </Stack>
      <Card>
        <CardContent>
          {isLoading ? (
            <LinearProgress />
          ) : (data?.length ?? 0) === 0 ? (
            <Typography variant="body2" color="text.secondary">
              Noch keine Reservierungen. Reservierte Adressen fließen in die Belegungs- und Konfliktanzeige der Subnetze ein.
            </Typography>
          ) : (
            <ScrollTable size="small">
              <TableHead>
                <TableRow>
                  <TableCell>IP-Adresse</TableCell>
                  <TableCell>Hostname / Zweck</TableCell>
                  <TableCell>Beschreibung</TableCell>
                  <TableCell>Konflikt</TableCell>
                  <TableCell align="right">Aktionen</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {data?.map((r) => (
                  <TableRow key={r.id} hover>
                    <TableCell>{r.ipAddress}</TableCell>
                    <TableCell>{r.hostname ?? '-'}</TableCell>
                    <TableCell>{r.description ?? '-'}</TableCell>
                    <TableCell>
                      {r.conflictWith
                        ? <Chip size="small" color="warning" label={`belegt: ${r.conflictWith}`} />
                        : <Chip size="small" color="success" variant="outlined" label="frei" />}
                    </TableCell>
                    <TableCell align="right">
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
              </TableBody>
            </ScrollTable>
          )}
        </CardContent>
      </Card>

      <FormDialog
        open={editing !== null}
        title={editing?.id ? 'Reservierung bearbeiten' : 'Neue Reservierung'}
        onSubmit={handleSubmit}
        onCancel={() => setEditing(null)}
        loading={save.isPending}
        error={formError}
      >
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField label="IP-Adresse" value={form.ipAddress} required fullWidth autoFocus placeholder="192.168.10.50"
            onChange={(e) => setForm((f) => ({ ...f, ipAddress: e.target.value }))} />
          <TextField label="Hostname / Zweck (optional)" value={form.hostname} fullWidth
            onChange={(e) => setForm((f) => ({ ...f, hostname: e.target.value }))} />
          <TextField label="Beschreibung" value={form.description} multiline minRows={2} fullWidth
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
        </Stack>
      </FormDialog>

      <ConfirmDialog
        open={toDelete !== null}
        title="Reservierung löschen"
        message={toDelete ? `Reservierung für ${toDelete.ipAddress} wirklich löschen?` : ''}
        destructive
        confirmLabel="Löschen"
        loading={del.isPending}
        error={deleteError}
        onConfirm={async () => { if (toDelete) await del.mutateAsync(toDelete.id); }}
        onCancel={() => setToDelete(null)}
      />
    </>
  );
}

export function Ipam() {
  const { canWrite, canDelete } = useRole();
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['subnets'],
    queryFn: async () => (await api.get<Subnet[]>('/subnets')).data,
  });
  const { data: vlans } = useQuery({
    queryKey: ['vlans'],
    queryFn: async () => (await api.get<Vlan[]>('/vlans')).data,
    enabled: canWrite,
  });

  const [open, setOpen] = useState<number | null>(null);
  const [editing, setEditing] = useState<{ id?: number } | null>(null);
  const [form, setForm] = useState<SubnetForm>(EMPTY);
  const [formError, setFormError] = useState<string>();
  const [toDelete, setToDelete] = useState<Subnet | null>(null);
  const [deleteError, setDeleteError] = useState<string>();

  const openCreate = () => { setForm(EMPTY); setFormError(undefined); setEditing({}); };
  const openEdit = (s: Subnet) => { setForm(toForm(s)); setFormError(undefined); setEditing({ id: s.id }); };

  const save = useMutation({
    mutationFn: async () => {
      const str = (v: string) => (v.trim() === '' ? undefined : v.trim());
      const payload = {
        name: form.name.trim(),
        cidr: form.cidr.trim(),
        gateway: str(form.gateway),
        description: str(form.description),
        vlanId: form.vlanId === '' ? null : Number(form.vlanId),
      };
      if (editing?.id) await api.patch(`/subnets/${editing.id}`, payload);
      else await api.post('/subnets', payload);
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['subnets'] });
      if (editing?.id) await qc.invalidateQueries({ queryKey: ['subnet', editing.id] });
      setEditing(null);
    },
    onError: (e) => setFormError(errorMessage(e)),
  });

  const del = useMutation({
    mutationFn: async (id: number) => { await api.delete(`/subnets/${id}`); },
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['subnets'] }); setToDelete(null); },
    onError: (e) => setDeleteError(errorMessage(e)),
  });

  const handleSubmit = async () => {
    setFormError(undefined);
    if (!form.name.trim()) { setFormError('Name ist erforderlich.'); return; }
    if (!form.cidr.trim()) { setFormError('CIDR ist erforderlich (z.B. 192.168.10.0/24).'); return; }
    await save.mutateAsync();
  };

  return (
    <Box>
      <Stack direction={{ xs: 'column', sm: 'row' }} alignItems={{ xs: 'stretch', sm: 'center' }}
        sx={{ mb: 2, flexWrap: 'wrap', gap: 1 }}>
        <Typography variant="h5">IP-Adressen</Typography>
        <Box sx={{ flex: 1 }} />
        {canWrite && (
          <Button variant="contained" startIcon={<AddIcon />} onClick={openCreate}>Neues Subnetz</Button>
        )}
      </Stack>
      <Card>
        <CardContent>
          {isLoading ? (
            <LinearProgress />
          ) : (data?.length ?? 0) === 0 ? (
            <Typography variant="body2" color="text.secondary">Noch keine Subnetze angelegt.</Typography>
          ) : (
            <ScrollTable size="small">
              <TableHead>
                <TableRow>
                  <TableCell />
                  <TableCell>Name</TableCell>
                  <TableCell>CIDR</TableCell>
                  <TableCell>VLAN</TableCell>
                  <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>Gateway</TableCell>
                  <TableCell align="right">Belegt</TableCell>
                  <TableCell align="right">Frei</TableCell>
                  <TableCell align="right">Aktionen</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {data?.map((s) => (
                  <Fragment key={s.id}>
                    <TableRow hover>
                      <TableCell>
                        <IconButton size="small" onClick={() => setOpen((o) => (o === s.id ? null : s.id))}>
                          {open === s.id ? <ExpandMore /> : <ChevronRight />}
                        </IconButton>
                      </TableCell>
                      <TableCell>{s.name}</TableCell>
                      <TableCell>
                        {s.cidr}
                        {s.valid === false && <Chip size="small" color="error" label="ungültig" sx={{ ml: 1 }} />}
                      </TableCell>
                      <TableCell>{s.vlan ? `VLAN ${s.vlan.vlanId} – ${s.vlan.name}` : '-'}</TableCell>
                      <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>{s.gateway ?? '-'}</TableCell>
                      <TableCell align="right">{s.usedCount ?? 0} / {s.usableHosts ?? 0}</TableCell>
                      <TableCell align="right">{s.freeCount ?? 0}</TableCell>
                      <TableCell align="right">
                        {canWrite && (
                          <Tooltip title="Bearbeiten">
                            <IconButton size="small" onClick={() => openEdit(s)}><EditIcon fontSize="small" /></IconButton>
                          </Tooltip>
                        )}
                        {canDelete && (
                          <Tooltip title="Löschen">
                            <IconButton size="small" color="error" onClick={() => { setDeleteError(undefined); setToDelete(s); }}>
                              <DeleteIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        )}
                      </TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell colSpan={8} sx={{ py: 0, border: 0 }}>
                        <Collapse in={open === s.id} unmountOnExit>
                          <SubnetDetailRow subnetId={s.id} open={open === s.id} />
                        </Collapse>
                      </TableCell>
                    </TableRow>
                  </Fragment>
                ))}
              </TableBody>
            </ScrollTable>
          )}
        </CardContent>
      </Card>

      <ReservationsCard />

      <FormDialog
        open={editing !== null}
        title={editing?.id ? 'Subnetz bearbeiten' : 'Neues Subnetz'}
        onSubmit={handleSubmit}
        onCancel={() => setEditing(null)}
        loading={save.isPending}
        error={formError}
      >
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField label="Name" value={form.name} required fullWidth autoFocus
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
          <TextField label="CIDR" value={form.cidr} required fullWidth placeholder="192.168.10.0/24"
            helperText="IPv4-Netz in CIDR-Notation"
            onChange={(e) => setForm((f) => ({ ...f, cidr: e.target.value }))} />
          <Stack direction="row" spacing={2}>
            <TextField label="Gateway (optional)" value={form.gateway} fullWidth
              onChange={(e) => setForm((f) => ({ ...f, gateway: e.target.value }))} />
            <TextField select label="VLAN (optional)" value={form.vlanId} fullWidth
              onChange={(e) => setForm((f) => ({ ...f, vlanId: e.target.value }))}>
              <MenuItem value="">— keins —</MenuItem>
              {vlans?.map((v) => (
                <MenuItem key={v.id} value={String(v.id)}>VLAN {v.vlanId} – {v.name}</MenuItem>
              ))}
            </TextField>
          </Stack>
          <TextField label="Beschreibung" value={form.description} multiline minRows={2} fullWidth
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
        </Stack>
      </FormDialog>

      <ConfirmDialog
        open={toDelete !== null}
        title="Subnetz löschen"
        message={toDelete ? `Subnetz „${toDelete.name}" (${toDelete.cidr}) wirklich löschen?` : ''}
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

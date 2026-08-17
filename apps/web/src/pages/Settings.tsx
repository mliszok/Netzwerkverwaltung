import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Box, Button, Card, CardContent, Chip, Dialog, DialogActions, DialogContent, DialogTitle,
  IconButton, LinearProgress, MenuItem, Stack,
  Switch, Tab, Table, TableBody, TableCell, TableHead, TableRow, Tabs, TextField, Tooltip, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import DownloadIcon from '@mui/icons-material/Download';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import PersonOffIcon from '@mui/icons-material/PersonOff';
import SystemUpdateAltIcon from '@mui/icons-material/SystemUpdateAlt';
import { api } from '../api/client';
import { useAuth } from '../store/auth';
import { useRole } from '../lib/useRole';
import { useTenant } from '../store/tenant';
import { FormDialog } from '../components/FormDialog';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { SnmpCredentialFields, EMPTY_CRED, credFromStatus, snmpBody, type SnmpCredForm } from '../components/SnmpCredentialFields';
import { ScrollTable } from '../components/ScrollTable';
import { errorMessage } from '../lib/format';
import { systemUpdateQueryKey, useSystemUpdateStatus } from '../lib/systemUpdate';
import type { Role, SnmpStatus, Tenant, User } from '../types';

const ROLES: { value: Role; label: string }[] = [
  { value: 'ADMIN', label: 'Administrator' },
  { value: 'TECHNICIAN', label: 'Techniker' },
  { value: 'READER', label: 'Leser' },
];
const roleLabel = (r: Role) => ROLES.find((x) => x.value === r)?.label ?? r;

// Lädt beliebige Daten als formatierte JSON-Datei herunter (DSGVO-Auskunft/Backup).
function downloadJson(filename: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}
const today = () => new Date().toISOString().slice(0, 10);

// ---------------------------------------------------------------------------
// Tab "Mein Konto" – eigene Zugangsdaten ändern
// ---------------------------------------------------------------------------
function AccountTab() {
  const user = useAuth((s) => s.user);
  const loadMe = useAuth((s) => s.loadMe);
  const tenants = useTenant((s) => s.tenants);
  const setDefaultTenant = useMutation({
    mutationFn: async (id: number | null) => { await api.patch('/users/me', { defaultTenantId: id }); },
    onSuccess: () => loadMe(),
  });
  const [name, setName] = useState(user?.name ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string>();
  const [success, setSuccess] = useState(false);

  const save = useMutation({
    mutationFn: async () => {
      const body: Record<string, unknown> = { name: name.trim(), email: email.trim() };
      if (password) body.password = password;
      await api.patch('/users/me', body);
    },
    onSuccess: async () => {
      setPassword(''); setConfirm(''); setError(undefined); setSuccess(true);
      await loadMe();
    },
    onError: (e) => { setSuccess(false); setError(errorMessage(e)); },
  });

  // Selbstauskunft nach Art. 15 DSGVO: eigene Daten als JSON herunterladen.
  const exportMe = useMutation({
    mutationFn: async () => (await api.get('/users/me/personal-data')).data,
    onSuccess: (data) => { setError(undefined); downloadJson(`meine-daten-${today()}.json`, data); },
    onError: (e) => { setSuccess(false); setError(errorMessage(e)); },
  });

  const submit = () => {
    setError(undefined); setSuccess(false);
    if (!name.trim() || !email.trim()) { setError('Name und E-Mail sind erforderlich.'); return; }
    if (password && password.length < 12) { setError('Das Passwort muss mindestens 12 Zeichen haben.'); return; }
    if (password && password !== confirm) { setError('Die Passwörter stimmen nicht überein.'); return; }
    save.mutate();
  };

  return (
    <Card sx={{ maxWidth: 520 }}>
      <CardContent>
        <Typography variant="h6" gutterBottom>Mein Konto</Typography>
        <Stack spacing={2} sx={{ mt: 1 }}>
          {error && <Alert severity="error" onClose={() => setError(undefined)}>{error}</Alert>}
          {success && <Alert severity="success" onClose={() => setSuccess(false)}>Änderungen gespeichert.</Alert>}
          <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} fullWidth />
          <TextField label="E-Mail" type="email" value={email} onChange={(e) => setEmail(e.target.value)} fullWidth />
          {tenants.length > 0 && (
            <TextField
              select
              label="Standard-Mandant"
              value={user?.defaultTenantId ?? ''}
              helperText="Wird beim Anmelden automatisch geladen; ohne Auswahl der zuletzt verwendete."
              disabled={setDefaultTenant.isPending}
              onChange={(e) => setDefaultTenant.mutate(e.target.value === '' ? null : Number(e.target.value))}
              fullWidth
            >
              <MenuItem value=""><em>— keiner (zuletzt verwendeter) —</em></MenuItem>
              {tenants.map((t) => <MenuItem key={t.id} value={t.id}>{t.name}</MenuItem>)}
            </TextField>
          )}
          <Typography variant="subtitle2" color="text.secondary">Passwort ändern (leer lassen, um es beizubehalten)</Typography>
          <TextField label="Neues Passwort" type="password" value={password}
            helperText="Mindestens 12 Zeichen, kein gängiges Passwort."
            onChange={(e) => setPassword(e.target.value)} fullWidth autoComplete="new-password" />
          <TextField label="Passwort bestätigen" type="password" value={confirm}
            onChange={(e) => setConfirm(e.target.value)} fullWidth autoComplete="new-password" />
          <Box>
            <Button variant="contained" onClick={submit} disabled={save.isPending}>Speichern</Button>
          </Box>
          <Box sx={{ pt: 1, borderTop: 1, borderColor: 'divider' }}>
            <Typography variant="subtitle2" color="text.secondary" sx={{ mt: 1 }}>Meine Daten</Typography>
            <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
              Auskunft nach Art. 15 DSGVO: lädt die zu Ihrem Konto gespeicherten Daten und
              Ihre protokollierten Aktionen als JSON-Datei.
            </Typography>
            <Button variant="outlined" startIcon={<DownloadIcon />}
              onClick={() => exportMe.mutate()} disabled={exportMe.isPending}>
              Meine Daten exportieren
            </Button>
          </Box>
        </Stack>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Tab "Benutzer" – Verwaltung durch Admin
// ---------------------------------------------------------------------------
interface UserForm { name: string; email: string; role: Role; password: string; tenantIds: number[]; }
const EMPTY_USER: UserForm = { name: '', email: '', role: 'READER', password: '', tenantIds: [] };

function UsersTab() {
  const me = useAuth((s) => s.user);
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['users'],
    queryFn: async () => (await api.get<User[]>('/users')).data,
  });
  const { data: tenants } = useQuery({
    queryKey: ['tenants'],
    queryFn: async () => (await api.get<Tenant[]>('/tenants')).data,
  });
  const tenantName = (id: number) => tenants?.find((t) => t.id === id)?.name ?? `#${id}`;

  const [editing, setEditing] = useState<{ id?: number } | null>(null);
  const [form, setForm] = useState<UserForm>(EMPTY_USER);
  const [formError, setFormError] = useState<string>();
  const [toDelete, setToDelete] = useState<User | null>(null);
  const [deleteError, setDeleteError] = useState<string>();
  const [toAnon, setToAnon] = useState<User | null>(null);
  const [anonError, setAnonError] = useState<string>();
  const [rowError, setRowError] = useState<string>();

  const openCreate = () => { setForm(EMPTY_USER); setFormError(undefined); setEditing({}); };
  const openEdit = (u: User) => {
    setForm({ name: u.name, email: u.email, role: u.role, password: '', tenantIds: u.tenants?.map((t) => t.id) ?? [] });
    setFormError(undefined); setEditing({ id: u.id });
  };

  const save = useMutation({
    mutationFn: async () => {
      const body: Record<string, unknown> = {
        name: form.name.trim(), email: form.email.trim(), role: form.role, tenantIds: form.tenantIds,
      };
      if (form.password) body.password = form.password;
      if (editing?.id) await api.patch(`/users/${editing.id}`, body);
      else await api.post('/users', body);
    },
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['users'] }); setEditing(null); },
    onError: (e) => setFormError(errorMessage(e)),
  });

  const del = useMutation({
    mutationFn: async (id: number) => { await api.delete(`/users/${id}`); },
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['users'] }); setToDelete(null); },
    onError: (e) => setDeleteError(errorMessage(e)),
  });

  // Auskunft nach Art. 15 DSGVO: Personendaten als JSON herunterladen.
  const exportUser = async (u: User) => {
    setRowError(undefined);
    try {
      const { data } = await api.get(`/users/${u.id}/personal-data`);
      downloadJson(`personendaten-${u.id}-${today()}.json`, data);
    } catch (e) {
      setRowError(errorMessage(e));
    }
  };

  // Recht auf Löschung (Art. 17): Personenbezug entfernen, Zugang sperren.
  const anon = useMutation({
    mutationFn: async (id: number) => { await api.post(`/users/${id}/anonymize`); },
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['users'] }); setToAnon(null); },
    onError: (e) => setAnonError(errorMessage(e)),
  });

  const submit = () => {
    setFormError(undefined);
    if (!form.name.trim() || !form.email.trim()) { setFormError('Name und E-Mail sind erforderlich.'); return; }
    if (!editing?.id && form.password.length < 12) { setFormError('Das Passwort muss mindestens 12 Zeichen haben.'); return; }
    if (editing?.id && form.password && form.password.length < 12) { setFormError('Das Passwort muss mindestens 12 Zeichen haben.'); return; }
    save.mutate();
  };

  if (isLoading) return <LinearProgress />;

  return (
    <Box>
      <Stack direction="row" alignItems="center" sx={{ mb: 2 }}>
        <Typography variant="h6">Benutzer</Typography>
        <Box sx={{ flex: 1 }} />
        <Button variant="contained" startIcon={<AddIcon />} onClick={openCreate}>Neuer Benutzer</Button>
      </Stack>
      {rowError && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setRowError(undefined)}>{rowError}</Alert>}
      <Card>
        <CardContent>
          <ScrollTable size="small">
            <TableHead>
              <TableRow>
                <TableCell>Name</TableCell>
                <TableCell>E-Mail</TableCell>
                <TableCell>Rolle</TableCell>
                <TableCell>Mandanten</TableCell>
                <TableCell align="right">Aktionen</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {data?.map((u) => (
                <TableRow key={u.id} hover>
                  <TableCell>{u.name}{u.id === me?.id && <Chip size="small" label="Sie" sx={{ ml: 1 }} />}</TableCell>
                  <TableCell>{u.email}</TableCell>
                  <TableCell><Chip size="small" label={roleLabel(u.role)} color={u.role === 'ADMIN' ? 'primary' : 'default'} /></TableCell>
                  <TableCell>
                    {u.role === 'ADMIN'
                      ? <Chip size="small" variant="outlined" label="alle" />
                      : (u.tenants?.length
                          ? u.tenants.map((t) => <Chip key={t.id} size="small" label={t.name} sx={{ mr: 0.5 }} />)
                          : <Typography variant="caption" color="text.secondary">—</Typography>)}
                  </TableCell>
                  <TableCell align="right">
                    <Tooltip title="Bearbeiten">
                      <IconButton size="small" onClick={() => openEdit(u)}><EditIcon fontSize="small" /></IconButton>
                    </Tooltip>
                    <Tooltip title="Personendaten exportieren (Art. 15 DSGVO)">
                      <IconButton size="small" onClick={() => exportUser(u)}><DownloadIcon fontSize="small" /></IconButton>
                    </Tooltip>
                    <Tooltip title={u.id === me?.id ? 'Eigenes Konto kann nicht anonymisiert werden' : 'Anonymisieren (Recht auf Löschung, Art. 17)'}>
                      <span>
                        <IconButton size="small" color="warning" disabled={u.id === me?.id}
                          onClick={() => { setAnonError(undefined); setToAnon(u); }}>
                          <PersonOffIcon fontSize="small" />
                        </IconButton>
                      </span>
                    </Tooltip>
                    <Tooltip title={u.id === me?.id ? 'Eigenes Konto kann hier nicht gelöscht werden' : 'Löschen'}>
                      <span>
                        <IconButton size="small" color="error" disabled={u.id === me?.id}
                          onClick={() => { setDeleteError(undefined); setToDelete(u); }}>
                          <DeleteIcon fontSize="small" />
                        </IconButton>
                      </span>
                    </Tooltip>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </ScrollTable>
        </CardContent>
      </Card>

      <FormDialog
        open={editing !== null}
        title={editing?.id ? 'Benutzer bearbeiten' : 'Neuer Benutzer'}
        onSubmit={async () => submit()}
        onCancel={() => setEditing(null)}
        loading={save.isPending}
        error={formError}
      >
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField label="Name" value={form.name} required fullWidth autoFocus
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
          <TextField label="E-Mail" type="email" value={form.email} required fullWidth
            onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
          <TextField select label="Rolle" value={form.role} fullWidth
            onChange={(e) => setForm((f) => ({ ...f, role: e.target.value as Role }))}>
            {ROLES.map((r) => <MenuItem key={r.value} value={r.value}>{r.label}</MenuItem>)}
          </TextField>
          {form.role === 'ADMIN' ? (
            <Typography variant="caption" color="text.secondary">
              Administratoren haben Zugriff auf alle Mandanten.
            </Typography>
          ) : (
            <TextField
              select
              label="Mandanten"
              value={form.tenantIds.map(String)}
              SelectProps={{
                multiple: true,
                renderValue: (sel) => (sel as string[]).map((id) => tenantName(Number(id))).join(', ') || '—',
              }}
              helperText="Auf welche Mandanten dieser Benutzer zugreifen darf"
              fullWidth
              onChange={(e) => {
                const val = e.target.value as unknown as string[];
                setForm((f) => ({ ...f, tenantIds: val.map(Number) }));
              }}
            >
              {tenants?.map((t) => <MenuItem key={t.id} value={String(t.id)}>{t.name}</MenuItem>)}
            </TextField>
          )}
          <TextField label={editing?.id ? 'Neues Passwort (optional)' : 'Passwort'} type="password"
            value={form.password} fullWidth autoComplete="new-password"
            required={!editing?.id}
            helperText="Mindestens 12 Zeichen, kein gängiges Passwort."
            onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))} />
        </Stack>
      </FormDialog>

      <ConfirmDialog
        open={toDelete !== null}
        title="Benutzer löschen"
        message={toDelete ? `Benutzer „${toDelete.name}" (${toDelete.email}) wirklich löschen?` : ''}
        destructive
        confirmLabel="Löschen"
        loading={del.isPending}
        error={deleteError}
        onConfirm={async () => { if (toDelete) await del.mutateAsync(toDelete.id); }}
        onCancel={() => setToDelete(null)}
      />

      <ConfirmDialog
        open={toAnon !== null}
        title="Benutzer anonymisieren"
        message={toAnon
          ? `„${toAnon.name}" (${toAnon.email}) anonymisieren? Name und E-Mail werden entfernt, `
            + 'der Zugang gesperrt und die Mandantenzugriffe entzogen. Personenbezogene Angaben in der '
            + 'Historie zu diesem Konto werden redigiert; die Protokolleinträge selbst bleiben zur '
            + 'Nachvollziehbarkeit erhalten. Das lässt sich nicht rückgängig machen.'
          : ''}
        destructive
        confirmLabel="Anonymisieren"
        loading={anon.isPending}
        error={anonError}
        onConfirm={async () => { if (toAnon) await anon.mutateAsync(toAnon.id); }}
        onCancel={() => setToAnon(null)}
      />
    </Box>
  );
}

// ---------------------------------------------------------------------------
// Tab "Mandanten" – Verwaltung durch Admin
// ---------------------------------------------------------------------------
function TenantsTab() {
  const qc = useQueryClient();
  const reloadStore = useTenant((s) => s.load);
  const { data, isLoading } = useQuery({
    queryKey: ['tenants'],
    queryFn: async () => (await api.get<Tenant[]>('/tenants')).data,
  });

  const [editing, setEditing] = useState<{ id?: number } | null>(null);
  const [name, setName] = useState('');
  const [formError, setFormError] = useState<string>();
  const [toDelete, setToDelete] = useState<Tenant | null>(null);
  const [deleteError, setDeleteError] = useState<string>();

  const refresh = async () => { await qc.invalidateQueries({ queryKey: ['tenants'] }); await reloadStore(); };

  const save = useMutation({
    mutationFn: async () => {
      if (editing?.id) await api.patch(`/tenants/${editing.id}`, { name: name.trim() });
      else await api.post('/tenants', { name: name.trim() });
    },
    onSuccess: async () => { await refresh(); setEditing(null); },
    onError: (e) => setFormError(errorMessage(e)),
  });
  const del = useMutation({
    mutationFn: async (id: number) => { await api.delete(`/tenants/${id}`); },
    onSuccess: async () => { await refresh(); setToDelete(null); },
    onError: (e) => setDeleteError(errorMessage(e)),
  });
  const toggleFeature = useMutation({
    mutationFn: async (v: { id: number; patchPlanningEnabled: boolean }) =>
      { await api.patch(`/tenants/${v.id}`, { patchPlanningEnabled: v.patchPlanningEnabled }); },
    onSuccess: async () => { await refresh(); },
  });

  const dataCount = (t: Tenant) => {
    const c = t._count;
    if (!c) return 0;
    return c.sites + c.racks + c.switches + c.vlans + c.patchPanels + c.outlets + c.devices;
  };

  if (isLoading) return <LinearProgress />;

  return (
    <Box>
      <Stack direction="row" alignItems="center" sx={{ mb: 2 }}>
        <Typography variant="h6">Mandanten</Typography>
        <Box sx={{ flex: 1 }} />
        <Button variant="contained" startIcon={<AddIcon />}
          onClick={() => { setName(''); setFormError(undefined); setEditing({}); }}>
          Neuer Mandant
        </Button>
      </Stack>
      <Card>
        <CardContent>
          <ScrollTable size="small">
            <TableHead>
              <TableRow>
                <TableCell>Name</TableCell>
                <TableCell align="right">Objekte</TableCell>
                <TableCell align="right">Benutzer</TableCell>
                <TableCell align="center">Patchplanung</TableCell>
                <TableCell align="right">Aktionen</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {data?.map((t) => (
                <TableRow key={t.id} hover>
                  <TableCell>{t.name}</TableCell>
                  <TableCell align="right">{dataCount(t)}</TableCell>
                  <TableCell align="right">{t._count?.users ?? 0}</TableCell>
                  <TableCell align="center">
                    <Tooltip title="Optionales Tool Patchplanung für diesen Mandanten aktivieren">
                      <Switch
                        size="small"
                        checked={t.patchPlanningEnabled}
                        disabled={toggleFeature.isPending}
                        onChange={(e) => toggleFeature.mutate({ id: t.id, patchPlanningEnabled: e.target.checked })}
                      />
                    </Tooltip>
                  </TableCell>
                  <TableCell align="right">
                    <Tooltip title="Umbenennen">
                      <IconButton size="small" onClick={() => { setName(t.name); setFormError(undefined); setEditing({ id: t.id }); }}>
                        <EditIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title="Löschen">
                      <IconButton size="small" color="error" onClick={() => { setDeleteError(undefined); setToDelete(t); }}>
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </ScrollTable>
        </CardContent>
      </Card>

      <FormDialog
        open={editing !== null}
        title={editing?.id ? 'Mandant umbenennen' : 'Neuer Mandant'}
        onSubmit={async () => { setFormError(undefined); if (!name.trim()) { setFormError('Name ist erforderlich.'); return; } save.mutate(); }}
        onCancel={() => setEditing(null)}
        loading={save.isPending}
        error={formError}
      >
        <TextField label="Name" value={name} required fullWidth autoFocus sx={{ mt: 1 }}
          onChange={(e) => setName(e.target.value)} />
      </FormDialog>

      <ConfirmDialog
        open={toDelete !== null}
        title="Mandant löschen"
        message={toDelete ? `Mandant „${toDelete.name}" wirklich löschen? Das ist nur möglich, wenn er keine Daten mehr enthält.` : ''}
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

// ---------------------------------------------------------------------------
// Tab "Sicherung" – Mandanten-Backup (JSON-Export/-Import), nur Admin
// ---------------------------------------------------------------------------
interface BackupPreview {
  valid: boolean;
  version?: number | null;
  tenantName?: string | null;
  exportedAt?: string | null;
  counts?: Record<string, number>;
  issues: string[];
}
function BackupTab() {
  const qc = useQueryClient();
  const reloadTenants = useTenant((s) => s.load);
  const { data: tenants } = useQuery({
    queryKey: ['tenants'],
    queryFn: async () => (await api.get<Tenant[]>('/tenants')).data,
  });

  const [exportId, setExportId] = useState('');
  const [error, setError] = useState<string>();
  const [info, setInfo] = useState<string>();
  const fileRef = useRef<HTMLInputElement>(null);
  // Geführter Import: erst Vorschau, dann bestätigen.
  const [preview, setPreview] = useState<{ backup: unknown; data: BackupPreview } | null>(null);

  const onPickFile = async (file: File) => {
    setError(undefined); setInfo(undefined); setPreview(null);
    try {
      const backup = JSON.parse(await file.text());
      const data = (await api.post<BackupPreview>('/backup/preview', { backup })).data;
      setPreview({ backup, data });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const doExport = async () => {
    setError(undefined); setInfo(undefined);
    const id = exportId || (tenants?.[0] && String(tenants[0].id)) || '';
    if (!id) { setError('Kein Mandant ausgewählt.'); return; }
    try {
      const { data } = await api.get<{ tenant: { name: string } }>(`/backup/tenant/${id}/export`);
      const tenantName = data.tenant?.name ?? `tenant-${id}`;
      const safe = tenantName.replace(/[^\w.-]+/g, '_');
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `backup-${safe}-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const importMut = useMutation({
    mutationFn: async (backup: unknown) =>
      (await api.post<{ name: string; counts: Record<string, number> }>('/backup/import', { backup })).data,
    onSuccess: async (res) => {
      setError(undefined); setPreview(null);
      const sum = Object.entries(res.counts).map(([k, v]) => `${v} ${k}`).join(', ');
      setInfo(`Mandant „${res.name}" importiert (${sum}).`);
      await qc.invalidateQueries({ queryKey: ['tenants'] });
      await reloadTenants();
    },
    onError: (e) => { setInfo(undefined); setError(errorMessage(e)); },
  });

  return (
    <Card sx={{ maxWidth: 640 }}>
      <CardContent>
        <Typography variant="h6" gutterBottom>Sicherung</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Exportiert bzw. importiert einen kompletten Mandanten als JSON-Datei (Standorte, Hardware,
          VLANs, Subnetze, Verkabelung, Patchpläne). Benutzer und Änderungsprotokoll sind nicht enthalten.
          Ein Import legt stets einen <strong>neuen</strong> Mandanten an.
        </Typography>

        {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(undefined)}>{error}</Alert>}
        {info && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setInfo(undefined)}>{info}</Alert>}

        <Typography variant="subtitle2" sx={{ mb: 1 }}>Exportieren</Typography>
        <Stack direction="row" spacing={2} sx={{ mb: 3 }}>
          <TextField
            select size="small" label="Mandant" sx={{ minWidth: 220 }}
            value={exportId || (tenants?.[0] ? String(tenants[0].id) : '')}
            onChange={(e) => setExportId(e.target.value)}
          >
            {tenants?.map((t) => <MenuItem key={t.id} value={String(t.id)}>{t.name}</MenuItem>)}
          </TextField>
          <Button startIcon={<DownloadIcon />} variant="contained" onClick={doExport} disabled={!tenants?.length}>
            Exportieren
          </Button>
        </Stack>

        <Typography variant="subtitle2" sx={{ mb: 1 }}>Importieren</Typography>
        <Button
          startIcon={<UploadFileIcon />}
          disabled={importMut.isPending}
          onClick={() => fileRef.current?.click()}
        >
          Backup-Datei wählen
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => { const f = e.target.files?.[0]; if (f) onPickFile(f); }}
        />

        {preview && (
          <Box sx={{ mt: 2, p: 2, border: 1, borderColor: 'divider', borderRadius: 1 }}>
            <Typography variant="subtitle2" gutterBottom>Vorschau</Typography>
            <Typography variant="body2">
              Mandant: <strong>{preview.data.tenantName ?? '—'}</strong>
              {preview.data.version != null && ` · Version ${preview.data.version}`}
              {preview.data.exportedAt && ` · exportiert ${new Date(preview.data.exportedAt).toLocaleString('de-DE')}`}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
              {Object.entries(preview.data.counts ?? {}).filter(([, v]) => v > 0).map(([k, v]) => `${v} ${k}`).join(', ') || 'Keine Datensätze'}
            </Typography>
            {preview.data.issues.map((m, i) => (
              <Alert key={i} severity="error" sx={{ mt: 1 }}>{m}</Alert>
            ))}
            <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
              <Button
                variant="contained"
                disabled={!preview.data.valid || importMut.isPending}
                onClick={() => importMut.mutate(preview.backup)}
              >
                {importMut.isPending ? 'Importiere …' : 'Als neuen Mandanten importieren'}
              </Button>
              <Button onClick={() => setPreview(null)} disabled={importMut.isPending}>Abbrechen</Button>
            </Stack>
          </Box>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Tab "SNMP" – Mandanten-weiter SNMP-Standard für die Topologieerkennung
// ---------------------------------------------------------------------------
function SnmpDefaultTab() {
  const qc = useQueryClient();
  const [form, setForm] = useState<SnmpCredForm>(EMPTY_CRED);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string>();
  const [info, setInfo] = useState<string>();

  const { data: cfg } = useQuery({
    queryKey: ['snmp-default'],
    queryFn: async () => (await api.get<SnmpStatus>('/topology/snmp-default')).data,
  });
  // Einmalig aus dem geladenen Status vorbelegen.
  if (cfg && !loaded) { setForm(credFromStatus(cfg)); setLoaded(true); }

  const save = useMutation({
    mutationFn: async () => { await api.put('/topology/snmp-default', snmpBody(form)); },
    onSuccess: async () => { setError(undefined); setInfo('Mandanten-Standard gespeichert.'); await qc.invalidateQueries({ queryKey: ['snmp-default'] }); },
    onError: (e) => { setInfo(undefined); setError(errorMessage(e)); },
  });
  const clear = useMutation({
    mutationFn: async () => { await api.delete('/topology/snmp-default'); },
    onSuccess: async () => { setError(undefined); setInfo('Mandanten-Standard entfernt.'); setForm(EMPTY_CRED); await qc.invalidateQueries({ queryKey: ['snmp-default'] }); },
    onError: (e) => { setInfo(undefined); setError(errorMessage(e)); },
  });

  return (
    <Card sx={{ maxWidth: 640 }}>
      <CardContent>
        <Typography variant="h6" gutterBottom>SNMP-Standard (Topologie)</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Zugangsdaten, die alle Switche dieses Mandanten standardmäßig für die Topologieerkennung
          (LLDP via SNMP) verwenden. Einzelne Switche können auf ihrer Detailseite eigene Daten
          hinterlegen. Die Management-IP wird je Switch gepflegt. Read-only; Secrets werden verschlüsselt gespeichert.
        </Typography>
        {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(undefined)}>{error}</Alert>}
        {info && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setInfo(undefined)}>{info}</Alert>}
        {cfg?.version && (
          <Chip size="small" color="success" sx={{ mb: 2 }}
            label={`hinterlegt: ${cfg.version === 'v3' ? `SNMPv3 · ${cfg.securityName ?? '–'}` : 'SNMPv2c'}`} />
        )}

        <SnmpCredentialFields form={form} setForm={setForm} status={cfg} />

        <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
          <Button variant="contained" disabled={save.isPending} onClick={() => save.mutate()}>Speichern</Button>
          {cfg?.version && (
            <Button color="error" disabled={clear.isPending} onClick={() => clear.mutate()}>Entfernen</Button>
          )}
        </Stack>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Tab "Audit" – Aufbewahrung des Auditlogs (Retention + manueller Purge), Admin
// ---------------------------------------------------------------------------
interface RetentionStatus {
  retentionDays: number;
  total: number;
  oldestAt: string | null;
  lastPurge: { at: string; deleted: number } | null;
}
function AuditRetentionTab() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['audit-retention'],
    queryFn: async () => (await api.get<RetentionStatus>('/audit/retention')).data,
  });
  const purge = useMutation({
    mutationFn: async () => (await api.post<{ deleted: number; retentionDays: number }>('/audit/purge')).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['audit-retention'] }),
  });
  const fmt = (d?: string | null) => (d ? new Date(d).toLocaleString('de-DE') : '–');

  return (
    <Card sx={{ maxWidth: 640 }}>
      <CardContent>
        <Typography variant="h6" gutterBottom>Audit-Aufbewahrung</Typography>
        {isLoading || !data ? <LinearProgress /> : (
          <Stack spacing={1.5} sx={{ mt: 1 }}>
            <Typography variant="body2">
              Aufbewahrungsfrist:{' '}
              <strong>{data.retentionDays > 0 ? `${data.retentionDays} Tage` : 'unbegrenzt'}</strong>
            </Typography>
            <Typography variant="body2">Einträge gesamt: <strong>{data.total}</strong></Typography>
            <Typography variant="body2">Ältester Eintrag: <strong>{fmt(data.oldestAt)}</strong></Typography>
            <Typography variant="body2">
              Letzter Purge:{' '}
              <strong>{data.lastPurge ? `${fmt(data.lastPurge.at)} (${data.lastPurge.deleted} gelöscht)` : 'in dieser Laufzeit noch keiner'}</strong>
            </Typography>
            {purge.isError && <Alert severity="error">{errorMessage(purge.error)}</Alert>}
            {purge.isSuccess && <Alert severity="success">{purge.data.deleted} Einträge gelöscht.</Alert>}
            {data.retentionDays === 0 ? (
              <Alert severity="info">
                Keine Aufbewahrungsfrist gesetzt – es werden keine Einträge automatisch gelöscht.
                Über die Umgebungsvariable <code>AUDIT_RETENTION_DAYS</code> (z.&nbsp;B. 365) aktivierbar.
              </Alert>
            ) : (
              <Typography variant="caption" color="text.secondary">
                Der Purge läuft täglich automatisch (nachts). „Jetzt anwenden" startet ihn sofort.
              </Typography>
            )}
            <Box>
              <Button variant="outlined" onClick={() => purge.mutate()}
                disabled={purge.isPending || data.retentionDays === 0}>
                Jetzt anwenden
              </Button>
            </Box>
          </Stack>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Tab "Betrieb" – Health + Betriebsmetriken (Observability), Admin
// ---------------------------------------------------------------------------
interface HealthResult {
  status: 'ok' | 'degraded';
  db: 'up' | 'down';
  version: string;
  uptimeSeconds: number;
  timestamp: string;
}
interface MetricsSnapshot {
  since: string;
  uptimeSeconds: number;
  counters: Record<string, number>;
}
// Anzeige-Reihenfolge und -Beschriftung der Zähler (gruppiert).
const METRIC_GROUPS: { title: string; items: { key: string; label: string }[] }[] = [
  {
    title: 'Anmeldung',
    items: [
      { key: 'login_success', label: 'Erfolgreiche Anmeldungen' },
      { key: 'login_failure', label: 'Fehlgeschlagene Anmeldungen' },
    ],
  },
  {
    title: 'Topologie (SNMP)',
    items: [
      { key: 'snmp_scan', label: 'Topologie-Scans' },
      { key: 'snmp_scan_error', label: 'Scan-Fehler (Switche)' },
    ],
  },
  {
    title: 'Import & Sicherung',
    items: [
      { key: 'import_run', label: 'CSV-Importe (echte Läufe)' },
      { key: 'import_error', label: 'CSV-Importfehler (Zeilen)' },
      { key: 'backup_export', label: 'Backup-Exporte' },
      { key: 'backup_import', label: 'Backup-Importe' },
    ],
  },
  {
    title: 'HTTP',
    items: [
      { key: 'http_requests_total', label: 'Anfragen gesamt' },
      { key: 'http_errors_total', label: 'Serverfehler (5xx)' },
    ],
  },
];

function formatUptime(seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const parts: string[] = [];
  if (d) parts.push(`${d} T`);
  if (h || d) parts.push(`${h} h`);
  parts.push(`${m} min`);
  return parts.join(' ');
}

function OperationsTab() {
  const qc = useQueryClient();
  const health = useQuery({
    queryKey: ['health'],
    queryFn: async () => (await api.get<HealthResult>('/health')).data,
  });
  const metrics = useQuery({
    queryKey: ['metrics'],
    queryFn: async () => (await api.get<MetricsSnapshot>('/health/metrics')).data,
  });
  const fmt = (d?: string | null) => (d ? new Date(d).toLocaleString('de-DE') : '–');
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['health'] });
    qc.invalidateQueries({ queryKey: ['metrics'] });
  };

  return (
    <Stack spacing={2} sx={{ maxWidth: 640 }}>
      <Card>
        <CardContent>
          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
            <Typography variant="h6">Systemzustand</Typography>
            <Button size="small" onClick={refresh}>Aktualisieren</Button>
          </Stack>
          {health.isLoading || !health.data ? <LinearProgress /> : (
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
              <Chip size="small" color={health.data.status === 'ok' ? 'success' : 'error'}
                label={`Status: ${health.data.status === 'ok' ? 'OK' : 'eingeschränkt'}`} />
              <Chip size="small" color={health.data.db === 'up' ? 'success' : 'error'}
                label={`Datenbank: ${health.data.db === 'up' ? 'erreichbar' : 'nicht erreichbar'}`} />
              <Chip size="small" variant="outlined" label={`Laufzeit: ${formatUptime(health.data.uptimeSeconds)}`} />
              <Chip size="small" variant="outlined" label={`Version: ${health.data.version}`} />
            </Stack>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Typography variant="h6" gutterBottom>Betriebsmetriken</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Zähler seit dem letzten API-Start – nicht persistent, dienen der schnellen Betriebsübersicht.
          </Typography>
          {metrics.isError && <Alert severity="error">{errorMessage(metrics.error)}</Alert>}
          {metrics.isLoading || !metrics.data ? <LinearProgress /> : (
            <>
              <Typography variant="caption" color="text.secondary">
                Seit {fmt(metrics.data.since)}
              </Typography>
              {METRIC_GROUPS.map((g) => (
                <Box key={g.title} sx={{ mt: 2 }}>
                  <Typography variant="subtitle2" color="text.secondary" gutterBottom>{g.title}</Typography>
                  <Table size="small">
                    <TableBody>
                      {g.items.map((it) => (
                        <TableRow key={it.key}>
                          <TableCell sx={{ border: 0, py: 0.5 }}>{it.label}</TableCell>
                          <TableCell align="right" sx={{ border: 0, py: 0.5 }}>
                            <strong>{metrics.data.counters[it.key] ?? 0}</strong>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Box>
              ))}
            </>
          )}
        </CardContent>
      </Card>
    </Stack>
  );
}

function SystemUpdateTab() {
  const qc = useQueryClient();
  const status = useSystemUpdateStatus(true);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();

  const check = useMutation({
    mutationFn: async () => (await api.post('/system/update/check', {})).data,
    onSuccess: (data) => {
      setError(undefined);
      qc.setQueryData(systemUpdateQueryKey, data);
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const apply = useMutation({
    mutationFn: async () => {
      const version = status.data?.latest?.version;
      if (!version) throw new Error('Keine Zielversion vorhanden.');
      return (await api.post('/system/update/apply', { version, currentPassword: password })).data;
    },
    onSuccess: () => {
      setError(undefined);
      setPassword('');
      setConfirmOpen(false);
      qc.invalidateQueries({ queryKey: systemUpdateQueryKey });
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const data = status.data;
  const running = data?.job?.state === 'queued' || data?.job?.state === 'running';
  const failed = data?.job?.state === 'failed';
  const success = data?.job?.state === 'success';
  const lastChecked = data?.lastCheckedAt
    ? new Date(data.lastCheckedAt).toLocaleString('de-DE')
    : 'noch nicht geprüft';

  return (
    <Stack spacing={2} sx={{ maxWidth: 720 }}>
      <Card>
        <CardContent>
          <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" spacing={2}>
            <Box>
              <Typography variant="h6">Anwendungsupdates</Typography>
              <Typography variant="body2" color="text.secondary">
                Prüfung und Installation erfolgen über den getrennten, internen Dienst nv-updater.
              </Typography>
            </Box>
            <Button
              variant="outlined"
              startIcon={<SystemUpdateAltIcon />}
              disabled={!data?.configured || check.isPending || running}
              onClick={() => check.mutate()}
            >
              Jetzt prüfen
            </Button>
          </Stack>

          {status.isLoading && <LinearProgress sx={{ mt: 2 }} />}
          {status.isError && <Alert severity="error" sx={{ mt: 2 }}>{errorMessage(status.error)}</Alert>}
          {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
          {data && !data.configured && (
            <Alert severity="info" sx={{ mt: 2 }}>
              {data.message ?? 'nv-updater ist noch nicht eingerichtet.'} Die Aktivierung erfolgt einmalig auf dem Docker-Host.
            </Alert>
          )}
          {data?.configured && (
            <Stack spacing={2} sx={{ mt: 2 }}>
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                <Chip label={`Installiert: ${data.currentVersion}`} />
                <Chip label={`Updater: ${data.updaterVersion ?? 'unbekannt'}`} variant="outlined" />
                {data.latest && (
                  <Chip
                    label={`Neuester Release: ${data.latest.version}`}
                    color={data.updateAvailable ? 'warning' : 'success'}
                  />
                )}
              </Stack>
              <Typography variant="caption" color="text.secondary">Letzte Prüfung: {lastChecked}</Typography>
              {data.updateAvailable && data.latest && !running && (
                <Alert
                  severity="warning"
                  action={<Button color="inherit" onClick={() => { apply.reset(); setError(undefined); setConfirmOpen(true); }}>Update installieren</Button>}
                >
                  Version {data.latest.version} ist verfügbar. Vor der Installation wird automatisch ein Datenbank-Backup erstellt.
                </Alert>
              )}
              {!data.updateAvailable && data.latest && !running && (
                <Alert severity="success">Die Installation ist auf dem neuesten Stand.</Alert>
              )}
              {running && (
                <Box>
                  <Alert severity="info">{data.job?.message ?? 'Update wird ausgeführt …'}</Alert>
                  <LinearProgress sx={{ mt: 1 }} />
                  <Typography variant="caption" color="text.secondary">Phase: {data.job?.stage ?? 'Vorbereitung'}</Typography>
                </Box>
              )}
              {failed && <Alert severity="error">{data.job?.message ?? 'Das Update ist fehlgeschlagen.'}</Alert>}
              {success && (
                <Alert severity="success" action={<Button color="inherit" onClick={() => window.location.reload()}>Neu laden</Button>}>
                  {data.job?.message ?? 'Update erfolgreich.'}
                </Alert>
              )}
            </Stack>
          )}
        </CardContent>
      </Card>

      <Alert severity="warning">
        nv-updater besitzt bewusst weitreichende Docker-Rechte. Sein Netzwerkzugriff ist intern, Update-Ziele sind fest begrenzt und Images werden vor der Installation geprüft.
      </Alert>

      <Dialog open={confirmOpen} onClose={() => !apply.isPending && setConfirmOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Update auf {data?.latest?.version} installieren?</DialogTitle>
        <DialogContent>
          <Alert severity="warning" sx={{ mb: 2 }}>
            Die Anwendung ist während des Updates kurzzeitig nicht erreichbar. Bei einem Fehler wird ein Rollback versucht.
          </Alert>
          {apply.isError && <Alert severity="error" sx={{ mb: 2 }}>{errorMessage(apply.error)}</Alert>}
          <TextField
            autoFocus
            fullWidth
            type="password"
            label="Aktuelles Passwort zur Bestätigung"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
          />
        </DialogContent>
        <DialogActions>
          <Button disabled={apply.isPending} onClick={() => setConfirmOpen(false)}>Abbrechen</Button>
          <Button
            variant="contained"
            color="warning"
            disabled={!password || apply.isPending}
            onClick={() => apply.mutate()}
          >
            {apply.isPending ? 'Wird gestartet …' : 'Update starten'}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}

export function Settings() {
  const { isAdmin } = useRole();
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState(() => isAdmin && searchParams.get('tab') === 'updates' ? 7 : 0);
  useEffect(() => {
    if (isAdmin && searchParams.get('tab') === 'updates') setTab(7);
  }, [isAdmin, searchParams]);

  return (
    <Box>
      <Typography variant="h5" sx={{ mb: 2 }}>Einstellungen</Typography>
      <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="scrollable" scrollButtons="auto" sx={{ mb: 3 }}>
        <Tab label="Mein Konto" />
        {isAdmin && <Tab label="Benutzer" />}
        {isAdmin && <Tab label="Mandanten" />}
        {isAdmin && <Tab label="SNMP" />}
        {isAdmin && <Tab label="Sicherung" />}
        {isAdmin && <Tab label="Audit" />}
        {isAdmin && <Tab label="Betrieb" />}
        {isAdmin && <Tab label="Updates" />}
      </Tabs>
      {tab === 0 && <AccountTab />}
      {isAdmin && tab === 1 && <UsersTab />}
      {isAdmin && tab === 2 && <TenantsTab />}
      {isAdmin && tab === 3 && <SnmpDefaultTab />}
      {isAdmin && tab === 4 && <BackupTab />}
      {isAdmin && tab === 5 && <AuditRetentionTab />}
      {isAdmin && tab === 6 && <OperationsTab />}
      {isAdmin && tab === 7 && <SystemUpdateTab />}
    </Box>
  );
}

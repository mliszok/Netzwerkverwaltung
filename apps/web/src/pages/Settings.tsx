import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Box, Button, Card, CardContent, Chip, IconButton, LinearProgress, MenuItem, Stack,
  Tab, Table, TableBody, TableCell, TableHead, TableRow, Tabs, TextField, Tooltip, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import { api } from '../api/client';
import { useAuth } from '../store/auth';
import { FormDialog } from '../components/FormDialog';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { errorMessage } from '../lib/format';
import type { Role, User } from '../types';

const ROLES: { value: Role; label: string }[] = [
  { value: 'ADMIN', label: 'Administrator' },
  { value: 'TECHNICIAN', label: 'Techniker' },
  { value: 'READER', label: 'Leser' },
];
const roleLabel = (r: Role) => ROLES.find((x) => x.value === r)?.label ?? r;

// ---------------------------------------------------------------------------
// Tab "Mein Konto" – eigene Zugangsdaten ändern
// ---------------------------------------------------------------------------
function AccountTab() {
  const user = useAuth((s) => s.user);
  const loadMe = useAuth((s) => s.loadMe);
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

  const submit = () => {
    setError(undefined); setSuccess(false);
    if (!name.trim() || !email.trim()) { setError('Name und E-Mail sind erforderlich.'); return; }
    if (password && password.length < 6) { setError('Das Passwort muss mindestens 6 Zeichen haben.'); return; }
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
          <Typography variant="subtitle2" color="text.secondary">Passwort ändern (leer lassen, um es beizubehalten)</Typography>
          <TextField label="Neues Passwort" type="password" value={password}
            onChange={(e) => setPassword(e.target.value)} fullWidth autoComplete="new-password" />
          <TextField label="Passwort bestätigen" type="password" value={confirm}
            onChange={(e) => setConfirm(e.target.value)} fullWidth autoComplete="new-password" />
          <Box>
            <Button variant="contained" onClick={submit} disabled={save.isPending}>Speichern</Button>
          </Box>
        </Stack>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Tab "Benutzer" – Verwaltung durch Admin
// ---------------------------------------------------------------------------
interface UserForm { name: string; email: string; role: Role; password: string; }
const EMPTY_USER: UserForm = { name: '', email: '', role: 'READER', password: '' };

function UsersTab() {
  const me = useAuth((s) => s.user);
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['users'],
    queryFn: async () => (await api.get<User[]>('/users')).data,
  });

  const [editing, setEditing] = useState<{ id?: number } | null>(null);
  const [form, setForm] = useState<UserForm>(EMPTY_USER);
  const [formError, setFormError] = useState<string>();
  const [toDelete, setToDelete] = useState<User | null>(null);
  const [deleteError, setDeleteError] = useState<string>();

  const openCreate = () => { setForm(EMPTY_USER); setFormError(undefined); setEditing({}); };
  const openEdit = (u: User) => {
    setForm({ name: u.name, email: u.email, role: u.role, password: '' });
    setFormError(undefined); setEditing({ id: u.id });
  };

  const save = useMutation({
    mutationFn: async () => {
      const body: Record<string, unknown> = { name: form.name.trim(), email: form.email.trim(), role: form.role };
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

  const submit = () => {
    setFormError(undefined);
    if (!form.name.trim() || !form.email.trim()) { setFormError('Name und E-Mail sind erforderlich.'); return; }
    if (!editing?.id && form.password.length < 6) { setFormError('Das Passwort muss mindestens 6 Zeichen haben.'); return; }
    if (editing?.id && form.password && form.password.length < 6) { setFormError('Das Passwort muss mindestens 6 Zeichen haben.'); return; }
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
      <Card>
        <CardContent>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Name</TableCell>
                <TableCell>E-Mail</TableCell>
                <TableCell>Rolle</TableCell>
                <TableCell align="right">Aktionen</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {data?.map((u) => (
                <TableRow key={u.id} hover>
                  <TableCell>{u.name}{u.id === me?.id && <Chip size="small" label="Sie" sx={{ ml: 1 }} />}</TableCell>
                  <TableCell>{u.email}</TableCell>
                  <TableCell><Chip size="small" label={roleLabel(u.role)} color={u.role === 'ADMIN' ? 'primary' : 'default'} /></TableCell>
                  <TableCell align="right">
                    <Tooltip title="Bearbeiten">
                      <IconButton size="small" onClick={() => openEdit(u)}><EditIcon fontSize="small" /></IconButton>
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
          </Table>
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
          <TextField label={editing?.id ? 'Neues Passwort (optional)' : 'Passwort'} type="password"
            value={form.password} fullWidth autoComplete="new-password"
            required={!editing?.id}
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
    </Box>
  );
}

export function Settings() {
  const role = useAuth((s) => s.user?.role);
  const isAdmin = role === 'ADMIN';
  const [tab, setTab] = useState(0);

  return (
    <Box>
      <Typography variant="h5" sx={{ mb: 2 }}>Einstellungen</Typography>
      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 3 }}>
        <Tab label="Mein Konto" />
        {isAdmin && <Tab label="Benutzer" />}
      </Tabs>
      {tab === 0 && <AccountTab />}
      {isAdmin && tab === 1 && <UsersTab />}
    </Box>
  );
}

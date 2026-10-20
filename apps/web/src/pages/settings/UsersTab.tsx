import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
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
import DownloadIcon from '@mui/icons-material/Download';
import PersonOffIcon from '@mui/icons-material/PersonOff';
import { api } from '../../api/client';
import { queryKeys, useTenants, useUsers } from '../../api/queries';
import { useAuth } from '../../store/auth';
import { emptyToUndefined, useCrudDialog } from '../../lib/useCrudDialog';
import { errorMessage } from '../../lib/format';
import { ROLES, roleLabel } from '../../lib/labels';
import { FormDialog } from '../../components/FormDialog';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { ScrollTable } from '../../components/ScrollTable';
import { QueryState } from '../../components/QueryState';
import { EmptyState } from '../../components/EmptyState';
import { AccountSecurity } from '../../components/AccountSecurity';
import { PASSWORD_RULE_TEXT, downloadJson, passwordRuleError, today } from './password';
import type { Role, User } from '../../types';

interface UserForm {
  name: string;
  email: string;
  role: Role;
  password: string;
  tenantIds: number[];
  managedSiteIds: number[];
}
const EMPTY_USER: UserForm = { name: '', email: '', role: 'READER', password: '', tenantIds: [], managedSiteIds: [] };

/**
 * Tab „Benutzer" (Admin). Serverseitige Schutzregeln erscheinen inline im jeweiligen
 * Dialog: eigene Admin-Rolle abgeben / eigenes Konto löschen → 400, letzten
 * Administrator herabstufen/löschen/anonymisieren → 409.
 */
export default function UsersTab() {
  const me = useAuth((s) => s.user);
  const qc = useQueryClient();
  const q = useUsers();
  const { data: tenants } = useTenants();
  const sites = useQuery({ queryKey: ['users', 'site-options'], queryFn: async () => (await api.get<{ id: number; name: string; tenantId: number }[]>('/users/site-options')).data });
  const tenantName = (id: number) => tenants?.find((t) => t.id === id)?.name ?? `#${id}`;
  const [rowError, setRowError] = useState<string>();
  const [securityUser, setSecurityUser] = useState<User>();
  const security = useQuery({ queryKey: ['account-security', 'users'], queryFn: async () => (await api.get<{ userId: number; sessions: number; blockedUntil: string | null }[]>('/auth/security/users')).data, refetchInterval: 30_000 });
  const [toAnon, setToAnon] = useState<User | null>(null);
  const [anonError, setAnonError] = useState<string>();

  const crud = useCrudDialog<User, UserForm>({
    endpoint: '/users',
    invalidate: [queryKeys.users.all],
    empty: EMPTY_USER,
    toForm: (u) => ({
      name: u.name,
      email: u.email,
      role: u.role,
      password: '',
      tenantIds: u.tenants?.map((t) => t.id) ?? [],
      managedSiteIds: u.managedSiteIds ?? [],
    }),
    // Leeres Passwort beim Bearbeiten = unverändert (undefined lässt das Feld weg).
    toPayload: (f) => ({
      name: f.name,
      email: f.email,
      role: f.role,
      tenantIds: f.tenantIds,
      managedSiteIds: f.role === 'SITE_ADMIN' ? f.managedSiteIds.filter(id => sites.data?.some(site => site.id === id && f.tenantIds.includes(site.tenantId))) : [],
      password: emptyToUndefined(f.password),
    }),
    validate: (f, { editing }) => {
      if (!f.name.trim() || !f.email.trim()) return 'Name und E-Mail sind erforderlich.';
      if (!editing && !f.password) return 'Passwort ist erforderlich.';
      if (f.password) return passwordRuleError(f.password);
      return null;
    },
    entityLabel: 'Benutzer',
  });
  const { form, patch } = crud;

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
    mutationFn: async (id: number) => {
      await api.post(`/users/${id}/anonymize`);
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: queryKeys.users.all });
      setToAnon(null);
    },
    onError: (e) => setAnonError(errorMessage(e)),
  });

  return (
    <Box>
      <Stack
        direction="row"
        sx={{
          alignItems: 'center',
          mb: 2,
        }}
      >
        <Typography variant="h6" component="h2">
          Benutzer
        </Typography>
        <Box sx={{ flex: 1 }} />
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => crud.open()}>
          Neuer Benutzer
        </Button>
      </Stack>
      {rowError && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setRowError(undefined)}>
          {rowError}
        </Alert>
      )}
      <Card>
        <CardContent>
          <QueryState query={q} inline>
            {(users) =>
              users.length === 0 ? (
                <EmptyState compact title="Keine Benutzer" />
              ) : (
                <ScrollTable size="small" aria-label="Benutzer">
                  <TableHead>
                    <TableRow>
                      <TableCell>Name</TableCell>
                      <TableCell>E-Mail</TableCell>
                      <TableCell>Rolle</TableCell>
                      <TableCell>Mandanten</TableCell>
                      <TableCell>Kontosicherheit</TableCell>
                      <TableCell align="right">Aktionen</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {users.map((u) => {
                      const isMe = u.id === me?.id;
                      return (
                        <TableRow key={u.id} hover>
                          <TableCell>
                            {u.name}
                            {isMe && <Chip size="small" label="Sie" sx={{ ml: 1 }} />}
                          </TableCell>
                          <TableCell>{u.email}</TableCell>
                          <TableCell>
                            <Chip
                              size="small"
                              label={roleLabel[u.role] ?? u.role}
                              color={u.role === 'ADMIN' ? 'primary' : 'default'}
                            />
                          </TableCell>
                          <TableCell>
                            {u.role === 'ADMIN' ? (
                              <Chip size="small" variant="outlined" label="alle" />
                            ) : u.tenants?.length ? (
                              u.tenants.map((t) => <Chip key={t.id} size="small" label={t.name} sx={{ mr: 0.5 }} />)
                            ) : (
                              <Typography
                                variant="caption"
                                sx={{
                                  color: 'text.secondary',
                                }}
                              >
                                —
                              </Typography>
                            )}
                          </TableCell>
                          <TableCell>
                            <Stack sx={{ gap: .5, alignItems: 'start' }}>
                              <Button size="small" onClick={() => setSecurityUser(u)} aria-label={`Sitzungen und Kontoschutz für ${u.name}`}>
                                {security.isError ? 'Sitzungen prüfen' : `${security.data?.find(s => s.userId === u.id)?.sessions ?? '…'} Sitzungen`}
                              </Button>
                              {security.data?.some(s => s.userId === u.id && s.blockedUntil && new Date(s.blockedUntil) > new Date()) && <Chip size="small" color="warning" label="Anmeldepause" />}
                            </Stack>
                          </TableCell>
                          <TableCell align="right">
                            <Tooltip title="Bearbeiten">
                              <IconButton
                                size="small"
                                aria-label={`Benutzer ${u.name} bearbeiten`}
                                onClick={() => crud.openEdit(u)}
                              >
                                <EditIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                            <Tooltip title="Personendaten exportieren (Art. 15 DSGVO)">
                              <IconButton
                                size="small"
                                aria-label={`Personendaten von ${u.name} exportieren`}
                                onClick={() => exportUser(u)}
                              >
                                <DownloadIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                            <Tooltip
                              title={
                                isMe
                                  ? 'Eigenes Konto kann nicht anonymisiert werden'
                                  : 'Anonymisieren (Recht auf Löschung, Art. 17)'
                              }
                            >
                              <span>
                                <IconButton
                                  size="small"
                                  color="warning"
                                  disabled={isMe}
                                  aria-label={`Benutzer ${u.name} anonymisieren`}
                                  onClick={() => {
                                    setAnonError(undefined);
                                    setToAnon(u);
                                  }}
                                >
                                  <PersonOffIcon fontSize="small" />
                                </IconButton>
                              </span>
                            </Tooltip>
                            <Tooltip title={isMe ? 'Eigenes Konto kann hier nicht gelöscht werden' : 'Löschen'}>
                              <span>
                                <IconButton
                                  size="small"
                                  color="error"
                                  disabled={isMe}
                                  aria-label={`Benutzer ${u.name} löschen`}
                                  onClick={() => crud.askRemove(u)}
                                >
                                  <DeleteIcon fontSize="small" />
                                </IconButton>
                              </span>
                            </Tooltip>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </ScrollTable>
              )
            }
          </QueryState>
        </CardContent>
      </Card>

      {securityUser && <FormDialog open hideSubmit maxWidth="md" title={`Kontosicherheit – ${securityUser.name}`} onCancel={() => setSecurityUser(undefined)} onSubmit={() => undefined}>
        <AccountSecurity userId={securityUser.id} />
      </FormDialog>}
      <FormDialog {...crud.dialogProps} title={crud.isEdit ? 'Benutzer bearbeiten' : 'Neuer Benutzer'}>
        <Stack spacing={2} sx={{ mt: 1 }}>
          {form.role === 'SITE_ADMIN' && <><Alert severity="info">Liest die zugewiesenen Mandanten. Bearbeitet ausschließlich die ausgewählten Standorte; mandantenweite Verwaltung und Löschaktionen bleiben der Administration vorbehalten. Beide Seiten einer Verbindung müssen im verwalteten Bereich liegen.</Alert><TextField select label="Verwaltete Standorte" value={form.managedSiteIds.filter(id => sites.data?.some(s => s.id === id && form.tenantIds.includes(s.tenantId)))} slotProps={{ select: { multiple: true } }} onChange={e => patch({ managedSiteIds: (e.target.value as unknown as number[]) })}>{sites.data?.filter(s => form.tenantIds.includes(s.tenantId)).map(s => <MenuItem key={s.id} value={s.id}>{tenantName(s.tenantId)} · {s.name}</MenuItem>)}</TextField></>}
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
            label="E-Mail"
            type="email"
            value={form.email}
            required
            fullWidth
            onChange={(e) => patch({ email: e.target.value })}
          />
          <TextField
            select
            label="Rolle"
            value={form.role}
            fullWidth
            helperText={
              crud.editing?.id === me?.id && form.role !== 'ADMIN'
                ? 'Die eigene Administrator-Rolle kann nicht abgegeben werden.'
                : undefined
            }
            onChange={(e) => patch({ role: e.target.value as Role })}
          >
            {ROLES.map((r) => (
              <MenuItem key={r.value} value={r.value}>
                {r.label}
              </MenuItem>
            ))}
          </TextField>
          {form.role === 'ADMIN' ? (
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
              }}
            >
              Administratoren haben Zugriff auf alle Mandanten.
            </Typography>
          ) : (
            <TextField
              select
              label="Mandanten"
              value={form.tenantIds.map(String)}
              helperText="Auf welche Mandanten dieser Benutzer zugreifen darf"
              fullWidth
              onChange={(e) => {
                const val = e.target.value as unknown as string[];
                patch({ tenantIds: val.map(Number) });
              }}
              slotProps={{
                select: {
                  multiple: true,
                  renderValue: (sel) => (sel as string[]).map((id) => tenantName(Number(id))).join(', ') || '—',
                },
              }}
            >
              {tenants?.map((t) => (
                <MenuItem key={t.id} value={String(t.id)}>
                  {t.name}
                </MenuItem>
              ))}
            </TextField>
          )}
          <TextField
            label={crud.isEdit ? 'Neues Passwort (optional)' : 'Passwort'}
            type="password"
            value={form.password}
            fullWidth
            autoComplete="new-password"
            required={!crud.isEdit}
            helperText={PASSWORD_RULE_TEXT}
            onChange={(e) => patch({ password: e.target.value })}
          />
        </Stack>
      </FormDialog>

      <ConfirmDialog
        {...crud.confirmProps}
        title="Benutzer löschen"
        confirmLabel="Löschen"
        message={crud.toDelete ? `Benutzer „${crud.toDelete.name}" (${crud.toDelete.email}) wirklich löschen?` : ''}
      />

      <ConfirmDialog
        open={toAnon !== null}
        title="Benutzer anonymisieren"
        message={
          toAnon
            ? `„${toAnon.name}" (${toAnon.email}) anonymisieren? Name und E-Mail werden entfernt, ` +
              'der Zugang gesperrt und die Mandantenzugriffe entzogen. Personenbezogene Angaben in der ' +
              'Historie zu diesem Konto werden redigiert; die Protokolleinträge selbst bleiben zur ' +
              'Nachvollziehbarkeit erhalten. Das lässt sich nicht rückgängig machen.'
            : ''
        }
        destructive
        confirmLabel="Anonymisieren"
        loading={anon.isPending}
        error={anonError}
        onConfirm={async () => {
          if (toAnon) {
            try {
              await anon.mutateAsync(toAnon.id);
            } catch {
              /* Meldung in anonError */
            }
          }
        }}
        onCancel={() => setToAnon(null)}
      />
    </Box>
  );
}

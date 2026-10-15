import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Alert, Box, Button, Card, CardContent, MenuItem, Stack, TextField, Typography } from '@mui/material';
import DownloadIcon from '@mui/icons-material/Download';
import { api } from '../../api/client';
import { useAuth } from '../../store/auth';
import { useTenant } from '../../store/tenant';
import { errorMessage } from '../../lib/format';
import { toast } from '../../lib/toast';
import { useUnsavedChanges } from '../../lib/unsavedChanges';
import { PASSWORD_RULE_TEXT, downloadJson, passwordRuleError, today } from './password';
import { MfaSettings } from '../../components/MfaSettings';
import { AccountSecurity } from '../../components/AccountSecurity';

/** Tab „Mein Konto" – eigene Zugangsdaten, Standard-Mandant, DSGVO-Selbstauskunft. */
export default function AccountTab() {
  const user = useAuth((s) => s.user);
  const loadMe = useAuth((s) => s.loadMe);
  const tenants = useTenant((s) => s.tenants);
  const setDefaultTenant = useMutation({
    mutationFn: async (id: number | null) => {
      await api.patch('/users/me', { defaultTenantId: id });
    },
    onSuccess: () => loadMe(),
    onError: (e) => toast.error(errorMessage(e)),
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
      setPassword('');
      setConfirm('');
      setError(undefined);
      setSuccess(true);
      await loadMe();
    },
    onError: (e) => {
      setSuccess(false);
      setError(errorMessage(e));
    },
  });

  // Selbstauskunft nach Art. 15 DSGVO: eigene Daten als JSON herunterladen.
  const exportMe = useMutation({
    mutationFn: async () => (await api.get('/users/me/personal-data')).data,
    onSuccess: (data) => {
      setError(undefined);
      downloadJson(`meine-daten-${today()}.json`, data);
    },
    onError: (e) => {
      setSuccess(false);
      setError(errorMessage(e));
    },
  });

  const submit = () => {
    setError(undefined);
    setSuccess(false);
    if (!name.trim() || !email.trim()) {
      setError('Name und E-Mail sind erforderlich.');
      return;
    }
    if (password) {
      const ruleError = passwordRuleError(password);
      if (ruleError) {
        setError(ruleError);
        return;
      }
      if (password !== confirm) {
        setError('Die Passwörter stimmen nicht überein.');
        return;
      }
    }
    save.mutate();
  };
  useUnsavedChanges(name !== (user?.name ?? '') || email !== (user?.email ?? '') || !!password || !!confirm,
    'Mein Konto', async () => {
      if (!name.trim() || !email.trim()) throw new Error('Name und E-Mail sind erforderlich.');
      if (password && (passwordRuleError(password) || password !== confirm)) throw new Error(passwordRuleError(password) ?? 'Die Passwörter stimmen nicht überein.');
      await save.mutateAsync();
    });

  return (
    <Card sx={{ maxWidth: 760 }}>
      <CardContent>
        <Typography variant="h6" gutterBottom>
          Mein Konto
        </Typography>
        <Stack
          component="form"
          spacing={2}
          sx={{ mt: 1 }}
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          noValidate
        >
          {error && (
            <Alert severity="error" onClose={() => setError(undefined)} role="alert">
              {error}
            </Alert>
          )}
          {success && (
            <Alert severity="success" onClose={() => setSuccess(false)}>
              Änderungen gespeichert.
            </Alert>
          )}
          <TextField
            label="Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            fullWidth
            autoComplete="name"
          />
          <TextField
            label="E-Mail"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            fullWidth
            autoComplete="email"
          />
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
              <MenuItem value="">
                <em>— keiner (zuletzt verwendeter) —</em>
              </MenuItem>
              {tenants.map((t) => (
                <MenuItem key={t.id} value={t.id}>
                  {t.name}
                </MenuItem>
              ))}
            </TextField>
          )}
          <Typography
            variant="subtitle2"
            sx={{
              color: 'text.secondary',
            }}
          >
            Passwort ändern (leer lassen, um es beizubehalten)
          </Typography>
          <TextField
            label="Neues Passwort"
            type="password"
            value={password}
            helperText={PASSWORD_RULE_TEXT}
            onChange={(e) => setPassword(e.target.value)}
            fullWidth
            autoComplete="new-password"
          />
          <TextField
            label="Passwort bestätigen"
            type="password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            fullWidth
            autoComplete="new-password"
          />
          <Box>
            <Button type="submit" variant="contained" disabled={save.isPending}>
              Speichern
            </Button>
          </Box>
          <Box sx={{ pt: 1, borderTop: 1, borderColor: 'divider' }}>
            <Typography
              variant="subtitle2"
              sx={{
                color: 'text.secondary',
                mt: 1,
              }}
            >
              Meine Daten
            </Typography>
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
                display: 'block',
                mb: 1,
              }}
            >
              Auskunft nach Art. 15 DSGVO: lädt die zu Ihrem Konto gespeicherten Daten und Ihre protokollierten Aktionen
              als JSON-Datei.
            </Typography>
            <Button
              type="button"
              variant="outlined"
              startIcon={<DownloadIcon />}
              onClick={() => exportMe.mutate()}
              disabled={exportMe.isPending}
            >
              Meine Daten exportieren
            </Button>
          </Box>
        </Stack>
        <MfaSettings />
        <AccountSecurity />
      </CardContent>
    </Card>
  );
}

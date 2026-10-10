import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alert, Box, Button, Card, CardContent, Stack, TextField, Typography } from '@mui/material';
import { api } from '../api/client';
import { queryKeys } from '../api/queries';
import { useAuth } from '../store/auth';
import { APP_VERSION_LABEL } from '../version';
import { errorMessage } from '../lib/format';

export function Login() {
  const login = useAuth((s) => s.login);
  // Demo-Zugangsdaten nur beim allerersten System-Login (noch nie jemand angemeldet).
  const { data } = useQuery({
    queryKey: queryKeys.system.firstLogin,
    queryFn: async () => (await api.get<{ firstLogin: boolean }>('/auth/first-login')).data,
    staleTime: Infinity,
  });
  const isFirstLogin = data?.firstLogin ?? false;
  const sso = useQuery({ queryKey: ['auth', 'sso'], queryFn: async () => (await api.get<{ enabled: boolean }>('/auth/sso/status')).data });

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Vorbefüllen, sobald „erster Login" bekannt ist – aber Eingaben nicht überschreiben.
  useEffect(() => {
    if (isFirstLogin) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Demo-Zugang vorbelegen, sobald der Erst-Login-Status geladen ist
      setEmail((e) => e || 'admin@example.com');
      setPassword((p) => p || 'admin123');
    }
  }, [isFirstLogin]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await login(email, password, otpCode);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box
      component="main"
      sx={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        p: 2,
        background: 'radial-gradient(circle at 30% 20%, rgba(25,118,210,0.15), transparent 60%)',
      }}
    >
      <Card sx={{ width: '100%', maxWidth: 380 }}>
        <CardContent component="form" onSubmit={submit} aria-labelledby="login-title" sx={{ p: { xs: 3, sm: 4 } }}>
          <Typography id="login-title" variant="h5" component="h1" sx={{ color: 'primary.main', fontWeight: 700 }}>
            Netzwerkverwaltung
          </Typography>
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
              mb: 3,
            }}
          >
            Netzwerkdokumentation & Patchmanagement
          </Typography>
          <Stack spacing={2}>
            {error && (
              <Alert severity="error" role="alert">
                {error}
              </Alert>
            )}
            <TextField
              id="login-email"
              label="E-Mail"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="username"
              // eslint-disable-next-line jsx-a11y/no-autofocus -- gewollt: Anmeldeformular, erstes Feld
              autoFocus
              required
              fullWidth
            />
            <TextField
              id="login-password"
              label="Passwort"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
              fullWidth
            />
            <TextField label="MFA-Code (falls aktiviert)" value={otpCode} onChange={e => setOtpCode(e.target.value)} autoComplete="one-time-code" helperText="Authenticator-Code oder einmaliger Wiederherstellungscode" fullWidth />
            <Button type="submit" variant="contained" size="large" disabled={busy}>
              {busy ? 'Anmelden ...' : 'Anmelden'}
            </Button>
            {sso.data?.enabled && <Button href="/api/auth/sso/start" variant="outlined">Mit Unternehmenskonto anmelden</Button>}
            {isFirstLogin && (
              <Typography
                variant="caption"
                align="center"
                sx={{
                  color: 'text.secondary',
                }}
              >
                Demo: admin@example.com / admin123
              </Typography>
            )}
          </Stack>
        </CardContent>
      </Card>
      <Typography
        variant="caption"
        sx={{
          color: 'text.secondary',
          mt: 2,
        }}
      >
        Version {APP_VERSION_LABEL}
      </Typography>
    </Box>
  );
}

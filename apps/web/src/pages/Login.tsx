import { useState } from 'react';
import { Alert, Box, Button, Card, CardContent, Stack, TextField, Typography } from '@mui/material';
import { useAuth } from '../store/auth';

export function Login() {
  const login = useAuth((s) => s.login);
  const [email, setEmail] = useState('admin@example.com');
  const [password, setPassword] = useState('admin123');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await login(email, password);
    } catch {
      setError('Anmeldung fehlgeschlagen. Bitte Zugangsdaten pruefen.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box
      sx={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'radial-gradient(circle at 30% 20%, rgba(25,118,210,0.15), transparent 60%)',
      }}
    >
      <Card sx={{ width: 380 }}>
        <CardContent component="form" onSubmit={submit} sx={{ p: 4 }}>
          <Typography variant="h5" sx={{ color: 'primary.main', fontWeight: 700 }}>
            Netzwerkverwaltung
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
            Netzwerkdokumentation & Patchmanagement
          </Typography>
          <Stack spacing={2}>
            {error && <Alert severity="error">{error}</Alert>}
            <TextField label="E-Mail" type="email" value={email} onChange={(e) => setEmail(e.target.value)} fullWidth />
            <TextField label="Passwort" type="password" value={password} onChange={(e) => setPassword(e.target.value)} fullWidth />
            <Button type="submit" variant="contained" size="large" disabled={busy}>
              {busy ? 'Anmelden ...' : 'Anmelden'}
            </Button>
            <Typography variant="caption" color="text.secondary" align="center">
              Demo: admin@example.com / admin123
            </Typography>
          </Stack>
        </CardContent>
      </Card>
    </Box>
  );
}

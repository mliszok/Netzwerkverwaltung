import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Alert, Button, Stack, TextField, Typography } from '@mui/material';
import { QRCodeSVG } from 'qrcode.react';
import { api, notifySessionChange, tokenStore } from '../api/client';
import { errorMessage } from '../lib/format';
import { useUnsavedChanges } from '../lib/unsavedChanges';
export function MfaSettings() {
  const query = useQuery({ queryKey: ['auth', 'mfa'], queryFn: async () => (await api.get<{ enabled: boolean; recoveryCodesRemaining: number }>('/auth/mfa')).data });
  const [password, setPassword] = useState(''), [otpCode, setCode] = useState('');
  const [setup, setSetup] = useState<{ secret: string; uri: string }>();
  const [recovery, setRecovery] = useState<string[]>();
  const action = useMutation({ mutationFn: async (path: 'setup' | 'confirm' | 'disable') => (await api.post(`/auth/mfa/${path}`, { ...(path !== 'confirm' ? { password } : {}), ...(otpCode ? { otpCode } : {}) })).data,
    onSuccess: (data, path) => { if (path === 'setup') setSetup(data); else { if (data.accessToken) { tokenStore.set(data.accessToken); notifySessionChange(); } setRecovery(data.recoveryCodes); setSetup(undefined); setPassword(''); setCode(''); void query.refetch(); } } });
  useUnsavedChanges(!!setup || !!password || !!otpCode || !!recovery, 'MFA-Einrichtung und Wiederherstellungscodes');
  return <Stack spacing={2} sx={{ mt: 3, pt: 2, borderTop: 1, borderColor: 'divider' }}>
    <Typography variant="h6">Zwei-Faktor-Anmeldung</Typography>
    {query.isError && <Alert severity="error">{errorMessage(query.error)}</Alert>}
    {action.isError && <Alert severity="error">{errorMessage(action.error)}</Alert>}
    <Typography>{query.data?.enabled ? `Aktiv · ${query.data.recoveryCodesRemaining} Wiederherstellungscodes verfügbar` : 'Ein Authenticator schützt die Anmeldung zusätzlich zum Passwort.'}</Typography>
    {recovery && <Alert severity="warning"><Typography>Diese Codes werden nur jetzt angezeigt. Jeden Code einmal verwenden. Sicher außerhalb der Anwendung aufbewahren.</Typography><Typography component="pre" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{recovery.join('\n')}</Typography><Button onClick={() => { const blob = new Blob([recovery.join('\n')], { type: 'text/plain' }); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = 'MFA-Wiederherstellungscodes.txt'; a.click(); URL.revokeObjectURL(url); }}>Codes herunterladen</Button><Button onClick={() => setRecovery(undefined)}>Codes sicher aufbewahrt</Button></Alert>}
    {setup && <><QRCodeSVG value={setup.uri} size={180} /><Typography sx={{ overflowWrap: 'anywhere' }}>Einrichtungsschlüssel: {setup.secret}</Typography></>}
    <TextField label="Aktuelles Passwort" type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" />
    {(setup || query.data?.enabled) && <TextField label="Authenticator- / Wiederherstellungscode" value={otpCode} onChange={e => setCode(e.target.value)} autoComplete="one-time-code" />}
    <Button disabled={action.isPending || !query.data || (!setup && !password) || ((!!setup || query.data.enabled) && !otpCode)} onClick={() => action.mutate(query.data?.enabled ? 'disable' : setup ? 'confirm' : 'setup')}>{query.data?.enabled ? 'MFA deaktivieren' : setup ? 'Einrichtung bestätigen' : 'MFA einrichten'}</Button>
  </Stack>;
}

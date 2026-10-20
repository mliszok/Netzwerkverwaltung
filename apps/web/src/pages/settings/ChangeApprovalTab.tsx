import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, CardContent, FormControlLabel, Stack, Switch, TextField, Typography } from '@mui/material';
import { api } from '../../api/client';
import { useTenant } from '../../store/tenant';
import { errorMessage } from '../../lib/format';

export default function ChangeApprovalTab() {
  const tenantId = useTenant(state => state.currentId), qc = useQueryClient();
  const q = useQuery({ queryKey: ['change-approval-settings'], enabled: !!tenantId, queryFn: async () => (await api.get<{ changeApprovalEnabled: boolean; documentationRevision: number }>('/change-requests/settings')).data });
  const [draft, setDraft] = useState<boolean>(), [password, setPassword] = useState('');
  const save = useMutation({ mutationFn: async () => (await api.put('/change-requests/settings', { enabled: draft ?? q.data?.changeApprovalEnabled ?? false, expectedRevision: q.data?.documentationRevision, currentPassword: password })).data,
    onSuccess: async () => { setDraft(undefined); setPassword(''); await qc.invalidateQueries(); await useTenant.getState().load(); } });
  if (!tenantId) return <Alert severity="info">Bitte einen Mandanten auswählen.</Alert>;
  return <Card sx={{ maxWidth: 800 }}><CardContent><Stack spacing={2}>
    <Typography variant="h6">Freigaben für die Netzwerkdokumentation</Typography>
    <Typography>Optional je Mandant. Standardmäßig deaktiviert. Bei Aktivierung benötigen alle Änderungen an der Netzwerkdokumentation einen Antrag und die Genehmigung eines anderen Administrators.</Typography>
    <Alert severity="info">Auch Importe, Sammelaktionen und Uploads werden berücksichtigt. Kontosicherheit, Benutzerverwaltung und die Administration dieser Einstellung bleiben direkt verfügbar. Beim Umschalten werden offene Anträge zurückgezogen.</Alert>
    {q.isError && <Alert severity="error">{errorMessage(q.error)}</Alert>}
    <FormControlLabel label="Freigabe-Workflow aktivieren" control={<Switch checked={draft ?? q.data?.changeApprovalEnabled ?? false} disabled={!q.data || save.isPending} onChange={event => setDraft(event.target.checked)} />} />
    <TextField type="password" label="Aktuelles Passwort zur Bestätigung" value={password} onChange={event => setPassword(event.target.value)} autoComplete="current-password" />
    <Button variant="contained" disabled={!q.data || !password || save.isPending} onClick={() => save.mutate()}>Einstellung speichern</Button>
    {save.isError && <Alert severity="error">{errorMessage(save.error)}</Alert>}{save.isSuccess && <Alert severity="success">Freigabeeinstellung gespeichert.</Alert>}
  </Stack></CardContent></Card>;
}

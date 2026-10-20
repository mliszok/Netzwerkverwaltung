import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, CardContent, Checkbox, FormControlLabel, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { api } from '../api/client';
import { FormDialog } from './FormDialog';
import { errorMessage } from '../lib/format';
import { systemUpdateQueryKey } from '../lib/systemUpdate';

type Source = { mode: 'official' | 'custom' | 'environment'; repository: string; registry: string; namespace: string; hasToken: boolean; verifyAttestations: boolean; fingerprint: string };
export function UpdateSourceSettings() {
  const q = useQuery({ queryKey: ['update-source'], queryFn: async () => (await api.get<Source>('/system/update/source')).data });
  const [editing, setEditing] = useState(false);
  return <Card><CardContent><Stack spacing={1}><Typography variant="h6">Update-Quelle</Typography>
    {q.isError && <Alert severity="error">{errorMessage(q.error)}</Alert>}
    {q.data && <><Typography sx={{ overflowWrap: 'anywhere' }}>GitHub: {q.data.repository}</Typography><Typography sx={{ overflowWrap: 'anywhere' }}>Images: {q.data.registry}/{q.data.namespace}</Typography><Typography variant="body2">Herkunftsprüfung: {q.data.verifyAttestations ? 'Aktiv' : 'Deaktiviert'} · GitHub-Zugang: {q.data.hasToken ? 'Token hinterlegt' : 'Öffentlich / ohne Token'}</Typography><Button sx={{ alignSelf: 'flex-start' }} onClick={() => setEditing(true)}>Update-Quelle ändern</Button></>}
  </Stack></CardContent>{q.data && editing && <SourceForm source={q.data} onClose={() => setEditing(false)} />}</Card>;
}
function SourceForm({ source, onClose }: { source: Source; onClose: () => void }) {
  const qc = useQueryClient();
  const [mode, setMode] = useState(source.mode === 'environment' ? source.repository === 'mliszok/Netzwerkverwaltung' ? 'official' : 'custom' : source.mode);
  const [repository, setRepository] = useState(source.repository), [registry, setRegistry] = useState(source.registry), [namespace, setNamespace] = useState(source.namespace);
  const [verify, setVerify] = useState(source.verifyAttestations), [token, setToken] = useState(''), [clearToken, setClear] = useState(false), [password, setPassword] = useState('');
  const [checked, setChecked] = useState<string>();
  const body = { mode, repository, registry, namespace, verifyAttestations: verify, ...(token ? { token } : {}), clearToken, expectedFingerprint: source.fingerprint };
  const stamp = JSON.stringify(body);
  const preview = useMutation({ mutationFn: async () => (await api.post<{ latest: { version: string }; source: Source }>('/system/update/source/preview', body)).data, onSuccess: () => setChecked(stamp) });
  const save = useMutation({ mutationFn: async () => {
    if (checked !== stamp) throw new Error('Geänderte Quelle zuerst prüfen.');
    await api.post('/system/update/source/save', { ...body, currentPassword: password });
  }, onSuccess: async () => { onClose(); await qc.invalidateQueries({ queryKey: ['update-source'] }); await qc.invalidateQueries({ queryKey: systemUpdateQueryKey }); } });
  return <FormDialog open title="Update-Quelle ändern" onCancel={onClose} onSubmit={() => save.mutateAsync()} loading={save.isPending} submitDisabled={checked !== stamp || !password || preview.isPending} submitLabel="Geprüfte Quelle speichern" error={save.isError ? errorMessage(save.error) : undefined}>
    <Stack spacing={2} sx={{ mt: 1 }}><TextField select label="Quelle" value={mode} onChange={event => { setMode(event.target.value as 'official' | 'custom'); if (event.target.value === 'official') { setRepository('mliszok/Netzwerkverwaltung'); setRegistry('ghcr.io'); setNamespace('mliszok'); } }}><MenuItem value="official">Offizielle Quelle</MenuItem><MenuItem value="custom">Eigenes Repository</MenuItem></TextField>
      <TextField label="GitHub-Repository (Besitzer/Name)" value={repository} disabled={mode === 'official'} onChange={event => setRepository(event.target.value)} />
      <TextField label="Image-Registry" value={registry} disabled={mode === 'official'} onChange={event => setRegistry(event.target.value)} /><TextField label="Image-Namensraum" value={namespace} disabled={mode === 'official'} onChange={event => setNamespace(event.target.value)} />
      <TextField type="password" label="Neuer GitHub-Token (optional)" autoComplete="new-password" value={token} onChange={event => { setToken(event.target.value); setClear(false); }} helperText="Bei unveränderter Quelle bleibt ein hinterlegter Token erhalten. Für öffentliche Releases ist kein Token nötig." />
      <FormControlLabel label="Hinterlegten Token entfernen" control={<Checkbox checked={clearToken} onChange={event => { setClear(event.target.checked); setToken(''); }} />} />
      <FormControlLabel label="Image-Herkunft mit GitHub-Attestierungen prüfen" control={<Checkbox checked={verify} onChange={event => setVerify(event.target.checked)} />} />
      {!verify && <Alert severity="warning">Die Signaturprüfung ist deaktiviert. Die Image-Digests werden weiterhin geprüft.</Alert>}
      <Alert severity="info">Ein eigenes Repository benötigt passende Releases, Image-Namen und Digest-Dateien. Für private Images muss die Registry-Anmeldung auf dem Docker-Host eingerichtet sein. Der GitHub-Token wird verschlüsselt gespeichert.</Alert>
      <Button disabled={preview.isPending || save.isPending} onClick={() => preview.mutate()}>Quelle und Release prüfen</Button>
      {preview.isError && <Alert severity="error">{errorMessage(preview.error)}</Alert>}{checked === stamp && preview.data && <Alert severity="success">Quelle erreichbar. Neuester stabiler Release: {preview.data.latest.version}</Alert>}
      <TextField type="password" label="Aktuelles Passwort zur Bestätigung" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} />
    </Stack>
  </FormDialog>;
}

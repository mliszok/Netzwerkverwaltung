import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Alert, Button, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { api } from '../../api/client';
import { FormDialog, FormDialogHost } from '../FormDialog';
import { useRole } from '../../lib/useRole';
import { errorMessage } from '../../lib/format';
import { ConfigImportDialog, type SshCapture } from './ConfigImportDialog';
import { configFormats } from './configFormats';
import type { SwitchModel } from '../../types';

type Profile = { format: SshCapture['format']; command: string; username: string; port: number; fingerprint: string; hasCredentials: boolean; updatedAt: string };
export function SshImportDialog({ sw, onClose }: { sw: SwitchModel; onClose: () => void }) {
  const [capture, setCapture] = useState<SshCapture>();
  return <FormDialogHost>{capture ? <ConfigImportDialog sw={sw} capture={capture} onClose={onClose} /> : <Setup sw={sw} onClose={onClose} onCapture={setCapture} />}</FormDialogHost>;
}
function Setup({ sw, onClose, onCapture }: { sw: SwitchModel; onClose: () => void; onCapture: (capture: SshCapture) => void }) {
  const { isAdmin } = useRole(), path = `/import/switches/${sw.id}/ssh`;
  const q = useQuery({ queryKey: ['ssh-profile', sw.id], queryFn: async () => (await api.get<Profile | null>(path + '/profile')).data });
  const [editing, setEditing] = useState(false);
  const fetch = useMutation({ mutationFn: async () => (await api.post<SshCapture>(path + '/fetch', {})).data, onSuccess: onCapture });
  if (isAdmin && (editing || q.isSuccess && !q.data)) return <ProfileForm key={q.data?.updatedAt ?? 'new'} path={path} profile={q.data ?? undefined} onClose={onClose} onSaved={async () => { await q.refetch(); setEditing(false); }} />;
  return <FormDialog hosted open title="Konfiguration per SSH abrufen" onCancel={onClose} onSubmit={async () => { await fetch.mutateAsync(); }} loading={fetch.isPending} submitDisabled={!q.data || !sw.managementIp} submitLabel="Lesend abrufen" error={fetch.isError ? errorMessage(fetch.error) : q.isError ? errorMessage(q.error) : undefined}>
    <Stack spacing={2} sx={{ mt: 1 }}><Typography>Ziel: {sw.hostname} · {sw.managementIp || 'Keine Management-IP'}</Typography>
      <Alert severity="info">Es wird ausschließlich der festgelegte Lesebefehl ausgeführt. Die Daten werden verschlüsselt zwischengespeichert und anschließend im vorhandenen Importdialog geprüft. Die Dokumentation wird erst bei der bestätigten Übernahme geändert.</Alert>
      {q.data ? <><Typography>SSH-Zugang: {q.data.username} · Port {q.data.port}</Typography><Typography sx={{ overflowWrap: 'anywhere' }}>Hostschlüssel: {q.data.fingerprint}</Typography><Typography>Format: {configFormats.find(([key]) => key === q.data?.format)?.[1]}</Typography></> : <Alert severity="info">Ein Administrator muss zuerst einen SSH-Zugang hinterlegen.</Alert>}
      {isAdmin && <Button onClick={() => setEditing(true)}>SSH-Zugang bearbeiten</Button>}
    </Stack>
  </FormDialog>;
}
function ProfileForm({ path, profile, onClose, onSaved }: { path: string; profile?: Profile; onClose: () => void; onSaved: () => Promise<void> }) {
  const [format, setFormat] = useState<SshCapture['format']>(profile?.format ?? 'CISCO_IOS'), [command, setCommand] = useState(profile?.command ?? 'SHOW_RUNNING_CONFIG');
  const [username, setUsername] = useState(profile?.username ?? ''), [port, setPort] = useState(profile?.port ?? 22), [fingerprint, setFingerprint] = useState(profile?.fingerprint ?? '');
  const [password, setPassword] = useState(''), [privateKey, setPrivateKey] = useState(''), [passphrase, setPassphrase] = useState('');
  const save = useMutation({ mutationFn: async () => api.post(path + '/profile', { format, command, username, port, fingerprint, expectedUpdatedAt: profile?.updatedAt, ...(password ? { password } : {}), ...(privateKey ? { privateKey, passphrase } : {}) }), onSuccess: onSaved });
  return <FormDialog hosted open title="SSH-Zugang für Konfigurationsimport" onCancel={onClose} onSubmit={async () => { await save.mutateAsync(); }} loading={save.isPending} error={save.isError ? errorMessage(save.error) : undefined} submitLabel="SSH-Zugang speichern">
    <Stack spacing={2} sx={{ mt: 1 }}><TextField select label="Herstellerformat" value={format} onChange={event => { setFormat(event.target.value as SshCapture['format']); setCommand('SHOW_RUNNING_CONFIG'); }}>{configFormats.filter(([value]) => value !== 'SOPHOS_SFOS').map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}</TextField>
      <TextField select label="Lesebefehl" value={command} onChange={event => setCommand(event.target.value)}><MenuItem value="SHOW_RUNNING_CONFIG">show running-config</MenuItem>{format === 'UBIQUITI_SWITCH' && <MenuItem value="UNIFI_RUNNING_FILE">UniFi Legacy: /tmp/running.cfg lesen</MenuItem>}</TextField>
      <TextField label="SSH-Benutzername" value={username} onChange={event => setUsername(event.target.value)} required /><TextField label="SSH-Port" type="number" value={port} onChange={event => setPort(Number(event.target.value))} required />
      <TextField label="Vertrauenswürdiger Hostschlüssel (SHA256:…)" value={fingerprint} onChange={event => setFingerprint(event.target.value.trim())} required helperText="Fingerabdruck unabhängig am Gerät bzw. über einen bekannten SSH-Zugang prüfen. Unbekannte oder abweichende Schlüssel werden abgewiesen." />
      <TextField label="Neues SSH-Passwort (optional)" type="password" autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} />
      <TextField label="Neuer privater SSH-Schlüssel (alternativ)" multiline minRows={3} value={privateKey} onChange={event => setPrivateKey(event.target.value)} slotProps={{ htmlInput: { spellCheck: false } }} /><TextField label="Schlüssel-Passphrase (optional)" type="password" value={passphrase} onChange={event => setPassphrase(event.target.value)} />
      <Alert severity="info">Nur einen lesenden Gerätezugang verwenden. Leere Zugangsfelder behalten gespeicherte Zugangsdaten bei. UniFi unterstützt je nach Modell unterschiedliche CLI-Exporte; unbekannte Formate werden nicht automatisch übernommen. SFOS-Firewall-Exporte weiterhin als Entities.xml importieren.</Alert>
    </Stack>
  </FormDialog>;
}

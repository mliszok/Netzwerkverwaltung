import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, CardContent, Checkbox, FormControlLabel, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { api } from '../../api/client';
import { useTenant } from '../../store/tenant';
import { errorMessage } from '../../lib/format';
import { useUnsavedChanges } from '../../lib/unsavedChanges';
import { FormDialog } from '../../components/FormDialog';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { AddressImportExport } from '../../components/AddressImportExport';
import { MonitoringConnections } from '../../components/MonitoringConnections';
type Source = { id: number; name: string; category: string; data: { source: string; provider?: string; ownedFields: string[]; description: string }; updatedAt: string };
export default function IntegrationsTab() {
  const tenantId = useTenant(s => s.currentId);
  const q = useQuery({ queryKey: ['resources', 'tenant', tenantId], queryFn: async () => (await api.get<Source[]>(`/resources/tenant/${tenantId}`)).data, enabled: !!tenantId });
  const [open, setOpen] = useState(false), [name, setName] = useState(''), [source, setSource] = useState('MONITORING'), [fields, setFields] = useState<string[]>([]);
  const [editing, setEditing] = useState<Source>();
  const [remove, setRemove] = useState<Source>();
  const [selected, setSelected] = useState(''), [json, setJson] = useState(''), [preview, setPreview] = useState<unknown>();
  const [email, setEmail] = useState(''), [subject, setSubject] = useState('');
  const save = useMutation({ mutationFn: async () => { await api[editing ? 'put' : 'post'](`/resources/tenant/${tenantId}` + (editing ? '/' + editing.id : ''), { category: 'INTEGRATION', name, expectedUpdatedAt: editing?.updatedAt, data: { source, ownedFields: fields, description: 'Authentifizierter JSON-Abgleich mit bewusster Vorschau und Übernahme.' } }); }, onSuccess: () => { setOpen(false); setName(''); setFields([]); void q.refetch(); } });
  const deletion = useMutation({ mutationFn: async () => { if (remove) await api.delete(`/resources/tenant/${tenantId}/${remove.id}`); }, onSuccess: () => { setRemove(undefined); setSelected(''); setPreview(undefined); void q.refetch(); } });
  const feed = useMutation({ mutationFn: async (mode: 'preview' | 'apply') => { const rows = JSON.parse(json); return (await api.post(`/resources/integrations/${selected}/${mode}`, { rows })).data; }, onSuccess: (data, mode) => { if (mode === 'preview') setPreview(data); else { setPreview(undefined); setJson(''); } } });
  const link = useMutation({ mutationFn: async () => { await api.post('/auth/sso/link', { email, subject }); }, onSuccess: () => { setEmail(''); setSubject(''); } });
  useUnsavedChanges(!!json || !!email || !!subject, 'Abgleich / SSO-Zuordnung');
  if (!tenantId) return <Alert severity="info">Für Abgleichquellen einen Mandanten auswählen.</Alert>;
  return <Stack spacing={2}>
    <MonitoringConnections /><AddressImportExport />
    <Card><CardContent><Typography variant="h6">Monitoring, DHCP und DNS</Typography><Typography sx={{ mb: 2 }}>Quellen dürfen ausschließlich ausdrücklich zugewiesene Felder ändern. Der Standardabgleich nimmt JSON-Gerätedaten entgegen, prüft Mandant, Version und IP-Konflikte und benötigt eine bewusste Übernahme. Vorhandene Systeme können dieselben Endpunkte über einen angemeldeten Administrator aufrufen.</Typography>
      <Button onClick={() => { save.reset(); setEditing(undefined); setName(''); setSource('MONITORING'); setFields([]); setOpen(true); }}>Abgleichquelle hinzufügen</Button>
      <Stack spacing={2} sx={{ mt: 2 }}><TextField select label="Quelle" value={selected} onChange={e => { setSelected(e.target.value); setPreview(undefined); }}>{q.data?.filter(s => s.category === 'INTEGRATION' && !s.data.provider).map(s => <MenuItem key={s.id} value={String(s.id)}>{s.name} · {s.data.source} · Datenhoheit: {s.data.ownedFields.join(', ') || 'Nur lesen'}</MenuItem>)}</TextField>
        <Stack direction="row" spacing={1}><Button disabled={!selected} onClick={() => { const entry = q.data?.find(item => String(item.id) === selected); if (!entry) return; save.reset(); setEditing(entry); setName(entry.name); setSource(entry.data.source); setFields(entry.data.ownedFields); setPreview(undefined); setOpen(true); }}>Quelle bearbeiten</Button><Button color="error" disabled={!selected} onClick={() => { deletion.reset(); setRemove(q.data?.find(item => String(item.id) === selected)); }}>Quelle löschen</Button></Stack>
        <TextField label="JSON-Gerätedaten" multiline rows={6} value={json} onChange={e => { setJson(e.target.value); setPreview(undefined); }} helperText={'Beispiel: [{"deviceId": 12, "expectedUpdatedAt": "2026-10-09T10:00:00.000Z", "ipAddress": "192.168.1.20"}]. IDs und Versionen stehen im Geräteexport und in GET /api/devices.'} />
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}><Button disabled={!selected || !json || feed.isPending} onClick={() => feed.mutate('preview')}>Abgleich vorschauen</Button><Button variant="contained" disabled={!preview || feed.isPending} onClick={() => feed.mutate('apply')}>Geprüfte Änderungen übernehmen</Button></Stack>
        {preview != null && <Typography component="pre" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 12 }}>{JSON.stringify(preview, null, 2)}</Typography>}
        {feed.isError && <Alert severity="error">{errorMessage(feed.error)}</Alert>}{feed.isSuccess && feed.variables === 'apply' && <Alert severity="success">Abgleich atomar übernommen.</Alert>}{q.isError && <Alert severity="error">{errorMessage(q.error)}</Alert>}
      </Stack>
    </CardContent></Card>
    <Card><CardContent><Typography variant="h6">SSO-Kontozuordnung</Typography><Typography sx={{ mb: 2 }}>Der Betrieb konfiguriert OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET und OIDC_REDIRECT_URI. Die bestätigte Subject-ID des Anbieters wird ausdrücklich einem vorhandenen Konto zugeordnet. Rollen und Mandanten bleiben in dieser Anwendung verwaltet. Konten mit MFA benötigen beim Anbieter den konfigurierten OIDC_MFA_ACR-Nachweis.</Typography><Stack spacing={2}><TextField label="E-Mail des vorhandenen Kontos" type="email" value={email} onChange={e => setEmail(e.target.value)} /><TextField label="Subject-ID des SSO-Anbieters" value={subject} onChange={e => setSubject(e.target.value)} /><Button disabled={link.isPending || !email || !subject} onClick={() => link.mutate()}>SSO-Identität zuordnen</Button>{link.isError && <Alert severity="error">{errorMessage(link.error)}</Alert>}{link.isSuccess && <Alert severity="success">Kontozuordnung gespeichert.</Alert>}</Stack></CardContent></Card>
    <ConfirmDialog open={!!remove} title="Abgleichquelle löschen?" message={`Die Konfiguration ${remove?.name ?? ''} wird entfernt. Gerätedaten bleiben erhalten.`} onCancel={() => setRemove(undefined)} onConfirm={() => deletion.mutateAsync()} loading={deletion.isPending} error={deletion.isError ? errorMessage(deletion.error) : undefined} />
    <FormDialog open={open} title="Abgleichquelle einrichten" onCancel={() => setOpen(false)} onSubmit={() => save.mutateAsync()} loading={save.isPending} error={save.isError ? errorMessage(save.error) : undefined}><Stack spacing={2} sx={{ pt: 1 }}><TextField label="Name" value={name} onChange={e => setName(e.target.value)} required /><TextField select label="Quelle" value={source} onChange={e => setSource(e.target.value)}>{['MONITORING', 'DHCP', 'DNS'].map(s => <MenuItem key={s} value={s}>{s}</MenuItem>)}</TextField><Typography>Welche Felder darf diese Quelle ändern?</Typography>{['name', 'ipAddress'].map((field, i) => <FormControlLabel key={field} label={['Gerätename', 'IP-Adresse'][i]} control={<Checkbox checked={fields.includes(field)} onChange={e => setFields(previous => e.target.checked ? [...previous, field] : previous.filter(f => f !== field))} />} />)}</Stack></FormDialog>
  </Stack>;
}

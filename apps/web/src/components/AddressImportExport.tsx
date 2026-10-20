import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, CardContent, Checkbox, FormControlLabel, MenuItem, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material';
import { api } from '../api/client';
import { errorMessage } from '../lib/format';
import { useUnsavedChanges } from '../lib/unsavedChanges';
type Row = { action: string; before: { hostname: string | null; macAddress: string | null } | null; after: { ipAddress: string; hostname: string | null; macAddress: string | null }; message: string | null };
type Preview = { rows: Row[]; warnings: string[]; previewToken: string };
const formats = [['CSV', 'CSV / Windows-DHCP-Reservierungen'], ['BIND_A', 'DNS: BIND A-Einträge'], ['ISC_DHCP', 'DHCP: Statische ISC-Reservierungen']];
const labels: Record<string, string> = { CREATE: 'Neu', UPDATE: 'Ändern', KEEP: 'Beibehalten', CONFLICT: 'Konflikt' };
export function AddressImportExport() {
  const [format, setFormat] = useState('CSV'), [text, setText] = useState(''), [updateExisting, setUpdate] = useState(false), [preview, setPreview] = useState<Preview>(), [notice, setNotice] = useState('');
  const qc = useQueryClient();
  const payload = { format, text, updateExisting };
  const mutation = useMutation({ mutationFn: async (apply: boolean) => (await api.post(apply ? '/integrations/address-apply' : '/integrations/address-preview', { ...payload, ...(apply ? { previewToken: preview?.previewToken } : {}) })).data, onSuccess: (data, apply) => { if (apply) { setPreview(undefined); setText(''); setNotice(`${data.changed} Reservierungen übernommen.`); void qc.invalidateQueries(); } else { setPreview(data); setNotice(''); } } });
  const download = useMutation({ mutationFn: async () => (await api.get('/integrations/address-export', { params: { format } })).data, onSuccess: data => { const url = URL.createObjectURL(new Blob([data.text], { type: 'text/plain;charset=utf-8' })); const a = document.createElement('a'); a.href = url; a.download = data.fileName; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); setNotice(`${data.exported} Einträge exportiert; ${data.skipped} ausgelassen. ${data.note}`); } });
  useUnsavedChanges(!!text, 'DHCP-/DNS-Import');
  return <Card><CardContent><Stack spacing={2}><Typography variant="h6">DHCP und DNS – Dateien</Typography><Typography>Reservierungen mit Vorschau importieren oder dokumentierte IPv4-Adressen exportieren. An DHCP-/DNS-Server werden keine Befehle gesendet. Konflikte verhindern die gesamte Übernahme.</Typography>
    <TextField select label="Dateiformat" value={format} onChange={e => { setFormat(e.target.value); setPreview(undefined); }}>{formats.map(([id, label]) => <MenuItem value={id} key={id}>{label}</MenuItem>)}</TextField>
    <Stack direction="row" spacing={1}><Button component="label">Datei öffnen<input hidden type="file" accept=".csv,.txt,.zone,.conf" onChange={async e => { const f = e.target.files?.[0]; if (f && f.size <= 1048576) { setText(await f.text()); setPreview(undefined); } else setNotice('Bitte eine Textdatei bis 1 MB auswählen.'); e.target.value = ''; }} /></Button><Button disabled={download.isPending} onClick={() => download.mutate()}>Dokumentierte Adressen exportieren</Button></Stack>
    <TextField label="Dateiinhalt" multiline minRows={4} maxRows={10} value={text} onChange={e => { setText(e.target.value); setPreview(undefined); }} helperText="CSV: ipAddress,hostname,macAddress,description. BIND: explizite A-Einträge. ISC DHCP: host-Blöcke mit fixed-address und hardware ethernet." />
    <FormControlLabel label="Vorhandene Reservierungen ausdrücklich aktualisieren" control={<Checkbox checked={updateExisting} onChange={e => { setUpdate(e.target.checked); setPreview(undefined); }} />} />
    <Stack direction="row" spacing={1}><Button disabled={!text || mutation.isPending} onClick={() => mutation.mutate(false)}>Vorschau prüfen</Button><Button variant="contained" disabled={!preview || preview.rows.some(r => r.action === 'CONFLICT') || mutation.isPending} onClick={() => mutation.mutate(true)}>Geprüfte Reservierungen übernehmen</Button></Stack>
    {preview && <><Stack spacing={1}>{preview.warnings.map(w => <Alert severity="info" key={w}>{w}</Alert>)}</Stack><Stack sx={{ overflowX: 'auto' }}><Table size="small"><TableHead><TableRow>{['Aktion', 'IPv4', 'Hostname vorher → nachher', 'MAC vorher → nachher', 'Hinweis'].map(s => <TableCell key={s}>{s}</TableCell>)}</TableRow></TableHead><TableBody>{preview.rows.map(r => <TableRow key={r.after.ipAddress}><TableCell>{labels[r.action]}</TableCell><TableCell>{r.after.ipAddress}</TableCell><TableCell>{r.before?.hostname ?? '–'} → {r.after.hostname ?? '–'}</TableCell><TableCell>{r.before?.macAddress ?? '–'} → {r.after.macAddress ?? '–'}</TableCell><TableCell>{r.message}</TableCell></TableRow>)}</TableBody></Table></Stack></>}
    {notice && <Alert severity="info">{notice}</Alert>}{mutation.isError && <Alert severity="error">{errorMessage(mutation.error)}</Alert>}{download.isError && <Alert severity="error">{errorMessage(download.error)}</Alert>}
  </Stack></CardContent></Card>;
}

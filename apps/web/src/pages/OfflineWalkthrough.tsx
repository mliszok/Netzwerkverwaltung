import { useState } from 'react';
import { Alert, Box, Button, Card, CardContent, Checkbox, FormControlLabel, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { offlineRooms, type OfflineRoom, type WalkthroughState } from '../lib/offlineWalkthrough';
import { formatDateTime } from '../lib/format';
export function OfflineWalkthrough() {
  const [records, setRecords] = useState(offlineRooms);
  const [selected, setSelected] = useState(records[0]?.key ?? '');
  const [error, setError] = useState('');
  const record = records.find(r => r.key === selected);
  const change = (draft: WalkthroughState) => {
    if (!record) return;
    const next: OfflineRoom = { ...record, draft, modifiedAt: new Date().toISOString() };
    setRecords(records.map(r => r.key === selected ? next : r));
    try { localStorage.setItem(next.key, JSON.stringify(next)); setError(''); } catch { setError('Browser-Speicher voll oder gesperrt. Änderungen sind bisher nur im Arbeitsspeicher.'); }
  };
  const remove = () => { if (!record) return; localStorage.removeItem(record.key); const next = records.filter(r => r.key !== selected); setRecords(next); setSelected(next[0]?.key ?? ''); };
  const versions = new Map(record?.status.items?.map(item => [item.key, item.fingerprint]));
  const items = [...(record?.room.outlets ?? []).map(o => ({ key: 'outlet:' + o.id, name: 'Datendose ' + o.label, sub: o.description })), ...(record?.room.devices ?? []).map(d => ({ key: 'device:' + d.id, name: 'Gerät ' + d.name, sub: [d.ipAddress, d.macAddress].filter(Boolean).join(' · ') }))];
  return <Box component="main" sx={{ maxWidth: 800, mx: 'auto', p: 2 }}><Typography variant="h5" component="h1" sx={{ mb: 2 }}>Offline-Raumbegehung</Typography><Alert severity="info" sx={{ mb: 2 }}>Lokale Kopie für dieses Gerät, gültig bis 24 Stunden nach der Vorbereitung. Hier werden ausschließlich Positionsnotizen und Häkchen gespeichert. Eine endgültige Prüfbestätigung benötigt den Online-Abgleich.</Alert>
    {error && <Alert severity="error">{error}</Alert>}
    {!records.length ? <Alert severity="warning">Keine gültige Offline-Kopie vorhanden. Einen Raum online öffnen und „Für Offline-Begehung vorbereiten“ wählen.</Alert> : <>
      <TextField select fullWidth label="Vorbereiteter Raum" value={selected} onChange={e => setSelected(e.target.value)} sx={{ mb: 2 }}>{records.map(r => <MenuItem key={r.key} value={r.key}>{r.tenantName} · {r.room.name} · {r.userName}</MenuItem>)}</TextField>
      {record && <Card><CardContent><Stack spacing={2}><Typography variant="h6">{record.room.name}</Typography><Typography variant="body2">Mandant: {record.tenantName} · vorbereitet von {record.userName} · {formatDateTime(record.preparedAt)}</Typography>
        {items.map(item => <Stack key={item.key} spacing={1}><FormControlLabel label={item.name} control={<Checkbox checked={record.draft.checked[item.key] === versions.get(item.key) && !!versions.get(item.key)} onChange={e => { const checked = { ...record.draft.checked }; if (e.target.checked && versions.get(item.key)) checked[item.key] = versions.get(item.key)!; else delete checked[item.key]; change({ ...record.draft, checked }); }} />} /><Typography variant="caption">{item.sub}</Typography><TextField label={'Notiz zu ' + item.name} value={record.draft.notes[item.key] ?? ''} onChange={e => change({ ...record.draft, notes: { ...record.draft.notes, [item.key]: e.target.value } })} slotProps={{ htmlInput: { maxLength: 500 } }} /></Stack>)}
        <TextField multiline label="Bemerkung zur Begehung" value={record.draft.note} onChange={e => change({ ...record.draft, note: e.target.value })} slotProps={{ htmlInput: { maxLength: 1000 } }} /><Button href={`/rooms/${record.room.id}?tenant=${/t(\d+)/.exec(record.key)?.[1] ?? ''}`}>Online öffnen und abgleichen</Button><Button color="error" onClick={remove}>Lokale Offline-Kopie entfernen</Button>
      </Stack></CardContent></Card>}
    </>}<Button href="/">Zur Online-Anwendung</Button></Box>;
}

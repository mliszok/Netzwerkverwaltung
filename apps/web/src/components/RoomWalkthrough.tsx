import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, CardContent, Checkbox, FormControlLabel, Stack, TextField, Typography } from '@mui/material';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { useRole } from '../lib/useRole';
import { errorMessage, formatDateTime } from '../lib/format';
import { useUnsavedChanges } from '../lib/unsavedChanges';
import { usePersistentState } from '../lib/usePersistentState';
import { ConfirmDialog } from './ConfirmDialog';
import type { Room } from '../types';
import type { DocumentationStatus } from './DocumentationCard';
import { offlineKey, prepareOfflineRoom, readOfflineRoom } from '../lib/offlineWalkthrough';
import { useAuth } from '../store/auth';
import { useCurrentTenant } from '../store/tenant';

interface Draft { active: boolean; checked: Record<string, string>; notes: Record<string, string>; note: string; fingerprint: string; version?: string }
const EMPTY: Draft = { active: false, checked: {}, notes: {}, note: '', fingerprint: '' };
interface StoredDraft { updatedAt: string; fingerprint: string; state: Draft }
export function RoomWalkthrough({ room }: { room: Room }) {
  const navigate = useNavigate();
  const { canWrite } = useRole();
  const user = useAuth(s => s.user);
  const tenant = useCurrentTenant();
  const qc = useQueryClient();
  const [state, setState] = usePersistentState<Draft>('nv_walkthrough_' + room.id, EMPTY);
  const patch = (value: Partial<Draft>) => setState({ ...state, ...value });
  const [saved, setSaved] = useState(JSON.stringify(state));
  const [restored, setRestored] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const q = useQuery({ queryKey: ['documentation', 'room', room.id], queryFn: async () => (await api.get<DocumentationStatus>('/documentation/room/' + room.id)).data });
  const server = useQuery({ queryKey: ['walkthrough', room.id], queryFn: async () => (await api.get<StoredDraft | null>('/documentation/room/' + room.id + '/draft')).data, enabled: canWrite });
  useEffect(() => {
    if (!server.isSuccess || restored) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- einmalige Wiederherstellung eines serverseitigen Zwischenstands
    setRestored(true);
    if (!state.active && server.data?.state?.active) {
      const next = { ...EMPTY, ...server.data.state, version: server.data.updatedAt };
      setState(next); setSaved(JSON.stringify(next));
    }
  }, [server.isSuccess, server.data, restored, state.active, setState]);
  const items = [...(room.outlets ?? []).map(o => ({ key: 'outlet:' + o.id, label: 'Datendose ' + o.label, to: '/outlets/' + o.id, outletId: o.id, defective: o.defective })), ...(room.devices ?? []).map(d => ({ key: 'device:' + d.id, label: 'Gerät ' + d.name, to: '/devices/' + d.id, outletId: null, defective: false }))];
  const versions = new Map((q.data?.items ?? []).map(i => [i.key, i.fingerprint]));
  const checked = items.filter(i => !!versions.get(i.key) && state.checked[i.key] === versions.get(i.key));
  const changed = !!q.data && state.fingerprint !== q.data.fingerprint;
  const save = useMutation({ mutationFn: async () => {
    if (!navigator.onLine) { setSaved(JSON.stringify(state)); return; }
    const { data } = await api.put<StoredDraft>('/documentation/room/' + room.id + '/draft', { fingerprint: state.fingerprint, state, expectedUpdatedAt: state.version });
    const next = { ...state, version: data.updatedAt }; setState(next); setSaved(JSON.stringify(next));
  } });
  const finish = useMutation({ mutationFn: async () => {
    if (!q.data || changed || items.some(i => !versions.get(i.key) || state.checked[i.key] !== versions.get(i.key))) throw new Error('Bitte den aktuellen Stand aller Positionen prüfen.');
    await api.post('/documentation/room/' + room.id + '/check', { note: [state.note, ...items.filter(i => state.notes[i.key]).map(i => i.label + ': ' + state.notes[i.key])].filter(Boolean).join('\n'), fingerprint: state.fingerprint });
  }, onSuccess: async () => { setState(EMPTY); setSaved(JSON.stringify(EMPTY)); await qc.invalidateQueries({ queryKey: ['walkthrough', room.id] }); } });
  const defect = useMutation({ mutationFn: async ({ id, defective }: { id: number; defective: boolean }) => api.patch('/outlets/' + id, { defective }), onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['room', room.id] }); await q.refetch(); } });
  const reset = useMutation({ mutationFn: async () => { await api.delete('/documentation/room/' + room.id + '/draft'); setState(EMPTY); setSaved(JSON.stringify(EMPTY)); setResetOpen(false); } });
  const offline = readOfflineRoom(offlineKey(room.id));
  const prepare = useMutation({ mutationFn: async () => {
    if (!q.data || !user || !tenant) throw new Error('Raum und Prüfstand zuerst laden.');
    await prepareOfflineRoom({ key: offlineKey(room.id), room, status: q.data, draft: { ...state, active: true, fingerprint: state.active ? state.fingerprint : q.data.fingerprint }, userName: user.name, tenantName: tenant.name, preparedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 86400_000).toISOString() });
  } });
  useUnsavedChanges(state.active && JSON.stringify(state) !== saved, 'Raumbegehung (Zwischenstand)', () => save.mutateAsync());
  if (!canWrite) return null;
  return <Card sx={{ mb: 2, displayPrint: 'none' }}><CardContent><Typography variant="h6">Raumbegehung</Typography>
    {!navigator.onLine && <Alert severity="info">Offline: Fortschritt und Notizen bleiben auf diesem Gerät erhalten. Beim nächsten Onlinezugriff vor dem Abschluss den aktuellen Stand vergleichen.</Alert>}
    {offline?.modifiedAt && <Alert severity="info">Es liegen lokale Offline-Notizen vom {formatDateTime(offline.modifiedAt)} vor.<Button onClick={() => { setState(offline.draft); localStorage.setItem(offline.key, JSON.stringify({ ...offline, modifiedAt: undefined })); }}>Offline-Zwischenstand übernehmen und mit aktuellem Stand vergleichen</Button></Alert>}
    <Button disabled={!q.data || prepare.isPending} onClick={() => prepare.mutate()}>Für Offline-Begehung vorbereiten</Button>
    {prepare.isError && <Alert severity="error">{errorMessage(prepare.error)}</Alert>}{prepare.isSuccess && <Alert severity="success">Offline-Kopie auf diesem Gerät vorbereitet. Nicht auf gemeinsam genutzten Geräten verwenden; Abmeldung entfernt die Kopie.<Button href="/offline">Offline-Ansicht öffnen</Button></Alert>}
    {!state.active ? <Button disabled={!q.data} onClick={() => patch({ active: true, fingerprint: q.data!.fingerprint })}>Begehung starten</Button> : <Stack spacing={1}>
      <Typography variant="body2">{checked.length} von {items.length} Positionen im aktuellen Stand geprüft. Beschriftung, Anschluss und Gerät kontrollieren.</Typography>
      {state.version && <Typography variant="caption">Zwischenstand am Server: {formatDateTime(state.version)}</Typography>}
      {changed && <Alert severity="warning">Der Raum wurde seit Beginn geändert. Geänderte Positionen müssen erneut geprüft werden.<Button onClick={() => { const unchanged = Object.fromEntries(Object.entries(state.checked).filter(([key, value]) => versions.get(key) === value)); patch({ fingerprint: q.data!.fingerprint, checked: Object.keys(unchanged).length === Object.keys(state.checked).length ? {} : unchanged }); }}>Aktuellen Prüfumfang übernehmen</Button></Alert>}
      {items.map(item => <Stack key={item.key} spacing={1} sx={{ py: 1, borderBottom: 1, borderColor: 'divider' }}>
        <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap' }}><FormControlLabel control={<Checkbox disabled={!versions.get(item.key)} checked={checked.some(i => i.key === item.key)} onChange={event => { const next = { ...state.checked }; if (event.target.checked) next[item.key] = versions.get(item.key)!; else delete next[item.key]; patch({ checked: next }); }} />} label={item.label} />
        <Button component={RouterLink} to={item.to + '?returnTo=' + encodeURIComponent('/rooms/' + room.id)} disabled={save.isPending} onClick={event => {
          event.preventDefault();
          void (async () => {
            await save.mutateAsync();
            await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
            navigate(item.to + '?returnTo=' + encodeURIComponent('/rooms/' + room.id));
          })().catch(() => undefined);
        }}>Anschluss / Gerät bearbeiten</Button>
        {item.outletId != null && <Button disabled={defect.isPending} color={item.defective ? 'warning' : 'inherit'} onClick={() => defect.mutate({ id: item.outletId!, defective: !item.defective })}>{item.defective ? 'Defekt aufheben' : 'Defekt melden'}</Button>}</Stack>
        <TextField size="small" label={'Notiz zu ' + item.label} value={state.notes[item.key] ?? ''} onChange={event => patch({ notes: { ...state.notes, [item.key]: event.target.value } })} slotProps={{ htmlInput: { maxLength: 500 } }} />
      </Stack>)}
      <TextField label="Bemerkung zur Begehung" multiline value={state.note} onChange={event => patch({ note: event.target.value })} slotProps={{ htmlInput: { maxLength: 1000 } }} />
      {[q.error, server.error, save.error, finish.error, defect.error, reset.error].filter(Boolean).map((error, i) => <Alert key={i} severity="error">{errorMessage(error)}</Alert>)}
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}><Button disabled={save.isPending} onClick={() => save.mutate()}>Zwischenstand sichern</Button><Button variant="contained" disabled={finish.isPending || changed || checked.length !== items.length || !navigator.onLine} onClick={() => finish.mutate()}>Raumprüfung abschließen</Button><Button onClick={() => setResetOpen(true)}>Begehung zurücksetzen</Button></Stack>
    </Stack>}
    <ConfirmDialog open={resetOpen} title="Begehung zurücksetzen" message="Geprüfte Positionen und sämtliche Bemerkungen dieses Zwischenstands werden gelöscht." onCancel={() => setResetOpen(false)} onConfirm={() => reset.mutateAsync().then(() => undefined)} loading={reset.isPending} error={reset.error ? errorMessage(reset.error) : undefined} />
  </CardContent></Card>;
}

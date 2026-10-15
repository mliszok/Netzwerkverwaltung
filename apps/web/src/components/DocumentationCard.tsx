import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, CardContent, Stack, TextField, Typography } from '@mui/material';
import { api } from '../api/client';
import { useRole } from '../lib/useRole';
import { formatDateTime, errorMessage } from '../lib/format';
import { FormDialog } from './FormDialog';
export interface DocumentationStatus { fingerprint: string; items?: { key: string; fingerprint: string }[]; checkedAt?: string; checkedBy?: { name: string }; exportedAt?: string; changedSinceCheck: boolean; changedSinceExport: boolean; note?: string }
export function DocumentationCard({ kind, id }: { kind: 'rack' | 'switch' | 'room'; id: number }) {
  const { canWrite } = useRole(); const qc = useQueryClient(); const [open, setOpen] = useState(false); const [note, setNote] = useState('');
  const [fingerprint, setFingerprint] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const history = useQuery({ queryKey: ['documentation-history', kind, id], queryFn: async () => (await api.get<{ id: number; checkedAt: string; checkedByName?: string; note?: string }[]>('/documentation/' + kind + '/' + id + '/history')).data, enabled: historyOpen });
  const query = useQuery({ queryKey: ['documentation', kind, id], queryFn: async () => (await api.get<DocumentationStatus>('/documentation/' + kind + '/' + id)).data });
  const check = useMutation({ mutationFn: async () => api.post('/documentation/' + kind + '/' + id + '/check', { note, fingerprint }), onSuccess: async () => { setOpen(false); await qc.invalidateQueries({ queryKey: ['documentation'] }); await qc.invalidateQueries({ queryKey: ['documentation-history'] }); } });
  const data = query.data;
  return <Card sx={{ mb: 2 }}><CardContent><Stack spacing={1}><Typography variant="h6">Prüfstand der Dokumentation</Typography>{query.isError && <Alert severity="error">{errorMessage(query.error)} <Button onClick={() => void query.refetch()}>Erneut laden</Button></Alert>}
    <Typography variant="body2">Vor Ort geprüft: {data?.checkedAt ? formatDateTime(data.checkedAt) + ' · ' + (data.checkedBy?.name ?? 'Benutzer nicht mehr vorhanden') : 'noch nicht bestätigt'}</Typography>
    {data?.note && <Typography variant="body2">{data.note}</Typography>}
    {data?.changedSinceCheck && <Alert severity="warning">Die Dokumentation wurde seit der letzten Prüfung geändert.</Alert>}
    <Typography variant="body2">Letzter PDF-Export: {data?.exportedAt ? formatDateTime(data.exportedAt) : 'noch keiner'}</Typography>
    {data?.changedSinceExport && <Alert severity="warning">Die Verkabelung wurde seit dem letzten PDF-Export geändert. Bitte die Schrankdokumentation neu ausdrucken.</Alert>}
    <Button sx={{ alignSelf: 'flex-start', displayPrint: 'none' }} onClick={() => setHistoryOpen(v => !v)}>Prüfverlauf {historyOpen ? 'ausblenden' : 'anzeigen'}</Button>
    {historyOpen && history.isPending && <Typography role="status" variant="body2">Prüfverlauf wird geladen …</Typography>}
    {historyOpen && history.data?.length === 100 && <Typography variant="body2">Die 100 neuesten Prüfungen werden angezeigt. Das Mandanten-Backup enthält den vollständigen Prüfverlauf.</Typography>}
    {historyOpen && history.isError && <Alert severity="error">{errorMessage(history.error)}</Alert>}
    {historyOpen && history.data?.map(event => <Typography key={event.id} variant="body2">{formatDateTime(event.checkedAt)} · {event.checkedByName ?? 'importierte Prüfung'}{event.note ? ' · ' + event.note : ''}</Typography>)}
    {historyOpen && history.data?.length === 0 && <Typography variant="body2">Noch keine historischen Prüfungen.</Typography>}
    {canWrite && kind !== 'room' && <Button sx={{ alignSelf: 'flex-start', displayPrint: 'none' }} disabled={!data} onClick={() => { setNote(''); setFingerprint(data!.fingerprint); setOpen(true); }}>Vor Ort als geprüft bestätigen</Button>}
  </Stack></CardContent><FormDialog open={open} title="Dokumentation vor Ort geprüft" onCancel={() => setOpen(false)} onSubmit={() => check.mutateAsync().then(() => undefined)} loading={check.isPending} error={check.isError ? errorMessage(check.error) : undefined}><Typography sx={{ mb: 2 }}>Die angezeigten Anschlüsse und Beschriftungen wurden am Objekt geprüft.</Typography><TextField label="Bemerkung (optional)" fullWidth multiline value={note} onChange={(e) => setNote(e.target.value)} slotProps={{ htmlInput: { maxLength: 1000 } }} /></FormDialog></Card>;
}

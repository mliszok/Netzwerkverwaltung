import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, Box, Button, Card, CardContent, Chip, Stack, TextField, Typography } from '@mui/material';
import { api } from '../api/client';
import { PageHeader } from '../components/PageHeader';
import { FormDialog } from '../components/FormDialog';
import { useRole } from '../lib/useRole';
import { useAuth } from '../store/auth';
import { errorMessage, formatDateTime } from '../lib/format';

type Change = { id: string; status: string; method: string; path: string; reason: string; creatorName: string; createdById: number | null; createdAt: string; updatedAt: string; approverName: string | null; decisionNote: string | null; summary: { files?: { name: string; bytes: number }[] } };
const labels: Record<string, string> = { PENDING: 'Wartet auf Freigabe', APPROVED: 'Genehmigt', REJECTED: 'Abgelehnt', CANCELLED: 'Zurückgezogen', APPLIED: 'Ausgeführt', EXPIRED: 'Abgelaufen', STALE: 'Veraltet – Änderung erneut vorbereiten' };
export function ChangeRequests() {
  const qc = useQueryClient(), { isAdmin, canWrite } = useRole(), userId = useAuth(state => state.user?.id);
  const q = useQuery({ queryKey: ['change-requests'], queryFn: async () => (await api.get<{ changeApprovalEnabled: boolean; items: Change[] }>('/change-requests')).data, refetchInterval: 30000 });
  const [action, setAction] = useState<{ item: Change; operation: 'approve' | 'reject' | 'cancel' | 'execute' }>(), [note, setNote] = useState('');
  const [expanded, setExpanded] = useState<string>();
  const download = useMutation({ mutationFn: async ({ item, index }: { item: Change; index: number }) => {
    const { data } = await api.get(`/change-requests/${item.id}/files/${index}`, { responseType: 'blob' });
    const url = URL.createObjectURL(data), link = document.createElement('a'); link.href = url; link.download = item.summary.files?.[index]?.name ?? 'antragsdatei'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  } });
  const mutation = useMutation({ mutationFn: async () => {
    if (action) await api.post(`/change-requests/${action.item.id}/${action.operation}`, { expectedUpdatedAt: action.item.updatedAt, note });
  }, onSuccess: async () => { setAction(undefined); setNote(''); await qc.invalidateQueries(); } });
  const open = (item: Change, operation: 'approve' | 'reject' | 'cancel' | 'execute') => { mutation.reset(); setNote(''); setAction({ item, operation }); };
  return <Box sx={{ maxWidth: 1200 }}><PageHeader title="Freigaben" />
    {q.isError && <Alert severity="error">{errorMessage(q.error)}</Alert>}
    {download.isError && <Alert severity="error">{errorMessage(download.error)}</Alert>}
    {q.data && <Alert severity={q.data.changeApprovalEnabled ? 'info' : 'success'} sx={{ mb: 2 }}>{q.data.changeApprovalEnabled ? 'Alle Änderungen an der Netzwerkdokumentation benötigen eine unabhängige Freigabe. Genehmigte Anträge werden gesondert ausgeführt.' : 'Der Freigabe-Workflow ist deaktiviert. Die Dokumentation kann mit den jeweiligen Berechtigungen direkt bearbeitet werden.'}</Alert>}
    <Stack spacing={2}>{q.data?.items.map(item => <Card key={item.id}><CardContent>
      <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center' }}><Chip size="small" color={item.status === 'APPLIED' ? 'success' : item.status === 'PENDING' ? 'warning' : 'default'} label={labels[item.status] ?? item.status} /><Typography variant="subtitle1">{item.method} {item.path}</Typography></Stack>
      <Typography sx={{ my: 1, whiteSpace: 'pre-wrap' }}>{item.reason}</Typography>
      <Typography variant="caption" color="text.secondary">{item.creatorName} · {formatDateTime(item.createdAt)}{item.approverName ? ` · Entscheidung: ${item.approverName}` : ''}</Typography>
      {item.decisionNote && <Typography variant="body2">{item.decisionNote}</Typography>}
      <Stack direction="row" spacing={1} useFlexGap sx={{ mt: 1, flexWrap: 'wrap' }}>
        <Button onClick={() => setExpanded(expanded === item.id ? undefined : item.id)}>Geplante Daten {expanded === item.id ? 'ausblenden' : 'anzeigen'}</Button>
        {isAdmin && item.status === 'PENDING' && item.createdById !== userId && <><Button onClick={() => open(item, 'approve')}>Genehmigen</Button><Button color="error" onClick={() => open(item, 'reject')}>Ablehnen</Button></>}
        {canWrite && item.status === 'APPROVED' && <Button variant="contained" onClick={() => open(item, 'execute')}>Genehmigte Änderung ausführen</Button>}
        {canWrite && ['PENDING', 'APPROVED'].includes(item.status) && (isAdmin || item.createdById === userId) && <Button onClick={() => open(item, 'cancel')}>Zurückziehen</Button>}
      </Stack>
      {expanded === item.id && <><Typography component="pre" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', mt: 1, fontSize: 12 }}>{JSON.stringify(item.summary, null, 2)}</Typography>{isAdmin && ['PENDING', 'APPROVED'].includes(item.status) && item.summary.files?.map((file, index) => <Button key={index} disabled={download.isPending} onClick={() => download.mutate({ item, index })}>{file.name} zur Prüfung herunterladen</Button>)}</>}
    </CardContent></Card>)}</Stack>
    {q.data && !q.data.items.length && <Typography>Keine Änderungsanträge vorhanden.</Typography>}
    <FormDialog open={!!action} title={action?.operation === 'execute' ? 'Genehmigte Änderung ausführen?' : 'Änderungsantrag bearbeiten'} onCancel={() => setAction(undefined)} onSubmit={() => mutation.mutateAsync()} loading={mutation.isPending} error={mutation.isError ? errorMessage(mutation.error) : undefined} submitLabel={action?.operation === 'execute' ? 'Jetzt ausführen' : 'Entscheidung speichern'}>
      <Stack spacing={2} sx={{ mt: 1 }}><Typography>{action?.item.reason}</Typography>{action?.operation === 'execute' ? <Alert severity="info">Berechtigungen, Datenstand und Inhalt der Freigabe werden erneut geprüft. Bei einem Konflikt wird nichts übernommen.</Alert> : <TextField label={action?.operation === 'reject' ? 'Begründung der Ablehnung' : 'Anmerkung zur Entscheidung'} multiline minRows={2} value={note} required={action?.operation === 'reject'} onChange={event => setNote(event.target.value)} />}</Stack>
    </FormDialog>
  </Box>;
}

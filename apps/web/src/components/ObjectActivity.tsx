import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Button, Card, CardContent, Chip, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { api } from '../api/client';
import { useRole } from '../lib/useRole';
import { useAuth } from '../store/auth';
import { errorMessage, formatDateTime } from '../lib/format';
import { FormDialog } from './FormDialog';
import { ConfirmDialog } from './ConfirmDialog';

type Activity = { id: number; category: 'COMMENT' | 'TASK'; name: string; updatedAt: string; createdAt: string;
  data: { text: string; status?: string; dueAt?: string | null; assigneeId?: number | null; authorId?: number | null; authorName?: string } };
const labels: Record<string, string> = { OPEN: 'Offen', IN_PROGRESS: 'In Bearbeitung', DONE: 'Erledigt' };
export function ObjectActivity({ kind, objectId }: { kind: string; objectId: number }) {
  const qc = useQueryClient(), { canWrite, isAdmin } = useRole(), userId = useAuth(state => state.user?.id);
  const path = `/resources/${kind}/${objectId}`, key = ['resources', kind, objectId];
  const resources = useQuery({ queryKey: key, queryFn: async () => (await api.get<Activity[]>(path)).data });
  const users = useQuery({ queryKey: ['resource-assignees'], queryFn: async () => (await api.get<{ users: { id: number; name: string }[] }>('/resources/workflows')).data.users });
  const [draft, setDraft] = useState<{ category: 'COMMENT' | 'TASK'; existing?: Activity }>();
  const [title, setTitle] = useState(''), [text, setText] = useState(''), [status, setStatus] = useState('OPEN');
  const [assigneeId, setAssignee] = useState(''), [dueAt, setDue] = useState(''), [removing, setRemoving] = useState<Activity>();
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const save = useMutation({ mutationFn: async () => {
    if (!draft) return;
    const data = { text, ...(draft.category === 'TASK' ? { status, assigneeId: assigneeId ? Number(assigneeId) : null, dueAt: dueAt || null } : {}) };
    const body = { category: draft.category, name: draft.category === 'COMMENT' ? 'Kommentar' : title, data, expectedUpdatedAt: draft.existing?.updatedAt };
    if (draft.existing) await api.put(`${path}/${draft.existing.id}`, body); else await api.post(path, body);
  }, onSuccess: async () => { setDraft(undefined); await refresh(); } });
  const deletion = useMutation({ mutationFn: async () => { if (removing) await api.delete(`${path}/${removing.id}`); }, onSuccess: async () => { setRemoving(undefined); await refresh(); } });
  const open = (category: 'COMMENT' | 'TASK', existing?: Activity) => {
    save.reset(); setDraft({ category, existing }); setTitle(existing?.name ?? ''); setText(existing?.data.text ?? '');
    setStatus(existing?.data.status ?? 'OPEN'); setDue(existing?.data.dueAt ?? ''); setAssignee(existing?.data.assigneeId ? String(existing.data.assigneeId) : '');
  };
  const items = resources.data?.filter(item => ['COMMENT', 'TASK'].includes(item.category)) ?? [];
  return <Card sx={{ mt: 2 }}><CardContent>
    <Typography variant="h6">Kommentare und Aufgaben</Typography>
    {resources.isError && <Alert severity="error">{errorMessage(resources.error)}</Alert>}
    {!items.length && !resources.isLoading && <Typography color="text.secondary">Noch keine Kommentare oder Aufgaben.</Typography>}
    <Stack spacing={2} sx={{ my: 2 }}>{items.map(item => {
      const editable = canWrite && (item.category === 'TASK' || isAdmin || item.data.authorId === userId);
      return <Stack key={item.id} spacing={0.5} sx={{ borderLeft: 3, borderColor: 'divider', pl: 1.5 }}>
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
          <Typography sx={{ fontWeight: 600 }}>{item.category === 'TASK' ? item.name : item.data.authorName ?? 'Kommentar'}</Typography>
          {item.category === 'TASK' && <Chip size="small" color={item.data.status === 'DONE' ? 'success' : 'default'} label={labels[item.data.status ?? 'OPEN']} />}
          <Typography variant="caption" color="text.secondary">{formatDateTime(item.createdAt)}</Typography>
        </Stack>
        <Typography sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{item.data.text}</Typography>
        {item.category === 'TASK' && <Typography variant="caption" color="text.secondary">Zuständig: {users.data?.find(user => user.id === item.data.assigneeId)?.name ?? 'Nicht zugewiesen'}{item.data.dueAt ? ` · Fällig: ${item.data.dueAt}` : ''} · Erstellt von: {item.data.authorName ?? '–'}</Typography>}
        {editable && <Stack direction="row" spacing={1}><Button size="small" onClick={() => open(item.category, item)}>Bearbeiten</Button><Button size="small" color="error" onClick={() => { deletion.reset(); setRemoving(item); }}>Löschen</Button></Stack>}
      </Stack>;
    })}</Stack>
    {canWrite && <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap', displayPrint: 'none' }}><Button onClick={() => open('COMMENT')}>Kommentar hinzufügen</Button><Button onClick={() => open('TASK')}>Aufgabe hinzufügen</Button></Stack>}
    <FormDialog open={!!draft} title={draft?.category === 'TASK' ? 'Aufgabe bearbeiten' : 'Kommentar bearbeiten'} onCancel={() => setDraft(undefined)} onSubmit={() => save.mutateAsync()} loading={save.isPending} error={save.isError ? errorMessage(save.error) : undefined}>
      <Stack spacing={2} sx={{ mt: 1 }}>{draft?.category === 'TASK' && <TextField label="Aufgabentitel" required value={title} onChange={event => setTitle(event.target.value)} />}
        <TextField label={draft?.category === 'TASK' ? 'Aufgabenbeschreibung' : 'Kommentar'} required multiline minRows={3} value={text} onChange={event => setText(event.target.value)} slotProps={{ htmlInput: { maxLength: 8000 } }} />
        {draft?.category === 'TASK' && <><TextField select label="Aufgabenstatus" value={status} onChange={event => setStatus(event.target.value)}>{Object.entries(labels).map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}</TextField>
          <TextField select label="Zuständige Person" value={assigneeId} onChange={event => setAssignee(event.target.value)}><MenuItem value="">Nicht zugewiesen</MenuItem>{users.data?.map(user => <MenuItem key={user.id} value={String(user.id)}>{user.name}</MenuItem>)}</TextField>
          <TextField type="date" label="Fällig am" value={dueAt} onChange={event => setDue(event.target.value)} slotProps={{ inputLabel: { shrink: true } }} /></>}
      </Stack>
    </FormDialog>
    <ConfirmDialog open={!!removing} title="Eintrag löschen?" message="Der Kommentar bzw. die Aufgabe wird entfernt." onCancel={() => setRemoving(undefined)} onConfirm={() => deletion.mutateAsync()} loading={deletion.isPending} error={deletion.isError ? errorMessage(deletion.error) : undefined} />
  </CardContent></Card>;
}

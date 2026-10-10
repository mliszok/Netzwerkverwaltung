import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { MenuItem, Stack, TextField, Typography } from '@mui/material';
import { api } from '../api/client';
import { errorMessage } from '../lib/format';
import { FormDialog } from './FormDialog';
import { issueKey } from '../lib/issueWorkflow';
export type Workflow = { key: string; assigneeEmail: string | null; reason: string | null; deferredUntil: string | null; updatedAt: string };
export function IssueWorkflowDialog({ issue, workflow, users, onClose }: { issue: { type: string; objectType: string; objectId: number; message: string }; workflow?: Workflow; users: { email: string; name: string }[]; onClose: () => void }) {
  const [assigneeEmail, setAssignee] = useState(workflow?.assigneeEmail ?? '');
  const [reason, setReason] = useState(workflow?.reason ?? '');
  const [until, setUntil] = useState(workflow?.deferredUntil?.slice(0, 10) ?? '');
  const mutation = useMutation({ mutationFn: async () => { await api.put('/resources/workflows', { key: issueKey(issue), assigneeEmail: assigneeEmail || null, reason, deferredUntil: until ? new Date(until + 'T23:59:59').toISOString() : null, expectedUpdatedAt: workflow?.updatedAt }); }, onSuccess: onClose });
  return <FormDialog open title="Hinweis bearbeiten" onCancel={onClose} onSubmit={() => mutation.mutateAsync()} loading={mutation.isPending} error={mutation.isError ? errorMessage(mutation.error) : undefined}><Stack spacing={2} sx={{ pt: 1 }}><Typography>{issue.message}</Typography><TextField select label="Zuständig" value={assigneeEmail} onChange={e => setAssignee(e.target.value)}><MenuItem value="">Noch nicht zugewiesen</MenuItem>{users.map(user => <MenuItem key={user.email} value={user.email}>{user.name} ({user.email})</MenuItem>)}</TextField><TextField label="Zurückstellen bis (optional)" type="date" value={until} onChange={e => setUntil(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} /><TextField label="Begründung / Arbeitsnotiz" value={reason} onChange={e => setReason(e.target.value)} multiline rows={3} required={!!until} helperText="Zurückgestellte Hinweise werden nach Ablauf wieder fällig. Leeres Datum beendet die Zurückstellung." /></Stack></FormDialog>;
}

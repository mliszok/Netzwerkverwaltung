import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, Stack, TextField, Typography } from '@mui/material';
import { useApprovalProposal } from '../store/approvalProposal';
import { queryScope } from '../api/queryScope';
import { api } from '../api/client';
import { FormDialog } from './FormDialog';
import { errorMessage } from '../lib/format';
import { toast } from '../lib/toast';

export function ApprovalProposalDialog() {
  const proposal = useApprovalProposal(state => state.proposal);
  return proposal && proposal.epoch === queryScope.epoch ? <ProposalForm key={proposal.path + ':' + proposal.method} /> : null;
}
function ProposalForm() {
  const proposal = useApprovalProposal(state => state.proposal)!, close = () => useApprovalProposal.getState().set();
  const [reason, setReason] = useState(''), qc = useQueryClient();
  const create = useMutation({ mutationFn: async () => {
    if (!reason.trim()) throw new Error('Bitte die geplante Änderung begründen.');
    let result;
    if (proposal.payload instanceof FormData) {
      const form = new FormData();
      proposal.payload.forEach((value, key) => form.append(key, value));
      form.set('__changeMeta', JSON.stringify({ method: proposal.method, path: proposal.path, reason }));
      result = await api.post('/change-requests/upload', form);
    } else {
      const payload = typeof proposal.payload === 'string' ? JSON.parse(proposal.payload || '{}') : proposal.payload ?? {};
      result = await api.post('/change-requests', { method: proposal.method, path: proposal.path, reason, payload });
    }
    return result.data;
  }, onSuccess: async () => { close(); await qc.invalidateQueries({ queryKey: ['change-requests'] }); toast.success('Änderungsantrag erstellt. Die Dokumentation wird nach Genehmigung über „Freigaben“ geändert.'); } });
  return <FormDialog open title="Änderung zur Freigabe einreichen" onCancel={close} onSubmit={() => create.mutateAsync()} loading={create.isPending} dirty={!!reason.trim()} submitLabel="Änderungsantrag erstellen" error={create.isError ? errorMessage(create.error) : undefined}>
    <Stack spacing={2} sx={{ mt: 1 }}><Alert severity="info">Die Änderung wurde noch nicht ausgeführt. Ein anderer Administrator muss sie genehmigen. Anschließend wird sie unter „Freigaben“ ausgeführt.</Alert>
      <Typography variant="body2">{proposal.method} {proposal.path}</Typography>
      <TextField multiline minRows={3} required label="Begründung der Änderung" value={reason} onChange={event => setReason(event.target.value)} slotProps={{ htmlInput: { maxLength: 2000 } }} />
    </Stack>
  </FormDialog>;
}

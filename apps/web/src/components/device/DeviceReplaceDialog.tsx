import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { Alert, Button, Checkbox, FormControlLabel, Stack, Typography } from '@mui/material';
import { api } from '../../api/client';
import { useDevices } from '../../api/queries';
import { errorMessage } from '../../lib/format';
import { toast } from '../../lib/toast';
import { EntitySelect } from '../EntitySelect';
import { FormDialog } from '../FormDialog';
import { DeviceFormDialog } from './DeviceFormDialog';
import type { Device } from '../../types';

export function DeviceReplaceDialog({ device, onClose }: { device: Device; onClose: () => void }) {
  const navigate = useNavigate();
  const q = useDevices();
  const [replacement, setReplacement] = useState<number | ''>('');
  const [transferIp, setTransferIp] = useState(!!device.ipAddress);
  const [createOpen, setCreateOpen] = useState(false);
  const target = q.data?.find(d => d.id === replacement);
  const save = useMutation({ mutationFn: async () => {
    if (!target) throw new Error('Bitte ein verfügbares Ersatzgerät wählen.');
    return (await api.post<Device>('/devices/' + device.id + '/replace', { replacementId: target.id, transferIp, expectedUpdatedAt: device.updatedAt, replacementUpdatedAt: target.updatedAt })).data;
  }, onSuccess: result => { toast.success('Gerät ersetzt; Anschluss und Lebenszyklus aktualisiert.'); onClose(); navigate('/devices/' + result.id); } });
  return <><FormDialog open title="Gerät ersetzen" onCancel={onClose} onSubmit={() => save.mutateAsync().then(() => undefined)} submitLabel="Tausch durchführen" loading={save.isPending} dirty={!!replacement} error={save.error ? errorMessage(save.error) : undefined}>
    <Stack spacing={2} sx={{ mt: 1 }}><Typography>„{device.name}“ wird außer Betrieb genommen und als ersetzt gekennzeichnet. Das Ersatzgerät übernimmt Raum und Anschluss.</Typography>
      <EntitySelect label="Verfügbares Ersatzgerät" value={replacement} onChange={setReplacement} options={(q.data ?? []).filter(d => d.id !== device.id && !d.portId && !d.outletId && !d.replacedById && !['REPLACED', 'RETIRED'].includes(d.status)).map(d => ({ id: d.id, label: d.name, sub: d.ipAddress ?? undefined }))} />
      {q.isError && <Alert severity="error">{errorMessage(q.error)}</Alert>}
      <Button onClick={() => setCreateOpen(true)}>Neues Ersatzgerät anlegen</Button>
      <FormControlLabel control={<Checkbox checked={transferIp} disabled={!device.ipAddress} onChange={e => setTransferIp(e.target.checked)} />} label={'IP-Adresse übernehmen' + (device.ipAddress ? ': ' + device.ipAddress : ' (keine gepflegt)')} />
      {target && <Alert severity="info">{device.name} → {target.name}<br />Raum: {device.room?.name ?? 'ohne Zuordnung'}<br />Anschluss: {device.outlet?.label ?? device.port?.name ?? 'keiner'}<br />IP danach: {transferIp ? device.ipAddress : target.ipAddress ?? 'keine'}</Alert>}
      {transferIp && target?.ipAddress && target.ipAddress !== device.ipAddress && <Alert severity="warning">Das Ersatzgerät besitzt eine andere IP-Adresse. Bitte vorher bereinigen oder die IP-Übernahme deaktivieren.</Alert>}
    </Stack>
  </FormDialog><DeviceFormDialog open={createOpen} onClose={() => setCreateOpen(false)} initial={{ type: device.type, status: 'PLANNED' }} onSaved={d => setReplacement(d.id)} /></>;
}

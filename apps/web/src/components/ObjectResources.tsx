import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, CardContent, Chip, Stack, TextField, Typography } from '@mui/material';
import { api } from '../api/client';
import { errorMessage, errorStatus } from '../lib/format';
import { useRole } from '../lib/useRole';
import { FormDialog } from './FormDialog';
import { ConfirmDialog } from './ConfirmDialog';
import { ObjectActivity } from './ObjectActivity';
import { MonitoringObservations } from './MonitoringObservations';
type Resource = { id: number; category: string; name: string; contentType?: string; data: Record<string, string | number>; updatedAt: string; connectionChanged: boolean };
export function ObjectResources({ kind, objectId }: { kind: string; objectId: number }) {
  const { canWrite } = useRole();
  const path = `/resources/${kind}/${objectId}`;
  const q = useQuery({ queryKey: ['resources', kind, objectId], queryFn: async () => (await api.get<Resource[]>(path)).data });
  const [draft, setDraft] = useState<{ category: 'ATTACHMENT' | 'CABLE'; editing?: Resource }>();
  const [name, setName] = useState(''), [file, setFile] = useState<File>(), [data, setData] = useState<Record<string, string | number>>({});
  const [remove, setRemove] = useState<Resource>();
  const [downloadError, setDownloadError] = useState('');
  const mutate = useMutation({ mutationFn: async () => {
    if (!draft) return;
    const body: Record<string, unknown> = { category: draft.category, name, data, expectedUpdatedAt: draft.editing?.updatedAt };
    if (draft.category === 'ATTACHMENT') {
      if (!file || file.size > 2 * 1024 * 1024) throw new Error('Datei wählen (maximal 2 MB).');
      const content = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.onerror = () => reject(new Error('Datei konnte nicht gelesen werden.')); reader.readAsDataURL(file); });
      body.content = content; body.contentType = file.type || (file.name.endsWith('.txt') ? 'text/plain' : '');
    }
    if (draft.editing) await api.put(`${path}/${draft.editing.id}`, body); else await api.post(path, body);
  }, onSuccess: () => { setDraft(undefined); void q.refetch(); } });
  const deletion = useMutation({ mutationFn: async () => { if (remove) await api.delete(`${path}/${remove.id}`); }, onSuccess: () => { setRemove(undefined); void q.refetch(); } });
  const open = (category: 'ATTACHMENT' | 'CABLE', editing?: Resource) => { mutate.reset(); setDraft({ category, editing }); setName(editing?.name ?? ''); setData(editing?.data ?? {}); setFile(undefined); };
  const download = async (resource: Resource) => { try { setDownloadError(''); const response = await api.get(`${path}/${resource.id}/file`, { responseType: 'blob' }); const url = URL.createObjectURL(response.data); const a = document.createElement('a'); a.href = url; a.download = resource.name; a.click(); URL.revokeObjectURL(url); } catch (e) { setDownloadError(errorMessage(e)); } };
  if (q.isError && errorStatus(q.error) === 404) return null;
  return <><Card sx={{ mt: 2 }}><CardContent>
    <Typography variant="h6">Anhänge{['port', 'panelport', 'outlet'].includes(kind) ? ' und Kabeldaten' : ''}</Typography>
    {q.isError && <Alert severity="error">{errorMessage(q.error)}</Alert>}{downloadError && <Alert severity="error">{downloadError}</Alert>}
    {!q.data?.length && !q.isLoading && <Typography color="text.secondary">Noch keine zusätzlichen Unterlagen hinterlegt.</Typography>}
    <Stack spacing={1} sx={{ my: 1 }}>{q.data?.filter(resource => ['ATTACHMENT', 'CABLE'].includes(resource.category)).map(resource => <Stack key={resource.id} spacing={1}>
      <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center' }} spacing={1}><Typography sx={{ overflowWrap: 'anywhere' }}>{resource.name}</Typography><Chip size="small" label={resource.category === 'CABLE' ? 'Kabel' : 'Anhang'} />
        {resource.category === 'ATTACHMENT' && <Button onClick={() => void download(resource)}>Herunterladen</Button>}
        {canWrite && resource.category === 'CABLE' && <Button onClick={() => open('CABLE', resource)}>Bearbeiten / neu zuordnen</Button>}{canWrite && <Button color="error" onClick={() => setRemove(resource)}>Löschen</Button>}</Stack>
      {resource.category === 'CABLE' && <><Typography variant="body2">{[resource.data.cableId, resource.data.type, resource.data.length !== undefined ? `${resource.data.length} m` : '', resource.data.color, resource.data.measuredAt ? `Messung: ${resource.data.measuredAt}` : ''].filter(Boolean).join(' · ')}</Typography>{resource.connectionChanged && <Alert severity="warning">Der Anschluss wurde seit der Kabeldokumentation geändert. Zuordnung vor Ort prüfen und erneut speichern.</Alert>}</>}
    </Stack>)}</Stack>
    {canWrite && <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', displayPrint: 'none' }} spacing={1}><Button variant="outlined" onClick={() => open('ATTACHMENT')}>Anhang hinzufügen</Button>{['port', 'panelport', 'outlet'].includes(kind) && <Button onClick={() => open('CABLE')}>Kabel dokumentieren</Button>}</Stack>}
    <FormDialog open={!!draft} title={draft?.category === 'CABLE' ? 'Kabel / Strecke dokumentieren' : 'Anhang hinzufügen'} onCancel={() => setDraft(undefined)} onSubmit={() => mutate.mutateAsync()} loading={mutate.isPending} error={mutate.isError ? errorMessage(mutate.error) : undefined}>
      <Stack spacing={2} sx={{ pt: 1 }}><TextField label="Bezeichnung" value={name} onChange={e => setName(e.target.value)} required />
      {draft?.category === 'ATTACHMENT' ? <><Button component="label">Datei wählen<input hidden type="file" accept="application/pdf,image/png,image/jpeg,image/webp,text/plain" onChange={e => { const selected = e.target.files?.[0]; setFile(selected); if (selected && !name) setName(selected.name); }} /></Button><Typography>{file?.name ?? 'PDF, PNG, JPEG, WebP oder Text · maximal 2 MB'}</Typography></> : <>{['cableId', 'type', 'length', 'color', 'measuredAt'].map((key, i) => <TextField key={key} label={['Kabel-ID', 'Typ / Kategorie', 'Länge (Meter)', 'Farbe', 'Messdatum'][i]} type={key === 'measuredAt' ? 'date' : key === 'length' ? 'number' : 'text'} value={data[key] ?? ''} slotProps={{ inputLabel: { shrink: true } }} onChange={e => setData(previous => { const next = { ...previous }; if (!e.target.value) delete next[key]; else next[key] = key === 'length' ? Number(e.target.value) : e.target.value; return next; })} />)}<Alert severity="info">Diese Angaben beziehen sich auf den aktuell dokumentierten Anschluss. Änderungen der Verbindung werden als Hinweis angezeigt.</Alert></>}
      </Stack>
    </FormDialog>
    <ConfirmDialog open={!!remove} title="Eintrag löschen?" message={`„${remove?.name ?? ''}“ wird dauerhaft entfernt.`} onCancel={() => setRemove(undefined)} onConfirm={() => deletion.mutateAsync()} loading={deletion.isPending} error={deletion.isError ? errorMessage(deletion.error) : undefined} />
  </CardContent></Card><MonitoringObservations kind={kind} objectId={objectId} /><ObjectActivity kind={kind} objectId={objectId} /></>;
}

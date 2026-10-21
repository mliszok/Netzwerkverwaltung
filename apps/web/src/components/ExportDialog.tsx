import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Alert, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { api } from '../api/client';
import { useSites } from '../api/queries';
import { errorMessage } from '../lib/format';
import { FormDialog } from './FormDialog';
export interface ExportContext { kind: string; visibleIds?: number[]; selectedIds?: number[]; objectId?: number }
export function ExportDialog({ context, onClose }: { context: ExportContext; onClose: () => void }) {
  const sites = useSites();
  const [scope, setScope] = useState(context.objectId ? 'object' : context.selectedIds?.length ? 'selection' : context.visibleIds ? 'filter' : 'tenant');
  const [siteId, setSite] = useState(''), [manualIds, setManualIds] = useState(''), [format, setFormat] = useState('xlsx');
  const ids = scope === 'object' ? [context.objectId!] : scope === 'selection' ? context.selectedIds : scope === 'filter' ? context.visibleIds : scope === 'manual' ? manualIds.split(/[\s,;]+/).filter(Boolean).map(Number) : undefined;
  const download = useMutation({ mutationFn: async () => {
    if (ids && (!ids.length || ids.length > 500)) throw new Error('Für eine Auswahl oder Filteransicht 1 bis 500 Objekte verwenden. Größere Bestände nach Standort exportieren.');
    if (scope === 'site' && !siteId) throw new Error('Standort auswählen.');
    const response = await api.get('/export/inventory', { params: { kind: context.kind, format, ids: ids?.join(','), siteId: scope === 'site' ? siteId : undefined }, responseType: 'blob' });
    const url = URL.createObjectURL(response.data); const a = document.createElement('a'); a.href = url; a.download = `${context.kind}-${scope}.${format}`; a.click(); URL.revokeObjectURL(url);
  }, onSuccess: onClose });
  return <FormDialog open title="Inventardaten exportieren" submitLabel="Export herunterladen" onCancel={onClose} onSubmit={() => download.mutateAsync()} dirty={false} loading={download.isPending} error={download.isError ? errorMessage(download.error) : undefined}><Stack spacing={2} sx={{ pt: 1 }}>
    <Typography>Objektart: {({ devices: 'Geräte', outlets: 'Datendosen', racks: 'Racks', switches: 'Netzwerkgeräte', patchpanels: 'Patchfelder' } as Record<string, string>)[context.kind]}</Typography>
    <TextField select label="Umfang" value={scope} onChange={e => setScope(e.target.value)}>{context.objectId && <MenuItem value="object">Dieses Objekt</MenuItem>}{!!context.selectedIds?.length && <MenuItem value="selection">Ausgewählte Objekte ({context.selectedIds.length})</MenuItem>}{context.visibleIds && <MenuItem value="filter">Aktuelle Filteransicht ({context.visibleIds.length})</MenuItem>}<MenuItem value="manual">Auswahl über Objekt-IDs</MenuItem><MenuItem value="site">Ein Standort</MenuItem><MenuItem value="tenant">Gesamter aktiver Mandant</MenuItem></TextField>
    {scope === 'manual' && <TextField label="Objekt-IDs (durch Komma getrennt)" value={manualIds} onChange={e => setManualIds(e.target.value)} />}
    {scope === 'site' && <TextField select label="Standort" value={siteId} onChange={e => setSite(e.target.value)}>{sites.data?.map(s => <MenuItem key={s.id} value={String(s.id)}>{s.name}</MenuItem>)}</TextField>}
    <TextField select label="Dateiformat" value={format} onChange={e => setFormat(e.target.value)}><MenuItem value="xlsx">Excel</MenuItem><MenuItem value="csv">CSV</MenuItem><MenuItem value="pdf">PDF</MenuItem></TextField>
    <Alert severity="info">Der Export wird erneut im aktiven Mandanten geprüft. Versionsangaben ermöglichen einen sicheren späteren Abgleich. Die Schrankdokumentation mit Anschlussketten bleibt über „Schrankdokumentation (PDF)“ erreichbar.</Alert>
  </Stack></FormDialog>;
}

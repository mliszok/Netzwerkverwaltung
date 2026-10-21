import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Box, Button, Card, CardContent, Chip, MenuItem, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material';
import { api } from '../api/client';
import { usePersistentState } from '../lib/usePersistentState';
import { formatDateTime } from '../lib/format';
import { PageHeader } from '../components/PageHeader';
import { ChecksNavigation } from '../components/ChecksNavigation';
import { QueryState } from '../components/QueryState';
import { ScrollTable } from '../components/ScrollTable';
import { EntityLink } from '../components/EntityLink';
import { TableSearch, matchesSearch } from '../components/TableSearch';
interface Row { kind: string; objectId: number; name: string; location: string; path: string; state: 'UNCHECKED' | 'CHANGED' | 'CHECKED'; checkedAt?: string; exportedAt?: string; changedSinceExport: boolean }
const LABELS = { UNCHECKED: 'Ungeprüft', CHANGED: 'Seit Prüfung geändert', CHECKED: 'Geprüft' };
export function Documentation() {
  const q = useQuery({ queryKey: ['documentation-worklist'], queryFn: async () => (await api.get<Row[]>('/documentation')).data });
  const [state, setState] = usePersistentState('nv_documentation_state', '');
  const [search, setSearch] = usePersistentState('nv_documentation_search', '');
  const rows = useMemo(() => (q.data ?? []).filter(r => (!state || (state === 'EXPORT' ? r.changedSinceExport : r.state === state)) && matchesSearch(search, [r.name, r.kind, r.location])), [q.data, search, state]);
  return <Box><ChecksNavigation current="documentation" /><PageHeader title="Dokumentationsstand" subtitle="Prüfbedarf und veraltete Ausdrucke für Räume, Racks und Netzwerkgeräte" search={<TableSearch value={search} onChange={setSearch} />} filters={<TextField select size="small" label="Prüfbedarf" value={state} onChange={e => setState(e.target.value)} sx={{ minWidth: 220 }}><MenuItem value="">Alle</MenuItem>{Object.entries(LABELS).map(([key, label]) => <MenuItem key={key} value={key}>{label}</MenuItem>)}<MenuItem value="EXPORT">PDF seit Export geändert</MenuItem></TextField>} actionItems={[{ key: 'refresh', label: 'Erneut prüfen', onClick: () => void q.refetch(), disabled: q.isFetching }]} /><Card><CardContent><QueryState query={q}>{() => <><Typography sx={{ mb: 1 }}>{rows.length} von {q.data?.length ?? 0} Objekten · Stand {q.dataUpdatedAt ? formatDateTime(new Date(q.dataUpdatedAt).toISOString()) : '–'}</Typography><ScrollTable size="small"><TableHead><TableRow><TableCell>Objekt</TableCell><TableCell>Standort</TableCell><TableCell>Typ</TableCell><TableCell>Prüfstand</TableCell><TableCell>Letzte Prüfung</TableCell><TableCell>PDF</TableCell></TableRow></TableHead><TableBody>{rows.map(row => <TableRow key={row.kind + row.objectId}><TableCell><EntityLink to={row.path + '?returnTo=' + encodeURIComponent('/documentation')}>{row.name}</EntityLink></TableCell><TableCell>{row.location}</TableCell><TableCell>{{ room: 'Raum', rack: 'Rack', switch: 'Netzwerkgeräte' }[row.kind] ?? row.kind}</TableCell><TableCell><Chip size="small" label={LABELS[row.state]} color={row.state === 'CHECKED' ? 'success' : 'warning'} /></TableCell><TableCell>{formatDateTime(row.checkedAt)}</TableCell><TableCell>{row.changedSinceExport ? 'Neu exportieren' : row.exportedAt ? formatDateTime(row.exportedAt) : 'Noch kein Export'}</TableCell></TableRow>)}</TableBody></ScrollTable>{!rows.length && <Button onClick={() => { setState(''); setSearch(''); }}>Keine passenden Objekte · Filter zurücksetzen</Button>}</>}</QueryState></CardContent></Card></Box>;
}

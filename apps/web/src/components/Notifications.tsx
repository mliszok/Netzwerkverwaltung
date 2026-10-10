import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alert, Badge, Button, Checkbox, Dialog, DialogContent, DialogTitle, FormControlLabel, IconButton, Stack, Typography } from '@mui/material';
import NotificationsIcon from '@mui/icons-material/Notifications';
import { Link as RouterLink } from 'react-router-dom';
import { api } from '../api/client';
import { useTenant } from '../store/tenant';
import { usePersistentState } from '../lib/usePersistentState';
import { formatDateTime } from '../lib/format';
export function Notifications() {
  const tenant = useTenant(s => s.currentId);
  const [open, setOpen] = useState(false);
  const [docs, setDocs] = usePersistentState('nv_notifications_docs', true), [conflicts, setConflicts] = usePersistentState('nv_notifications_conflicts', true), [backups, setBackups] = usePersistentState('nv_notifications_backups', true);
  const q = useQuery({ queryKey: ['notifications'], queryFn: async () => (await api.get<{ checkedAt: string; changedChecks: number; stalePdfs: number; conflicts: { type: string; objectType: string; objectId: number; message: string; link: string }[]; backup: { status: string; at: string } | null }>('/dashboard/notifications')).data, enabled: !!tenant, staleTime: 60_000, refetchInterval: 300_000 });
  if (!tenant) return null;
  const count = (docs ? (q.data?.changedChecks ?? 0) + (q.data?.stalePdfs ?? 0) : 0) + (conflicts ? q.data?.conflicts.length ?? 0 : 0) + (backups && q.data?.backup?.status === 'FAILED' ? 1 : 0);
  return <><IconButton aria-label={`Hinweise (${count})`} onClick={() => setOpen(true)} color="inherit"><Badge badgeContent={count} color="warning"><NotificationsIcon /></Badge></IconButton><Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="sm"><DialogTitle>Hinweise im aktiven Mandanten</DialogTitle><DialogContent><Stack spacing={2}>
    <Typography variant="caption">{q.data ? 'Stand ' + formatDateTime(q.data.checkedAt) : 'Hinweise werden geladen.'}</Typography>
    {q.isError && <Alert severity="error">Hinweise konnten nicht geladen werden.</Alert>}
    {docs && !!q.data && (q.data.changedChecks > 0 || q.data.stalePdfs > 0) && <Alert severity="warning">{q.data.changedChecks} Prüfstände geändert · {q.data.stalePdfs} PDF-Stände veraltet<Button component={RouterLink} to="/documentation" onClick={() => setOpen(false)}>Dokumentationsliste öffnen</Button></Alert>}
    {conflicts && q.data?.conflicts.map(issue => <Alert key={`${issue.type}:${issue.objectType}:${issue.objectId}`} severity="warning">{issue.message}<Button component={RouterLink} to={issue.link} onClick={() => setOpen(false)}>Objekt öffnen</Button></Alert>)}
    {backups && q.data?.backup?.status === 'FAILED' && <Alert severity="error">Letzter Mandantenexport fehlgeschlagen ({formatDateTime(q.data.backup.at)}).<Button component={RouterLink} to="/settings?tab=backup" onClick={() => setOpen(false)}>Sicherung prüfen</Button></Alert>}
    {count === 0 && q.data && <Typography>Keine Hinweise aus den aktivierten Kategorien.</Typography>}
    <Typography variant="subtitle2">Persönliche Hinweisfilter</Typography><FormControlLabel control={<Checkbox checked={docs} onChange={e => setDocs(e.target.checked)} />} label="Geänderte Prüfstände / veraltete PDFs" /><FormControlLabel control={<Checkbox checked={conflicts} onChange={e => setConflicts(e.target.checked)} />} label="IP-/MAC-Konflikte, Defekte und Scanabweichungen" /><FormControlLabel control={<Checkbox checked={backups} onChange={e => setBackups(e.target.checked)} />} label="Fehlgeschlagene Mandantenexporte" /><Button onClick={() => void q.refetch()} disabled={q.isFetching}>Aktualisieren</Button><Button onClick={() => setOpen(false)}>Schließen</Button>
  </Stack></DialogContent></Dialog></>;
}

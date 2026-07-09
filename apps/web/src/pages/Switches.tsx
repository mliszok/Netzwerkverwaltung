import { Fragment, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  Box, Button, Card, CardActionArea, CardContent, Chip, Divider, Grid, IconButton, LinearProgress,
  Tooltip, Typography,
} from '@mui/material';
import RouterIcon from '@mui/icons-material/Router';
import LanIcon from '@mui/icons-material/Lan';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import QrCode2Icon from '@mui/icons-material/QrCode2';
import NetworkPingIcon from '@mui/icons-material/NetworkPing';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import UnfoldMoreIcon from '@mui/icons-material/UnfoldMore';
import UnfoldLessIcon from '@mui/icons-material/UnfoldLess';
import { api } from '../api/client';
import { useRole } from '../lib/useRole';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { SwitchFormDialog } from '../components/SwitchFormDialog';
import { QrLabelsDialog, type QrLabel } from '../components/QrLabelsDialog';
import { LocationFilter, useSiteFilter } from '../components/LocationFilter';
import { TableSearch, matchesSearch } from '../components/TableSearch';
import { errorMessage } from '../lib/format';
import { allGroupKeys, groupBySiteThenFloor, matchesSite } from '../lib/location';
import { useCollapse } from '../lib/useCollapse';
import { usePersistentState } from '../lib/usePersistentState';
import type { ReachabilityResult, SwitchModel } from '../types';

const switchLabel = (sw: SwitchModel): QrLabel => ({
  id: sw.id,
  title: sw.hostname,
  sub: [[sw.vendor, sw.model].filter(Boolean).join(' '), sw.managementIp].filter(Boolean).join(' · '),
  path: `/switches/${sw.id}`,
});

export function Switches() {
  const navigate = useNavigate();
  const { canWrite, canDelete } = useRole();
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['switches'],
    queryFn: async () => (await api.get<SwitchModel[]>('/switches')).data,
  });

  const { siteId, setSiteId } = useSiteFilter('nv_filter_switches');

  const [editing, setEditing] = useState<{ id?: number } | null>(null);
  const [toDelete, setToDelete] = useState<SwitchModel | null>(null);
  const [deleteError, setDeleteError] = useState<string>();
  const [qr, setQr] = useState<{ title: string; labels: QrLabel[] } | null>(null);
  // Ergebnis des Erreichbarkeits-Checks (TCP), je Switch-ID.
  const [reach, setReach] = useState<Record<number, ReachabilityResult>>({});
  // Klapp-Zustand der Standort-/Etagengruppen (standardmäßig alles offen).
  const { isOpen, toggle, allOpen, toggleAll } = useCollapse('nv_collapse_switches');
  // Suchbegriff bleibt (wie der Standortfilter) über Besuche hinweg erhalten.
  const [search, setSearch] = usePersistentState<string>('nv_search_switches', '');

  const checkReach = useMutation({
    mutationFn: async () => (await api.get<ReachabilityResult[]>('/reachability/switches')).data,
    onSuccess: (results) => {
      setReach(Object.fromEntries(results.map((r) => [r.id, r])));
    },
  });

  // Erreichbarkeit beim ersten Laden der Switch-Liste automatisch prüfen.
  const autoChecked = useRef(false);
  useEffect(() => {
    if (!autoChecked.current && (data?.length ?? 0) > 0) {
      autoChecked.current = true;
      checkReach.mutate();
    }
  }, [data, checkReach]);

  // Der aktuell bearbeitete Switch (null = Anlegen); Formular liegt im Dialog.
  const editingSwitch = editing?.id != null ? (data ?? []).find((s) => s.id === editing.id) ?? null : null;
  const openCreate = () => setEditing({});
  const openEdit = (sw: SwitchModel) => setEditing({ id: sw.id });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      await api.delete(`/switches/${id}`);
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['switches'] });
      setToDelete(null);
    },
    onError: (e) => setDeleteError(errorMessage(e)),
  });

  if (isLoading) return <LinearProgress />;

  const groups = groupBySiteThenFloor(
    (data ?? [])
      .filter((sw) => matchesSite(sw.rack?.room, siteId))
      .filter((sw) => matchesSearch(search, [sw.hostname, sw.vendor, sw.model, sw.managementIp, sw.serialNumber])),
    (sw) => sw.rack?.room,
  );
  const groupKeys = allGroupKeys(groups);

  return (
    <Box>
      <Box sx={{ display: 'flex', flexDirection: { xs: 'column', lg: 'row' }, alignItems: { xs: 'stretch', lg: 'flex-start' }, justifyContent: 'space-between', gap: 1, mb: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', columnGap: 2, rowGap: 1, flexWrap: 'wrap', minWidth: 0, flex: { xs: '0 1 auto', lg: '1 1 580px' }, width: { xs: '100%', lg: 'auto' } }}>
          <Typography variant="h5" sx={{ flexShrink: 0 }}>Netzwerkknoten</Typography>
          <LocationFilter siteId={siteId} onChange={setSiteId} />
          <TableSearch value={search} onChange={setSearch} placeholder="Host, IP, Modell, SN…" />
        </Box>
        <Box sx={{
          display: 'flex', alignItems: 'center', justifyContent: { xs: 'flex-start', lg: 'flex-end' },
          width: { xs: '100%', lg: 'auto' },
          gap: 1, flexWrap: 'wrap', maxWidth: '100%', '& .MuiButton-root': { flexShrink: 0 },
        }}>
          <Button startIcon={allOpen ? <UnfoldLessIcon /> : <UnfoldMoreIcon />}
            disabled={groups.length === 0} onClick={() => toggleAll(groupKeys)}>
            {allOpen ? 'Alle einklappen' : 'Alle ausklappen'}
          </Button>
          <Button startIcon={<NetworkPingIcon />} disabled={!data?.length || checkReach.isPending}
            onClick={() => checkReach.mutate()}>
            {checkReach.isPending ? 'Prüfe …' : 'Erreichbarkeit prüfen'}
          </Button>
          <Button startIcon={<QrCode2Icon />} disabled={!data?.length}
            onClick={() => setQr({ title: 'QR-Etiketten – Netzwerkknoten', labels: (data ?? []).map(switchLabel) })}>
            Etiketten drucken
          </Button>
          {canWrite && (
            <Button variant="contained" startIcon={<AddIcon />} onClick={openCreate}>
              Neuer Netzwerkknoten
            </Button>
          )}
        </Box>
      </Box>
      <Grid container spacing={2}>
        {groups.length === 0 && (
          <Grid item xs={12}><Typography color="text.secondary">Keine Netzwerkknoten.</Typography></Grid>
        )}
        {groups.map((site) => (
          <Fragment key={site.key}>
            <Grid item xs={12}>
              <Typography
                variant="subtitle1"
                onClick={() => toggle(site.key)}
                sx={{ mt: 1, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 0.5, cursor: 'pointer', userSelect: 'none' }}
              >
                {isOpen(site.key) ? <ExpandMoreIcon fontSize="small" /> : <ChevronRightIcon fontSize="small" />}
                🏢 {site.siteName} ({site.count})
              </Typography>
              <Divider sx={{ mt: 0.5 }} />
            </Grid>
            {isOpen(site.key) && site.floors.map((f) => (
              <Fragment key={f.key}>
                <Grid item xs={12}>
                  <Typography
                    variant="subtitle2" color="text.secondary"
                    onClick={() => toggle(f.key)}
                    sx={{ pl: 2, display: 'flex', alignItems: 'center', gap: 0.5, cursor: 'pointer', userSelect: 'none' }}
                  >
                    {isOpen(f.key) ? <ExpandMoreIcon fontSize="small" /> : <ChevronRightIcon fontSize="small" />}
                    {f.label} ({f.items.length})
                  </Typography>
                </Grid>
                {isOpen(f.key) && f.items.map((sw) => (
          <Grid item xs={12} sm={6} md={4} key={sw.id}>
            <Card>
              <CardActionArea onClick={() => navigate(`/switches/${sw.id}`)}>
                <CardContent>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                    {sw.kind === 'SD_RED' ? <LanIcon color="secondary" /> : <RouterIcon color="primary" />}
                    <Typography variant="h6" sx={{ flex: 1 }}>{sw.hostname}</Typography>
                    {sw.kind === 'SD_RED' && <Chip size="small" color="secondary" label="SD-RED" />}
                  </Box>
                  <Typography variant="body2" color="text.secondary">
                    {sw.vendor} {sw.model}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    {sw.managementIp}
                  </Typography>
                  <Box sx={{ mt: 1, display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                    <Chip size="small" label={`${sw._count?.ports ?? sw.portCount} Ports`} />
                    {sw.rack?.name && <Chip size="small" label={sw.rack.name} variant="outlined" />}
                    {sw.rack?.room?.name && <Chip size="small" label={sw.rack.room.name} variant="outlined" />}
                    {reach[sw.id] && (
                      <Chip
                        size="small"
                        color={reach[sw.id].reachable ? 'success' : 'error'}
                        label={reach[sw.id].reachable
                          ? `erreichbar${reach[sw.id].latencyMs != null ? ` (${reach[sw.id].latencyMs} ms)` : ''}`
                          : 'nicht erreichbar'}
                      />
                    )}
                  </Box>
                </CardContent>
              </CardActionArea>
              <Box sx={{ display: 'flex', justifyContent: 'flex-end', px: 1, pb: 1, gap: 0.25 }}>
                <Tooltip title="QR-Etikett">
                  <IconButton
                    size="small"
                    onClick={() => setQr({ title: `QR-Etikett – ${sw.hostname}`, labels: [switchLabel(sw)] })}
                  >
                    <QrCode2Icon fontSize="small" />
                  </IconButton>
                </Tooltip>
                {canWrite && (
                  <Tooltip title="Bearbeiten">
                    <IconButton size="small" onClick={() => openEdit(sw)}>
                      <EditIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                )}
                {canDelete && (
                  <Tooltip title="Löschen">
                    <IconButton
                      size="small"
                      color="error"
                      onClick={() => { setDeleteError(undefined); setToDelete(sw); }}
                    >
                      <DeleteIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                )}
              </Box>
            </Card>
          </Grid>
                ))}
              </Fragment>
            ))}
          </Fragment>
        ))}
      </Grid>

      <SwitchFormDialog
        open={editing !== null}
        value={editingSwitch}
        onClose={() => setEditing(null)}
      />

      <ConfirmDialog
        open={toDelete !== null}
        title="Netzwerkknoten löschen"
        message={
          toDelete
            ? `Netzwerkknoten „${toDelete.hostname}" mit ${toDelete._count?.ports ?? toDelete.portCount} Ports wirklich löschen? ` +
              'Alle Ports und deren Verbindungen werden mit entfernt.'
            : ''
        }
        destructive
        confirmLabel="Löschen"
        loading={deleteMutation.isPending}
        error={deleteError}
        onConfirm={async () => { if (toDelete) await deleteMutation.mutateAsync(toDelete.id); }}
        onCancel={() => setToDelete(null)}
      />

      <QrLabelsDialog
        open={qr !== null}
        title={qr?.title ?? ''}
        labels={qr?.labels ?? []}
        onClose={() => setQr(null)}
      />
    </Box>
  );
}

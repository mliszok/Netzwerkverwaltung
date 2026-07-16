import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  Box, Button, Card, CardActionArea, CardContent, Chip, Drawer, IconButton, LinearProgress, Stack,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tooltip, Typography,
} from '@mui/material';
import RouterIcon from '@mui/icons-material/Router';
import LanIcon from '@mui/icons-material/Lan';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import QrCode2Icon from '@mui/icons-material/QrCode2';
import NetworkPingIcon from '@mui/icons-material/NetworkPing';
import VisibilityIcon from '@mui/icons-material/Visibility';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import CloseIcon from '@mui/icons-material/Close';
import { api } from '../api/client';
import { useRole } from '../lib/useRole';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { SwitchFormDialog } from '../components/SwitchFormDialog';
import { QrLabelsDialog, type QrLabel } from '../components/QrLabelsDialog';
import { LocationFilter, useSiteFilter } from '../components/LocationFilter';
import { TableSearch, matchesSearch } from '../components/TableSearch';
import { errorMessage } from '../lib/format';
import { matchesSite } from '../lib/location';
import { usePersistentState } from '../lib/usePersistentState';
import type { ReachabilityResult, SwitchModel } from '../types';

const switchLabel = (sw: SwitchModel): QrLabel => ({
  id: sw.id,
  title: sw.hostname,
  sub: [[sw.vendor, sw.model].filter(Boolean).join(' '), sw.managementIp].filter(Boolean).join(' · '),
  path: `/switches/${sw.id}`,
});

function InfoRow({ label, value }: { label: string; value?: string | null }) {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
      <Typography variant="body2" color="text.secondary">{label}</Typography>
      <Typography variant="body2" sx={{ textAlign: 'right' }}>{value || '–'}</Typography>
    </Box>
  );
}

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
  const [preview, setPreview] = useState<SwitchModel | null>(null);
  // Ergebnis des Erreichbarkeits-Checks (TCP), je Switch-ID.
  const [reach, setReach] = useState<Record<number, ReachabilityResult>>({});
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

  const filtered = (data ?? [])
    .filter((sw) => matchesSite(sw.rack?.room, siteId))
    .filter((sw) => matchesSearch(search, [
      sw.hostname, sw.vendor, sw.model, sw.managementIp, sw.serialNumber,
      sw.rack?.name, sw.rack?.room?.name,
    ]));

  const locationText = (sw: SwitchModel) => [
    sw.rack?.room?.floor?.building?.site?.name,
    sw.rack?.room?.floor?.building?.name,
    sw.rack?.room?.name,
  ].filter(Boolean).join(' / ');

  return (
    <Box>
      <Box sx={{ display: 'flex', flexDirection: { xs: 'column', xl: 'row' }, alignItems: { xs: 'stretch', xl: 'flex-start' }, justifyContent: 'space-between', gap: 1.5, mb: 2 }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="h5">Netzwerkknoten</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
            {filtered.length} von {data?.length ?? 0} Einträgen
          </Typography>
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <TableSearch value={search} onChange={setSearch} placeholder="Hostname, IP, Modell …" />
          <LocationFilter siteId={siteId} onChange={setSiteId} />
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

      <TableContainer component={Card} sx={{ display: { xs: 'none', md: 'block' }, maxHeight: 'calc(100vh - 210px)' }}>
        <Table stickyHeader size="small" aria-label="Netzwerkknoten">
          <TableHead>
            <TableRow>
              <TableCell>Status</TableCell>
              <TableCell>Hostname</TableCell>
              <TableCell>Management-IP</TableCell>
              <TableCell>Modell</TableCell>
              <TableCell>Standort / Raum</TableCell>
              <TableCell>Rack</TableCell>
              <TableCell align="right">Ports</TableCell>
              <TableCell align="right">Aktionen</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {filtered.map((sw) => (
              <TableRow
                key={sw.id}
                hover
                selected={preview?.id === sw.id}
                onClick={() => setPreview(sw)}
                sx={{ cursor: 'pointer' }}
              >
                <TableCell>
                  <Chip
                    size="small"
                    color={reach[sw.id]?.reachable === false ? 'error' : reach[sw.id]?.reachable ? 'success' : 'default'}
                    label={reach[sw.id]?.reachable === false ? 'Offline' : reach[sw.id]?.reachable ? 'Online' : 'Ungeprüft'}
                    variant={reach[sw.id] ? 'filled' : 'outlined'}
                  />
                </TableCell>
                <TableCell>
                  <Stack direction="row" spacing={1} alignItems="center">
                    {sw.kind === 'SD_RED' ? <LanIcon fontSize="small" color="secondary" /> : <RouterIcon fontSize="small" color="primary" />}
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>{sw.hostname}</Typography>
                  </Stack>
                </TableCell>
                <TableCell>{sw.managementIp ?? '–'}</TableCell>
                <TableCell>{[sw.vendor, sw.model].filter(Boolean).join(' ') || '–'}</TableCell>
                <TableCell>{locationText(sw) || '–'}</TableCell>
                <TableCell>{sw.rack?.name ?? '–'}</TableCell>
                <TableCell align="right">{sw._count?.ports ?? sw.portCount}</TableCell>
                <TableCell align="right" onClick={(event) => event.stopPropagation()}>
                  <Tooltip title="Schnellansicht">
                    <IconButton size="small" onClick={() => setPreview(sw)}><VisibilityIcon fontSize="small" /></IconButton>
                  </Tooltip>
                  <Tooltip title="Details öffnen">
                    <IconButton size="small" onClick={() => navigate(`/switches/${sw.id}`)}><OpenInNewIcon fontSize="small" /></IconButton>
                  </Tooltip>
                  {canWrite && (
                    <Tooltip title="Bearbeiten">
                      <IconButton size="small" onClick={() => openEdit(sw)}><EditIcon fontSize="small" /></IconButton>
                    </Tooltip>
                  )}
                  {canDelete && (
                    <Tooltip title="Löschen">
                      <IconButton size="small" color="error" onClick={() => { setDeleteError(undefined); setToDelete(sw); }}>
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  )}
                </TableCell>
              </TableRow>
            ))}
            {filtered.length === 0 && (
              <TableRow>
                <TableCell colSpan={8} align="center" sx={{ py: 6, color: 'text.secondary' }}>
                  Keine Netzwerkknoten für die aktuellen Filter.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>

      <Stack spacing={1.5} sx={{ display: { xs: 'flex', md: 'none' } }}>
        {filtered.map((sw) => (
          <Card key={sw.id}>
            <CardActionArea onClick={() => navigate(`/switches/${sw.id}`)}>
              <CardContent>
                <Stack direction="row" alignItems="center" spacing={1}>
                  {sw.kind === 'SD_RED' ? <LanIcon color="secondary" /> : <RouterIcon color="primary" />}
                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography sx={{ fontWeight: 600 }} noWrap>{sw.hostname}</Typography>
                    <Typography variant="body2" color="text.secondary" noWrap>
                      {sw.managementIp ?? 'Keine Management-IP'} · {sw.rack?.name ?? 'Kein Rack'}
                    </Typography>
                  </Box>
                  <Chip size="small" label={`${sw._count?.ports ?? sw.portCount} Ports`} />
                </Stack>
              </CardContent>
            </CardActionArea>
          </Card>
        ))}
        {filtered.length === 0 && <Typography color="text.secondary">Keine Netzwerkknoten für die aktuellen Filter.</Typography>}
      </Stack>

      <Drawer
        anchor="right"
        open={preview !== null}
        onClose={() => setPreview(null)}
        sx={(theme) => ({ zIndex: theme.zIndex.drawer + 2 })}
        PaperProps={{ sx: { bgcolor: 'background.paper' } }}
      >
        <Box sx={{ width: { xs: '100vw', sm: 380 }, maxWidth: '100vw', p: 2.5, boxSizing: 'border-box' }}>
          {preview && (
            <Stack spacing={2}>
              <Stack direction="row" alignItems="center" spacing={1}>
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Typography variant="h6" noWrap>{preview.hostname}</Typography>
                  <Typography variant="caption" color="text.secondary">Schnellansicht</Typography>
                </Box>
                <IconButton aria-label="Schnellansicht schließen" onClick={() => setPreview(null)}><CloseIcon /></IconButton>
              </Stack>
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                <Chip
                  size="small"
                  color={reach[preview.id]?.reachable === false ? 'error' : reach[preview.id]?.reachable ? 'success' : 'default'}
                  label={reach[preview.id]?.reachable === false ? 'Offline' : reach[preview.id]?.reachable ? 'Online' : 'Ungeprüft'}
                />
                {preview.kind === 'SD_RED' && <Chip size="small" color="secondary" label="SD-RED" />}
                <Chip size="small" variant="outlined" label={`${preview._count?.ports ?? preview.portCount} Ports`} />
              </Stack>
              <Box>
                <Typography variant="subtitle2" gutterBottom>Allgemein</Typography>
                <Stack spacing={0.75}>
                  <InfoRow label="Management-IP" value={preview.managementIp} />
                  <InfoRow label="Modell" value={[preview.vendor, preview.model].filter(Boolean).join(' ')} />
                  <InfoRow label="Seriennummer" value={preview.serialNumber} />
                  <InfoRow label="Rack" value={preview.rack?.name} />
                  <InfoRow label="Standort" value={locationText(preview)} />
                </Stack>
              </Box>
              <Button variant="contained" startIcon={<OpenInNewIcon />} onClick={() => navigate(`/switches/${preview.id}`)}>
                Vollständige Details
              </Button>
              <Button startIcon={<QrCode2Icon />} onClick={() => setQr({ title: `QR-Etikett – ${preview.hostname}`, labels: [switchLabel(preview)] })}>
                QR-Etikett
              </Button>
              {canWrite && <Button startIcon={<EditIcon />} onClick={() => openEdit(preview)}>Bearbeiten</Button>}
            </Stack>
          )}
        </Box>
      </Drawer>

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

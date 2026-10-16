import { Fragment, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  LinearProgress,
  MenuItem,
  Stack,
  Tab,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import HubIcon from '@mui/icons-material/Hub';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import RadarIcon from '@mui/icons-material/Radar';
import { api } from '../api/client';
import { queryKeys } from '../api/queries';
import { useRole } from '../lib/useRole';
import { ScrollTable } from '../components/ScrollTable';
import { FormDialog } from '../components/FormDialog';
import { TopologyGraphView } from '../components/TopologyGraphView';
import { PageHeader } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { EmptyState } from '../components/EmptyState';
import { EntityLink } from '../components/EntityLink';
import { errorMessage, formatDateTime } from '../lib/format';
import type { NeighborLink, SwitchModel, TopologyDrift, TopologyGraph, TopologyScan } from '../types';

import { discoveryLabel, discoveryPortName as normName, isDiscovered } from '../lib/discovery';

type View = 'table' | 'graph' | 'drift';
const VIEWS: View[] = ['table', 'graph', 'drift'];

/**
 * Bestätigt einen erkannten LLDP-Nachbarn als Uplink. Lokaler und Nachbar-Port
 * werden – sofern automatisch erkannt – vorbelegt, lassen sich aber manuell
 * wählen, falls der per LLDP gemeldete Portname nicht zum gepflegten Port passt.
 */
function ConfirmUplinkDialog({
  link,
  onClose,
  onConfirmed,
}: {
  link: NeighborLink;
  onClose: () => void;
  onConfirmed: () => void;
}) {
  const { data: localSw } = useQuery({
    queryKey: queryKeys.switches.detail(link.localSwitchId),
    queryFn: async () => (await api.get<SwitchModel>(`/switches/${link.localSwitchId}`)).data,
  });
  const { data: remoteSw } = useQuery({
    queryKey: queryKeys.switches.detail(link.matchedSwitchId),
    queryFn: async () => (await api.get<SwitchModel>(`/switches/${link.matchedSwitchId}`)).data,
    enabled: link.matchedSwitchId != null,
  });

  const [localPortId, setLocalPortId] = useState('');
  const [remotePortId, setRemotePortId] = useState('');
  const [portsEdited, setPortsEdited] = useState(false);
  const [error, setError] = useState<string>();

  // Lokalen Port vorbelegen: erkannte Zuordnung oder Treffer nach Portname.
  useEffect(() => {
    if (localPortId) return;
    if (link.localPortId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Vorbelegung, sobald die Portliste des Netzwerkgerätes geladen ist
      setLocalPortId(String(link.localPortId));
      return;
    }
    const hits = localSw?.ports?.filter((p) => normName(p.name) === normName(link.localPortName)) ?? [];
    if (hits.length === 1) setLocalPortId(String(hits[0].id));
  }, [localSw, link, localPortId]);

  // Nachbar-Port vorbelegen: Treffer nach gemeldeter Port-ID.
  useEffect(() => {
    if (remotePortId) return;
    const hits = remoteSw?.ports?.filter((p) => normName(p.name) === normName(link.remotePortId)) ?? [];
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Vorbelegung, sobald die Portliste des Netzwerkgerätes geladen ist
    if (hits.length === 1) setRemotePortId(String(hits[0].id));
  }, [remoteSw, link, remotePortId]);

  const mutation = useMutation({
    mutationFn: async () => {
      await api.post('/topology/links/confirm', {
        neighborLinkId: link.id,
        localPortId: localPortId ? Number(localPortId) : undefined,
        remotePortId: remotePortId ? Number(remotePortId) : undefined,
      });
    },
    onSuccess: onConfirmed,
    onError: (e) => setError(errorMessage(e)),
  });

  const localPorts = localSw?.ports ?? [];
  const remotePorts = remoteSw?.ports ?? [];

  return (
    <FormDialog
      open
      title="Uplink bestätigen"
      dirty={portsEdited}
      submitLabel="Übernehmen"
      onCancel={onClose}
      loading={mutation.isPending}
      error={error}
      onSubmit={async () => {
        setError(undefined);
        if (!localPortId) {
          setError('Bitte einen lokalen Port wählen.');
          return;
        }
        if (!remotePortId) {
          setError('Bitte einen Nachbar-Port wählen.');
          return;
        }
        if (localPortId === remotePortId) {
          setError('Lokaler und Nachbar-Port dürfen nicht identisch sein.');
          return;
        }
        try {
          await mutation.mutateAsync();
        } catch {
          /* Meldung steht in error */
        }
      }}
    >
      <Stack spacing={2} sx={{ mt: 1 }}>
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
          }}
        >
          {link.localSwitch?.hostname ?? `#${link.localSwitchId}`} ↔ {link.matchedSwitch?.hostname ?? '?'}
          {(!localPortId || !remotePortId) && (link.localPortName || link.remotePortId)
            ? ' – Ports konnten nicht automatisch zugeordnet werden, bitte prüfen.'
            : ''}
        </Typography>
        <TextField
          select
          required
          fullWidth
          label={`Lokaler Port (${link.localSwitch?.hostname ?? ''})`}
          helperText={link.localPortName ? `${discoveryLabel(link.source ?? 'LLDP')} meldet: ${link.localPortName}` : undefined}
          value={localPorts.some((p) => String(p.id) === localPortId) ? localPortId : ''}
          onChange={(e) => { setLocalPortId(e.target.value); setPortsEdited(true); }}
        >
          {localPorts.length === 0 && (
            <MenuItem value="" disabled>
              Keine Ports gepflegt
            </MenuItem>
          )}
          {localPorts.map((p) => (
            <MenuItem key={p.id} value={String(p.id)}>
              {p.name}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          select
          required
          fullWidth
          label={`Nachbar-Port (${link.matchedSwitch?.hostname ?? ''})`}
          helperText={link.remotePortId ? `${discoveryLabel(link.source ?? 'LLDP')} meldet: ${link.remotePortId}` : undefined}
          value={remotePorts.some((p) => String(p.id) === remotePortId) ? remotePortId : ''}
          onChange={(e) => { setRemotePortId(e.target.value); setPortsEdited(true); }}
        >
          {remotePorts.length === 0 && (
            <MenuItem value="" disabled>
              Keine Ports gepflegt
            </MenuItem>
          )}
          {remotePorts.map((p) => (
            <MenuItem key={p.id} value={String(p.id)}>
              {p.name}
            </MenuItem>
          ))}
        </TextField>
      </Stack>
    </FormDialog>
  );
}

const matchChip: Record<
  NeighborLink['matchState'],
  { label: string; color: 'success' | 'warning' | 'error' | 'default' }
> = {
  MATCHED: { label: 'Zugeordnet', color: 'success' },
  AMBIGUOUS: { label: 'Mehrdeutig', color: 'warning' },
  UNKNOWN_DEVICE: { label: 'Unbekannt', color: 'default' },
  CONFLICT: { label: 'Konflikt', color: 'error' },
};

export function Topology() {
  const { canWrite } = useRole();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [scanId, setScanId] = useState<number | null>(null);
  const [actionError, setActionError] = useState<string>();
  const [confirmLink, setConfirmLink] = useState<NeighborLink | null>(null);

  // Ansicht in der URL (?view=table|graph|drift) – verlinkbar, Zurück-Navigation funktioniert.
  const rawView = params.get('view');
  const view: View = VIEWS.includes(rawView as View) ? (rawView as View) : 'table';
  const setView = (v: View) =>
    setParams(
      (p) => {
        if (v === 'table') p.delete('view');
        else p.set('view', v);
        return p;
      },
      { replace: true },
    );

  // Letzte Scans – der jüngste wird angezeigt, sofern nicht manuell gewählt.
  const scansQ = useQuery({
    queryKey: queryKeys.topology.scans,
    queryFn: async () => (await api.get<TopologyScan[]>('/topology/scans')).data,
    refetchInterval: (q) => q.state.data?.some((s) => s.status === 'RUNNING') ? 2000 : 15000,
  });
  const scans = scansQ.data;
  const activeScanId = scanId ?? scans?.[0]?.id ?? null;

  const scanQ = useQuery({
    queryKey: queryKeys.topology.scan(activeScanId),
    queryFn: async () => (await api.get<TopologyScan>(`/topology/scan/${activeScanId}`)).data,
    enabled: activeScanId != null,
    refetchInterval: (q) => q.state.data?.status === 'RUNNING' ? 2000 : false,
  });
  const scan = scanQ.data;

  const graphQ = useQuery({
    queryKey: queryKeys.topology.links,
    queryFn: async () => (await api.get<TopologyGraph>('/topology/links')).data,
  });
  const graph = graphQ.data;

  const driftQ = useQuery({
    queryKey: queryKeys.topology.drift,
    queryFn: async () => (await api.get<TopologyDrift>('/topology/drift')).data,
    enabled: view === 'drift',
  });

  const invalidateTopology = async (withScan = true) => {
    await Promise.all([
      withScan ? qc.invalidateQueries({ queryKey: queryKeys.topology.scans }) : Promise.resolve(),
      qc.invalidateQueries({ queryKey: queryKeys.topology.links }),
      qc.invalidateQueries({ queryKey: queryKeys.topology.drift }),
    ]);
  };

  const scanMutation = useMutation({
    mutationFn: async () => (await api.post<TopologyScan>('/topology/scan')).data,
    onSuccess: async (s) => {
      setScanId(s.id);
      setActionError(undefined);
      await invalidateTopology();
    },
    onError: (e) => setActionError(errorMessage(e)),
  });

  const onConfirmed = async () => {
    setActionError(undefined);
    setConfirmLink(null);
    await qc.invalidateQueries({ queryKey: queryKeys.topology.scan(activeScanId) });
    await invalidateTopology(false);
  };

  const dismissMutation = useMutation({
    mutationFn: async (neighborLinkId: number) => {
      await api.post('/topology/links/dismiss', { neighborLinkId });
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: queryKeys.topology.scan(activeScanId) });
    },
    onError: (e) => setActionError(errorMessage(e)),
  });

  const switchName = (id: number) => graph?.nodes.find((n) => n.id === id)?.hostname ?? `#${id}`;
  const links = useMemo(() => scan?.links ?? [], [scan]);

  // Erkannte Nachbarschaften nach lokalem Switch gruppieren; innerhalb nach
  // Portnummer (numerisch, soweit ableitbar) sortieren.
  const groups = useMemo(() => {
    const portSortKey = (l: NeighborLink) => {
      const digits = (l.localPort?.name ?? l.localPortName ?? '').replace(/\D+/g, '');
      return digits ? Number(digits) : Number.MAX_SAFE_INTEGER;
    };
    const map = new Map<number, { id: number; hostname: string; rows: NeighborLink[] }>();
    for (const l of links) {
      const g = map.get(l.localSwitchId) ?? {
        id: l.localSwitchId,
        hostname: l.localSwitch?.hostname ?? switchName(l.localSwitchId),
        rows: [],
      };
      g.rows.push(l);
      map.set(l.localSwitchId, g);
    }
    for (const g of map.values()) g.rows.sort((a, b) => portSortKey(a) - portSortKey(b) || a.id - b.id);
    return [...map.values()].sort((a, b) => a.hostname.localeCompare(b.hostname));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [links, graph]);
  const colSpan = canWrite ? 6 : 5;

  return (
    <Box>
      <PageHeader
        title="Topologie"
        icon={<HubIcon />}
        subtitle="Switch-zu-Switch-Uplinks – per SNMP mit LLDP/CDP erkannt oder manuell gepflegt"
        actions={
          canWrite && (
            <Button
              variant="contained"
              startIcon={<RadarIcon />}
              disabled={scanMutation.isPending || scans?.some((s) => s.status === 'RUNNING')}
              onClick={() => scanMutation.mutate()}
            >
              {scanMutation.isPending ? 'Scan läuft…' : 'Topologie scannen'}
            </Button>
          )
        }
      />

      <Alert severity="info" sx={{ mb: 2 }}>
        Der Scan fragt per SNMP mit LLDP/CDP die Nachbarschaftstabellen aller Switche mit hinterlegten SNMP-Zugangsdaten ab.
        Erkannte Switch-zu-Switch-Uplinks werden hier zur Bestätigung vorgeschlagen – Patchfelder und Datendosen sind
        über LLDP/CDP nicht sichtbar und bleiben manuell gepflegt.
      </Alert>

      {actionError && (
        <Alert severity="error" role="alert" sx={{ mb: 2 }} onClose={() => setActionError(undefined)}>
          {actionError}
        </Alert>
      )}
      {scanQ.error && <Alert severity="error" sx={{ mb: 2 }}>{errorMessage(scanQ.error)} <Button onClick={() => void scanQ.refetch()}>Scan erneut laden</Button></Alert>}
      {scanMutation.isPending && <LinearProgress sx={{ mb: 2 }} aria-label="Scan läuft" />}

      <Tabs value={view} onChange={(_, v) => setView(v)} sx={{ mb: 2 }} aria-label="Ansicht">
        <Tab value="table" label="Tabelle" />
        <Tab value="graph" label="Graph" />
        <Tab value="drift" label="Soll/Ist" />
      </Tabs>

      {view === 'graph' && (
        <Card>
          <CardContent>
            <Typography variant="h6" component="h2" gutterBottom>
              Netzwerk-Graph
            </Typography>
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
                mb: 2,
              }}
            >
              Bestätigte Switch-zu-Switch-Uplinks. Animierte Kanten stammen aus LLDP/CDP, graue aus manueller Pflege. Knoten
              per Doppelklick öffnen.
            </Typography>
            <QueryState query={graphQ} inline>
              {(g) => <TopologyGraphView graph={g} />}
            </QueryState>
          </CardContent>
        </Card>
      )}

      {view === 'drift' && (
        <QueryState query={driftQ}>
          {(drift) =>
            !drift.scan ? (
              <Alert severity="info">
                Noch kein Topologie-Scan vorhanden. Bitte zuerst einen Scan starten, um Soll und Ist vergleichen zu
                können.
              </Alert>
            ) : (
              <Stack spacing={3}>
                <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
                  <Chip color="success" icon={<CheckIcon />} label={`${drift.inSync} bestätigt`} />
                  <Chip
                    color={drift.undocumented.length ? 'warning' : 'default'}
                    label={`${drift.undocumented.length} nicht dokumentiert`}
                  />
                  <Chip
                    color={drift.missing.length ? 'error' : 'default'}
                    label={`${drift.missing.length} im Scan fehlend`}
                  />
                  <Chip variant="outlined" label={`${drift.unknownNeighbors.length} fremde Nachbarn`} />
                  <Box sx={{ flex: 1 }} />
                  <Chip
                    size="small"
                    variant="outlined"
                    label={`Vollständig erfasst: ${drift.coverage.switchesScanned} Switche`}
                  />
                  <Chip
                    size="small"
                    variant="outlined"
                    label={`dokumentierte Uplinks: ${drift.coverage.documentedUplinks}`}
                  />
                </Stack>
                {drift.scan.startedAt && (
                  <Typography
                    variant="caption"
                    sx={{
                      color: 'text.secondary',
                    }}
                  >
                    Grundlage: Scan vom {formatDateTime(drift.scan.startedAt)} · Status {drift.scan.status}
                    {drift.coverage.uncoveredUplinks > 0
                      ? ` · ${drift.coverage.uncoveredUplinks} Uplink(s) mangels Scandaten nicht bewertbar`
                      : ''}
                  </Typography>
                )}
                {drift.coverage.errors.length > 0 && (
                  <Alert severity="warning">
                    {drift.coverage.errors.map((e) => `${e.hostname}: ${e.error}`).join(' · ')}
                  </Alert>
                )}

                {/* Erkannt, aber nicht (oder anders) dokumentiert */}
                <Card>
                  <CardContent>
                    <Typography variant="h6" component="h2" gutterBottom>
                      Erkannt, aber nicht dokumentiert
                    </Typography>
                    <Typography
                      variant="body2"
                      sx={{
                        color: 'text.secondary',
                        mb: 2,
                      }}
                    >
                      Der Scan hat diese Switch-Verbindungen gefunden, sie sind aber (noch) nicht als Uplink gepflegt.
                      Übernehmen im Tab „Tabelle".
                    </Typography>
                    {drift.undocumented.length === 0 ? (
                      <EmptyState
                        compact
                        title="Keine Abweichungen"
                        description="Alle erkannten Verbindungen sind dokumentiert."
                      />
                    ) : (
                      <ScrollTable size="small">
                        <TableHead>
                          <TableRow>
                            <TableCell>Switch</TableCell>
                            <TableCell>Lokaler Port</TableCell>
                            <TableCell>Nachbar (erkannt)</TableCell>
                            <TableCell>Status</TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {drift.undocumented.map((u) => (
                            <TableRow key={u.neighborLinkId} hover>
                              <TableCell>
                                <EntityLink to={`/switches/${u.localSwitchId}`}>{u.localSwitch}</EntityLink>
                              </TableCell>
                              <TableCell>{u.localPortName ?? '–'}</TableCell>
                              <TableCell>
                                <EntityLink to={`/switches/${u.remoteSwitchId}`}>{u.remoteSwitch}</EntityLink>
                              </TableCell>
                              <TableCell>
                                {u.kind === 'MISMATCH' ? (
                                  <Tooltip title={`Dokumentiert ist stattdessen: ${u.documentedRemoteSwitch ?? '?'}`}>
                                    <Chip size="small" color="error" label="Abweichend" />
                                  </Tooltip>
                                ) : (
                                  <Chip size="small" color="warning" label="Nicht dokumentiert" />
                                )}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </ScrollTable>
                    )}
                  </CardContent>
                </Card>

                {/* Dokumentiert, aber im Scan nicht bestätigt */}
                <Card>
                  <CardContent>
                    <Typography variant="h6" component="h2" gutterBottom>
                      Dokumentiert, aber im Scan nicht bestätigt
                    </Typography>
                    <Typography
                      variant="body2"
                      sx={{
                        color: 'text.secondary',
                        mb: 2,
                      }}
                    >
                      Diese gepflegten Uplinks wurden vom letzten Scan nicht mehr gesehen, obwohl mindestens ein Ende
                      erreichbar war – möglicher Kabelabbau oder Umzug.
                    </Typography>
                    {drift.missing.length === 0 ? (
                      <EmptyState
                        compact
                        title="Keine fehlenden Uplinks"
                        description="Alle dokumentierten Uplinks wurden bestätigt (oder mangels Scandaten nicht bewertet)."
                      />
                    ) : (
                      <ScrollTable size="small">
                        <TableHead>
                          <TableRow>
                            <TableCell>Switch A</TableCell>
                            <TableCell>Port A</TableCell>
                            <TableCell>Switch B</TableCell>
                            <TableCell>Port B</TableCell>
                            <TableCell>Gescannt</TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {drift.missing.map((m, i) => (
                            <TableRow key={i} hover>
                              <TableCell>
                                <EntityLink to={`/switches/${m.aSwitchId}`}>{m.aSwitch}</EntityLink>
                              </TableCell>
                              <TableCell>{m.aPortName}</TableCell>
                              <TableCell>
                                <EntityLink to={`/switches/${m.bSwitchId}`}>{m.bSwitch}</EntityLink>
                              </TableCell>
                              <TableCell>{m.bPortName}</TableCell>
                              <TableCell>
                                <Stack direction="row" spacing={0.5}>
                                  {m.aScanned && <Chip size="small" variant="outlined" label="A" />}
                                  {m.bScanned && <Chip size="small" variant="outlined" label="B" />}
                                </Stack>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </ScrollTable>
                    )}
                  </CardContent>
                </Card>

                {/* Fremde Nachbarn ohne bekannten Switch */}
                {drift.unknownNeighbors.length > 0 && (
                  <Card>
                    <CardContent>
                      <Typography variant="h6" component="h2" gutterBottom>
                        Fremde Nachbarn
                      </Typography>
                      <Typography
                        variant="body2"
                        sx={{
                          color: 'text.secondary',
                          mb: 2,
                        }}
                      >
                        Per LLDP/CDP gemeldete Geräte, die keinem gepflegten Switch zugeordnet werden konnten (z. B. Access
                        Points, Telefone oder noch nicht erfasste Switche).
                      </Typography>
                      <ScrollTable size="small">
                        <TableHead>
                          <TableRow>
                            <TableCell>Switch</TableCell>
                            <TableCell>Lokaler Port</TableCell>
                            <TableCell>Gemeldeter Name</TableCell>
                            <TableCell>IP</TableCell>
                            <TableCell>Nachbar-Port</TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {drift.unknownNeighbors.map((n) => (
                            <TableRow key={n.neighborLinkId} hover>
                              <TableCell>
                                <EntityLink to={`/switches/${n.localSwitchId}`}>{n.localSwitch}</EntityLink>
                              </TableCell>
                              <TableCell>{n.localPortName ?? '–'}</TableCell>
                              <TableCell>{n.remoteSysName ?? '?'}</TableCell>
                              <TableCell>{n.remoteMgmtIp ?? '–'}</TableCell>
                              <TableCell>{n.remotePortId ?? '–'}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </ScrollTable>
                    </CardContent>
                  </Card>
                )}
              </Stack>
            )
          }
        </QueryState>
      )}

      {view === 'table' && (
        <>
          {/* Ergebnis des letzten Scans */}
          <Card sx={{ mb: 3 }}>
            <CardContent>
              <Typography variant="h6" component="h2" gutterBottom>
                Erkannte Nachbarschaften
              </Typography>
              <QueryState query={scansQ} inline>
                {() => (
                  <>
                    {scan?.summary && (
                      <Stack direction="row" spacing={1} sx={{ mb: 1, flexWrap: 'wrap', gap: 1 }}>
                        <Chip size="small" label={`Switche gescannt: ${scan.summary.switchesScanned}`} />
                        <Chip size="small" label={`Nachbarn gefunden: ${scan.summary.linksFound}`} />
                        <Chip
                          size="small"
                          color={scan.status === 'FAILED' ? 'error' : 'success'}
                          label={`Status: ${scan.status}`}
                        />
                        {scan.finishedAt && (
                          <Chip size="small" variant="outlined" label={formatDateTime(scan.finishedAt)} />
                        )}
                        {/* Zeitgesteuerte Läufe kenntlich machen – sie erscheinen ohne Zutun in der Liste. */}
                        {scan.summary.automatic && <Chip size="small" variant="outlined" label="automatisch" />}
                      </Stack>
                    )}
                    {scan?.summary?.errors?.length ? (
                      <Alert severity="warning" sx={{ mb: 2 }}>
                        {scan.summary.errors.map((e) => `${e.hostname}: ${e.error}`).join(' · ')}
                      </Alert>
                    ) : null}

                    {links.length === 0 ? (
                      <EmptyState
                        compact
                        icon={<RadarIcon fontSize="inherit" />}
                        title="Keine Nachbarschaften"
                        description={
                          activeScanId == null
                            ? 'Noch kein Scan durchgeführt. Voraussetzung sind SNMP-Zugangsdaten an den Switches.'
                            : 'Der letzte Scan hat keine LLDP-/CDP-Nachbarn gemeldet.'
                        }
                        action={
                          canWrite && (
                            <Button
                              variant="contained"
                              startIcon={<RadarIcon />}
                              disabled={scanMutation.isPending}
                              onClick={() => scanMutation.mutate()}
                            >
                              Topologie scannen
                            </Button>
                          )
                        }
                      />
                    ) : (
                      <ScrollTable size="small" aria-label="Erkannte Nachbarschaften">
                        <TableHead>
                          <TableRow>
                            <TableCell>Lokaler Port</TableCell>
                            <TableCell>Nachbar</TableCell>
                            <TableCell>Nachbar-Port</TableCell>
                            <TableCell>Erkennung</TableCell>
                            <TableCell>Zuordnung</TableCell>
                            {canWrite && <TableCell align="right">Aktion</TableCell>}
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {groups.map((g) => {
                            const open = g.rows.filter((r) => r.reviewState !== 'CONFIRMED').length;
                            const confirmed = g.rows.length - open;
                            return (
                              <Fragment key={g.id}>
                                <TableRow>
                                  <TableCell colSpan={colSpan} sx={{ bgcolor: 'action.hover', fontWeight: 600 }}>
                                    <EntityLink to={`/switches/${g.id}`} fontWeight={600}>
                                      {g.hostname}
                                    </EntityLink>
                                    <Typography
                                      component="span"
                                      variant="caption"
                                      sx={{
                                        color: 'text.secondary',
                                        ml: 1,
                                        fontWeight: 400,
                                      }}
                                    >
                                      {open} offen · {confirmed} übernommen
                                    </Typography>
                                  </TableCell>
                                </TableRow>
                                {g.rows.map((l) => {
                                  const isConfirmed = l.reviewState === 'CONFIRMED';
                                  const chip = matchChip[l.matchState];
                                  const canConfirm = l.matchState === 'MATCHED';
                                  const confirmHint =
                                    l.matchState !== 'MATCHED'
                                      ? 'Gegenstelle keinem bekannten Switch zugeordnet'
                                      : 'Als Uplink übernehmen – Ports prüfen/auswählen';
                                  return (
                                    <TableRow
                                      key={l.id}
                                      hover
                                      sx={isConfirmed ? { '& > td': { color: 'text.disabled' } } : undefined}
                                    >
                                      <TableCell>{l.localPort?.name ?? l.localPortName ?? '–'}</TableCell>
                                      <TableCell>
                                        {l.matchedSwitch ? (
                                          <EntityLink to={`/switches/${l.matchedSwitch.id}`}>
                                            {l.matchedSwitch.hostname}
                                          </EntityLink>
                                        ) : (
                                          (l.remoteSysName ?? l.remoteChassisId ?? '?')
                                        )}
                                        {l.remoteMgmtIp && (
                                          <Typography
                                            variant="caption"
                                            sx={{
                                              display: 'block',
                                              color: 'text.secondary',
                                            }}
                                          >
                                            {l.remoteMgmtIp}
                                          </Typography>
                                        )}
                                      </TableCell>
                                      <TableCell>{l.remotePortId ?? '–'}</TableCell>
                                      <TableCell><Chip size="small" variant="outlined" label={discoveryLabel(l.source ?? 'LLDP')} /></TableCell>
                                      <TableCell>
                                        {isConfirmed ? (
                                          <Chip size="small" color="success" icon={<CheckIcon />} label="Übernommen" />
                                        ) : (
                                          <Chip size="small" color={chip.color} label={chip.label} />
                                        )}
                                      </TableCell>
                                      {canWrite && (
                                        <TableCell align="right">
                                          <Stack
                                            direction="row"
                                            spacing={1}
                                            sx={{
                                              justifyContent: 'flex-end',
                                            }}
                                          >
                                            {!isConfirmed && (
                                              <Tooltip title={confirmHint}>
                                                <span>
                                                  <Button
                                                    size="small"
                                                    variant="outlined"
                                                    startIcon={<CheckIcon />}
                                                    disabled={!canConfirm}
                                                    onClick={() => {
                                                      setActionError(undefined);
                                                      setConfirmLink(l);
                                                    }}
                                                  >
                                                    Übernehmen
                                                  </Button>
                                                </span>
                                              </Tooltip>
                                            )}
                                            <Tooltip
                                              title={
                                                isConfirmed
                                                  ? 'Aus der Liste entfernen (Uplink bleibt am Port bestehen)'
                                                  : 'Vorschlag verwerfen'
                                              }
                                            >
                                              <span>
                                                <Button
                                                  size="small"
                                                  color="inherit"
                                                  startIcon={<CloseIcon />}
                                                  disabled={dismissMutation.isPending}
                                                  onClick={() => dismissMutation.mutate(l.id)}
                                                >
                                                  {isConfirmed ? 'Entfernen' : 'Verwerfen'}
                                                </Button>
                                              </span>
                                            </Tooltip>
                                          </Stack>
                                        </TableCell>
                                      )}
                                    </TableRow>
                                  );
                                })}
                              </Fragment>
                            );
                          })}
                        </TableBody>
                      </ScrollTable>
                    )}
                  </>
                )}
              </QueryState>
            </CardContent>
          </Card>

          {/* Bestätigte Uplinks */}
          <Card>
            <CardContent>
              <Typography variant="h6" component="h2" gutterBottom>
                Bestätigte Uplinks
              </Typography>
              <QueryState query={graphQ} inline>
                {(g) =>
                  g.edges.length === 0 ? (
                    <EmptyState
                      compact
                      title="Noch keine bestätigten Verbindungen"
                      description="Uplinks entstehen durch Übernehmen eines Scan-Vorschlags oder manuell im Port-Drawer eines Netzwerkgerätes."
                    />
                  ) : (
                    <ScrollTable size="small" aria-label="Bestätigte Uplinks">
                      <TableHead>
                        <TableRow>
                          <TableCell>Switch A</TableCell>
                          <TableCell>Port A</TableCell>
                          <TableCell>Switch B</TableCell>
                          <TableCell>Port B</TableCell>
                          <TableCell>Quelle</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {g.edges.map((e, i) => (
                          <TableRow key={i} hover>
                            <TableCell>
                              <EntityLink to={`/switches/${e.aSwitchId}`}>{switchName(e.aSwitchId)}</EntityLink>
                            </TableCell>
                            <TableCell>{e.aPort}</TableCell>
                            <TableCell>
                              <EntityLink to={`/switches/${e.bSwitchId}`}>{switchName(e.bSwitchId)}</EntityLink>
                            </TableCell>
                            <TableCell>{e.bPort}</TableCell>
                            <TableCell>
                              {isDiscovered(e.source) ? (
                                <Chip size="small" label={discoveryLabel(e.source)} color="info" />
                              ) : (
                                <Chip size="small" label="manuell" variant="outlined" />
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </ScrollTable>
                  )
                }
              </QueryState>
            </CardContent>
          </Card>
        </>
      )}

      {confirmLink && (
        <ConfirmUplinkDialog link={confirmLink} onClose={() => setConfirmLink(null)} onConfirmed={onConfirmed} />
      )}
    </Box>
  );
}

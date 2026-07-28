import { Fragment, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Box, Button, Card, CardContent, Chip, LinearProgress, MenuItem, Stack, Tab, Table, TableBody,
  TableCell, TableHead, TableRow, Tabs, TextField, Tooltip, Typography,
} from '@mui/material';
import { ScrollTable } from '../components/ScrollTable';
import HubIcon from '@mui/icons-material/Hub';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import RadarIcon from '@mui/icons-material/Radar';
import { api } from '../api/client';
import { useRole } from '../lib/useRole';
import { FormDialog } from '../components/FormDialog';
import { TopologyGraphView } from '../components/TopologyGraphView';
import { errorMessage } from '../lib/format';
import type { NeighborLink, SwitchModel, TopologyDrift, TopologyGraph, TopologyScan } from '../types';

const normName = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

/**
 * Bestätigt einen erkannten LLDP-Nachbarn als Uplink. Lokaler und Nachbar-Port
 * werden – sofern automatisch erkannt – vorbelegt, lassen sich aber manuell
 * wählen, falls der per LLDP gemeldete Portname nicht zum gepflegten Port passt.
 */
function ConfirmUplinkDialog({
  link, onClose, onConfirmed,
}: { link: NeighborLink; onClose: () => void; onConfirmed: () => void }) {
  const { data: localSw } = useQuery({
    queryKey: ['switch', link.localSwitchId],
    queryFn: async () => (await api.get<SwitchModel>(`/switches/${link.localSwitchId}`)).data,
  });
  const { data: remoteSw } = useQuery({
    queryKey: ['switch', link.matchedSwitchId],
    queryFn: async () => (await api.get<SwitchModel>(`/switches/${link.matchedSwitchId}`)).data,
    enabled: link.matchedSwitchId != null,
  });

  const [localPortId, setLocalPortId] = useState('');
  const [remotePortId, setRemotePortId] = useState('');
  const [error, setError] = useState<string>();

  // Lokalen Port vorbelegen: erkannte Zuordnung oder Treffer nach Portname.
  useEffect(() => {
    if (localPortId) return;
    if (link.localPortId) { setLocalPortId(String(link.localPortId)); return; }
    const hit = localSw?.ports?.find((p) => normName(p.name) === normName(link.localPortName));
    if (hit) setLocalPortId(String(hit.id));
  }, [localSw, link, localPortId]);

  // Nachbar-Port vorbelegen: Treffer nach gemeldeter Port-ID.
  useEffect(() => {
    if (remotePortId) return;
    const hit = remoteSw?.ports?.find((p) => normName(p.name) === normName(link.remotePortId));
    if (hit) setRemotePortId(String(hit.id));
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
      submitLabel="Übernehmen"
      onCancel={onClose}
      loading={mutation.isPending}
      error={error}
      onSubmit={async () => {
        setError(undefined);
        if (!localPortId) { setError('Bitte einen lokalen Port wählen.'); return; }
        if (!remotePortId) { setError('Bitte einen Nachbar-Port wählen.'); return; }
        if (localPortId === remotePortId) { setError('Lokaler und Nachbar-Port dürfen nicht identisch sein.'); return; }
        await mutation.mutateAsync();
      }}
    >
      <Stack spacing={2} sx={{ mt: 1 }}>
        <Typography variant="body2" color="text.secondary">
          {(link.localSwitch?.hostname ?? `#${link.localSwitchId}`)} ↔ {(link.matchedSwitch?.hostname ?? '?')}
          {link.localPortId == null && (link.localPortName || link.remotePortId)
            ? ' – Ports konnten nicht automatisch zugeordnet werden, bitte prüfen.'
            : ''}
        </Typography>
        <TextField select required fullWidth
          label={`Lokaler Port (${link.localSwitch?.hostname ?? ''})`}
          helperText={link.localPortName ? `LLDP meldet: ${link.localPortName}` : undefined}
          value={localPorts.some((p) => String(p.id) === localPortId) ? localPortId : ''}
          onChange={(e) => setLocalPortId(e.target.value)}>
          {localPorts.length === 0 && <MenuItem value="" disabled>Keine Ports gepflegt</MenuItem>}
          {localPorts.map((p) => <MenuItem key={p.id} value={String(p.id)}>{p.name}</MenuItem>)}
        </TextField>
        <TextField select required fullWidth
          label={`Nachbar-Port (${link.matchedSwitch?.hostname ?? ''})`}
          helperText={link.remotePortId ? `LLDP meldet: ${link.remotePortId}` : undefined}
          value={remotePorts.some((p) => String(p.id) === remotePortId) ? remotePortId : ''}
          onChange={(e) => setRemotePortId(e.target.value)}>
          {remotePorts.length === 0 && <MenuItem value="" disabled>Keine Ports gepflegt</MenuItem>}
          {remotePorts.map((p) => <MenuItem key={p.id} value={String(p.id)}>{p.name}</MenuItem>)}
        </TextField>
      </Stack>
    </FormDialog>
  );
}

const matchChip: Record<NeighborLink['matchState'], { label: string; color: 'success' | 'warning' | 'error' | 'default' }> = {
  MATCHED: { label: 'Zugeordnet', color: 'success' },
  AMBIGUOUS: { label: 'Mehrdeutig', color: 'warning' },
  UNKNOWN_DEVICE: { label: 'Unbekannt', color: 'default' },
  CONFLICT: { label: 'Konflikt', color: 'error' },
};

export function Topology() {
  const { canWrite } = useRole();
  const qc = useQueryClient();
  const [scanId, setScanId] = useState<number | null>(null);
  const [actionError, setActionError] = useState<string>();
  const [confirmLink, setConfirmLink] = useState<NeighborLink | null>(null);
  const [view, setView] = useState<'table' | 'graph' | 'drift'>('table');

  // Letzte Scans – der jüngste wird angezeigt, sofern nicht manuell gewählt.
  const { data: scans } = useQuery({
    queryKey: ['topology-scans'],
    queryFn: async () => (await api.get<TopologyScan[]>('/topology/scans')).data,
  });
  const activeScanId = scanId ?? scans?.[0]?.id ?? null;

  const { data: scan } = useQuery({
    queryKey: ['topology-scan', activeScanId],
    queryFn: async () => (await api.get<TopologyScan>(`/topology/scan/${activeScanId}`)).data,
    enabled: activeScanId != null,
  });

  const { data: graph } = useQuery({
    queryKey: ['topology-links'],
    queryFn: async () => (await api.get<TopologyGraph>('/topology/links')).data,
  });

  const { data: drift } = useQuery({
    queryKey: ['topology-drift'],
    queryFn: async () => (await api.get<TopologyDrift>('/topology/drift')).data,
    enabled: view === 'drift',
  });

  const scanMutation = useMutation({
    mutationFn: async () => (await api.post<TopologyScan>('/topology/scan')).data,
    onSuccess: async (s) => {
      setScanId(s.id);
      setActionError(undefined);
      await qc.invalidateQueries({ queryKey: ['topology-scans'] });
      await qc.invalidateQueries({ queryKey: ['topology-links'] });
      await qc.invalidateQueries({ queryKey: ['topology-drift'] });
    },
    onError: (e) => setActionError(errorMessage(e)),
  });

  const onConfirmed = async () => {
    setActionError(undefined);
    setConfirmLink(null);
    await qc.invalidateQueries({ queryKey: ['topology-scan', activeScanId] });
    await qc.invalidateQueries({ queryKey: ['topology-links'] });
    await qc.invalidateQueries({ queryKey: ['topology-drift'] });
  };

  const dismissMutation = useMutation({
    mutationFn: async (neighborLinkId: number) => { await api.post('/topology/links/dismiss', { neighborLinkId }); },
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['topology-scan', activeScanId] }); },
    onError: (e) => setActionError(errorMessage(e)),
  });

  const switchName = (id: number) => graph?.nodes.find((n) => n.id === id)?.hostname ?? `#${id}`;
  const links = scan?.links ?? [];

  // Erkannte Nachbarschaften nach lokalem Switch gruppieren; innerhalb nach
  // Portnummer (numerisch, soweit ableitbar) sortieren.
  const portSortKey = (l: NeighborLink) => {
    const digits = (l.localPort?.name ?? l.localPortName ?? '').replace(/\D+/g, '');
    return digits ? Number(digits) : Number.MAX_SAFE_INTEGER;
  };
  const groups = (() => {
    const map = new Map<number, { hostname: string; rows: NeighborLink[] }>();
    for (const l of links) {
      const g = map.get(l.localSwitchId)
        ?? { hostname: l.localSwitch?.hostname ?? switchName(l.localSwitchId), rows: [] };
      g.rows.push(l);
      map.set(l.localSwitchId, g);
    }
    for (const g of map.values()) g.rows.sort((a, b) => portSortKey(a) - portSortKey(b) || a.id - b.id);
    return [...map.values()].sort((a, b) => a.hostname.localeCompare(b.hostname));
  })();
  const colSpan = canWrite ? 5 : 4;

  return (
    <Box>
      <Stack direction={{ xs: 'column', sm: 'row' }} alignItems={{ xs: 'stretch', sm: 'center' }}
        spacing={2} sx={{ mb: 2, flexWrap: 'wrap' }}>
        <HubIcon />
        <Typography variant="h5">Topologie</Typography>
        <Box sx={{ flex: 1 }} />
        {canWrite && (
          <Button variant="contained" startIcon={<RadarIcon />} disabled={scanMutation.isPending}
            onClick={() => scanMutation.mutate()}>
            {scanMutation.isPending ? 'Scan läuft…' : 'Topologie scannen'}
          </Button>
        )}
      </Stack>

      <Alert severity="info" sx={{ mb: 2 }}>
        Der Scan fragt per SNMP/LLDP die Nachbarschaftstabellen aller Switche mit hinterlegten
        SNMP-Zugangsdaten ab. Erkannte Switch-zu-Switch-Uplinks werden hier zur Bestätigung
        vorgeschlagen – Patchfelder und Datendosen sind über LLDP nicht sichtbar und bleiben manuell gepflegt.
      </Alert>

      {actionError && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setActionError(undefined)}>{actionError}</Alert>}
      {scanMutation.isPending && <LinearProgress sx={{ mb: 2 }} />}

      <Tabs value={view} onChange={(_, v) => setView(v)} sx={{ mb: 2 }}>
        <Tab value="table" label="Tabelle" />
        <Tab value="graph" label="Graph" />
        <Tab value="drift" label="Soll/Ist" />
      </Tabs>

      {view === 'graph' && (
        <Card>
          <CardContent>
            <Typography variant="h6" gutterBottom>Netzwerk-Graph</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              Bestätigte Switch-zu-Switch-Uplinks. Animierte Kanten stammen aus LLDP, graue aus
              manueller Pflege. Knoten anklicken öffnet den Netzwerkknoten.
            </Typography>
            {graph ? <TopologyGraphView graph={graph} /> : <LinearProgress />}
          </CardContent>
        </Card>
      )}

      {view === 'drift' && (
        <Stack spacing={3}>
          {!drift ? <LinearProgress /> : !drift.scan ? (
            <Alert severity="info">
              Noch kein Topologie-Scan vorhanden. Bitte zuerst einen Scan starten, um Soll und Ist
              vergleichen zu können.
            </Alert>
          ) : (<>
            <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
              <Chip color="success" icon={<CheckIcon />} label={`${drift.inSync} bestätigt`} />
              <Chip color={drift.undocumented.length ? 'warning' : 'default'}
                label={`${drift.undocumented.length} nicht dokumentiert`} />
              <Chip color={drift.missing.length ? 'error' : 'default'}
                label={`${drift.missing.length} im Scan fehlend`} />
              <Chip variant="outlined" label={`${drift.unknownNeighbors.length} fremde Nachbarn`} />
              <Box sx={{ flex: 1 }} />
              <Chip size="small" variant="outlined"
                label={`Switche mit Daten: ${drift.coverage.switchesScanned}`} />
              <Chip size="small" variant="outlined"
                label={`dokumentierte Uplinks: ${drift.coverage.documentedUplinks}`} />
            </Stack>
            {drift.scan.startedAt && (
              <Typography variant="caption" color="text.secondary">
                Grundlage: Scan vom {new Date(drift.scan.startedAt).toLocaleString()} · Status {drift.scan.status}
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
                <Typography variant="h6" gutterBottom>Erkannt, aber nicht dokumentiert</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  Der Scan hat diese Switch-Verbindungen gefunden, sie sind aber (noch) nicht als
                  Uplink gepflegt. Übernehmen im Tab „Tabelle".
                </Typography>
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
                    {drift.undocumented.length === 0 && (
                      <TableRow><TableCell colSpan={4}>Keine Abweichungen – alle erkannten Verbindungen sind dokumentiert.</TableCell></TableRow>
                    )}
                    {drift.undocumented.map((u) => (
                      <TableRow key={u.neighborLinkId} hover>
                        <TableCell>{u.localSwitch}</TableCell>
                        <TableCell>{u.localPortName ?? '–'}</TableCell>
                        <TableCell>{u.remoteSwitch}</TableCell>
                        <TableCell>
                          {u.kind === 'MISMATCH'
                            ? <Tooltip title={`Dokumentiert ist stattdessen: ${u.documentedRemoteSwitch ?? '?'}`}>
                                <Chip size="small" color="error" label="Abweichend" />
                              </Tooltip>
                            : <Chip size="small" color="warning" label="Nicht dokumentiert" />}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </ScrollTable>
              </CardContent>
            </Card>

            {/* Dokumentiert, aber im Scan nicht bestätigt */}
            <Card>
              <CardContent>
                <Typography variant="h6" gutterBottom>Dokumentiert, aber im Scan nicht bestätigt</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  Diese gepflegten Uplinks wurden vom letzten Scan nicht mehr gesehen, obwohl mindestens
                  ein Ende erreichbar war – möglicher Kabelabbau oder Umzug.
                </Typography>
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
                    {drift.missing.length === 0 && (
                      <TableRow><TableCell colSpan={5}>Keine – alle dokumentierten Uplinks wurden bestätigt (oder mangels Scandaten nicht bewertet).</TableCell></TableRow>
                    )}
                    {drift.missing.map((m, i) => (
                      <TableRow key={i} hover>
                        <TableCell>{m.aSwitch}</TableCell>
                        <TableCell>{m.aPortName}</TableCell>
                        <TableCell>{m.bSwitch}</TableCell>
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
              </CardContent>
            </Card>

            {/* Fremde Nachbarn ohne bekannten Switch */}
            {drift.unknownNeighbors.length > 0 && (
              <Card>
                <CardContent>
                  <Typography variant="h6" gutterBottom>Fremde Nachbarn</Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                    Per LLDP gemeldete Geräte, die keinem gepflegten Switch zugeordnet werden konnten
                    (z. B. Access Points, Telefone oder noch nicht erfasste Switche).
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
                          <TableCell>{n.localSwitch}</TableCell>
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
          </>)}
        </Stack>
      )}

      {view === 'table' && (<>
      {/* Ergebnis des letzten Scans */}
      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Typography variant="h6" gutterBottom>Erkannte Nachbarschaften</Typography>
          {scan?.summary && (
            <Stack direction="row" spacing={1} sx={{ mb: 1, flexWrap: 'wrap', gap: 1 }}>
              <Chip size="small" label={`Switche gescannt: ${scan.summary.switchesScanned}`} />
              <Chip size="small" label={`Nachbarn gefunden: ${scan.summary.linksFound}`} />
              <Chip size="small" color={scan.status === 'FAILED' ? 'error' : 'success'} label={`Status: ${scan.status}`} />
              {scan.finishedAt && <Chip size="small" variant="outlined" label={new Date(scan.finishedAt).toLocaleString()} />}
            </Stack>
          )}
          {scan?.summary?.errors?.length ? (
            <Alert severity="warning" sx={{ mb: 2 }}>
              {scan.summary.errors.map((e) => `${e.hostname}: ${e.error}`).join(' · ')}
            </Alert>
          ) : null}

          <ScrollTable size="small">
            <TableHead>
              <TableRow>
                <TableCell>Lokaler Port</TableCell>
                <TableCell>Nachbar</TableCell>
                <TableCell>Nachbar-Port</TableCell>
                <TableCell>Zuordnung</TableCell>
                {canWrite && <TableCell align="right">Aktion</TableCell>}
              </TableRow>
            </TableHead>
            <TableBody>
              {links.length === 0 && (
                <TableRow><TableCell colSpan={colSpan}>Keine Nachbarschaften – bitte einen Scan starten.</TableCell></TableRow>
              )}
              {groups.map((g) => {
                const open = g.rows.filter((r) => r.reviewState !== 'CONFIRMED').length;
                const confirmed = g.rows.length - open;
                return (
                  <Fragment key={g.hostname}>
                    <TableRow>
                      <TableCell colSpan={colSpan} sx={{ bgcolor: 'action.hover', fontWeight: 600 }}>
                        {g.hostname}
                        <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 1, fontWeight: 400 }}>
                          {open} offen · {confirmed} übernommen
                        </Typography>
                      </TableCell>
                    </TableRow>
                    {g.rows.map((l) => {
                      const isConfirmed = l.reviewState === 'CONFIRMED';
                      const chip = matchChip[l.matchState];
                      const canConfirm = l.matchState === 'MATCHED';
                      const confirmHint = l.matchState !== 'MATCHED'
                        ? 'Gegenstelle keinem bekannten Switch zugeordnet'
                        : 'Als Uplink übernehmen – Ports prüfen/auswählen';
                      return (
                        <TableRow key={l.id} hover sx={isConfirmed ? { '& > td': { color: 'text.disabled' } } : undefined}>
                          <TableCell>{l.localPort?.name ?? l.localPortName ?? '–'}</TableCell>
                          <TableCell>
                            {l.matchedSwitch?.hostname ?? l.remoteSysName ?? l.remoteChassisId ?? '?'}
                            {l.remoteMgmtIp && <Typography variant="caption" display="block" color="text.secondary">{l.remoteMgmtIp}</Typography>}
                          </TableCell>
                          <TableCell>{l.remotePortId ?? '–'}</TableCell>
                          <TableCell>
                            {isConfirmed
                              ? <Chip size="small" color="success" icon={<CheckIcon />} label="Übernommen" />
                              : <Chip size="small" color={chip.color} label={chip.label} />}
                          </TableCell>
                          {canWrite && (
                            <TableCell align="right">
                              <Stack direction="row" spacing={1} justifyContent="flex-end">
                                {!isConfirmed && (
                                  <Tooltip title={confirmHint}>
                                    <span>
                                      <Button size="small" variant="outlined" startIcon={<CheckIcon />} disabled={!canConfirm}
                                        onClick={() => { setActionError(undefined); setConfirmLink(l); }}>Übernehmen</Button>
                                    </span>
                                  </Tooltip>
                                )}
                                <Tooltip title={isConfirmed ? 'Aus der Liste entfernen (Uplink bleibt am Port bestehen)' : 'Vorschlag verwerfen'}>
                                  <span>
                                    <Button size="small" color="inherit" startIcon={<CloseIcon />} disabled={dismissMutation.isPending}
                                      onClick={() => dismissMutation.mutate(l.id)}>{isConfirmed ? 'Entfernen' : 'Verwerfen'}</Button>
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
        </CardContent>
      </Card>

      {/* Bestätigte Uplinks */}
      <Card>
        <CardContent>
          <Typography variant="h6" gutterBottom>Bestätigte Uplinks</Typography>
          <ScrollTable size="small">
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
              {(graph?.edges.length ?? 0) === 0 && (
                <TableRow><TableCell colSpan={5}>Noch keine bestätigten Verbindungen.</TableCell></TableRow>
              )}
              {graph?.edges.map((e, i) => (
                <TableRow key={i} hover>
                  <TableCell>{switchName(e.aSwitchId)}</TableCell>
                  <TableCell>{e.aPort}</TableCell>
                  <TableCell>{switchName(e.bSwitchId)}</TableCell>
                  <TableCell>{e.bPort}</TableCell>
                  <TableCell>{e.source === 'LLDP' ? <Chip size="small" label="LLDP" color="info" /> : <Chip size="small" label="manuell" variant="outlined" />}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </ScrollTable>
        </CardContent>
      </Card>
      </>)}

      {confirmLink && (
        <ConfirmUplinkDialog
          link={confirmLink}
          onClose={() => setConfirmLink(null)}
          onConfirmed={onConfirmed}
        />
      )}
    </Box>
  );
}

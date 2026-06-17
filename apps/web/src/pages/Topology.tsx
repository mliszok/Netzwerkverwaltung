import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Box, Button, Card, CardContent, Chip, LinearProgress, Stack, Table, TableBody,
  TableCell, TableHead, TableRow, Tooltip, Typography,
} from '@mui/material';
import HubIcon from '@mui/icons-material/Hub';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import RadarIcon from '@mui/icons-material/Radar';
import { api } from '../api/client';
import { useAuth } from '../store/auth';
import { errorMessage } from '../lib/format';
import type { NeighborLink, TopologyGraph, TopologyScan } from '../types';

const matchChip: Record<NeighborLink['matchState'], { label: string; color: 'success' | 'warning' | 'error' | 'default' }> = {
  MATCHED: { label: 'Zugeordnet', color: 'success' },
  AMBIGUOUS: { label: 'Mehrdeutig', color: 'warning' },
  UNKNOWN_DEVICE: { label: 'Unbekannt', color: 'default' },
  CONFLICT: { label: 'Konflikt', color: 'error' },
};

export function Topology() {
  const role = useAuth((s) => s.user?.role);
  const canWrite = role === 'ADMIN' || role === 'TECHNICIAN';
  const qc = useQueryClient();
  const [scanId, setScanId] = useState<number | null>(null);
  const [actionError, setActionError] = useState<string>();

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

  const scanMutation = useMutation({
    mutationFn: async () => (await api.post<TopologyScan>('/topology/scan')).data,
    onSuccess: async (s) => {
      setScanId(s.id);
      setActionError(undefined);
      await qc.invalidateQueries({ queryKey: ['topology-scans'] });
      await qc.invalidateQueries({ queryKey: ['topology-links'] });
    },
    onError: (e) => setActionError(errorMessage(e)),
  });

  const confirmMutation = useMutation({
    mutationFn: async (neighborLinkId: number) => { await api.post('/topology/links/confirm', { neighborLinkId }); },
    onSuccess: async () => {
      setActionError(undefined);
      await qc.invalidateQueries({ queryKey: ['topology-scan', activeScanId] });
      await qc.invalidateQueries({ queryKey: ['topology-links'] });
    },
    onError: (e) => setActionError(errorMessage(e)),
  });

  const dismissMutation = useMutation({
    mutationFn: async (neighborLinkId: number) => { await api.post('/topology/links/dismiss', { neighborLinkId }); },
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['topology-scan', activeScanId] }); },
    onError: (e) => setActionError(errorMessage(e)),
  });

  const switchName = (id: number) => graph?.nodes.find((n) => n.id === id)?.hostname ?? `#${id}`;
  const links = scan?.links ?? [];

  return (
    <Box>
      <Stack direction="row" alignItems="center" spacing={2} sx={{ mb: 2 }}>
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

          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Lokaler Switch</TableCell>
                <TableCell>Lokaler Port</TableCell>
                <TableCell>Nachbar</TableCell>
                <TableCell>Nachbar-Port</TableCell>
                <TableCell>Zuordnung</TableCell>
                {canWrite && <TableCell align="right">Aktion</TableCell>}
              </TableRow>
            </TableHead>
            <TableBody>
              {links.length === 0 && (
                <TableRow><TableCell colSpan={canWrite ? 6 : 5}>Keine Nachbarschaften – bitte einen Scan starten.</TableCell></TableRow>
              )}
              {links.map((l) => {
                const chip = matchChip[l.matchState];
                const canConfirm = l.matchState === 'MATCHED' && (l.localPortId != null || l.localPortName != null);
                const confirmHint = l.matchState !== 'MATCHED'
                  ? 'Gegenstelle keinem bekannten Switch zugeordnet'
                  : l.localPortId == null ? 'Lokaler Port nicht automatisch erkannt' : 'Als Uplink übernehmen';
                return (
                  <TableRow key={l.id} hover>
                    <TableCell>{l.localSwitch?.hostname ?? switchName(l.localSwitchId)}</TableCell>
                    <TableCell>{l.localPort?.name ?? l.localPortName ?? '–'}</TableCell>
                    <TableCell>
                      {l.matchedSwitch?.hostname ?? l.remoteSysName ?? l.remoteChassisId ?? '?'}
                      {l.remoteMgmtIp && <Typography variant="caption" display="block" color="text.secondary">{l.remoteMgmtIp}</Typography>}
                    </TableCell>
                    <TableCell>{l.remotePortId ?? '–'}</TableCell>
                    <TableCell><Chip size="small" color={chip.color} label={chip.label} /></TableCell>
                    {canWrite && (
                      <TableCell align="right">
                        <Stack direction="row" spacing={1} justifyContent="flex-end">
                          <Tooltip title={confirmHint}>
                            <span>
                              <Button size="small" variant="outlined" startIcon={<CheckIcon />} disabled={!canConfirm || confirmMutation.isPending}
                                onClick={() => confirmMutation.mutate(l.id)}>Übernehmen</Button>
                            </span>
                          </Tooltip>
                          <Tooltip title="Vorschlag verwerfen">
                            <span>
                              <Button size="small" color="inherit" startIcon={<CloseIcon />} disabled={dismissMutation.isPending}
                                onClick={() => dismissMutation.mutate(l.id)}>Verwerfen</Button>
                            </span>
                          </Tooltip>
                        </Stack>
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Bestätigte Uplinks */}
      <Card>
        <CardContent>
          <Typography variant="h6" gutterBottom>Bestätigte Uplinks</Typography>
          <Table size="small">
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
          </Table>
        </CardContent>
      </Card>
    </Box>
  );
}

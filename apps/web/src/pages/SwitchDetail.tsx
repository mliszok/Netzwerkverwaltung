import { useMemo, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Box, Button, Card, CardContent, Chip, Divider, Drawer, FormControl, FormControlLabel,
  IconButton, InputLabel, LinearProgress, MenuItem, Select, Stack, Switch, Tooltip, Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import LinkOffIcon from '@mui/icons-material/LinkOff';
import { api } from '../api/client';
import { portStatusColor, portStatusLabel } from '../theme';
import { useAuth } from '../store/auth';
import { errorMessage, vlanText } from '../lib/format';
import { ExportMenu } from '../components/ExportMenu';
import { ConnectionChain, type ChainStep } from '../components/ConnectionChain';
import { SnmpConfigCard } from '../components/SnmpConfigCard';
import type { Device, Outlet, PatchPanel, Port, SwitchModel, Vlan } from '../types';

// WAN-/Uplink-Port einer SD-RED (Name beginnt mit "WAN").
function isWanPort(port: Port): boolean {
  return port.name.startsWith('WAN');
}

// SFP-/Glasfaser-Port (Slot statt Kupfer-RJ45).
function isSfpPort(port: Port): boolean {
  return port.medium === 'SFP';
}

// Akzentfarbe zur Hervorhebung der SFP-Ports.
const SFP_ACCENT = '#f5a623';

function PortCell({ port, onClick }: { port: Port; onClick: () => void }) {
  const color = portStatusColor[port.status];
  const sfp = isSfpPort(port);
  const tooltip = (
    <Box sx={{ p: 0.5 }}>
      <Typography variant="subtitle2">{port.name}</Typography>
      <Typography variant="caption" display="block">Status: {portStatusLabel[port.status]}</Typography>
      <Typography variant="caption" display="block">Anschluss: {sfp ? 'SFP (Glasfaser/DAC)' : 'Kupfer (RJ45)'}</Typography>
      <Typography variant="caption" display="block">VLAN: {vlanText(port) || '-'}</Typography>
      <Typography variant="caption" display="block">Beschreibung: {port.description ?? '-'}</Typography>
      <Typography variant="caption" display="block">Patchfeld: {port.patchPanelPort ? `${port.patchPanelPort.patchPanel?.name ?? ''}:${port.patchPanelPort.number}` : '-'}</Typography>
      <Typography variant="caption" display="block">Dose: {port.patchPanelPort?.outlet?.label ?? '-'}</Typography>
    </Box>
  );
  // Kurzlabel aus dem Namen: Gi1/0/24 -> 24, LAN3 -> 3, WAN -> WAN.
  const trailing = port.name.match(/(\d+)$/);
  const num = trailing ? trailing[1] : port.name.slice(0, 3);
  return (
    <Tooltip title={tooltip} arrow>
      <Box
        onClick={onClick}
        sx={{
          position: 'relative',
          width: 38, height: 38, borderRadius: 1, bgcolor: color, color: '#fff', cursor: 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 600,
          // SFP-Ports: amberfarbener, gestrichelter Rahmen statt des dezenten Standardrahmens.
          border: sfp ? `2px dashed ${SFP_ACCENT}` : '2px solid rgba(255,255,255,0.15)',
          transition: 'transform .1s',
          '&:hover': { transform: 'scale(1.12)', boxShadow: 3 },
          // Kleiner Eck-Punkt als zusätzlicher SFP-Indikator.
          ...(sfp && {
            '&::after': {
              content: '""', position: 'absolute', top: 2, right: 2,
              width: 6, height: 6, borderRadius: '50%', bgcolor: SFP_ACCENT,
              boxShadow: '0 0 0 1px rgba(0,0,0,0.35)',
            },
          }),
        }}
      >
        {num}
      </Box>
    </Tooltip>
  );
}

export function SwitchDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const role = useAuth((s) => s.user?.role);
  const canEdit = role === 'ADMIN' || role === 'TECHNICIAN';
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const { data: sw, isLoading } = useQuery({
    queryKey: ['switch', id],
    queryFn: async () => (await api.get<SwitchModel>(`/switches/${id}`)).data,
  });
  const { data: vlans } = useQuery({
    queryKey: ['vlans'],
    queryFn: async () => (await api.get<Vlan[]>('/vlans')).data,
  });

  const updatePort = useMutation({
    mutationFn: async ({ portId, body }: { portId: number; body: Partial<Port> & { taggedVlanIds?: number[] } }) =>
      (await api.patch(`/ports/${portId}`, body)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['switch', id] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  // Ports in Spalten zu je 2 (oben ungerade, unten gerade) wie auf echter Hardware.
  // Sonderports werden mit Abstand abgesetzt: SD-RED -> LAN/WAN, Switch -> Kupfer/SFP.
  const portGroups = useMemo(() => {
    const ports = sw?.ports ?? [];
    const toColumns = (ps: Port[]) => {
      const cols: Port[][] = [];
      for (let i = 0; i < ps.length; i += 2) cols.push(ps.slice(i, i + 2));
      return cols;
    };
    if (sw?.kind === 'SD_RED') {
      const lan = ports.filter((p) => !isWanPort(p));
      const wan = ports.filter((p) => isWanPort(p));
      return [toColumns(lan), toColumns(wan)].filter((g) => g.length > 0);
    }
    // Klassischer Switch: Kupfer-Ports zuerst, SFP-Ports als abgesetzte Gruppe.
    const copper = ports.filter((p) => !isSfpPort(p));
    const sfp = ports.filter((p) => isSfpPort(p));
    return [toColumns(copper), toColumns(sfp)].filter((g) => g.length > 0);
  }, [sw]);

  const selected = sw?.ports?.find((p) => p.id === selectedId) ?? null;

  if (isLoading || !sw) return <LinearProgress />;

  const chain: ChainStep[] = selected ? buildChain(selected, sw, navigate) : [];

  return (
    <Box>
      <Stack direction="row" alignItems="center" sx={{ mb: 0.5 }}>
        <Typography variant="h5">{sw.hostname}</Typography>
        <Box sx={{ flex: 1 }} />
        <ExportMenu
          basePath={`/export/switches/${id}/ports`}
          baseName={`portliste-${sw.hostname}`}
          label="Portliste exportieren"
        />
      </Stack>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        {sw.vendor} {sw.model} · {sw.managementIp} · SN {sw.serialNumber ?? '-'} · FW {sw.firmware ?? '-'}
        {sw.rack ? ` · Rack ${sw.rack.name}` : ''}
      </Typography>

      {/* SNMP-Zugangsdaten für die automatische Topologieerkennung.
          Eine SD-RED hat kein lokales SNMP/LLDP -> Karte ausblenden. */}
      {sw.kind !== 'SD_RED' && <SnmpConfigCard switchId={sw.id} canEdit={canEdit} />}

      {/* Grafische Switchansicht */}
      <Card sx={{ mb: 2, bgcolor: 'background.default' }}>
        <CardContent>
          <Box sx={{ display: 'flex', gap: 0.7, overflowX: 'auto', p: 1, bgcolor: '#1b1f27', borderRadius: 2 }}>
            {portGroups.map((group, gi) => (
              <Box
                key={gi}
                sx={{
                  display: 'flex',
                  gap: 0.7,
                  // Abstand zwischen LAN- und WAN-Gruppe (durch Trennlinie hervorgehoben).
                  ...(gi > 0 && { ml: 2, pl: 2, borderLeft: '1px dashed rgba(255,255,255,0.25)' }),
                }}
              >
                {group.map((col, i) => (
                  <Box key={i} sx={{ display: 'flex', flexDirection: 'column', gap: 0.7 }}>
                    {col.map((p) => (
                      <PortCell key={p.id} port={p} onClick={() => setSelectedId(p.id)} />
                    ))}
                  </Box>
                ))}
              </Box>
            ))}
          </Box>
          {/* Legende */}
          <Stack direction="row" spacing={1} sx={{ mt: 2, flexWrap: 'wrap' }}>
            {Object.entries(portStatusLabel).map(([k, label]) => (
              <Chip key={k} size="small" label={label} sx={{ bgcolor: portStatusColor[k], color: '#fff' }} />
            ))}
            {sw.ports?.some(isSfpPort) && (
              <Chip
                size="small"
                label="SFP-Port"
                variant="outlined"
                sx={{ border: `2px dashed ${SFP_ACCENT}`, color: SFP_ACCENT }}
              />
            )}
          </Stack>
        </CardContent>
      </Card>

      {/* Detail-Panel als Drawer */}
      <Drawer anchor="right" open={!!selected} onClose={() => setSelectedId(null)}>
        <Box sx={{ width: 420, p: 3, height: '100%', overflowY: 'auto', boxSizing: 'border-box' }}>
          {selected && (
            <>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
                <Typography variant="h6">Port {selected.name}</Typography>
                <IconButton onClick={() => setSelectedId(null)}><CloseIcon /></IconButton>
              </Box>

              <Stack spacing={2} sx={{ mb: 3 }}>
                {canEdit ? (
                  <>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      <Typography variant="body2" color="text.secondary">Status:</Typography>
                      <Chip
                        size="small"
                        label={portStatusLabel[selected.status]}
                        sx={{ bgcolor: portStatusColor[selected.status], color: '#fff' }}
                      />
                      <Typography variant="caption" color="text.secondary">(automatisch)</Typography>
                    </Box>
                    {/* Bei der SD-RED dürfen nur die WAN-Ports als Uplink markiert werden. */}
                    {(sw.kind !== 'SD_RED' || isWanPort(selected)) && (
                      <FormControlLabel
                        control={(
                          <Switch
                            checked={selected.mode === 'TRUNK'}
                            onChange={(e) => updatePort.mutate({
                              portId: selected.id,
                              body: { mode: (e.target.checked ? 'TRUNK' : 'ACCESS') as Port['mode'] },
                            })}
                          />
                        )}
                        label="Als Trunk/Uplink"
                      />
                    )}
                    {/* Anschlussart nur beim klassischen Switch umschaltbar (SD-RED hat keine SFP-Slots). */}
                    {sw.kind !== 'SD_RED' && (
                      <FormControlLabel
                        control={(
                          <Switch
                            checked={isSfpPort(selected)}
                            onChange={(e) => updatePort.mutate({
                              portId: selected.id,
                              body: { medium: (e.target.checked ? 'SFP' : 'COPPER') as Port['medium'] },
                            })}
                          />
                        )}
                        label="SFP-Port (Glasfaser)"
                      />
                    )}
                    <FormControl size="small" fullWidth>
                      <InputLabel>VLAN (untagged/Access)</InputLabel>
                      <Select
                        label="VLAN (untagged/Access)"
                        value={selected.vlanId ?? ''}
                        onChange={(e) =>
                          updatePort.mutate({
                            portId: selected.id,
                            body: { vlanId: e.target.value === '' ? null : Number(e.target.value) },
                          })
                        }
                      >
                        <MenuItem value=""><em>kein VLAN</em></MenuItem>
                        {vlans?.map((v) => (
                          <MenuItem key={v.id} value={v.id}>VLAN {v.vlanId} – {v.name}</MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                    <FormControl size="small" fullWidth>
                      <InputLabel>Getaggte VLANs</InputLabel>
                      <Select
                        multiple
                        label="Getaggte VLANs"
                        value={(selected.taggedVlans ?? []).map((t) => t.vlan.id)}
                        onChange={(e) => {
                          const val = e.target.value;
                          const ids = (typeof val === 'string' ? val.split(',').map(Number) : val) as number[];
                          updatePort.mutate({ portId: selected.id, body: { taggedVlanIds: ids } });
                        }}
                        renderValue={(ids) =>
                          (ids as number[])
                            .map((id) => { const v = vlans?.find((x) => x.id === id); return v ? `VLAN ${v.vlanId} – ${v.name}` : String(id); })
                            .join(', ')
                        }
                      >
                        {vlans?.map((v) => (
                          <MenuItem key={v.id} value={v.id}>VLAN {v.vlanId} – {v.name}</MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                  </>
                ) : (
                  <Alert severity="info">Nur Lesezugriff – Änderungen erfordern die Rolle Techniker oder Administrator.</Alert>
                )}
              </Stack>

              {canEdit && (
                <>
                  <Divider sx={{ mb: 2 }} />
                  <Typography variant="subtitle2" sx={{ mb: 1 }}>Verkabelung</Typography>
                  <PortCabling port={selected} switchId={id} />
                  <Divider sx={{ my: 2 }} />
                </>
              )}

              <Typography variant="subtitle2" sx={{ mb: 1 }}>Verbindungskette</Typography>
              {chain.length > 1 ? (
                <ConnectionChain steps={chain} />
              ) : (
                <Alert severity="warning">Dieser Port hat keine dokumentierte Verbindung.</Alert>
              )}
            </>
          )}
        </Box>
      </Drawer>
    </Box>
  );
}

// Verkabelungssteuerung: Switch-Port <-> Patchfeld-Port <-> Datendose verbinden/trennen.
function PortCabling({ port, switchId }: { port: Port; switchId?: string }) {
  const qc = useQueryClient();
  const [panelId, setPanelId] = useState<number | ''>('');
  const [ppPortId, setPpPortId] = useState<number | ''>('');
  const [outletId, setOutletId] = useState<number | ''>('');
  const [error, setError] = useState<string>();

  const { data: panels } = useQuery({
    queryKey: ['patchpanels'],
    queryFn: async () => (await api.get<PatchPanel[]>('/patchpanels')).data,
  });
  const { data: panel } = useQuery({
    queryKey: ['patchpanel', panelId],
    queryFn: async () => (await api.get<PatchPanel>(`/patchpanels/${panelId}`)).data,
    enabled: panelId !== '',
  });
  const { data: outlets } = useQuery({
    queryKey: ['outlets'],
    queryFn: async () => (await api.get<Outlet[]>('/outlets')).data,
  });
  const { data: devices } = useQuery({
    queryKey: ['devices'],
    queryFn: async () => (await api.get<Device[]>('/devices')).data,
  });
  const [deviceId, setDeviceId] = useState<number | ''>('');

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['switch', switchId] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
    qc.invalidateQueries({ queryKey: ['devices'] });
  };

  const linkPanel = useMutation({
    mutationFn: async (patchPanelPortId: number | null) =>
      (await api.patch(`/ports/${port.id}`, { patchPanelPortId })).data,
    onSuccess: () => { invalidate(); setPanelId(''); setPpPortId(''); setError(undefined); },
    onError: (e) => setError(errorMessage(e)),
  });
  const linkOutlet = useMutation({
    mutationFn: async ({ portId, outlet }: { portId: number; outlet: number | null }) =>
      (await api.patch(`/patchpanels/ports/${portId}/link`, { outletId: outlet })).data,
    onSuccess: () => { invalidate(); setOutletId(''); setError(undefined); },
    onError: (e) => setError(errorMessage(e)),
  });
  // Gerät direkt am Switch-Port an-/abklemmen (setzt Device.portId).
  const linkDevice = useMutation({
    mutationFn: async ({ devId, portId }: { devId: number; portId: number | null }) =>
      (await api.patch(`/devices/${devId}`, { portId })).data,
    onSuccess: () => { invalidate(); setDeviceId(''); setError(undefined); },
    onError: (e) => setError(errorMessage(e)),
  });

  const pp = port.patchPanelPort;
  // Freie Patchfeld-Ports des gewählten Patchfelds (ohne bereits belegten Switch-Port).
  const freePorts = (panel?.ports ?? []).filter((p) => !p.switchPort);
  const busy = linkPanel.isPending || linkOutlet.isPending || linkDevice.isPending;

  return (
    <Stack spacing={1.5}>
      {error && <Alert severity="error" onClose={() => setError(undefined)}>{error}</Alert>}

      {port.linkedPort && (
        <Alert severity="info" icon={false} sx={{ py: 0.5 }}>
          🔗 Uplink zu <strong>{port.linkedPort.switch?.hostname ?? 'Switch'}</strong> · {port.linkedPort.name}
          {port.linkDiscoverySource === 'LLDP' ? ' (automatisch erkannt)' : ''}
        </Alert>
      )}

      {pp ? (
        <>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Typography variant="body2" sx={{ flex: 1 }}>
              🟰 {pp.patchPanel?.name ?? 'Patchfeld'} · Port {pp.number}
            </Typography>
            <Button size="small" color="error" startIcon={<LinkOffIcon />} disabled={busy}
              onClick={() => linkPanel.mutate(null)}>
              Patchfeld trennen
            </Button>
          </Box>

          {pp.outlet ? (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, pl: 2 }}>
              <Typography variant="body2" sx={{ flex: 1 }}>🔲 Dose {pp.outlet.label}</Typography>
              <Button size="small" color="error" startIcon={<LinkOffIcon />} disabled={busy}
                onClick={() => linkOutlet.mutate({ portId: pp.id, outlet: null })}>
                Dose trennen
              </Button>
            </Box>
          ) : (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, pl: 2 }}>
              <FormControl size="small" sx={{ flex: 1 }}>
                <InputLabel>Datendose</InputLabel>
                <Select label="Datendose" value={outletId}
                  onChange={(e) => setOutletId(e.target.value === '' ? '' : Number(e.target.value))}>
                  <MenuItem value=""><em>—</em></MenuItem>
                  {outlets?.map((o) => (
                    <MenuItem key={o.id} value={o.id}>{o.label}{o.room?.name ? ` (${o.room.name})` : ''}</MenuItem>
                  ))}
                </Select>
              </FormControl>
              <Button size="small" variant="contained" disabled={busy || outletId === ''}
                onClick={() => linkOutlet.mutate({ portId: pp.id, outlet: Number(outletId) })}>
                Verbinden
              </Button>
            </Box>
          )}
        </>
      ) : (
        <>
          <Typography variant="caption" color="text.secondary">
            Diesen Switch-Port mit einem Patchfeld-Port verbinden:
          </Typography>
          <FormControl size="small" fullWidth>
            <InputLabel>Patchfeld</InputLabel>
            <Select label="Patchfeld" value={panelId}
              onChange={(e) => { setPanelId(e.target.value === '' ? '' : Number(e.target.value)); setPpPortId(''); }}>
              <MenuItem value=""><em>—</em></MenuItem>
              {panels?.map((p) => <MenuItem key={p.id} value={p.id}>{p.name}</MenuItem>)}
            </Select>
          </FormControl>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <FormControl size="small" sx={{ flex: 1 }} disabled={panelId === ''}>
              <InputLabel>Port</InputLabel>
              <Select label="Port" value={ppPortId}
                onChange={(e) => setPpPortId(e.target.value === '' ? '' : Number(e.target.value))}>
                <MenuItem value=""><em>—</em></MenuItem>
                {freePorts.map((p) => <MenuItem key={p.id} value={p.id}>Port {p.number}</MenuItem>)}
              </Select>
            </FormControl>
            <Button size="small" variant="contained" disabled={busy || ppPortId === ''}
              onClick={() => linkPanel.mutate(Number(ppPortId))}>
              Verbinden
            </Button>
          </Box>
          {panelId !== '' && freePorts.length === 0 && (
            <Typography variant="caption" color="text.secondary">Keine freien Ports in diesem Patchfeld.</Typography>
          )}
        </>
      )}

      <Divider />
      <Typography variant="caption" color="text.secondary">Direkt angeschlossenes Endgerät:</Typography>
      {port.device ? (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography variant="body2" sx={{ flex: 1 }}>💻 {port.device.name}</Typography>
          <Button size="small" color="error" startIcon={<LinkOffIcon />} disabled={busy}
            onClick={() => linkDevice.mutate({ devId: port.device!.id, portId: null })}>
            Trennen
          </Button>
        </Box>
      ) : (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <FormControl size="small" sx={{ flex: 1 }}>
            <InputLabel>Gerät</InputLabel>
            <Select label="Gerät" value={deviceId}
              onChange={(e) => setDeviceId(e.target.value === '' ? '' : Number(e.target.value))}>
              <MenuItem value=""><em>—</em></MenuItem>
              {/* Geräte an einer Dose sind bereits strukturiert verbunden und
                  stehen für den Direktanschluss nicht zur Verfügung. */}
              {devices?.filter((d) => d.outletId == null).map((d) => (
                <MenuItem key={d.id} value={d.id}>
                  {d.name}{d.ipAddress ? ` · ${d.ipAddress}` : ''}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <Button size="small" variant="contained" disabled={busy || deviceId === ''}
            onClick={() => linkDevice.mutate({ devId: Number(deviceId), portId: port.id })}>
            Anschließen
          </Button>
        </Box>
      )}
    </Stack>
  );
}

// Baut die Verbindungskette ausgehend vom Switch-Port.
function buildChain(port: Port, sw: SwitchModel, navigate: (p: string) => void): ChainStep[] {
  const steps: ChainStep[] = [];
  const vlanTxt = vlanText(port);
  steps.push({
    icon: '🔌',
    label: 'Switch-Port',
    value: `${sw.hostname} ${port.name}`,
    sub: `${portStatusLabel[port.status]}${vlanTxt ? ` · VLAN ${vlanTxt}` : ''}`,
    color: portStatusColor[port.status],
  });

  // Switch-zu-Switch-Uplink (Topologie): Gegenstelle auf dem Nachbar-Switch.
  if (port.linkedPort) {
    const peer = port.linkedPort;
    steps.push({
      icon: '🔗',
      label: port.linkDiscoverySource === 'LLDP' ? 'Uplink (LLDP)' : 'Uplink',
      value: `${peer.switch?.hostname ?? 'Switch'} · ${peer.name}`,
      sub: 'Trunk/Uplink zum Nachbar-Switch',
      onClick: peer.switch ? () => navigate(`/switches/${peer.switch!.id}`) : undefined,
    });
  }

  // Direkt am Port angeschlossenes Gerät (ohne Verkabelung)
  if (port.device) {
    steps.push({
      icon: '💻',
      label: 'Endgerät (direkt)',
      value: port.device.name,
      sub: port.device.ipAddress ?? undefined,
      onClick: () => navigate(`/devices/${port.device!.id}`),
    });
  }

  const pp = port.patchPanelPort;
  if (pp) {
    steps.push({
      icon: '🟰',
      label: 'Patchfeld',
      value: `${pp.patchPanel?.name ?? 'Patchfeld'} · Port ${pp.number}`,
    });
    const outlet = pp.outlet;
    if (outlet) {
      steps.push({
        icon: '🔲',
        label: 'Datendose',
        value: outlet.label,
        sub: outlet.room?.name,
        onClick: () => navigate(`/outlets/${outlet.id}`),
      });
      for (const device of outlet.devices ?? []) {
        steps.push({
          icon: '💻',
          label: 'Endgerät',
          value: device.name,
          sub: device.ipAddress ?? undefined,
          onClick: () => navigate(`/devices/${device.id}`),
        });
      }
    }
  }
  return steps;
}

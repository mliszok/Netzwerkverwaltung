import { useEffect, useMemo, useState } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Box, Button, Card, CardContent, Chip, Divider, Drawer, FormControl, FormControlLabel,
  IconButton, InputLabel, LinearProgress, MenuItem, Select, Stack, Switch, Tooltip, Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import LinkOffIcon from '@mui/icons-material/LinkOff';
import EditIcon from '@mui/icons-material/Edit';
import NetworkCheckIcon from '@mui/icons-material/NetworkCheck';
import DoneAllIcon from '@mui/icons-material/DoneAll';
import PrintIcon from '@mui/icons-material/Print';
import { api } from '../api/client';
import { portStatusColor, portStatusLabel } from '../theme';
import { useRole } from '../lib/useRole';
import { errorMessage, vlanText } from '../lib/format';
import { toast } from '../lib/toast';
import { ExportMenu } from '../components/ExportMenu';
import { ConnectionChain, type ChainStep } from '../components/ConnectionChain';
import { SnmpConfigCard } from '../components/SnmpConfigCard';
import { SwitchFormDialog } from '../components/SwitchFormDialog';
import { HistoryPanel } from '../components/HistoryPanel';
import { EntitySelect } from '../components/EntitySelect';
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

function PortCell({ port, onClick, selected = false }: { port: Port; onClick: () => void; selected?: boolean }) {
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
      {port.linkActive != null && (
        <Typography variant="caption" display="block">
          Link: {port.linkActive ? 'aktiv (up)' : 'kein Link (down)'}
          {port.linkStatusAt ? ` · ${new Date(port.linkStatusAt).toLocaleString()}` : ''}
        </Typography>
      )}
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
          // Touch-Geräte (Tablet): größere Kacheln für treffsichere Taps (Apple-Richtwert 44px).
          '@media (pointer: coarse)': { width: 44, height: 44 },
          display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 600,
          // SFP-Ports: amberfarbener, gestrichelter Rahmen statt des dezenten Standardrahmens.
          border: sfp ? `2px dashed ${SFP_ACCENT}` : '2px solid rgba(255,255,255,0.15)',
          transition: 'transform .1s',
          '&:hover': { transform: 'scale(1.12)', boxShadow: 3 },
          // Mehrfachauswahl: heller Ring um ausgewählte Ports.
          ...(selected && { outline: '3px solid #90caf9', outlineOffset: 1 }),
          // Kleiner Eck-Punkt als zusätzlicher SFP-Indikator.
          ...(sfp && {
            '&::after': {
              content: '""', position: 'absolute', top: 2, right: 2,
              width: 6, height: 6, borderRadius: '50%', bgcolor: SFP_ACCENT,
              boxShadow: '0 0 0 1px rgba(0,0,0,0.35)',
            },
          }),
          // Link-Status aus SNMP (unten links): grün = aktiv, rot = kein Link.
          ...(port.linkActive != null && {
            '&::before': {
              content: '""', position: 'absolute', bottom: 2, left: 2,
              width: 6, height: 6, borderRadius: '50%',
              bgcolor: port.linkActive ? '#39d353' : '#c62828',
              boxShadow: '0 0 0 1px rgba(0,0,0,0.45)',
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
  const [searchParams] = useSearchParams();
  const qc = useQueryClient();
  const { canWrite: canEdit } = useRole();
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  // Mehrfachauswahl für Sammelaktionen (VLAN/Modus auf mehrere Ports anwenden).
  const [multiMode, setMultiMode] = useState(false);
  const [multiIds, setMultiIds] = useState<Set<number>>(new Set());
  const [bulkVlan, setBulkVlan] = useState<'keep' | '' | number>('keep');
  const [bulkMode, setBulkMode] = useState<'keep' | 'ACCESS' | 'TRUNK'>('keep');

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

  // SNMP-Abruf des Link-Status (ifOperStatus) aller Ports – manuell ausgelöst.
  const pollStatus = useMutation({
    mutationFn: async () =>
      (await api.post(`/switches/${id}/poll-status`)).data as { polled: number; matched: number; total: number },
    onSuccess: (r) => {
      toast.success(`Link-Status abgerufen: ${r.matched} von ${r.total} Ports aktualisiert.`);
      qc.invalidateQueries({ queryKey: ['switch', id] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  // Sammelaktion: gewählte Änderungen auf alle ausgewählten Ports anwenden.
  const bulkApply = useMutation({
    mutationFn: async () => {
      const body: Partial<Port> = {};
      if (bulkVlan !== 'keep') body.vlanId = bulkVlan === '' ? null : bulkVlan;
      if (bulkMode !== 'keep') body.mode = bulkMode;
      await Promise.all([...multiIds].map((pid) => api.patch(`/ports/${pid}`, body)));
      return multiIds.size;
    },
    onSuccess: (n) => {
      toast.success(`${n} Ports aktualisiert.`);
      setMultiIds(new Set());
      setBulkVlan('keep');
      setBulkMode('keep');
      qc.invalidateQueries({ queryKey: ['switch', id] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const toggleMulti = (pid: number) => setMultiIds((prev) => {
    const next = new Set(prev);
    if (next.has(pid)) next.delete(pid); else next.add(pid);
    return next;
  });

  // SNMP-Erreichbarkeit testen (vor Scan/Speichern) – ohne Schreibvorgang.
  const testSnmp = useMutation({
    mutationFn: async () => (await api.post(`/switches/${id}/snmp-test`)).data as { ok: boolean; message: string },
    onSuccess: (r) => { if (r.ok) toast.success(r.message); else toast.error(r.message); },
    onError: (e) => toast.error(errorMessage(e)),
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

  useEffect(() => {
    const requestedPortId = Number(searchParams.get('port'));
    if (Number.isInteger(requestedPortId) && sw?.ports?.some((p) => p.id === requestedPortId)) {
      setSelectedId(requestedPortId);
    }
  }, [searchParams, sw]);

  if (isLoading || !sw) return <LinearProgress />;

  const chain: ChainStep[] = selected ? buildChain(selected, sw, navigate) : [];

  return (
    <Box>
      <Stack
        direction="row"
        alignItems="center"
        useFlexGap
        sx={{ mb: 0.5, columnGap: 1, rowGap: 0.5, flexWrap: 'wrap' }}
      >
        <Typography variant="h5">{sw.hostname}</Typography>
        {sw.kind === 'SD_RED' && <Chip size="small" color="secondary" label="SD-RED" sx={{ ml: 1 }} />}
        <Box sx={{ flex: '1 1 24px' }} />
        {canEdit && sw.kind !== 'SD_RED' && (
          <Button size="small" startIcon={<NetworkCheckIcon />} disabled={testSnmp.isPending}
            onClick={() => testSnmp.mutate()}>
            {testSnmp.isPending ? 'Teste…' : 'SNMP testen'}
          </Button>
        )}
        {canEdit && sw.kind !== 'SD_RED' && (
          <Button size="small" startIcon={<NetworkCheckIcon />} disabled={pollStatus.isPending}
            onClick={() => pollStatus.mutate()}>
            {pollStatus.isPending ? 'Frage ab…' : 'Link-Status abrufen'}
          </Button>
        )}
        {canEdit && (
          <Button size="small" startIcon={<EditIcon />} onClick={() => setEditOpen(true)}>
            Bearbeiten
          </Button>
        )}
        <Button size="small" startIcon={<PrintIcon />} sx={{ displayPrint: 'none' }}
          onClick={() => window.print()}>
          Drucken
        </Button>
        <ExportMenu
          basePath={`/export/switches/${id}/ports`}
          baseName={`portliste-${sw.hostname}`}
          label="Portliste exportieren"
        />
      </Stack>

      <SwitchFormDialog open={editOpen} value={sw} onClose={() => setEditOpen(false)} />
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        {sw.vendor} {sw.model} · {sw.managementIp} · SN {sw.serialNumber ?? '-'} · FW {sw.firmware ?? '-'}
        {sw.rack ? ` · Rack ${sw.rack.name}` : ''}
      </Typography>

      {/* SNMP-Zugangsdaten für die automatische Topologieerkennung.
          Eine SD-RED hat kein lokales SNMP/LLDP -> Karte ausblenden. */}
      {sw.kind !== 'SD_RED' && (
        <Box sx={{ displayPrint: 'none' }}>
          <SnmpConfigCard switchId={sw.id} canEdit={canEdit} />
        </Box>
      )}

      {/* Grafische Switchansicht */}
      <Card sx={{ mb: 2, bgcolor: 'background.default' }}>
        <CardContent>
          {/* Mehrfachauswahl: VLAN/Modus in einem Rutsch auf mehrere Ports anwenden. */}
          {canEdit && sw.kind !== 'SD_RED' && (
            <Stack direction="row" spacing={1} alignItems="center"
              sx={{ mb: 1.5, flexWrap: 'wrap', rowGap: 1, displayPrint: 'none' }}>
              <Button
                size="small"
                variant={multiMode ? 'contained' : 'outlined'}
                startIcon={<DoneAllIcon />}
                onClick={() => { setMultiMode(!multiMode); setMultiIds(new Set()); }}
              >
                {multiMode ? 'Mehrfachauswahl beenden' : 'Mehrfachauswahl'}
              </Button>
              {multiMode && (
                <>
                  <Typography variant="body2" color="text.secondary">
                    {multiIds.size} {multiIds.size === 1 ? 'Port' : 'Ports'} ausgewählt
                  </Typography>
                  <FormControl size="small" sx={{ minWidth: 200 }}>
                    <InputLabel>VLAN (untagged)</InputLabel>
                    <Select
                      label="VLAN (untagged)"
                      value={bulkVlan}
                      onChange={(e) => {
                        const v = e.target.value;
                        setBulkVlan(v === 'keep' ? 'keep' : v === '' ? '' : Number(v));
                      }}
                    >
                      <MenuItem value="keep"><em>unverändert</em></MenuItem>
                      <MenuItem value=""><em>kein VLAN</em></MenuItem>
                      {vlans?.map((v) => (
                        <MenuItem key={v.id} value={v.id}>VLAN {v.vlanId} – {v.name}</MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                  <FormControl size="small" sx={{ minWidth: 150 }}>
                    <InputLabel>Modus</InputLabel>
                    <Select
                      label="Modus"
                      value={bulkMode}
                      onChange={(e) => setBulkMode(e.target.value as 'keep' | 'ACCESS' | 'TRUNK')}
                    >
                      <MenuItem value="keep"><em>unverändert</em></MenuItem>
                      <MenuItem value="ACCESS">Access</MenuItem>
                      <MenuItem value="TRUNK">Trunk/Uplink</MenuItem>
                    </Select>
                  </FormControl>
                  <Button
                    size="small"
                    variant="contained"
                    disabled={multiIds.size === 0 || (bulkVlan === 'keep' && bulkMode === 'keep') || bulkApply.isPending}
                    onClick={() => bulkApply.mutate()}
                  >
                    {bulkApply.isPending ? 'Wende an…' : 'Anwenden'}
                  </Button>
                </>
              )}
            </Stack>
          )}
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
                      <PortCell
                        key={p.id}
                        port={p}
                        selected={multiMode && multiIds.has(p.id)}
                        onClick={() => (multiMode ? toggleMulti(p.id) : setSelectedId(p.id))}
                      />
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
            {sw.ports?.some((p) => p.linkActive != null) && (
              <>
                <Chip size="small" variant="outlined" label="● Link aktiv"
                  sx={{ color: '#39d353', borderColor: '#39d353' }} />
                <Chip size="small" variant="outlined" label="● kein Link"
                  sx={{ color: '#c62828', borderColor: '#c62828' }} />
              </>
            )}
          </Stack>
        </CardContent>
      </Card>

      <Card sx={{ mb: 2, maxWidth: 600, displayPrint: 'none' }}>
        <CardContent>
          <Typography variant="h6" gutterBottom>Verlauf</Typography>
          <HistoryPanel objectType="Switches" objectId={sw.id} />
        </CardContent>
      </Card>

      {/* Detail-Panel als Drawer */}
      <Drawer
        anchor="right"
        open={!!selected}
        onClose={() => setSelectedId(null)}
        sx={(theme) => ({ zIndex: theme.zIndex.drawer + 2 })}
      >
        <Box sx={{ width: { xs: '100vw', sm: 420 }, maxWidth: '100vw', p: { xs: 2, sm: 3 }, pb: 10, height: '100%', overflowY: 'auto', boxSizing: 'border-box' }}>
          {selected && (
            <>
              <Box sx={{
                display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2,
                position: 'sticky', top: 0, zIndex: 2, bgcolor: 'background.paper', py: 1,
              }}>
                <Typography variant="h6">Port {selected.name}</Typography>
                <IconButton onClick={() => setSelectedId(null)}><CloseIcon /></IconButton>
              </Box>

              {/* Kompakte Port-Infos für alle Rollen – auf Touch-Geräten der
                  Ersatz für den Hover-Tooltip der Port-Kachel. */}
              <Stack spacing={0.75} sx={{ mb: 2 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                  <Chip
                    size="small"
                    label={portStatusLabel[selected.status]}
                    sx={{ bgcolor: portStatusColor[selected.status], color: '#fff' }}
                  />
                  <Typography variant="caption" color="text.secondary">(automatisch)</Typography>
                  <Chip size="small" variant="outlined"
                    label={isSfpPort(selected) ? 'SFP (Glasfaser/DAC)' : 'Kupfer (RJ45)'} />
                  {selected.linkActive != null && (
                    <Chip size="small" variant="outlined"
                      label={selected.linkActive ? '● Link aktiv' : '● kein Link'}
                      sx={selected.linkActive
                        ? { color: '#39d353', borderColor: '#39d353' }
                        : { color: '#c62828', borderColor: '#c62828' }} />
                  )}
                </Box>
                <Typography variant="body2" color="text.secondary">
                  VLAN: {vlanText(selected) || '-'}
                </Typography>
                {selected.description && (
                  <Typography variant="body2" color="text.secondary">
                    Beschreibung: {selected.description}
                  </Typography>
                )}
              </Stack>

              <Stack spacing={2} sx={{ mb: 3 }}>
                {canEdit ? (
                  <>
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
                  <PortCabling port={selected} switchId={id}
                    siteId={sw.rack?.room?.floor?.building?.site?.id} />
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
function PortCabling({ port, switchId, siteId }: { port: Port; switchId?: string; siteId?: number }) {
  const qc = useQueryClient();
  const [panelId, setPanelId] = useState<number | ''>('');
  const [ppPortId, setPpPortId] = useState<number | ''>('');
  const [outletId, setOutletId] = useState<number | ''>('');
  const [targetSwitchId, setTargetSwitchId] = useState<number | ''>('');
  const [targetPortId, setTargetPortId] = useState<number | ''>('');
  const [error, setError] = useState<string>();

  const { data: switches } = useQuery({
    queryKey: ['switches'],
    queryFn: async () => (await api.get<SwitchModel[]>('/switches')).data,
  });
  const { data: panels } = useQuery({
    queryKey: ['patchpanels'],
    queryFn: async () => (await api.get<PatchPanel[]>('/patchpanels')).data,
  });
  const { data: targetSwitch } = useQuery({
    queryKey: ['switch', String(targetSwitchId)],
    queryFn: async () => (await api.get<SwitchModel>(`/switches/${targetSwitchId}`)).data,
    enabled: targetSwitchId !== '',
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
    if (targetSwitchId !== '') qc.invalidateQueries({ queryKey: ['switch', String(targetSwitchId)] });
    qc.invalidateQueries({ queryKey: ['switches'] });
    qc.invalidateQueries({ queryKey: ['topology-links'] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
    qc.invalidateQueries({ queryKey: ['devices'] });
  };

  const linkDirect = useMutation({
    mutationFn: async (target: number | null) =>
      (await api.patch(`/ports/${port.id}/direct-link`, { targetPortId: target })).data,
    onSuccess: () => {
      invalidate();
      setTargetSwitchId('');
      setTargetPortId('');
      setError(undefined);
    },
    onError: (e) => setError(errorMessage(e)),
  });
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
  const currentSwitchId = switchId ? Number(switchId) : port.switchId;
  const directBlocked = !!port.patchPanelPort || !!port.device;
  const directTargetSwitches = (switches ?? [])
    .filter((s) => s.id !== currentSwitchId)
    // Nur Netzwerkknoten am Standort des aktuellen Ports anbieten (sofern bekannt).
    .filter((s) => siteId == null || s.rack?.room?.floor?.building?.site?.id === siteId)
    .map((s) => ({ id: s.id, label: s.hostname, sub: s.kind === 'SD_RED' ? 'SD-RED' : 'Switch' }));
  const directTargetPorts = (targetSwitch?.ports ?? [])
    .filter((p) => p.id !== port.id)
    .map((p) => {
      const busyReason = p.linkedPort ? 'direkt verbunden' : p.patchPanelPort ? 'Patchfeld' : p.device ? 'Endgerät' : undefined;
      return { id: p.id, label: p.name, sub: busyReason, disabled: !!busyReason };
    });
  const busy = linkDirect.isPending || linkPanel.isPending || linkOutlet.isPending || linkDevice.isPending;

  return (
    <Stack spacing={1.5}>
      {error && <Alert severity="error" onClose={() => setError(undefined)}>{error}</Alert>}

      <Divider />
      <Typography variant="caption" color="text.secondary">Direkte Port-Verbindung:</Typography>
      {port.linkedPort ? (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography variant="body2" sx={{ flex: 1 }}>
            🔗 {port.linkedPort.switch?.hostname ?? 'Switch'} · {port.linkedPort.name}
            {port.linkDiscoverySource === 'LLDP' ? ' (automatisch erkannt)' : ''}
          </Typography>
          <Button size="small" color="error" startIcon={<LinkOffIcon />} disabled={busy}
            onClick={() => linkDirect.mutate(null)}>
            Trennen
          </Button>
        </Box>
      ) : directBlocked ? (
        <Typography variant="caption" color="text.secondary">
          Für eine direkte Port-Verbindung zuerst Patchfeld oder direktes Endgerät trennen.
        </Typography>
      ) : (
        <>
          <EntitySelect
            label="Netzwerkknoten"
            value={targetSwitchId}
            onChange={(sid) => { setTargetSwitchId(sid); setTargetPortId(''); }}
            placeholder="suchen…"
            options={directTargetSwitches}
          />
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Box sx={{ flex: 1 }}>
              <EntitySelect
                label="Gegen-Port"
                disabled={targetSwitchId === ''}
                value={targetPortId}
                onChange={setTargetPortId}
                options={directTargetPorts}
              />
            </Box>
            <Button size="small" variant="contained" disabled={busy || targetPortId === ''}
              onClick={() => linkDirect.mutate(Number(targetPortId))}>
              Verbinden
            </Button>
          </Box>
        </>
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
              <Box sx={{ flex: 1 }}>
                <EntitySelect
                  label="Datendose"
                  value={outletId}
                  onChange={setOutletId}
                  placeholder="suchen…"
                  options={(outlets ?? [])
                    .filter((o) => !o.patchPanelPort)
                    .map((o) => ({ id: o.id, label: o.label, group: o.room?.name ?? 'Ohne Raum' }))}
                />
              </Box>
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
          <EntitySelect
            label="Patchfeld"
            value={panelId}
            onChange={(id) => { setPanelId(id); setPpPortId(''); }}
            placeholder="suchen…"
            options={(panels ?? [])
              // Nur Patchfelder am Standort des Switches anbieten (sofern bekannt).
              .filter((p) => siteId == null || p.rack?.room?.floor?.building?.site?.id === siteId)
              .map((p) => ({
                id: p.id, label: p.name, sub: p.medium === 'FIBER' ? 'Glasfaser' : 'Kupfer',
              }))}
          />
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Box sx={{ flex: 1 }}>
              <EntitySelect
                label="Port"
                disabled={panelId === ''}
                value={ppPortId}
                onChange={setPpPortId}
                options={freePorts.map((p) => ({ id: p.id, label: `Port ${p.number}` }))}
              />
            </Box>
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
          <Box sx={{ flex: 1 }}>
            {/* Geräte an einer Dose sind bereits strukturiert verbunden und
                stehen für den Direktanschluss nicht zur Verfügung. */}
            <EntitySelect
              label="Gerät"
              value={deviceId}
              onChange={setDeviceId}
              placeholder="suchen…"
              options={(devices ?? [])
                .filter((d) => d.outletId == null)
                .map((d) => ({ id: d.id, label: d.name, sub: d.ipAddress ?? undefined }))}
            />
          </Box>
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

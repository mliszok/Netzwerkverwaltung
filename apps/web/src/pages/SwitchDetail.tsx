import { useMemo, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Box, Card, CardContent, Chip, Drawer, FormControl, Grid, IconButton, InputLabel,
  LinearProgress, MenuItem, Select, Stack, Tooltip, Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { api } from '../api/client';
import { portStatusColor, portStatusLabel } from '../theme';
import { useAuth } from '../store/auth';
import { ConnectionChain, type ChainStep } from '../components/ConnectionChain';
import type { Port, SwitchModel, Vlan } from '../types';

function PortCell({ port, onClick }: { port: Port; onClick: () => void }) {
  const color = portStatusColor[port.status];
  const tooltip = (
    <Box sx={{ p: 0.5 }}>
      <Typography variant="subtitle2">{port.name}</Typography>
      <Typography variant="caption" display="block">Status: {portStatusLabel[port.status]}</Typography>
      <Typography variant="caption" display="block">VLAN: {port.vlan ? `${port.vlan.vlanId} ${port.vlan.name}` : '-'}</Typography>
      <Typography variant="caption" display="block">Beschreibung: {port.description ?? '-'}</Typography>
      <Typography variant="caption" display="block">Patchfeld: {port.patchPanelPort ? `${port.patchPanelPort.patchPanel?.name ?? ''}:${port.patchPanelPort.number}` : '-'}</Typography>
      <Typography variant="caption" display="block">Dose: {port.patchPanelPort?.outlet?.label ?? '-'}</Typography>
    </Box>
  );
  // Portnummer aus dem Namen (Gi1/0/24 -> 24)
  const num = port.name.split('/').pop();
  return (
    <Tooltip title={tooltip} arrow>
      <Box
        onClick={onClick}
        sx={{
          width: 38, height: 38, borderRadius: 1, bgcolor: color, color: '#fff', cursor: 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 600,
          border: '2px solid rgba(255,255,255,0.15)', transition: 'transform .1s',
          '&:hover': { transform: 'scale(1.12)', boxShadow: 3 },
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
    mutationFn: async ({ portId, body }: { portId: number; body: Partial<Port> }) =>
      (await api.patch(`/ports/${portId}`, body)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['switch', id] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  // Ports in Spalten zu je 2 (oben ungerade, unten gerade) wie auf echter Hardware.
  const columns = useMemo(() => {
    const ports = sw?.ports ?? [];
    const cols: Port[][] = [];
    for (let i = 0; i < ports.length; i += 2) {
      cols.push(ports.slice(i, i + 2));
    }
    return cols;
  }, [sw]);

  const selected = sw?.ports?.find((p) => p.id === selectedId) ?? null;

  if (isLoading || !sw) return <LinearProgress />;

  const chain: ChainStep[] = selected ? buildChain(selected, sw, navigate) : [];

  return (
    <Box>
      <Typography variant="h5" sx={{ mb: 0.5 }}>{sw.hostname}</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        {sw.vendor} {sw.model} · {sw.managementIp} · SN {sw.serialNumber ?? '-'} · FW {sw.firmware ?? '-'}
        {sw.rack ? ` · Rack ${sw.rack.name}` : ''}
      </Typography>

      {/* Grafische Switchansicht */}
      <Card sx={{ mb: 2, bgcolor: 'background.default' }}>
        <CardContent>
          <Box sx={{ display: 'flex', gap: 0.7, overflowX: 'auto', p: 1, bgcolor: '#1b1f27', borderRadius: 2 }}>
            {columns.map((col, i) => (
              <Box key={i} sx={{ display: 'flex', flexDirection: 'column', gap: 0.7 }}>
                {col.map((p) => (
                  <PortCell key={p.id} port={p} onClick={() => setSelectedId(p.id)} />
                ))}
              </Box>
            ))}
          </Box>
          {/* Legende */}
          <Stack direction="row" spacing={1} sx={{ mt: 2, flexWrap: 'wrap' }}>
            {Object.entries(portStatusLabel).map(([k, label]) => (
              <Chip key={k} size="small" label={label} sx={{ bgcolor: portStatusColor[k], color: '#fff' }} />
            ))}
          </Stack>
        </CardContent>
      </Card>

      {/* Detail-Panel als Drawer */}
      <Drawer anchor="right" open={!!selected} onClose={() => setSelectedId(null)}>
        <Box sx={{ width: 420, p: 3 }}>
          {selected && (
            <>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
                <Typography variant="h6">Port {selected.name}</Typography>
                <IconButton onClick={() => setSelectedId(null)}><CloseIcon /></IconButton>
              </Box>

              <Stack spacing={2} sx={{ mb: 3 }}>
                {canEdit ? (
                  <>
                    <FormControl size="small" fullWidth>
                      <InputLabel>Status</InputLabel>
                      <Select
                        label="Status"
                        value={selected.status}
                        onChange={(e) => updatePort.mutate({ portId: selected.id, body: { status: e.target.value as Port['status'] } })}
                      >
                        {Object.keys(portStatusLabel).map((s) => (
                          <MenuItem key={s} value={s}>{portStatusLabel[s]}</MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                    <FormControl size="small" fullWidth>
                      <InputLabel>VLAN</InputLabel>
                      <Select
                        label="VLAN"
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
                  </>
                ) : (
                  <Alert severity="info">Nur Lesezugriff – Aenderungen erfordern die Rolle Techniker oder Administrator.</Alert>
                )}
              </Stack>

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

// Baut die Verbindungskette ausgehend vom Switch-Port.
function buildChain(port: Port, sw: SwitchModel, navigate: (p: string) => void): ChainStep[] {
  const steps: ChainStep[] = [];
  steps.push({
    icon: '🔌',
    label: 'Switch-Port',
    value: `${sw.hostname} ${port.name}`,
    sub: `${portStatusLabel[port.status]}${port.vlan ? ` · VLAN ${port.vlan.vlanId} ${port.vlan.name}` : ''}`,
    color: portStatusColor[port.status],
  });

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
      const device = outlet.devices?.[0];
      if (device) {
        steps.push({
          icon: '💻',
          label: 'Endgeraet',
          value: device.name,
          sub: device.ipAddress ?? undefined,
          onClick: () => navigate(`/devices/${device.id}`),
        });
      }
    }
  }
  return steps;
}

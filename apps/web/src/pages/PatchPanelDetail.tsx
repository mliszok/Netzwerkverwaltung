import { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Box, Button, Card, CardContent, Drawer, FormControl, IconButton, InputLabel,
  LinearProgress, MenuItem, Select, Stack, Tooltip, Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import LinkOffIcon from '@mui/icons-material/LinkOff';
import { api } from '../api/client';
import { portStatusColor, portStatusLabel } from '../theme';
import { useAuth } from '../store/auth';
import { errorMessage } from '../lib/format';
import { ConnectionChain, type ChainStep } from '../components/ConnectionChain';
import type { Outlet, PatchPanel, PatchPanelPort } from '../types';

// Farbe einer Patchfeld-Port-Kachel je nach Belegung.
function portColor(p: PatchPanelPort): string {
  if (p.switchPort && p.outlet) return '#2e7d32'; // durchgaengig verbunden
  if (p.switchPort || p.outlet) return '#ed6c02'; // nur eine Seite
  return '#757575'; // frei
}

function PortCell({ port, onClick }: { port: PatchPanelPort; onClick: () => void }) {
  const tooltip = (
    <Box sx={{ p: 0.5 }}>
      <Typography variant="subtitle2">Port {port.number}</Typography>
      <Typography variant="caption" display="block">
        Switch: {port.switchPort ? `${port.switchPort.switch?.hostname ?? ''} ${port.switchPort.name}` : '-'}
      </Typography>
      <Typography variant="caption" display="block">Dose: {port.outlet?.label ?? '-'}</Typography>
    </Box>
  );
  return (
    <Tooltip title={tooltip} arrow>
      <Box
        onClick={onClick}
        sx={{
          width: 38, height: 38, borderRadius: 1, bgcolor: portColor(port), color: '#fff', cursor: 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 600,
          border: '2px solid rgba(255,255,255,0.15)', transition: 'transform .1s',
          '&:hover': { transform: 'scale(1.12)', boxShadow: 3 },
        }}
      >
        {port.number}
      </Box>
    </Tooltip>
  );
}

export function PatchPanelDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const role = useAuth((s) => s.user?.role);
  const canEdit = role === 'ADMIN' || role === 'TECHNICIAN';
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const { data: panel, isLoading } = useQuery({
    queryKey: ['patchpanel', id],
    queryFn: async () => (await api.get<PatchPanel>(`/patchpanels/${id}`)).data,
  });

  if (isLoading || !panel) return <LinearProgress />;

  const ports = panel.ports ?? [];
  const selected = ports.find((p) => p.id === selectedId) ?? null;

  return (
    <Box>
      <Typography variant="h5" sx={{ mb: 0.5 }}>{panel.name}</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        {panel.portCount} Ports{panel.rack?.name ? ` · Rack ${panel.rack.name}` : ''}
        {panel.rackPosition ? ` · Position ${panel.rackPosition}` : ''}
      </Typography>

      <Card sx={{ mb: 2 }}>
        <CardContent>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.7, p: 1, bgcolor: '#1b1f27', borderRadius: 2 }}>
            {ports.map((p) => <PortCell key={p.id} port={p} onClick={() => setSelectedId(p.id)} />)}
          </Box>
          <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
            <LegendChip color="#2e7d32" label="durchgehend verbunden" />
            <LegendChip color="#ed6c02" label="nur eine Seite" />
            <LegendChip color="#757575" label="frei" />
          </Stack>
        </CardContent>
      </Card>

      <Drawer anchor="right" open={!!selected} onClose={() => setSelectedId(null)}>
        <Box sx={{ width: 420, p: 3, height: '100%', overflowY: 'auto', boxSizing: 'border-box' }}>
          {selected && (
            <PortPanel
              panelName={panel.name}
              port={selected}
              canEdit={canEdit}
              onClose={() => setSelectedId(null)}
              navigate={navigate}
              onChanged={() => qc.invalidateQueries({ queryKey: ['patchpanel', id] })}
            />
          )}
        </Box>
      </Drawer>
    </Box>
  );
}

function LegendChip({ color, label }: { color: string; label: string }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
      <Box sx={{ width: 14, height: 14, borderRadius: 0.5, bgcolor: color }} />
      <Typography variant="caption" color="text.secondary">{label}</Typography>
    </Box>
  );
}

function PortPanel({
  panelName, port, canEdit, onClose, navigate, onChanged,
}: {
  panelName: string;
  port: PatchPanelPort;
  canEdit: boolean;
  onClose: () => void;
  navigate: (p: string) => void;
  onChanged: () => void;
}) {
  const [outletId, setOutletId] = useState<number | ''>('');
  const [error, setError] = useState<string>();

  const { data: outlets } = useQuery({
    queryKey: ['outlets'],
    queryFn: async () => (await api.get<Outlet[]>('/outlets')).data,
    enabled: canEdit,
  });

  const linkOutlet = useMutation({
    mutationFn: async (outlet: number | null) =>
      (await api.patch(`/patchpanels/ports/${port.id}/link`, { outletId: outlet })).data,
    onSuccess: () => { setOutletId(''); setError(undefined); onChanged(); },
    onError: (e) => setError(errorMessage(e)),
  });

  // Verbindungskette: Switch-Port -> Patchfeld-Port -> Dose -> Geraet
  const chain: ChainStep[] = [];
  const sp = port.switchPort;
  if (sp) {
    chain.push({
      icon: '🔌',
      label: 'Switch-Port',
      value: `${sp.switch?.hostname ?? ''} ${sp.name}`,
      sub: `${portStatusLabel[sp.status]}${sp.vlan ? ` · VLAN ${sp.vlan.vlanId} ${sp.vlan.name}` : ''}`,
      color: portStatusColor[sp.status],
      onClick: sp.switch ? () => navigate(`/switches/${sp.switch!.id}`) : undefined,
    });
  }
  chain.push({ icon: '🟰', label: 'Patchfeld', value: `${panelName} · Port ${port.number}` });
  const outlet = port.outlet;
  if (outlet) {
    chain.push({ icon: '🔲', label: 'Datendose', value: outlet.label, sub: outlet.room?.name, onClick: () => navigate(`/outlets/${outlet.id}`) });
    const device = outlet.devices?.[0];
    if (device) {
      chain.push({ icon: '💻', label: 'Endgeraet', value: device.name, sub: device.ipAddress ?? undefined, onClick: () => navigate(`/devices/${device.id}`) });
    }
  }

  return (
    <>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
        <Typography variant="h6">Port {port.number}</Typography>
        <IconButton onClick={onClose}><CloseIcon /></IconButton>
      </Box>

      {canEdit && (
        <Stack spacing={1.5} sx={{ mb: 3 }}>
          <Typography variant="subtitle2">Datendose</Typography>
          {error && <Alert severity="error" onClose={() => setError(undefined)}>{error}</Alert>}
          {port.outlet ? (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Typography variant="body2" sx={{ flex: 1 }}>🔲 {port.outlet.label}</Typography>
              <Button size="small" color="error" startIcon={<LinkOffIcon />} disabled={linkOutlet.isPending}
                onClick={() => linkOutlet.mutate(null)}>
                Trennen
              </Button>
            </Box>
          ) : (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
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
              <Button size="small" variant="contained" disabled={linkOutlet.isPending || outletId === ''}
                onClick={() => linkOutlet.mutate(Number(outletId))}>
                Verbinden
              </Button>
            </Box>
          )}
        </Stack>
      )}

      <Typography variant="subtitle2" sx={{ mb: 1 }}>Verbindungskette</Typography>
      {chain.length > 1 ? (
        <ConnectionChain steps={chain} />
      ) : (
        <Alert severity="warning">Dieser Port ist nicht verbunden.</Alert>
      )}
    </>
  );
}

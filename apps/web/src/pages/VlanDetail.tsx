import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Box, Button, Card, CardContent, Chip, LinearProgress, Stack, TableBody, TableCell, TableHead,
  TableRow, Typography,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import LanIcon from '@mui/icons-material/Lan';
import SettingsEthernetIcon from '@mui/icons-material/SettingsEthernet';
import DevicesIcon from '@mui/icons-material/Devices';
import { api } from '../api/client';
import { ScrollTable } from '../components/ScrollTable';
import { portStatusColor, portStatusLabel } from '../theme';
import type { VlanDetail as VlanDetailData, VlanDetailPort } from '../types';

const DEVICE_TYPE_LABEL: Record<string, string> = {
  PC: 'PC', NOTEBOOK: 'Notebook', PRINTER: 'Drucker', PHONE: 'Telefon', ACCESS_POINT: 'Access Point',
  CAMERA: 'Kamera', SERVER: 'Server', NAS: 'NAS', IOT: 'IoT-Gerät', OTHER: 'Sonstiges',
};

function StatusChip({ status }: { status: VlanDetailPort['status'] }) {
  return (
    <Chip
      size="small"
      label={portStatusLabel[status] ?? status}
      sx={{ bgcolor: portStatusColor[status], color: '#fff' }}
    />
  );
}

/** Abschnittskarte mit Titel, Icon und Zähler. */
function Section({ icon, title, count, children }: {
  icon: React.ReactNode; title: string; count: number; children: React.ReactNode;
}) {
  return (
    <Card>
      <CardContent>
        <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: count ? 1 : 0 }}>
          {icon}
          <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>{title}</Typography>
          <Chip size="small" label={count} />
        </Stack>
        {count === 0
          ? <Typography variant="body2" color="text.secondary">Keine Einträge.</Typography>
          : children}
      </CardContent>
    </Card>
  );
}

export function VlanDetail() {
  const { id } = useParams();
  const navigate = useNavigate();

  const { data: vlan, isLoading } = useQuery({
    queryKey: ['vlan', id],
    queryFn: async () => (await api.get<VlanDetailData>(`/vlans/${id}`)).data,
    enabled: !!id,
  });

  if (isLoading || !vlan) return <LinearProgress />;

  // Endgeräte, die an einem Access-Port dieses VLANs hängen.
  const devices = vlan.ports
    .map((p) => (p.device ? { ...p.device, portName: p.name, switch: p.switch } : null))
    .filter((d): d is NonNullable<typeof d> => d != null);

  return (
    <Box>
      <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 0.5, flexWrap: 'wrap' }}>
        <Button startIcon={<ArrowBackIcon />} size="small" onClick={() => navigate('/vlans')}>VLANs</Button>
        <Box sx={{ width: 18, height: 18, borderRadius: '50%', bgcolor: vlan.color }} />
        <Typography variant="h5">{vlan.name}</Typography>
        <Chip size="small" label={`VLAN ${vlan.vlanId}`} />
      </Stack>
      {vlan.description && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>{vlan.description}</Typography>
      )}

      <Stack direction="row" spacing={1} sx={{ mb: 2, flexWrap: 'wrap' }} useFlexGap>
        <Chip variant="outlined" label={`${vlan.ports.length} Access-Ports`} />
        <Chip variant="outlined" label={`${vlan.taggedPorts.length} getaggte Ports`} />
        <Chip variant="outlined" label={`${vlan.subnets.length} Subnetze`} />
        <Chip variant="outlined" label={`${devices.length} Endgeräte`} />
      </Stack>

      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
        <Section icon={<SettingsEthernetIcon color="primary" />} title="Access-Ports (untagged)" count={vlan.ports.length}>
          <ScrollTable size="small">
            <TableHead>
              <TableRow>
                <TableCell>Switch</TableCell>
                <TableCell>Port</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>Gerät</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {vlan.ports.map((p) => (
                <TableRow key={p.id} hover sx={{ cursor: p.switch ? 'pointer' : undefined }}
                  onClick={() => p.switch && navigate(`/switches/${p.switch.id}`)}>
                  <TableCell>{p.switch?.hostname ?? '–'}</TableCell>
                  <TableCell>{p.name}</TableCell>
                  <TableCell><StatusChip status={p.status} /></TableCell>
                  <TableCell>{p.device ? p.device.name : '–'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </ScrollTable>
        </Section>

        <Section icon={<LanIcon color="secondary" />} title="Getaggte Ports" count={vlan.taggedPorts.length}>
          <ScrollTable size="small">
            <TableHead>
              <TableRow>
                <TableCell>Switch</TableCell>
                <TableCell>Port</TableCell>
                <TableCell>Status</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {vlan.taggedPorts.map(({ port }) => (
                <TableRow key={port.id} hover sx={{ cursor: port.switch ? 'pointer' : undefined }}
                  onClick={() => port.switch && navigate(`/switches/${port.switch.id}`)}>
                  <TableCell>{port.switch?.hostname ?? '–'}</TableCell>
                  <TableCell>{port.name}</TableCell>
                  <TableCell><StatusChip status={port.status} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </ScrollTable>
        </Section>

        <Section icon={<SettingsEthernetIcon color="action" />} title="Subnetze" count={vlan.subnets.length}>
          <ScrollTable size="small">
            <TableHead>
              <TableRow>
                <TableCell>CIDR</TableCell>
                <TableCell>Name</TableCell>
                <TableCell>Gateway</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {vlan.subnets.map((s) => (
                <TableRow key={s.id} hover sx={{ cursor: 'pointer' }} onClick={() => navigate('/ipam')}>
                  <TableCell>{s.cidr}</TableCell>
                  <TableCell>{s.name}</TableCell>
                  <TableCell>{s.gateway ?? '–'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </ScrollTable>
        </Section>

        <Section icon={<DevicesIcon color="action" />} title="Endgeräte" count={devices.length}>
          <ScrollTable size="small">
            <TableHead>
              <TableRow>
                <TableCell>Gerät</TableCell>
                <TableCell>Typ</TableCell>
                <TableCell>IP-Adresse</TableCell>
                <TableCell>Port</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {devices.map((d) => (
                <TableRow key={d.id} hover sx={{ cursor: 'pointer' }} onClick={() => navigate(`/devices/${d.id}`)}>
                  <TableCell>{d.name}</TableCell>
                  <TableCell>{DEVICE_TYPE_LABEL[d.type] ?? d.type}</TableCell>
                  <TableCell>{d.ipAddress ?? '–'}</TableCell>
                  <TableCell>{d.switch?.hostname ? `${d.switch.hostname} · ${d.portName}` : d.portName}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </ScrollTable>
        </Section>
      </Box>
    </Box>
  );
}

import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Box, Button, Card, CardContent, Chip, LinearProgress, List, ListItemButton, ListItemText,
  Stack, Typography,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import PrintIcon from '@mui/icons-material/Print';
import DnsIcon from '@mui/icons-material/Dns';
import RouterIcon from '@mui/icons-material/Router';
import SettingsInputComponentIcon from '@mui/icons-material/SettingsInputComponent';
import PowerIcon from '@mui/icons-material/Power';
import DevicesIcon from '@mui/icons-material/Devices';
import { type ReactNode } from 'react';
import { api } from '../api/client';
import type { Room } from '../types';

const DEVICE_TYPE_LABEL: Record<string, string> = {
  PC: 'PC', NOTEBOOK: 'Notebook', PRINTER: 'Drucker', PHONE: 'Telefon', ACCESS_POINT: 'Access Point',
  CAMERA: 'Kamera', SERVER: 'Server', NAS: 'NAS', IOT: 'IoT-Gerät', OTHER: 'Sonstiges',
};

/** Abschnitt je Objekttyp im Raum. */
function Section({ icon, title, count, children }: {
  icon: ReactNode; title: string; count: number; children: ReactNode;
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
          ? <Typography variant="body2" color="text.secondary">Nichts in diesem Raum.</Typography>
          : <List dense disablePadding>{children}</List>}
      </CardContent>
    </Card>
  );
}

export function RoomDetail() {
  const { id } = useParams();
  const navigate = useNavigate();

  const { data: room, isLoading } = useQuery({
    queryKey: ['room', id],
    queryFn: async () => (await api.get<Room>(`/rooms/${id}`)).data,
    enabled: !!id,
  });

  if (isLoading || !room) return <LinearProgress />;

  const racks = room.racks ?? [];
  const switches = racks.flatMap((r) => (r.switches ?? []).map((s) => ({ ...s, rackName: r.name })));
  const panels = racks.flatMap((r) => (r.patchPanels ?? []).map((p) => ({ ...p, rackName: r.name })));
  const outlets = room.outlets ?? [];
  const devices = room.devices ?? [];
  const chain = [room.floor?.building?.site?.name, room.floor?.building?.name, room.floor?.name]
    .filter(Boolean).join(' / ');

  return (
    <Box>
      <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 0.5 }}>
        <Button startIcon={<ArrowBackIcon />} size="small" sx={{ displayPrint: 'none' }}
          onClick={() => navigate('/sites')}>Standorte</Button>
        <Typography variant="h5">🚪 {room.name}</Typography>
        <Box sx={{ flex: 1 }} />
        <Button size="small" startIcon={<PrintIcon />} sx={{ displayPrint: 'none' }}
          onClick={() => window.print()}>
          Drucken
        </Button>
      </Stack>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>{chain}</Typography>

      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
        <Section icon={<DnsIcon color="action" />} title="Racks" count={racks.length}>
          {racks.map((r) => (
            <ListItemButton key={r.id} onClick={() => navigate(`/racks/${r.id}`)}>
              <ListItemText primary={r.name} secondary={`${r.heightUnits} HE`} />
            </ListItemButton>
          ))}
        </Section>

        <Section icon={<RouterIcon color="primary" />} title="Netzwerkknoten" count={switches.length}>
          {switches.map((s) => (
            <ListItemButton key={s.id} onClick={() => navigate(`/switches/${s.id}`)}>
              <ListItemText
                primary={s.hostname}
                secondary={[[s.vendor, s.model].filter(Boolean).join(' '), s.rackName].filter(Boolean).join(' · ')}
              />
            </ListItemButton>
          ))}
        </Section>

        <Section icon={<SettingsInputComponentIcon color="action" />} title="Patchfelder" count={panels.length}>
          {panels.map((p) => (
            <ListItemButton key={p.id} onClick={() => navigate(`/patchpanels/${p.id}`)}>
              <ListItemText primary={p.name} secondary={[`${p.portCount} Ports`, p.rackName].filter(Boolean).join(' · ')} />
            </ListItemButton>
          ))}
        </Section>

        <Section icon={<PowerIcon color="action" />} title="Datendosen" count={outlets.length}>
          {outlets.map((o) => (
            <ListItemButton key={o.id} onClick={() => navigate(`/outlets/${o.id}`)}>
              <ListItemText
                primary={o.label}
                secondary={o.defective ? 'defekt' : undefined}
                primaryTypographyProps={o.defective ? { sx: { textDecoration: 'line-through', color: 'text.disabled' } } : undefined}
              />
            </ListItemButton>
          ))}
        </Section>

        <Section icon={<DevicesIcon color="action" />} title="Endgeräte" count={devices.length}>
          {devices.map((d) => (
            <ListItemButton key={d.id} onClick={() => navigate(`/devices/${d.id}`)}>
              <ListItemText
                primary={d.name}
                secondary={[DEVICE_TYPE_LABEL[d.type] ?? d.type, d.ipAddress].filter(Boolean).join(' · ')}
              />
            </ListItemButton>
          ))}
        </Section>
      </Box>
    </Box>
  );
}

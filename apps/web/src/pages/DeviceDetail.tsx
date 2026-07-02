import { useParams, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Box, Card, CardContent, Chip, Grid, Link, LinearProgress, Stack, Typography } from '@mui/material';
import { api } from '../api/client';
import { portStatusColor, portStatusLabel, deviceStatusColor, deviceStatusLabel } from '../theme';
import { ConnectionChain, type ChainStep } from '../components/ConnectionChain';
import { HistoryPanel } from '../components/HistoryPanel';
import { vlanText } from '../lib/format';
import type { Device } from '../types';

// ISO-Datum auf lokales Datum kürzen (nur Tag), ohne Zeitzone.
const fmtDate = (v?: string | null) => (v ? new Date(v).toLocaleDateString('de-DE') : null);

const typeLabel: Record<string, string> = {
  PC: 'PC', NOTEBOOK: 'Notebook', PRINTER: 'Drucker', PHONE: 'Telefon',
  ACCESS_POINT: 'Access Point', CAMERA: 'Kamera', SERVER: 'Server', NAS: 'NAS',
  IOT: 'IoT-Gerät', OTHER: 'Sonstiges',
};

export function DeviceDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data: device, isLoading } = useQuery({
    queryKey: ['device', id],
    queryFn: async () => (await api.get<Device>(`/devices/${id}`)).data,
  });

  if (isLoading || !device) return <LinearProgress />;

  const steps: ChainStep[] = [];
  steps.push({ icon: '💻', label: 'Endgerät', value: device.name, sub: `${typeLabel[device.type]}${device.ipAddress ? ` · ${device.ipAddress}` : ''}` });

  // Direkter Switch-Port-Anschluss (ohne strukturierte Verkabelung)
  if (device.port) {
    steps.push({
      icon: '🔌',
      label: 'Switch-Port (direkt)',
      value: `${device.port.switch?.hostname ?? ''} ${device.port.name}`,
      sub: `${portStatusLabel[device.port.status]}${vlanText(device.port) ? ` · VLAN ${vlanText(device.port)}` : ''}`,
      color: portStatusColor[device.port.status],
      onClick: device.port.switch ? () => navigate(`/switches/${device.port!.switch!.id}`) : undefined,
    });
  }

  const outlet = device.outlet;
  if (outlet) {
    steps.push({ icon: '🔲', label: 'Datendose', value: outlet.label, sub: outlet.room?.name, onClick: () => navigate(`/outlets/${outlet.id}`) });
    const pp = outlet.patchPanelPort;
    if (pp) {
      steps.push({ icon: '🟰', label: 'Patchfeld', value: `${pp.patchPanel?.name ?? 'Patchfeld'} · Port ${pp.number}` });
      const sp = pp.switchPort;
      if (sp) {
        steps.push({
          icon: '🔌',
          label: 'Switch-Port',
          value: `${sp.switch?.hostname ?? ''} ${sp.name}`,
          sub: `${portStatusLabel[sp.status]}${vlanText(sp) ? ` · VLAN ${vlanText(sp)}` : ''}`,
          color: portStatusColor[sp.status],
          onClick: sp.switch ? () => navigate(`/switches/${sp.switch!.id}`) : undefined,
        });
      }
    }
  }

  return (
    <Box>
      <Typography variant="h5" sx={{ mb: 2 }}>{device.name}</Typography>
      <Grid container spacing={2}>
        <Grid item xs={12} md={5}>
          <Stack spacing={2}>
            <Card>
              <CardContent>
                <Typography variant="h6" gutterBottom>Stammdaten</Typography>
                <Field label="Typ" value={typeLabel[device.type]} />
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', py: 0.5 }}>
                  <Typography variant="body2" color="text.secondary">Status</Typography>
                  <Chip size="small" label={deviceStatusLabel[device.status]}
                    sx={{ bgcolor: deviceStatusColor[device.status], color: '#fff' }} />
                </Box>
                <Field label="IP-Adresse" value={device.ipAddress} />
                <Field label="MAC-Adresse" value={device.macAddress} />
                <Field label="Raum" value={device.room?.name} />
                <Field label="Seriennummer" value={device.serialNumber} />
                <Field label="In Betrieb seit" value={fmtDate(device.commissionedAt)} />
                <Field label="Außer Betrieb am" value={fmtDate(device.decommissionedAt)} />
                <Field label="Garantie bis" value={fmtDate(device.warrantyUntil)} />
              </CardContent>
            </Card>
            {(device.replacedBy || (device.replaces?.length ?? 0) > 0) && (
              <Card>
                <CardContent>
                  <Typography variant="h6" gutterBottom>Lebenszyklus</Typography>
                  {device.replacedBy && (
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', py: 0.5 }}>
                      <Typography variant="body2" color="text.secondary">Ersetzt durch</Typography>
                      <Link component="button" variant="body2" underline="hover"
                        onClick={() => navigate(`/devices/${device.replacedBy!.id}`)}>
                        {device.replacedBy.name}
                      </Link>
                    </Box>
                  )}
                  {(device.replaces?.length ?? 0) > 0 && (
                    <Box sx={{ py: 0.5 }}>
                      <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>Ersetzt folgende Geräte</Typography>
                      <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 0.5 }}>
                        {device.replaces!.map((r) => (
                          <Chip key={r.id} size="small" variant="outlined" clickable label={r.name}
                            onClick={() => navigate(`/devices/${r.id}`)} />
                        ))}
                      </Stack>
                    </Box>
                  )}
                </CardContent>
              </Card>
            )}
            <Card>
              <CardContent>
                <Typography variant="h6" gutterBottom>Verlauf</Typography>
                <HistoryPanel objectType="Devices" objectId={device.id} />
              </CardContent>
            </Card>
          </Stack>
        </Grid>
        <Grid item xs={12} md={7}>
          <Typography variant="h6" sx={{ mb: 1 }}>Verbindungskette</Typography>
          <ConnectionChain steps={steps} />
        </Grid>
      </Grid>
    </Box>
  );
}

function Field({ label, value }: { label: string; value?: string | null }) {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'space-between', py: 0.5 }}>
      <Typography variant="body2" color="text.secondary">{label}</Typography>
      <Typography variant="body2">{value ?? '-'}</Typography>
    </Box>
  );
}

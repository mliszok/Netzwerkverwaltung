import { useParams, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Box, Card, CardContent, Chip, Grid, LinearProgress, Typography } from '@mui/material';
import ReportProblemIcon from '@mui/icons-material/ReportProblem';
import { api } from '../api/client';
import { portStatusColor, portStatusLabel } from '../theme';
import { ConnectionChain, type ChainStep } from '../components/ConnectionChain';
import { vlanText } from '../lib/format';
import type { Outlet } from '../types';

export function OutletDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data: outlet, isLoading } = useQuery({
    queryKey: ['outlet', id],
    queryFn: async () => (await api.get<Outlet>(`/outlets/${id}`)).data,
  });

  if (isLoading || !outlet) return <LinearProgress />;

  const steps: ChainStep[] = [];
  for (const device of outlet.devices ?? []) {
    steps.push({ icon: '💻', label: 'Endgerät', value: device.name, sub: device.ipAddress ?? undefined, onClick: () => navigate(`/devices/${device.id}`) });
  }
  steps.push({ icon: '🔲', label: 'Datendose', value: outlet.label, sub: outlet.room?.name });

  const pp = outlet.patchPanelPort;
  if (pp) {
    steps.push({ icon: '🟰', label: 'Patchfeld', value: `${pp.patchPanel?.name ?? 'Patchfeld'} · Port ${pp.number}` });
    const sp = pp.switchPort;
    if (sp) {
      const vlanTxt = vlanText(sp);
      steps.push({
        icon: '🔌',
        label: 'Switch-Port',
        value: `${sp.switch?.hostname ?? ''} ${sp.name}`,
        sub: `${portStatusLabel[sp.status]}${vlanTxt ? ` · VLAN ${vlanTxt}` : ''}`,
        color: portStatusColor[sp.status],
        onClick: sp.switch ? () => navigate(`/switches/${sp.switch!.id}`) : undefined,
      });
    }
  }

  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 2 }}>
        <Typography variant="h5">Datendose {outlet.label}</Typography>
        {outlet.defective && <Chip color="error" icon={<ReportProblemIcon />} label="Defekt" />}
      </Box>
      <Grid container spacing={2}>
        <Grid item xs={12} md={5}>
          <Card>
            <CardContent>
              <Typography variant="h6" gutterBottom>Stammdaten</Typography>
              <Field label="Bezeichnung" value={outlet.label} />
              <Field label="Beschreibung" value={outlet.description} />
              <Field label="Raum" value={outlet.room?.name} />
              <Field label="Status" value={outlet.defective ? 'Defekt' : 'Funktionsfähig'} />
            </CardContent>
          </Card>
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

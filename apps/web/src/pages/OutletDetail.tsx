import { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Box, Button, Card, CardContent, Chip, Grid, LinearProgress, Stack, Typography } from '@mui/material';
import ReportProblemIcon from '@mui/icons-material/ReportProblem';
import LinkOffIcon from '@mui/icons-material/LinkOff';
import { api } from '../api/client';
import { portStatusColor, portStatusLabel } from '../theme';
import { ConnectionChain, type ChainStep } from '../components/ConnectionChain';
import { EntitySelect } from '../components/EntitySelect';
import { HistoryPanel } from '../components/HistoryPanel';
import { useAuth } from '../store/auth';
import { errorMessage, vlanText } from '../lib/format';
import type { Outlet, PatchPanel } from '../types';

export function OutletDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const role = useAuth((s) => s.user?.role);
  const canEdit = role === 'ADMIN' || role === 'TECHNICIAN';
  const [error, setError] = useState<string>();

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
      {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(undefined)}>{error}</Alert>}
      <Grid container spacing={2}>
        <Grid item xs={12} md={5}>
          <Stack spacing={2}>
            <Card>
              <CardContent>
                <Typography variant="h6" gutterBottom>Stammdaten</Typography>
                <Field label="Bezeichnung" value={outlet.label} />
                <Field label="Beschreibung" value={outlet.description} />
                <Field label="Raum" value={outlet.room?.name} />
                <Field label="Status" value={outlet.defective ? 'Defekt' : 'Funktionsfähig'} />
              </CardContent>
            </Card>
            {canEdit && <PatchAssignmentCard outlet={outlet} onError={setError} />}
            <Card>
              <CardContent>
                <Typography variant="h6" gutterBottom>Verlauf</Typography>
                <HistoryPanel objectType="Outlets" objectId={outlet.id} />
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

/** Datendose einem Patchfeld-Port zuweisen/trennen (standortgefiltert). */
function PatchAssignmentCard({ outlet, onError }: { outlet: Outlet; onError: (m: string) => void }) {
  const qc = useQueryClient();
  const [panelId, setPanelId] = useState<number | ''>('');
  const [portId, setPortId] = useState<number | ''>('');

  const { data: panels } = useQuery({
    queryKey: ['patchpanels'],
    queryFn: async () => (await api.get<PatchPanel[]>('/patchpanels')).data,
  });
  const { data: panel } = useQuery({
    queryKey: ['patchpanel', String(panelId)],
    queryFn: async () => (await api.get<PatchPanel>(`/patchpanels/${panelId}`)).data,
    enabled: panelId !== '',
  });

  // Nur Patchfelder am Standort der Dose anbieten (sofern bekannt).
  const siteId = outlet.room?.floor?.building?.site?.id;
  const panelOptions = (panels ?? [])
    .filter((p) => siteId == null || p.rack?.room?.floor?.building?.site?.id === siteId)
    .map((p) => ({ id: p.id, label: p.name, sub: p.medium === 'FIBER' ? 'Glasfaser' : 'Kupfer' }));

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['outlet', String(outlet.id)] });
    qc.invalidateQueries({ queryKey: ['outlets'] });
    qc.invalidateQueries({ queryKey: ['patchpanels'] });
    if (panelId !== '') qc.invalidateQueries({ queryKey: ['patchpanel', String(panelId)] });
  };

  const assign = useMutation({
    mutationFn: async (targetPortId: number) =>
      (await api.patch(`/patchpanels/ports/${targetPortId}/link`, { outletId: outlet.id })).data,
    onSuccess: () => { setPanelId(''); setPortId(''); refresh(); },
    onError: (e) => onError(errorMessage(e)),
  });
  const unassign = useMutation({
    mutationFn: async (currentPortId: number) =>
      (await api.patch(`/patchpanels/ports/${currentPortId}/link`, { outletId: null })).data,
    onSuccess: refresh,
    onError: (e) => onError(errorMessage(e)),
  });

  const current = outlet.patchPanelPort;

  return (
    <Card>
      <CardContent>
        <Typography variant="h6" gutterBottom>Patchfeld-Zuordnung</Typography>
        {current ? (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Typography variant="body2" sx={{ flex: 1 }}>
              🟰 {current.patchPanel?.name ?? 'Patchfeld'} · Port {current.number}
            </Typography>
            <Button size="small" color="error" startIcon={<LinkOffIcon />} disabled={unassign.isPending}
              onClick={() => unassign.mutate(current.id)}>
              Trennen
            </Button>
          </Box>
        ) : (
          <Stack spacing={1.5}>
            <EntitySelect
              label="Patchfeld" value={panelId} placeholder="suchen…"
              onChange={(pid) => { setPanelId(pid); setPortId(''); }}
              options={panelOptions}
            />
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Box sx={{ flex: 1 }}>
                <EntitySelect
                  label="Port" disabled={panelId === ''} value={portId} onChange={setPortId}
                  options={(panel?.ports ?? []).map((pt) => ({
                    id: pt.id, label: `Port ${pt.number}`,
                    sub: pt.outlet ? 'belegt' : undefined, disabled: !!pt.outlet,
                  }))}
                />
              </Box>
              <Button size="small" variant="contained" disabled={assign.isPending || portId === ''}
                onClick={() => assign.mutate(Number(portId))}>
                Zuweisen
              </Button>
            </Box>
            {siteId != null && panelOptions.length === 0 && (
              <Typography variant="caption" color="text.secondary">Keine Patchfelder an diesem Standort.</Typography>
            )}
          </Stack>
        )}
      </CardContent>
    </Card>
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

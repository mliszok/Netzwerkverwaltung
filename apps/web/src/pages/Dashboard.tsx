import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link as RouterLink } from 'react-router-dom';
import {
  Alert, Box, Card, CardContent, Chip, Divider, Grid, LinearProgress, Link, List, ListItem,
  ListItemText, MenuItem, Stack, TextField, Typography,
} from '@mui/material';
import { api } from '../api/client';
import { ExportMenu } from '../components/ExportMenu';
import { LocationFilter } from '../components/LocationFilter';
import type { ConsistencyReport, DashboardStats, Floor } from '../types';

function StatRow({ label, value, color }: { label: string; value: number; color?: string }) {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
      <Typography variant="body2" color="text.secondary">{label}</Typography>
      <Typography variant="body1" sx={{ fontWeight: 700, color }}>{value}</Typography>
    </Box>
  );
}

function Kpi({ label, value, color }: { label: string; value: number; color?: string }) {
  return (
    <Card>
      <CardContent>
        <Typography variant="h4" sx={{ fontWeight: 700, color }}>{value}</Typography>
        <Typography variant="body2" color="text.secondary">{label}</Typography>
      </CardContent>
    </Card>
  );
}

export function Dashboard() {
  const { data: stats } = useQuery({
    queryKey: ['dashboard'],
    queryFn: async () => (await api.get<DashboardStats>('/dashboard')).data,
  });
  const { data: consistency } = useQuery({
    queryKey: ['consistency'],
    queryFn: async () => (await api.get<ConsistencyReport>('/dashboard/consistency')).data,
  });

  // Export-Eingrenzung des Patchplans nach Verteiler-Standort/-Etage.
  const [exportSiteId, setExportSiteId] = useState<number | null>(null);
  const [exportFloorId, setExportFloorId] = useState<number | null>(null);
  const { data: floors } = useQuery({
    queryKey: ['floors'],
    queryFn: async () => (await api.get<Floor[]>('/floors')).data,
  });
  // Etagen des gewählten Standorts (Floor.building.siteId).
  const siteFloors = exportSiteId == null
    ? []
    : (floors ?? []).filter((f) => f.building?.siteId === exportSiteId);

  // Export-Pfad/-Dateiname je nach Eingrenzung (Etage hat Vorrang vor Standort).
  const exportPath = exportFloorId != null
    ? `/export/connections?floorId=${exportFloorId}`
    : exportSiteId != null
      ? `/export/connections?siteId=${exportSiteId}`
      : '/export/connections';
  const exportName = exportFloorId != null
    ? `patchplan-etage-${exportFloorId}`
    : exportSiteId != null
      ? `patchplan-standort-${exportSiteId}`
      : 'patchplan';

  if (!stats) return <LinearProgress />;

  const usage = stats.ports ? Math.round((stats.usedPorts / stats.ports) * 100) : 0;

  const kpis = [
    { label: 'Standorte', value: stats.sites },
    { label: 'Racks', value: stats.racks },
    { label: 'Switches', value: stats.switches },
    // SD-RED-Kachel nur einblenden, wenn welche vorhanden sind.
    ...(stats.sdReds > 0 ? [{ label: 'SD-REDs', value: stats.sdReds }] : []),
    { label: 'Ports', value: stats.ports },
    { label: 'Belegte Ports', value: stats.usedPorts, color: '#2e7d32' },
    { label: 'Freie Ports', value: stats.freePorts, color: '#757575' },
    { label: 'VLANs', value: stats.vlans },
    { label: 'Datendosen', value: stats.outlets },
    { label: 'Defekte Dosen', value: stats.defectiveOutlets, color: stats.defectiveOutlets ? '#c62828' : undefined },
    { label: 'Patchfelder', value: stats.patchPanels },
    { label: 'Endgeräte', value: stats.devices },
    { label: 'Fehler', value: stats.errors, color: stats.errors ? '#c62828' : undefined },
  ];

  return (
    <Box>
      <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 2 }} flexWrap="wrap" useFlexGap>
        <Typography variant="h5">Dashboard</Typography>
        <Box sx={{ flex: 1 }} />
        <LocationFilter
          siteId={exportSiteId}
          onChange={(v) => { setExportSiteId(v); setExportFloorId(null); }}
          includeAll={false}
        />
        {exportSiteId != null && (
          <TextField
            select
            size="small"
            label="Etage"
            value={exportFloorId == null ? '' : String(exportFloorId)}
            onChange={(e) => setExportFloorId(e.target.value === '' ? null : Number(e.target.value))}
            sx={{ minWidth: 180 }}
          >
            <MenuItem value="">Alle Etagen</MenuItem>
            {siteFloors.map((f) => (
              <MenuItem key={f.id} value={String(f.id)}>{f.name}</MenuItem>
            ))}
          </TextField>
        )}
        <ExportMenu
          basePath={exportPath}
          baseName={exportName}
          label="Patchplan exportieren"
          guard={() => (exportSiteId == null ? 'Kein Standort ausgewählt' : null)}
        />
      </Stack>

      <Grid container spacing={2}>
        {kpis.map((k) => (
          <Grid item xs={6} sm={4} md={3} lg={2} key={k.label}>
            <Kpi {...k} />
          </Grid>
        ))}
      </Grid>

      <Grid container spacing={2} sx={{ mt: 1 }}>
        <Grid item xs={12} md={4}>
          <Card>
            <CardContent>
              <Typography variant="h6" gutterBottom>Portauslastung</Typography>
              <Typography variant="h3" sx={{ fontWeight: 700 }}>{usage}%</Typography>
              <LinearProgress variant="determinate" value={usage} sx={{ height: 10, borderRadius: 5, my: 1 }} />
              <Typography variant="body2" color="text.secondary">
                {stats.usedPorts} von {stats.ports} Ports belegt
              </Typography>
            </CardContent>
          </Card>
        </Grid>

        <Grid item xs={12} md={4}>
          <Card>
            <CardContent>
              <Typography variant="h6" gutterBottom>Verkabelung & Link-Status</Typography>
              <Stack spacing={0.75}>
                <StatRow label="Kupfer-Ports" value={stats.copperPorts} />
                <StatRow label="SFP-/Glasfaser-Ports" value={stats.sfpPorts} />
                <Divider sx={{ my: 0.5 }} />
                <StatRow label="Link aktiv (SNMP)" value={stats.linkUp} color="#2e7d32" />
                <StatRow label="kein Link" value={stats.linkDown} color={stats.linkDown ? '#c62828' : undefined} />
              </Stack>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                Link-Status je Switch über „Link-Status abrufen" aktualisieren.
              </Typography>
            </CardContent>
          </Card>
        </Grid>

        <Grid item xs={12} md={4}>
          <Card>
            <CardContent>
              <Stack direction="row" alignItems="baseline" justifyContent="space-between">
                <Typography variant="h6" gutterBottom>Konsistenzprüfung</Typography>
                <Link component={RouterLink} to="/consistency" variant="body2" underline="hover">Alle anzeigen</Link>
              </Stack>
              {!consistency ? (
                <LinearProgress />
              ) : consistency.count === 0 ? (
                <Alert severity="success">Keine Dokumentationsfehler gefunden.</Alert>
              ) : (
                <Stack spacing={1}>
                  <Alert severity="warning">{consistency.count} Hinweise gefunden</Alert>
                  {consistency.issues.slice(0, 5).map((iss, i) => (
                    <Box key={i} sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
                      <Chip size="small" label={iss.type} color="warning" variant="outlined" />
                      <Typography variant="body2">{iss.message}</Typography>
                    </Box>
                  ))}
                </Stack>
              )}
            </CardContent>
          </Card>
        </Grid>

        <Grid item xs={12} md={4}>
          <Card>
            <CardContent>
              <Stack direction="row" alignItems="baseline" justifyContent="space-between">
                <Typography variant="h6" gutterBottom>Letzte Änderungen</Typography>
                <Link component={RouterLink} to="/changes" variant="body2" underline="hover">Alle anzeigen</Link>
              </Stack>
              {stats.recentChanges.length === 0 ? (
                <Typography variant="body2" color="text.secondary">Noch keine Änderungen.</Typography>
              ) : (
                <List dense>
                  {stats.recentChanges.map((c) => (
                    <ListItem key={c.id} disableGutters>
                      <ListItemText
                        primary={`${c.objectType} #${c.objectId} – ${c.action}`}
                        secondary={`${c.user?.name ?? 'System'} · ${new Date(c.createdAt).toLocaleString('de-DE')}`}
                      />
                    </ListItem>
                  ))}
                </List>
              )}
            </CardContent>
          </Card>
        </Grid>
      </Grid>
    </Box>
  );
}

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import {
  Alert, Box, Card, CardActionArea, CardContent, Chip, Divider, Grid, LinearProgress, Link,
  MenuItem, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import { api } from '../api/client';
import { ExportMenu } from '../components/ExportMenu';
import { LocationFilter } from '../components/LocationFilter';
import type { ConsistencyReport, DashboardStats, Floor, PatchPanel, Rack, SwitchModel } from '../types';

function StatRow({ label, value, color }: { label: string; value: number; color?: string }) {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
      <Typography variant="body2" color="text.secondary">{label}</Typography>
      <Typography variant="body1" sx={{ fontWeight: 700, color }}>{value}</Typography>
    </Box>
  );
}

function Kpi({ label, value, color, onClick }: {
  label: string;
  value: number;
  color?: string;
  onClick: () => void;
}) {
  return (
    <Card sx={{ height: '100%' }}>
      <CardActionArea onClick={onClick} sx={{ height: '100%' }}>
        <CardContent sx={{ py: 2 }}>
        <Typography variant="h4" sx={{ fontWeight: 700, color }}>{value}</Typography>
        <Typography variant="body2" color="text.secondary">{label}</Typography>
        </CardContent>
      </CardActionArea>
    </Card>
  );
}

export function Dashboard() {
  const navigate = useNavigate();
  const { data: stats } = useQuery({
    queryKey: ['dashboard'],
    queryFn: async () => (await api.get<DashboardStats>('/dashboard')).data,
  });
  const { data: consistency } = useQuery({
    queryKey: ['consistency'],
    queryFn: async () => (await api.get<ConsistencyReport>('/dashboard/consistency')).data,
  });
  const { data: switches } = useQuery({
    queryKey: ['switches'],
    queryFn: async () => (await api.get<SwitchModel[]>('/switches')).data,
  });
  const { data: patchPanels } = useQuery({
    queryKey: ['patchpanels'],
    queryFn: async () => (await api.get<PatchPanel[]>('/patchpanels')).data,
  });
  const { data: racks } = useQuery({
    queryKey: ['racks'],
    queryFn: async () => (await api.get<Rack[]>('/racks')).data,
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
    { label: 'Standorte', value: stats.sites, path: '/sites' },
    { label: 'Racks', value: stats.racks, path: '/racks' },
    { label: 'Netzwerkknoten', value: stats.switches + stats.sdReds, path: '/switches' },
    { label: 'Ports', value: stats.ports, path: '/switches' },
    { label: 'Belegte Ports', value: stats.usedPorts, color: '#2e7d32', path: '/switches' },
    { label: 'Freie Ports', value: stats.freePorts, color: '#757575', path: '/switches' },
    { label: 'Fehler', value: stats.errors + stats.defectiveOutlets, color: stats.errors || stats.defectiveOutlets ? '#c62828' : undefined, path: '/consistency' },
  ];

  const quickAccess = [
    switches?.[0] && { label: switches[0].hostname, type: 'Netzwerkknoten', path: `/switches/${switches[0].id}` },
    patchPanels?.[0] && { label: patchPanels[0].name, type: 'Patchfeld', path: `/patchpanels/${patchPanels[0].id}` },
    racks?.[0] && { label: racks[0].name, type: 'Rack', path: `/racks/${racks[0].id}` },
  ].filter((item): item is { label: string; type: string; path: string } => !!item);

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

      <Box sx={{
        display: 'grid',
        gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'repeat(3, minmax(0, 1fr))', lg: 'repeat(4, minmax(0, 1fr))', xl: 'repeat(7, minmax(0, 1fr))' },
        gap: 2,
      }}>
        {kpis.map((k) => (
          <Kpi key={k.label} label={k.label} value={k.value} color={k.color} onClick={() => navigate(k.path)} />
        ))}
      </Box>

      <Grid container spacing={2} sx={{ mt: 1 }}>
        <Grid item xs={12} lg={6}>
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

        <Grid item xs={12} lg={6}>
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

        <Grid item xs={12} lg={8}>
          <Card>
            <CardContent>
              <Stack direction="row" alignItems="baseline" justifyContent="space-between">
                <Typography variant="h6" gutterBottom>Letzte Änderungen</Typography>
                <Link component={RouterLink} to="/changes" variant="body2" underline="hover">Alle anzeigen</Link>
              </Stack>
              {stats.recentChanges.length === 0 ? (
                <Typography variant="body2" color="text.secondary">Noch keine Änderungen.</Typography>
              ) : (
                <TableContainer>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Zeitpunkt</TableCell>
                        <TableCell>Benutzer</TableCell>
                        <TableCell>Objekt</TableCell>
                        <TableCell>Änderung</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {stats.recentChanges.slice(0, 6).map((change) => (
                        <TableRow key={change.id} hover>
                          <TableCell>{new Date(change.createdAt).toLocaleString('de-DE')}</TableCell>
                          <TableCell>{change.user?.name ?? 'System'}</TableCell>
                          <TableCell>{change.objectType} #{change.objectId}</TableCell>
                          <TableCell>{change.action}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </CardContent>
          </Card>
        </Grid>

        <Grid item xs={12} lg={4}>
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
                  {consistency.issues.slice(0, 4).map((issue, index) => (
                    <Box key={index} sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
                      <Chip size="small" label={issue.type} color="warning" variant="outlined" />
                      <Typography variant="body2">{issue.message}</Typography>
                    </Box>
                  ))}
                </Stack>
              )}
            </CardContent>
          </Card>
        </Grid>

        {quickAccess.length > 0 && (
          <Grid item xs={12}>
            <Box component="section" aria-labelledby="quick-access-title">
              <Stack direction="row" alignItems="baseline" justifyContent="space-between" sx={{ mb: 1 }}>
                <Typography id="quick-access-title" variant="h6">Schnellzugriff</Typography>
                <Link component={RouterLink} to="/search" variant="body2" underline="hover">Alle Objekte durchsuchen</Link>
              </Stack>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, minmax(0, 1fr))' }, gap: 1 }}>
                {quickAccess.map((item) => (
                  <Card key={item.path}>
                    <CardActionArea component={RouterLink} to={item.path} sx={{ p: 1.5 }}>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>{item.label}</Typography>
                      <Typography variant="caption" color="text.secondary">{item.type}</Typography>
                    </CardActionArea>
                  </Card>
                ))}
              </Box>
            </Box>
          </Grid>
        )}
      </Grid>
    </Box>
  );
}

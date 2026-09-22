import { useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import {
  Alert,
  Box,
  Card,
  CardActionArea,
  CardContent,
  Chip,
  Divider,
  Grid,
  LinearProgress,
  Link,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  MenuItem,
  Skeleton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';
import HistoryIcon from '@mui/icons-material/History';
import RocketLaunchIcon from '@mui/icons-material/RocketLaunch';
import { useConsistency, useDashboardStats, useFloors, useRooms } from '../api/queries';
import { useCurrentTenant } from '../store/tenant';
import { ExportMenu } from '../components/ExportMenu';
import { LocationFilter } from '../components/LocationFilter';
import { PageHeader } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { EmptyState } from '../components/EmptyState';
import { useRecentlyOpenedList } from '../lib/useRecentlyOpened';
import { errorMessage, formatDateTime } from '../lib/format';
import { auditActionColor, auditActionLabel, labelAuditObjectType, labelConsistencyType } from '../lib/labels';
import { statusColors } from '../theme';
import type { DashboardStats } from '../types';

function StatRow({ label, value, color }: { label: string; value: number; color?: string }) {
  return (
    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
      <Typography
        variant="body2"
        sx={{
          color: 'text.secondary',
        }}
      >
        {label}
      </Typography>
      <Typography variant="body1" sx={{ fontWeight: 700, color }}>
        {value}
      </Typography>
    </Box>
  );
}

function Kpi({ label, value, color, to }: { label: string; value: number; color?: string; to: string }) {
  return (
    <Card sx={{ height: '100%' }}>
      <CardActionArea component={RouterLink} to={to} sx={{ height: '100%' }}>
        <CardContent sx={{ py: 2 }}>
          <Typography variant="h4" sx={{ fontWeight: 700, color }}>
            {value}
          </Typography>
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
            }}
          >
            {label}
          </Typography>
        </CardContent>
      </CardActionArea>
    </Card>
  );
}

/**
 * Leerzustand-Karte „Erste Schritte": Checkliste der Grundobjekte mit Häkchen aus
 * den Zählern und Deep-Links. Verschwindet, sobald alle Punkte erledigt sind.
 */
function GettingStarted({ stats, roomCount }: { stats: DashboardStats; roomCount: number | undefined }) {
  const steps = [
    { label: 'Standort anlegen', done: stats.sites > 0, to: '/sites', hint: 'Standort → Gebäude → Etage → Raum' },
    { label: 'Raum anlegen', done: (roomCount ?? 0) > 0, to: '/sites', hint: 'Räume liegen unter Standorte › Etage' },
    { label: 'Rack anlegen', done: stats.racks > 0, to: '/racks', hint: 'Verteilerschrank im Raum' },
    {
      label: 'Netzwerkknoten anlegen',
      done: stats.switches + stats.sdReds > 0,
      to: '/switches',
      hint: 'Switch oder SD-RED mit Ports',
    },
    {
      label: 'Patchfeld anlegen',
      done: stats.patchPanels > 0,
      to: '/patchpanels',
      hint: 'Optional gleich mit Datendosen',
    },
    { label: 'VLAN anlegen', done: stats.vlans > 0, to: '/vlans', hint: 'Für die Port-Zuordnung' },
  ];
  const open = steps.filter((s) => !s.done).length;
  if (open === 0) return null;
  return (
    <Card sx={{ mb: 2, borderColor: 'primary.main' }}>
      <CardContent>
        <Stack
          direction="row"
          spacing={1}
          sx={{
            alignItems: 'center',
            mb: 0.5,
          }}
        >
          <RocketLaunchIcon color="primary" />
          <Typography variant="h6">Erste Schritte</Typography>
          <Chip size="small" label={`${steps.length - open} von ${steps.length} erledigt`} />
        </Stack>
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
            mb: 1,
          }}
        >
          Empfohlene Reihenfolge für einen neuen Mandanten. Jeder Punkt führt direkt zur passenden Seite.
        </Typography>
        <List
          dense
          disablePadding
          sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, columnGap: 2 }}
        >
          {steps.map((s) => (
            <ListItemButton
              key={s.label}
              component={RouterLink}
              to={s.to}
              sx={{ borderRadius: 1 }}
              aria-label={`${s.label}${s.done ? ' (erledigt)' : ''}`}
            >
              <ListItemIcon sx={{ minWidth: 36 }}>
                {s.done ? (
                  <CheckCircleIcon color="success" fontSize="small" />
                ) : (
                  <RadioButtonUncheckedIcon color="disabled" fontSize="small" />
                )}
              </ListItemIcon>
              <ListItemText
                primary={s.label}
                secondary={s.hint}
                slotProps={{
                  primary: s.done ? { sx: { textDecoration: 'line-through', color: 'text.disabled' } } : undefined,
                }}
              />
            </ListItemButton>
          ))}
        </List>
      </CardContent>
    </Card>
  );
}

/** Export der Verbindungsliste mit Eingrenzung nach Standort/Etage (wirkt nur auf den Export). */
function ConnectionExportCard() {
  const [exportSiteId, setExportSiteId] = useState<number | null>(null);
  const [exportFloorId, setExportFloorId] = useState<number | null>(null);
  const { data: floors } = useFloors();
  // Etagen des gewählten Standorts (Floor.building.siteId).
  const siteFloors = useMemo(
    () => (exportSiteId == null ? [] : (floors ?? []).filter((f) => f.building?.siteId === exportSiteId)),
    [floors, exportSiteId],
  );

  // Export-Pfad/-Dateiname je nach Eingrenzung (Etage hat Vorrang vor Standort).
  const exportPath =
    exportFloorId != null
      ? `/export/connections?floorId=${exportFloorId}`
      : exportSiteId != null
        ? `/export/connections?siteId=${exportSiteId}`
        : '/export/connections';
  const exportName =
    exportFloorId != null
      ? `verbindungsliste-etage-${exportFloorId}`
      : exportSiteId != null
        ? `verbindungsliste-standort-${exportSiteId}`
        : 'verbindungsliste';

  return (
    <Card>
      <CardContent>
        <Typography variant="h6" gutterBottom>
          Verbindungsliste exportieren
        </Typography>
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
            mb: 1.5,
          }}
        >
          Switch-Port → Patchfeld → Datendose je Verteiler als CSV, Excel oder PDF. Die Eingrenzung gilt nur für den
          Export, nicht für die Kennzahlen oben.
        </Typography>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={1}
          useFlexGap
          sx={{
            alignItems: { sm: 'center' },
            flexWrap: 'wrap',
          }}
        >
          <LocationFilter
            label="Standort (Export)"
            siteId={exportSiteId}
            onChange={(v) => {
              setExportSiteId(v);
              setExportFloorId(null);
            }}
            includeAll={false}
          />
          <TextField
            select
            size="small"
            label="Etage (Export)"
            value={exportFloorId == null ? '' : String(exportFloorId)}
            onChange={(e) => setExportFloorId(e.target.value === '' ? null : Number(e.target.value))}
            disabled={exportSiteId == null}
            sx={{ minWidth: 180 }}
            slotProps={{
              select: { displayEmpty: true },
              inputLabel: { shrink: true },
            }}
          >
            <MenuItem value="">Alle Etagen</MenuItem>
            {siteFloors.map((f) => (
              <MenuItem key={f.id} value={String(f.id)}>
                {f.name}
              </MenuItem>
            ))}
          </TextField>
          <ExportMenu
            basePath={exportPath}
            baseName={exportName}
            label="Verbindungsliste exportieren"
            size="medium"
            guard={() => (exportSiteId == null ? 'Bitte zuerst einen Standort für den Export wählen.' : null)}
          />
        </Stack>
      </CardContent>
    </Card>
  );
}

function RecentlyOpenedCard() {
  const recent = useRecentlyOpenedList();
  return (
    <Card sx={{ height: '100%' }}>
      <CardContent>
        <Stack
          direction="row"
          spacing={1}
          sx={{
            alignItems: 'center',
            mb: 1,
          }}
        >
          <HistoryIcon color="action" />
          <Typography variant="h6">Zuletzt geöffnet</Typography>
        </Stack>
        {recent.length === 0 ? (
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
            }}
          >
            Detailseiten (Racks, Netzwerkknoten, Räume …), die Sie öffnen, erscheinen hier.
          </Typography>
        ) : (
          <List dense disablePadding>
            {recent.map((r) => (
              <ListItemButton key={r.path} component={RouterLink} to={r.path} sx={{ borderRadius: 1, px: 1 }}>
                <ListItemText
                  primary={r.label}
                  secondary={[r.type, r.sub].filter(Boolean).join(' · ')}
                  slotProps={{
                    primary: { sx: { fontWeight: 600 }, noWrap: true },
                    secondary: { noWrap: true },
                  }}
                />
              </ListItemButton>
            ))}
          </List>
        )}
      </CardContent>
    </Card>
  );
}

export function Dashboard() {
  const statsQ = useDashboardStats();
  const consistencyQ = useConsistency();
  const tenant = useCurrentTenant();
  // Raumzahl für die Checkliste: aus den Mandanten-Zählern, sonst aus der Raumliste.
  const roomsQ = useRooms({ enabled: statsQ.isSuccess && tenant?._count == null });
  const roomCount = tenant?._count?.rooms ?? roomsQ.data?.length;

  return (
    <Box>
      <PageHeader title="Dashboard" subtitle={tenant ? `Mandant ${tenant.name}` : undefined} />

      <QueryState
        query={statsQ}
        skeleton={
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: {
                xs: 'repeat(2, 1fr)',
                sm: 'repeat(3, 1fr)',
                lg: 'repeat(4, 1fr)',
                xl: 'repeat(7, 1fr)',
              },
              gap: 2,
            }}
            aria-busy="true"
          >
            {Array.from({ length: 7 }, (_, i) => (
              <Skeleton key={i} variant="rounded" height={92} />
            ))}
          </Box>
        }
      >
        {(stats) => {
          const usage = stats.ports ? Math.round((stats.usedPorts / stats.ports) * 100) : 0;
          const errorCount = stats.errors + stats.defectiveOutlets;
          const kpis = [
            { label: 'Standorte', value: stats.sites, path: '/sites' },
            { label: 'Racks', value: stats.racks, path: '/racks' },
            { label: 'Netzwerkknoten', value: stats.switches + stats.sdReds, path: '/switches' },
            { label: 'Ports', value: stats.ports, path: '/switches' },
            { label: 'Belegte Ports', value: stats.usedPorts, color: statusColors.kpi.used, path: '/switches' },
            { label: 'Freie Ports', value: stats.freePorts, color: statusColors.kpi.free, path: '/switches' },
            {
              label: 'Hinweise',
              value: errorCount,
              color: errorCount ? statusColors.kpi.error : undefined,
              path: '/consistency',
            },
          ];
          return (
            <>
              <GettingStarted stats={stats} roomCount={roomCount} />

              <Box
                sx={{
                  display: 'grid',
                  gridTemplateColumns: {
                    xs: 'repeat(2, minmax(0, 1fr))',
                    sm: 'repeat(3, minmax(0, 1fr))',
                    lg: 'repeat(4, minmax(0, 1fr))',
                    xl: 'repeat(7, minmax(0, 1fr))',
                  },
                  gap: 2,
                }}
              >
                {kpis.map((k) => (
                  <Kpi key={k.label} label={k.label} value={k.value} color={k.color} to={k.path} />
                ))}
              </Box>

              <Grid container spacing={2} sx={{ mt: 0 }}>
                <Grid size={{ xs: 12, lg: 6 }}>
                  <Card sx={{ height: '100%' }}>
                    <CardContent>
                      <Typography variant="h6" gutterBottom>
                        Portauslastung
                      </Typography>
                      <Typography variant="h3" sx={{ fontWeight: 700 }}>
                        {usage}%
                      </Typography>
                      <LinearProgress
                        variant="determinate"
                        value={usage}
                        sx={{ height: 10, borderRadius: 5, my: 1 }}
                        aria-label={`Portauslastung ${usage} Prozent`}
                      />
                      <Typography
                        variant="body2"
                        sx={{
                          color: 'text.secondary',
                        }}
                      >
                        {stats.usedPorts} von {stats.ports} Ports belegt
                      </Typography>
                    </CardContent>
                  </Card>
                </Grid>

                <Grid size={{ xs: 12, lg: 6 }}>
                  <Card sx={{ height: '100%' }}>
                    <CardContent>
                      <Typography variant="h6" gutterBottom>
                        Verkabelung & Link-Status
                      </Typography>
                      <Stack spacing={0.75}>
                        <StatRow label="Kupfer-Ports" value={stats.copperPorts} />
                        <StatRow label="SFP-/Glasfaser-Ports" value={stats.sfpPorts} />
                        <Divider sx={{ my: 0.5 }} />
                        <StatRow label="Link aktiv (SNMP)" value={stats.linkUp} color={statusColors.link.up} />
                        <StatRow
                          label="kein Link"
                          value={stats.linkDown}
                          color={stats.linkDown ? statusColors.link.down : undefined}
                        />
                      </Stack>
                      <Typography
                        variant="caption"
                        sx={{
                          color: 'text.secondary',
                          display: 'block',
                          mt: 1,
                        }}
                      >
                        Link-Status je Switch über „Link-Status abrufen" aktualisieren.
                      </Typography>
                    </CardContent>
                  </Card>
                </Grid>

                <Grid size={{ xs: 12, lg: 8 }}>
                  <Card sx={{ height: '100%' }}>
                    <CardContent>
                      <Stack
                        direction="row"
                        sx={{
                          alignItems: 'baseline',
                          justifyContent: 'space-between',
                        }}
                      >
                        <Typography variant="h6" gutterBottom>
                          Letzte Änderungen
                        </Typography>
                        <Link component={RouterLink} to="/changes" variant="body2">
                          Alle anzeigen
                        </Link>
                      </Stack>
                      {stats.recentChanges.length === 0 ? (
                        <EmptyState
                          compact
                          title="Noch keine Änderungen"
                          description="Anlegen, Bearbeiten und Löschen werden hier protokolliert."
                        />
                      ) : (
                        <TableContainer>
                          <Table size="small" aria-label="Letzte Änderungen">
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
                                  <TableCell sx={{ whiteSpace: 'nowrap' }}>
                                    {formatDateTime(change.createdAt)}
                                  </TableCell>
                                  <TableCell>{change.user?.name ?? 'System'}</TableCell>
                                  <TableCell>
                                    {labelAuditObjectType(change.objectType)} #{change.objectId}
                                  </TableCell>
                                  <TableCell>
                                    <Chip
                                      size="small"
                                      color={auditActionColor[change.action] ?? 'default'}
                                      label={auditActionLabel[change.action] ?? change.action}
                                    />
                                  </TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </TableContainer>
                      )}
                    </CardContent>
                  </Card>
                </Grid>

                <Grid size={{ xs: 12, lg: 4 }}>
                  <Card sx={{ height: '100%' }}>
                    <CardContent>
                      <Stack
                        direction="row"
                        sx={{
                          alignItems: 'baseline',
                          justifyContent: 'space-between',
                        }}
                      >
                        <Typography variant="h6" gutterBottom>
                          Konsistenzprüfung
                        </Typography>
                        <Link component={RouterLink} to="/consistency" variant="body2">
                          Alle anzeigen
                        </Link>
                      </Stack>
                      {consistencyQ.isLoading ? (
                        <Skeleton variant="rounded" height={48} />
                      ) : consistencyQ.isError ? (
                        <Alert severity="error">{errorMessage(consistencyQ.error)}</Alert>
                      ) : !consistencyQ.data || consistencyQ.data.count === 0 ? (
                        <Alert severity="success">Keine Dokumentationsfehler gefunden.</Alert>
                      ) : (
                        <Stack spacing={1}>
                          <Alert severity="warning">{consistencyQ.data.count} Hinweise gefunden</Alert>
                          {consistencyQ.data.issues.slice(0, 4).map((issue, index) => (
                            <Box key={index} sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
                              <Chip
                                size="small"
                                label={labelConsistencyType(issue.type)}
                                color="warning"
                                variant="outlined"
                              />
                              <Typography variant="body2">
                                {issue.link ? (
                                  <Link component={RouterLink} to={issue.link} color="inherit">
                                    {issue.message}
                                  </Link>
                                ) : (
                                  issue.message
                                )}
                              </Typography>
                            </Box>
                          ))}
                        </Stack>
                      )}
                    </CardContent>
                  </Card>
                </Grid>

                <Grid size={{ xs: 12, lg: 4 }}>
                  <RecentlyOpenedCard />
                </Grid>
                <Grid size={{ xs: 12, lg: 8 }}>
                  <ConnectionExportCard />
                </Grid>
              </Grid>
            </>
          );
        }}
      </QueryState>
    </Box>
  );
}

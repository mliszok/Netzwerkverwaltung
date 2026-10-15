import { useMemo, useState, type ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import {
  Box,
  Card,
  CardActionArea,
  CardContent,
  Chip,
  Grid,
  LinearProgress,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  MenuItem,
  Skeleton,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';
import HistoryIcon from '@mui/icons-material/History';
import RocketLaunchIcon from '@mui/icons-material/RocketLaunch';
import { useDashboardStats, useFloors, useRooms } from '../api/queries';
import { useCurrentTenant } from '../store/tenant';
import { ExportMenu } from '../components/ExportMenu';
import { LocationFilter } from '../components/LocationFilter';
import { PageHeader } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { useRecentlyOpenedList } from '../lib/useRecentlyOpened';
import { statusColors } from '../theme';
import { Accordion, AccordionSummary, AccordionDetails } from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { ConsistencyCard, RecentChangesCard, PortOverviewCard } from '../components/dashboard/DashboardCards';
import type { DashboardStats } from '../types';

/**
 * Kompakte Kennzahl-Kachel mit Deep-Link. `children` erlaubt eine Zusatzzeile
 * unter der Beschriftung (z. B. Auslastungsbalken der Port-Kachel).
 */
function Kpi({ label, value, to, children }: { label: string; value: number; to: string; children?: ReactNode }) {
  return (
    <Card sx={{ height: '100%' }}>
      <CardActionArea component={RouterLink} to={to} sx={{ height: '100%' }}>
        <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
          <Typography variant="h5" component="p" sx={{ fontWeight: 700, lineHeight: 1.2 }}>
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
          {children}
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
      label: 'Netzwerkgerät anlegen',
      done: stats.switches + stats.sdReds + (stats.customNodes ?? 0) > 0,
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
  const pendingSteps = steps.filter((s) => !s.done);
  const open = pendingSteps.length;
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
            flexWrap: 'wrap',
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
          {pendingSteps.map((s) => (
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
    <Card>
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
            Detailseiten (Racks, Netzwerkgeräte, Räume …), die Sie öffnen, erscheinen hier.
          </Typography>
        ) : (
          <List dense disablePadding>
            {recent.map((r) => (
              <ListItemButton key={r.path} component={RouterLink} to={r.path} sx={{ borderRadius: 1, px: 1 }}>
                <ListItemText
                  primary={r.label}
                  secondary={[r.type, r.sub].filter(Boolean).join(' · ')}
                  slotProps={{
                    primary: { sx: { fontWeight: 600, overflowWrap: 'anywhere' } },
                    secondary: { sx: { overflowWrap: 'anywhere' } },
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
  const tenant = useCurrentTenant();
  const roomsQ = useRooms({ enabled: statsQ.isSuccess && tenant?._count == null });
  const roomCount = tenant?._count?.rooms ?? roomsQ.data?.length;
  return (
    <Box sx={{ maxWidth: 1460, mx: 'auto' }}>
      <PageHeader title="Dashboard" subtitle={tenant ? `Mandant ${tenant.name}` : undefined} />
      <QueryState
        query={statsQ}
        skeleton={
          <Grid container spacing={2} aria-busy="true">
            {Array.from({ length: 4 }, (_, i) => (
              <Grid key={i} size={{ xs: 6, md: 3 }}>
                <Skeleton variant="rounded" height={84} />
              </Grid>
            ))}
          </Grid>
        }
      >
        {(stats) => {
          const usage = stats.ports ? Math.round((stats.usedPorts / stats.ports) * 100) : 0;
          return (
            <>
              <GettingStarted stats={stats} roomCount={roomCount} />
              <Grid container spacing={2}>
                <Grid size={{ xs: 6, md: 3 }}>
                  <Kpi label="Standorte" value={stats.sites} to="/sites" />
                </Grid>
                <Grid size={{ xs: 6, md: 3 }}>
                  <Kpi label="Racks" value={stats.racks} to="/racks" />
                </Grid>
                <Grid size={{ xs: 6, md: 3 }}>
                  <Kpi
                    label="Netzwerkgeräte"
                    value={stats.switches + stats.sdReds + (stats.customNodes ?? 0)}
                    to="/switches"
                  />
                </Grid>
                <Grid size={{ xs: 6, md: 3 }}>
                  <Kpi label="Ports insgesamt" value={stats.ports} to="/switches">
                    <LinearProgress
                      variant="determinate"
                      value={usage}
                      sx={{ height: 6, borderRadius: 3, mt: 1, mb: 0.5 }}
                      aria-label={`Portauslastung ${usage} Prozent`}
                    />
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                      <Box component="span" sx={{ color: statusColors.kpi.used, fontWeight: 600 }}>
                        {stats.usedPorts} belegt
                      </Box>
                      {` · ${stats.freePorts} frei · ${usage} %`}
                    </Typography>
                  </Kpi>
                </Grid>
              </Grid>
              <Box
                sx={{
                  mt: 2,
                  display: 'grid',
                  gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' },
                  gap: 2,
                  alignItems: 'start',
                }}
              >
                <Stack spacing={{ xs: 0, md: 2 }} sx={{ minWidth: 0, display: { xs: 'contents', md: 'flex' } }}>
                  <Box sx={{ minWidth: 0, order: { xs: 1, md: 0 } }}>
                    <ConsistencyCard />
                  </Box>
                  <Box sx={{ minWidth: 0, order: { xs: 4, md: 0 } }}>
                    <PortOverviewCard stats={stats} />
                  </Box>
                  <Accordion disableGutters sx={{ order: { xs: 5, md: 0 }, minWidth: 0 }}>
                    <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                      <Typography>Verbindungsliste exportieren</Typography>
                    </AccordionSummary>
                    <AccordionDetails sx={{ p: 0 }}>
                      <ConnectionExportCard />
                    </AccordionDetails>
                  </Accordion>
                </Stack>
                <Stack spacing={{ xs: 0, md: 2 }} sx={{ minWidth: 0, display: { xs: 'contents', md: 'flex' } }}>
                  <Box sx={{ minWidth: 0, order: { xs: 2, md: 0 } }}>
                    <RecentChangesCard stats={stats} />
                  </Box>
                  <Box sx={{ minWidth: 0, order: { xs: 3, md: 0 } }}>
                    <RecentlyOpenedCard />
                  </Box>
                </Stack>
              </Box>
            </>
          );
        }}
      </QueryState>
    </Box>
  );
}

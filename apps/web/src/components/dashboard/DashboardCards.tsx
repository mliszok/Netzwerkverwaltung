import { useMemo } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Card,
  CardContent,
  Chip,
  Divider,
  Link,
  List,
  ListItem,
  Skeleton,
  Stack,
  Typography,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { useConsistency } from '../../api/queries';
import { EmptyState } from '../EmptyState';
import { errorMessage, formatDateTime } from '../../lib/format';
import { auditActionColor, auditActionLabel, labelConsistencyType } from '../../lib/labels';
import { auditObjectLabel } from '../../lib/auditText';
import { statusColors } from '../../theme';
import type { ConsistencyReport, DashboardStats } from '../../types';

export function ConsistencyCard() {
  const query = useConsistency();
  const groups = useMemo(() => {
    const grouped = new Map<string, ConsistencyReport['issues']>();
    for (const issue of query.data?.issues ?? []) {
      const issues = grouped.get(issue.type) ?? [];
      issues.push(issue);
      grouped.set(issue.type, issues);
    }
    return [...grouped].sort((a, b) => b[1].length - a[1].length);
  }, [query.data]);
  return (
    <Card>
      <CardContent>
        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline', gap: 1, mb: 1.5 }}>
          <Typography variant="h6" component="h2">
            Konsistenzprüfung
          </Typography>
          <Link component={RouterLink} to="/consistency" variant="body2">
            Alle Hinweise
          </Link>
        </Stack>
        {query.isLoading ? (
          <Skeleton variant="rounded" height={60} />
        ) : query.isError ? (
          <Alert severity="error">{errorMessage(query.error)}</Alert>
        ) : !query.data?.count ? (
          <Alert severity="success">Keine Dokumentationsfehler gefunden.</Alert>
        ) : (
          <>
            <Alert severity="warning" sx={{ mb: 1 }}>
              {query.data.count} Hinweise gefunden
            </Alert>
            {groups.slice(0, 4).map(([type, issues]) => (
              <Accordion
                key={type}
                disableGutters
                elevation={0}
                sx={{ '&:before': { display: 'none' }, bgcolor: 'transparent' }}
              >
                <AccordionSummary expandIcon={<ExpandMoreIcon />} sx={{ px: 0, minHeight: 48 }}>
                  <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
                    <Typography variant="body2">{labelConsistencyType(type)}</Typography>
                    <Chip size="small" label={issues.length} />
                  </Stack>
                </AccordionSummary>
                <AccordionDetails sx={{ p: 0, pb: 1 }}>
                  <List dense disablePadding>
                    {issues.slice(0, 5).map((issue, index) => (
                      <ListItem key={`${issue.objectType}:${issue.objectId}:${index}`} sx={{ px: 0 }}>
                        <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                          {issue.link ? (
                            <Link component={RouterLink} to={issue.link}>
                              {issue.message}
                            </Link>
                          ) : (
                            issue.message
                          )}
                        </Typography>
                      </ListItem>
                    ))}
                  </List>
                  {issues.length > 5 && (
                    <Link component={RouterLink} to={`/consistency?type=${encodeURIComponent(type)}`} variant="body2">
                      Alle {issues.length} Hinweise dieses Typs
                    </Link>
                  )}
                </AccordionDetails>
              </Accordion>
            ))}
            {groups.length > 4 && (
              <Typography variant="caption" color="text.secondary">
                Weitere {groups.length - 4} Hinweisarten in der Konsistenzprüfung.
              </Typography>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

export function RecentChangesCard({ stats }: { stats: DashboardStats }) {
  return (
    <Card>
      <CardContent>
        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline', gap: 1, mb: 1.5 }}>
          <Typography variant="h6" component="h2">
            Letzte Änderungen
          </Typography>
          <Link component={RouterLink} to="/changes" variant="body2">
            Verlauf
          </Link>
        </Stack>
        {!stats.recentChanges.length ? (
          <EmptyState
            compact
            title="Noch keine Änderungen"
            description="Anlegen, Bearbeiten und Löschen werden hier protokolliert."
          />
        ) : (
          <List disablePadding aria-label="Letzte Änderungen">
            {stats.recentChanges.slice(0, 5).map((change, index) => (
              <ListItem
                key={change.id}
                divider={index < Math.min(5, stats.recentChanges.length) - 1}
                disableGutters
                sx={{ display: 'block', py: 1.5 }}
              >
                <Stack direction="row" sx={{ alignItems: 'flex-start', justifyContent: 'space-between', gap: 1 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere', minWidth: 0 }}>
                    {auditObjectLabel(change)}
                  </Typography>
                  <Chip
                    size="small"
                    color={auditActionColor[change.action] ?? 'default'}
                    label={auditActionLabel[change.action] ?? change.action}
                    sx={{ flexShrink: 0 }}
                  />
                </Stack>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                  {formatDateTime(change.createdAt)} · {change.user?.name ?? 'System'}
                </Typography>
              </ListItem>
            ))}
          </List>
        )}
      </CardContent>
    </Card>
  );
}

export function PortOverviewCard({ stats }: { stats: DashboardStats }) {
  const known = stats.linkUp + stats.linkDown;
  const unknown = Math.max(0, stats.ports - known);
  return (
    <Card>
      <CardContent>
        <Typography variant="h6" component="h2" gutterBottom>
          Verkabelung & Link-Status
        </Typography>
        <Box
          component="dl"
          sx={{
            display: 'grid',
            gridTemplateColumns: '1fr auto',
            gap: 1,
            m: 0,
            '& dt': { color: 'text.secondary' },
            '& dd': { m: 0, textAlign: 'right', fontVariantNumeric: 'tabular-nums' },
          }}
        >
          <Typography component="dt" variant="body2">
            Kupfer-Ports
          </Typography>
          <Typography component="dd" variant="body2">
            {stats.copperPorts}
          </Typography>
          <Typography component="dt" variant="body2">
            SFP-/Glasfaser-Ports
          </Typography>
          <Typography component="dd" variant="body2">
            {stats.sfpPorts}
          </Typography>
        </Box>
        <Divider sx={{ my: 1.5 }} />
        {!known ? (
          <Alert severity="info">{stats.ports ? 'Keine Linkdaten vorhanden.' : 'Noch keine Ports erfasst.'}</Alert>
        ) : (
          <Stack direction="row" sx={{ gap: 2, flexWrap: 'wrap' }}>
            <Typography variant="body2" sx={{ color: statusColors.link.up }}>
              {stats.linkUp} Link aktiv
            </Typography>
            <Typography variant="body2" sx={{ color: stats.linkDown ? statusColors.link.down : 'text.secondary' }}>
              {stats.linkDown} ohne Link
            </Typography>
          </Stack>
        )}
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
          {known} von {stats.ports} Ports mit dokumentiertem SNMP-Linkstatus{unknown ? ` · ${unknown} unbekannt` : ''}.
          Linkdaten am jeweiligen Netzwerkgerät abrufen.
        </Typography>
      </CardContent>
    </Card>
  );
}

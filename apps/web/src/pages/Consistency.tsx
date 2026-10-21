import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  Stack,
  TextField,
  MenuItem,
  Typography,
} from '@mui/material';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlined';
import RefreshIcon from '@mui/icons-material/Refresh';
import { useConsistency, useSites } from '../api/queries';
import { PageHeader } from '../components/PageHeader';
import { ChecksNavigation } from '../components/ChecksNavigation';
import { QueryState } from '../components/QueryState';
import { EmptyState } from '../components/EmptyState';
import { labelConsistencyType } from '../lib/labels';
import { usePersistentState } from '../lib/usePersistentState';
import { formatDateTime } from '../lib/format';
import { api } from '../api/client';
import { useRole } from '../lib/useRole';
import { useAuth } from '../store/auth';
import { IssueWorkflowDialog, type Workflow } from '../components/IssueWorkflowDialog';
import { issueKey } from '../lib/issueWorkflow';

export function Consistency() {
  const q = useConsistency();
  const sites = useSites();
  const [siteId, setSite] = usePersistentState('nv_consistency_site', '');
  const { canWrite } = useRole();
  const user = useAuth((s) => s.user);
  const workflows = useQuery({
    queryKey: ['workflows'],
    queryFn: async () =>
      (await api.get<{ items: Workflow[]; users: { email: string; name: string }[] }>('/resources/workflows')).data,
  });
  const [editing, setEditing] = useState<NonNullable<typeof q.data>['issues'][number]>();
  const [workState, setWorkState] = usePersistentState('nv_consistency_work', 'due');
  const workflowOf = (issue: NonNullable<typeof q.data>['issues'][number]) =>
    workflows.data?.items.find((w) => w.key === issueKey(issue));
  const [type, setType] = usePersistentState('nv_consistency_type', '');
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = usePersistentState('nv_consistency_search', '');
  const [severity, setSeverity] = usePersistentState('nv_consistency_severity', '');
  useEffect(() => {
    const requestedType = params.get('type');
    if (!requestedType) return;
    setType(requestedType);
    setSite('');
    setSearch('');
    setSeverity('');
    setWorkState('all');
    const next = new URLSearchParams(params);
    next.delete('type');
    setParams(next, { replace: true });
  }, [params, setParams, setType, setSite, setSearch, setSeverity, setWorkState]);
  const priority = (value: string) =>
    /conflict|defect|error|mismatch|DOPPELT|DEFEKT/i.test(value) ? 'error' : 'warning';
  const issues = (q.data?.issues ?? [])
    .filter((i) => {
      const w = workflowOf(i),
        deferred = !!w?.deferredUntil && new Date(w.deferredUntil) > new Date();
      return (
        (!siteId || String(i.siteId ?? 'none') === siteId) &&
        (!type || i.type === type) &&
        (!severity || priority(i.type) === severity) &&
        i.message.toLocaleLowerCase().includes(search.toLocaleLowerCase()) &&
        (workState !== 'mine' || w?.assigneeEmail === user?.email) &&
        (workState !== 'due' || !deferred) &&
        (workState !== 'deferred' || deferred)
      );
    })
    .sort((a, b) => (priority(a.type) === priority(b.type) ? 0 : priority(a.type) === 'error' ? -1 : 1));

  // Zusammenfassung je Hinweistyp (Chips über der Liste).
  const summary = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of q.data?.issues ?? []) m.set(i.type, (m.get(i.type) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [q.data]);

  return (
    <Box>
      <ChecksNavigation current="consistency" />
      <PageHeader
        title="Technische Konsistenz"
        subtitle="Dokumentationslücken und Widersprüche – jeder Hinweis führt zum betroffenen Objekt."
        search={
          <TextField
            select
            size="small"
            label="Arbeitsstand"
            value={workState}
            onChange={(e) => setWorkState(e.target.value)}
            sx={{ minWidth: 190 }}
          >
            <MenuItem value="due">Fällige Hinweise</MenuItem>
            <MenuItem value="all">Alle Hinweise</MenuItem>
            <MenuItem value="mine">Mir zugewiesen</MenuItem>
            <MenuItem value="deferred">Zurückgestellt</MenuItem>
          </TextField>
        }
        filters={
          <>
            <TextField
              select
              size="small"
              label="Standort"
              value={siteId}
              onChange={(e) => setSite(e.target.value)}
              sx={{ minWidth: 170 }}
            >
              <MenuItem value="">Alle Standorte</MenuItem>
              <MenuItem value="none">Ohne Standort</MenuItem>
              {sites.data?.map((site) => (
                <MenuItem key={site.id} value={String(site.id)}>
                  {site.name}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              size="small"
              label="Standort / Suchtext"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <TextField
              select
              size="small"
              label="Priorität"
              value={severity}
              onChange={(e) => setSeverity(e.target.value)}
              sx={{ minWidth: 160 }}
            >
              <MenuItem value="">Alle</MenuItem>
              <MenuItem value="error">Konflikt / Fehler</MenuItem>
              <MenuItem value="warning">Dokumentationshinweis</MenuItem>
            </TextField>
            {(type || search || severity || siteId || workState !== 'due') && (
              <Button
                onClick={() => {
                  setType('');
                  setSearch('');
                  setSeverity('');
                  setSite('');
                  setWorkState('due');
                }}
              >
                Filter zurücksetzen
              </Button>
            )}
          </>
        }
        actions={
          <Button startIcon={<RefreshIcon />} onClick={() => q.refetch()} disabled={q.isFetching}>
            {q.isFetching ? 'Prüfe …' : 'Erneut prüfen'}
          </Button>
        }
      />
      <Card>
        <CardContent>
          <QueryState query={q}>
            {(data) =>
              data.count === 0 ? (
                <EmptyState
                  icon={<CheckCircleOutlineIcon fontSize="inherit" color="success" />}
                  title="Keine Hinweise aus den ausgeführten Prüfregeln"
                  description="Keine Hinweise aus den ausgeführten Prüfregeln."
                />
              ) : (
                <>
                  <Alert severity="warning" sx={{ mb: 1 }}>
                    {data.count} Hinweise gefunden
                  </Alert>
                  <Stack
                    direction="row"
                    spacing={1}
                    useFlexGap
                    sx={{
                      flexWrap: 'wrap',
                      mb: 1,
                    }}
                  >
                    {summary.map(([type, n]) => (
                      <Chip
                        key={type}
                        size="small"
                        variant="outlined"
                        onClick={() => setType(type)}
                        label={`${labelConsistencyType(type)}: ${n}`}
                      />
                    ))}
                  </Stack>
                  <Typography variant="body2">
                    {issues.length} von {data.count} Hinweisen · Stand{' '}
                    {formatDateTime(new Date(q.dataUpdatedAt).toISOString())}
                  </Typography>
                  <List dense aria-label="Hinweise">
                    {issues.map((iss, i) => (
                      <ListItem
                        key={issueKey(iss) + ':' + i}
                        disablePadding
                        sx={{ flexWrap: 'wrap', borderBottom: 1, borderColor: 'divider' }}
                      >
                        {iss.link ? (
                          <ListItemButton
                            component={RouterLink}
                            to={
                              iss.link +
                              (iss.link.includes('?') ? '&' : '?') +
                              'returnTo=' +
                              encodeURIComponent('/consistency')
                            }
                          >
                            <Chip
                              size="small"
                              label={labelConsistencyType(iss.type)}
                              color="warning"
                              variant="outlined"
                              sx={{ mr: 1.5 }}
                            />
                            <ListItemText primary={iss.message} />
                          </ListItemButton>
                        ) : (
                          <ListItemButton disabled>
                            <Chip
                              size="small"
                              label={labelConsistencyType(iss.type)}
                              color="warning"
                              variant="outlined"
                              sx={{ mr: 1.5 }}
                            />
                            <ListItemText primary={iss.message} />
                          </ListItemButton>
                        )}
                        <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', ml: 2, mb: 1 }} spacing={1}>
                          {workflowOf(iss)?.assigneeEmail && (
                            <Chip
                              size="small"
                              label={
                                workflows.data?.users.find((u) => u.email === workflowOf(iss)?.assigneeEmail)?.name ??
                                workflowOf(iss)?.assigneeEmail
                              }
                            />
                          )}
                          {workflowOf(iss)?.deferredUntil && (
                            <Chip
                              size="small"
                              label={'Zurückgestellt bis ' + formatDateTime(workflowOf(iss)!.deferredUntil!)}
                            />
                          )}
                          {workflowOf(iss)?.reason && (
                            <Typography variant="caption">{workflowOf(iss)?.reason}</Typography>
                          )}
                          {canWrite && (
                            <Button size="small" onClick={() => setEditing(iss)}>
                              Zuständigkeit / Zurückstellung
                            </Button>
                          )}
                        </Stack>
                      </ListItem>
                    ))}
                  </List>
                </>
              )
            }
          </QueryState>
        </CardContent>
      </Card>
      {workflows.isError && (
        <Alert severity="error">
          Zuständigkeiten konnten nicht geladen werden.
          <Button onClick={() => void workflows.refetch()}>Erneut laden</Button>
        </Alert>
      )}
      {editing && (
        <IssueWorkflowDialog
          issue={editing}
          workflow={workflowOf(editing)}
          users={workflows.data?.users ?? []}
          onClose={() => {
            setEditing(undefined);
            void workflows.refetch();
          }}
        />
      )}
    </Box>
  );
}

import { useDeferredValue, useMemo } from 'react';
import { useUrlFilters } from '../lib/useUrlFilters';
import { useNavigate } from 'react-router-dom';
import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  IconButton,
  MenuItem,
  Stack,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import AssignmentIcon from '@mui/icons-material/Assignment';
import { queryKeys, usePatchPlans } from '../api/queries';
import { useRole } from '../lib/useRole';
import { useCrudDialog } from '../lib/useCrudDialog';
import { formatDateTime } from '../lib/format';
import { PATCH_PLAN_STATUS } from '../lib/labels';
import { ScrollTable } from '../components/ScrollTable';
import { FormDialog } from '../components/FormDialog';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { PageHeader, type ActiveFilter, type HeaderAction } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { EmptyState } from '../components/EmptyState';
import { EntityLink } from '../components/EntityLink';
import { TableSearch, matchesSearch } from '../components/TableSearch';
import type { PatchPlan, PatchPlanStatus } from '../types';

interface PlanForm {
  title: string;
  description: string;
}
const EMPTY: PlanForm = { title: '', description: '' };
const STATUS_ORDER: PatchPlanStatus[] = ['DRAFT', 'APPROVED', 'IMPLEMENTED'];

export function PatchPlans() {
  const navigate = useNavigate();
  const { canWrite, canDelete } = useRole();
  const q = usePatchPlans();

  const [filters, updateFilters] = useUrlFilters('nv_list_patchplans', { q: '', status: '' });
  const search = filters.q;
  const setSearch = (q: string) => updateFilters({ q }, true);
  const deferredSearch = useDeferredValue(search);
  const statusFilter = STATUS_ORDER.includes(filters.status as PatchPlanStatus) ? filters.status as PatchPlanStatus : '';
  const setStatusFilter = (status: PatchPlanStatus | '') => updateFilters({ status });

  const crud = useCrudDialog<PatchPlan, PlanForm, PatchPlan>({
    endpoint: '/patchplans',
    invalidate: [queryKeys.patchplans.all, queryKeys.patchplans.details],
    empty: EMPTY,
    toForm: (p) => ({ title: p.title, description: p.description ?? '' }),
    toPayload: (f) => ({ title: f.title, description: f.description }),
    validate: (f) => (!f.title.trim() ? 'Titel ist erforderlich.' : null),
    entityLabel: 'Patchplan',
    // Neuer Plan → direkt zur Detailseite (Positionen erfassen).
    onSaved: (plan, { mode }) => {
      if (mode === 'create' && plan?.id) navigate(`/patchplans/${plan.id}`);
    },
  });
  const { form, patch } = crud;

  const filtered = useMemo(
    () =>
      (q.data ?? [])
        .filter((p) => statusFilter === '' || p.status === statusFilter)
        .filter((p) => matchesSearch(deferredSearch, [p.title, p.description, p.createdBy?.name])),
    [q.data, statusFilter, deferredSearch],
  );
  const filterActive = statusFilter !== '' || deferredSearch.trim() !== '';

  // Gesetzte Filter für Zähler und Chips im Seitenkopf (die Suche bleibt ohnehin sichtbar).
  const activeFilters: ActiveFilter[] =
    statusFilter !== ''
      ? [
          {
            key: 'status',
            label: `Status: ${PATCH_PLAN_STATUS[statusFilter].label}`,
            onClear: () => setStatusFilter(''),
          },
        ]
      : [];
  const actionItems: HeaderAction[] = canWrite
    ? [{ key: 'create', label: 'Neuer Plan', icon: <AddIcon />, primary: true, onClick: () => crud.open() }]
    : [];

  return (
    <Box>
      <PageHeader
        title="Patchplanung"
        subtitle="Geplante Patchänderungen (Verbinden/Trennen) erfassen, prüfen, genehmigen und umsetzen"
        meta={
          q.data && (
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              {filtered.length} von {q.data.length} Plänen
            </Typography>
          )
        }
        search={
          <TableSearch
            value={search}
            onChange={setSearch}
            placeholder="Titel, Beschreibung, Ersteller …"
            label="Patchpläne durchsuchen"
          />
        }
        filters={
          <TextField
            select
            size="small"
            label="Status"
            value={statusFilter}
            sx={{ minWidth: 150 }}
            onChange={(e) => setStatusFilter(e.target.value as PatchPlanStatus | '')}
          >
            <MenuItem value="">Alle Status</MenuItem>
            {STATUS_ORDER.map((s) => (
              <MenuItem key={s} value={s}>
                {PATCH_PLAN_STATUS[s].label}
              </MenuItem>
            ))}
          </TextField>
        }
        activeFilters={activeFilters}
        actionItems={actionItems}
      />
      <Card>
        <CardContent>
          <QueryState query={q}>
            {(plans) =>
              plans.length === 0 ? (
                <EmptyState
                  icon={<AssignmentIcon fontSize="inherit" />}
                  title="Noch keine Patchpläne"
                  description="Ein Patchplan bündelt geplante Verbindungen/Trennungen zwischen Switch-Ports und Patchfeld-Ports. Er wird geprüft, genehmigt und dann in einem Schritt umgesetzt."
                  action={
                    canWrite && (
                      <Button variant="contained" startIcon={<AddIcon />} onClick={() => crud.open()}>
                        Neuer Plan
                      </Button>
                    )
                  }
                />
              ) : filtered.length === 0 ? (
                <EmptyState
                  variant="filtered"
                  onResetFilter={() => {
                    setSearch('');
                    setStatusFilter('');
                  }}
                />
              ) : (
                <ScrollTable size="small" aria-label="Patchpläne">
                  <TableHead>
                    <TableRow>
                      <TableCell>Titel</TableCell>
                      <TableCell>Status</TableCell>
                      <TableCell align="right">Positionen</TableCell>
                      <TableCell>Erstellt von</TableCell>
                      <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>Zuletzt geändert</TableCell>
                      <TableCell align="right">Aktionen</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {filtered.map((p) => (
                      <TableRow
                        key={p.id}
                        hover
                        sx={{ cursor: 'pointer' }}
                        onClick={() => navigate(`/patchplans/${p.id}`)}
                      >
                        <TableCell>
                          <EntityLink to={`/patchplans/${p.id}`} fontWeight={600}>
                            {p.title}
                          </EntityLink>
                          {p.description && (
                            <Typography
                              variant="caption"
                              noWrap
                              sx={{
                                color: 'text.secondary',
                                display: 'block',
                                maxWidth: 420,
                              }}
                            >
                              {p.description}
                            </Typography>
                          )}
                        </TableCell>
                        <TableCell>
                          <Chip
                            size="small"
                            label={PATCH_PLAN_STATUS[p.status].label}
                            color={PATCH_PLAN_STATUS[p.status].color}
                          />
                        </TableCell>
                        <TableCell align="right">{p._count?.items ?? 0}</TableCell>
                        <TableCell>{p.createdBy?.name ?? '-'}</TableCell>
                        <TableCell sx={{ display: { xs: 'none', md: 'table-cell' }, whiteSpace: 'nowrap' }}>
                          {formatDateTime(p.updatedAt)}
                        </TableCell>
                        <TableCell align="right" onClick={(e) => e.stopPropagation()}>
                          {canDelete && (
                            <Tooltip title="Löschen">
                              <IconButton
                                size="small"
                                color="error"
                                aria-label={`Patchplan ${p.title} löschen`}
                                onClick={() => crud.askRemove(p)}
                              >
                                <DeleteIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </ScrollTable>
              )
            }
          </QueryState>
          {filterActive && filtered.length > 0 && (
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
                display: 'block',
                mt: 1,
              }}
            >
              Filter aktiv – {filtered.length} Pläne angezeigt.
            </Typography>
          )}
        </CardContent>
      </Card>

      <FormDialog
        {...crud.dialogProps}
        title={crud.isEdit ? 'Patchplan bearbeiten' : 'Neuer Patchplan'}
        submitLabel={crud.isEdit ? 'Speichern' : 'Anlegen'}
      >
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField
            label="Titel"
            value={form.title}
            required
            fullWidth
            // eslint-disable-next-line jsx-a11y/no-autofocus -- gewollt: Fokus ins erste Feld des gerade geöffneten Dialogs
            autoFocus
            onChange={(e) => patch({ title: e.target.value })}
          />
          <TextField
            label="Beschreibung"
            value={form.description}
            multiline
            minRows={2}
            fullWidth
            onChange={(e) => patch({ description: e.target.value })}
          />
        </Stack>
      </FormDialog>

      <ConfirmDialog
        {...crud.confirmProps}
        title="Patchplan löschen"
        confirmLabel="Löschen"
        message={crud.toDelete ? `Patchplan „${crud.toDelete.title}" wirklich löschen?` : ''}
      />
    </Box>
  );
}

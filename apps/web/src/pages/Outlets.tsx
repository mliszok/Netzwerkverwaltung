import { Fragment, useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  IconButton,
  Stack,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TableSortLabel,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import ReportProblemIcon from '@mui/icons-material/ReportProblem';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ComputerIcon from '@mui/icons-material/Computer';
import UnfoldMoreIcon from '@mui/icons-material/UnfoldMore';
import UnfoldLessIcon from '@mui/icons-material/UnfoldLess';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import SettingsInputHdmiIcon from '@mui/icons-material/SettingsInputHdmi';
import { api } from '../api/client';
import { queryKeys, useOutlets, useRooms, useSites } from '../api/queries';
import { useRole } from '../lib/useRole';
import { useCrudDialog } from '../lib/useCrudDialog';
import { errorMessage } from '../lib/format';
import { toast } from '../lib/toast';
import { panelPortPath } from '../lib/chain';
import { allGroupKeys, groupBySiteThenFloorThenRoom, matchesSite } from '../lib/location';
import { shouldStartExpanded, useCollapse } from '../lib/useCollapse';
import { useUrlFilters } from '../lib/useUrlFilters';
import { useMetadataBulkEdit } from '../components/bulk/useMetadataBulkEdit';
import { ScrollTable } from '../components/ScrollTable';
import { FormDialog } from '../components/FormDialog';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { LocationFilter, useSiteFilter } from '../components/LocationFilter';
import { TableSearch, matchesSearch } from '../components/TableSearch';
import { SavedViews, viewFlag, viewId, viewText } from '../components/SavedViews';
import { BulkOutletFields, type BulkOutletData } from '../components/BulkOutletFields';
import { GroupRow } from '../components/GroupRow';
import { PageHeader, type ActiveFilter, type HeaderAction } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { EmptyState } from '../components/EmptyState';
import { EntityLink } from '../components/EntityLink';
import { OutletOccupancy } from '../components/outlet/OutletOccupancy';
import {
  EMPTY_OUTLET_FORM,
  OutletFormFields,
  outletToForm,
  outletToPayload,
  validateOutletForm,
  type OutletForm,
} from '../components/outlet/OutletFormFields';
import { OutletImportDialog } from '../components/outlet/OutletImportDialog';
import {
  OUTLET_SORT_COLUMNS,
  outletSortKey,
  sortOutlets,
  type OutletSortKey,
} from '../components/outlet/outletSorting';
import type { Outlet } from '../types';

export function Outlets() {
  const navigate = useNavigate();
  const { canWrite, canDelete } = useRole();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();

  const q = useOutlets();
  const { data: rooms } = useRooms({ enabled: canWrite });
  // Nur für die Beschriftung des aktiven Standortfilters (gleicher Cache wie der LocationFilter).
  const { data: sites } = useSites();

  // Filter bleiben (wie der Standortfilter) über Besuche hinweg erhalten.
  const [filters, updateFilters] = useUrlFilters('nv_list_outlets', { defective: false, connected: false, shared: false, q: '', sort: '', order: '' });
  const { defective: defectiveOnly, connected: connectedOnly, shared: sharedOnly, q: search, sort: sortBy, order: sortOrder } = filters;
  const setDefectiveOnly = (defective: boolean) => updateFilters({ defective });
  const setConnectedOnly = (connected: boolean) => updateFilters({ connected });
  const setSharedOnly = (shared: boolean) => updateFilters({ shared });
  const setSearch = (q: string) => updateFilters({ q }, true);
  const setSortBy = (sort: string) => updateFilters({ sort });
  const setSortOrder = (order: string) => updateFilters({ order });
  const deferredSearch = useDeferredValue(search);
  const { siteId, setSiteId } = useSiteFilter('nv_filter_outlets');
  // Leere Werte bedeuten die Standardsortierung; ältere gespeicherte Ansichten bleiben kompatibel.
  const sortKey = outletSortKey(sortBy);
  const sortDirection = sortOrder === 'desc' ? 'desc' : 'asc';
  const handleSort = (key: OutletSortKey) => {
    updateFilters({ sort: key === 'label' ? '' : key, order: sortKey === key && sortDirection === 'asc' ? 'desc' : '' });
  };
  const [importOpen, setImportOpen] = useState(false);
  // Anlege-Modus: einzeln oder mehrere (Muster-Generator).
  const [createMode, setCreateMode] = useState<'single' | 'multi'>('single');
  const [bulkData, setBulkData] = useState<BulkOutletData | null>(null);
  const handleBulkChange = useCallback((d: BulkOutletData) => setBulkData(d), []);

  const crud = useCrudDialog<Outlet, OutletForm>({
    endpoint: '/outlets',
    invalidate: [queryKeys.outlets.all, queryKeys.outlets.details, queryKeys.rooms.details, queryKeys.devices.all],
    empty: EMPTY_OUTLET_FORM,
    toForm: outletToForm,
    toPayload: (f, { editing }) => outletToPayload(f, editing),
    validate: validateOutletForm,
    entityLabel: 'Datendose',
  });

  const openCreate = useCallback(
    (initial?: Partial<OutletForm>) => {
      setCreateMode('single');
      setBulkData(null);
      crud.open(initial);
    },
    [crud],
  );

  // Deep-Link aus der Raum-Detailseite: /outlets?roomId=12 öffnet den Dialog mit vorbelegtem Raum.
  const presetRoomId = params.get('roomId');
  useEffect(() => {
    if (!presetRoomId || !canWrite || rooms == null) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Deep-Link ?roomId= öffnet den Dialog einmalig und räumt den Parameter ab
    openCreate({ roomId: presetRoomId });
    setParams(
      (p) => {
        p.delete('roomId');
        return p;
      },
      { replace: true },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetRoomId, canWrite, rooms == null]);

  const bulkSave = useMutation({
    mutationFn: async () =>
      (
        await api.post<{ created: number }>('/outlets/bulk', {
          labels: bulkData?.labels ?? [],
          roomId: bulkData?.roomId ? Number(bulkData.roomId) : undefined,
          description: bulkData?.description.trim() || undefined,
        })
      ).data,
    onSuccess: async (r) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.outlets.all }),
        qc.invalidateQueries({ queryKey: queryKeys.rooms.details }),
      ]);
      toast.success(`${r?.created ?? bulkData?.labels.length ?? 0} Datendosen angelegt.`);
      crud.close();
    },
    onError: (e) => crud.setError(errorMessage(e)),
  });

  const handleSubmit = async () => {
    if (!crud.isEdit && createMode === 'multi') {
      crud.setError(undefined);
      if (!bulkData?.roomId) {
        crud.setError('Bitte einen Raum wählen.');
        return;
      }
      if (!bulkData.labels.length) {
        crud.setError('Bitte mindestens eine Bezeichnung angeben.');
        return;
      }
      try {
        await bulkSave.mutateAsync();
      } catch {
        /* Meldung steht im Dialog */
      }
      return;
    }
    await crud.submit();
  };

  const toggleDefective = useMutation({
    mutationFn: async (o: Outlet) => {
      await api.patch(`/outlets/${o.id}`, { defective: !o.defective });
    },
    onSuccess: async (_, o) => {
      await qc.invalidateQueries({ queryKey: queryKeys.outlets.all });
      void qc.invalidateQueries({ queryKey: queryKeys.outlets.detail(o.id) });
      toast.success(o.defective ? `„${o.label}" als funktionsfähig markiert.` : `„${o.label}" als defekt markiert.`);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const filtered = useMemo(
    () =>
      (q.data ?? [])
        .filter((o) => (defectiveOnly ? o.defective : true))
        .filter((o) => (connectedOnly ? (o.devices?.length ?? 0) > 0 : true))
        .filter((o) => !sharedOnly || (o.devices?.length ?? 0) > 1)
        .filter((o) => !o.room || matchesSite(o.room, siteId))
        .filter((o) =>
          matchesSearch(deferredSearch, [
            o.label,
            o.description,
            o.room?.name,
            o.room?.floor?.name,
            o.room?.floor?.building?.name,
            o.room?.floor?.building?.site?.name,
            o.patchPanelPort?.patchPanel?.name,
            o.patchPanelPort ? `Port ${o.patchPanelPort.number}` : undefined,
            o.defective ? 'defekt' : 'ok funktionsfaehig',
            ...(o.devices ?? []).flatMap((d) => [d.name, d.ipAddress, d.macAddress]),
          ]),
        ),
    [q.data, defectiveOnly, connectedOnly, sharedOnly, siteId, deferredSearch],
  );
  const groups = useMemo(
    () =>
      groupBySiteThenFloorThenRoom(
        sortOutlets(filtered, sortKey, sortDirection),
        (o) => o.room,
        sortKey === 'room' ? sortDirection : 'asc',
      ),
    [filtered, sortKey, sortDirection],
  );
  const groupKeys = useMemo(
    () => [
      ...allGroupKeys(groups),
      ...groups.flatMap((site) => site.floors.flatMap((floor) => floor.rooms.map((room) => room.key))),
    ],
    [groups],
  );
  // Kleine Bestände starten aufgeklappt (Gruppen und Zeilen sind hier schon berechnet).
  const { isOpen, toggle, allOpen, toggleAll } = useCollapse('nv_collapse_outlets', {
    defaultOpen: shouldStartExpanded(groups.length, filtered.length),
    allKeys: groupKeys,
  });
  const defectiveCount = useMemo(() => q.data?.filter((o) => o.defective).length ?? 0, [q.data]);
  const connectedCount = useMemo(() => q.data?.filter((o) => (o.devices?.length ?? 0) > 0).length ?? 0, [q.data]);
  const sharedCount = useMemo(() => q.data?.filter((o) => (o.devices?.length ?? 0) > 1).length ?? 0, [q.data]);
  const resetFilters = () => {
    setSiteId(null);
    setSearch('');
    setDefectiveOnly(false);
    setConnectedOnly(false);
    setSharedOnly(false);
  };
  const bulk = useMetadataBulkEdit('outlets', filtered, canWrite);
  const colSpan = 6 + (canWrite ? 1 : 0);

  // Gesetzte Filter für Zähler und Chips im Seitenkopf (die Suche bleibt ohnehin sichtbar).
  const activeFilters: ActiveFilter[] = [];
  if (sharedOnly) activeFilters.push({ key: 'shared', label: 'Nur mehrfach belegte', onClear: () => setSharedOnly(false) });
  if (siteId != null) {
    activeFilters.push({
      key: 'site',
      label: `Standort: ${sites?.find((s) => s.id === siteId)?.name ?? siteId}`,
      onClear: () => setSiteId(null),
    });
  }
  if (defectiveOnly)
    activeFilters.push({ key: 'defective', label: 'Nur defekte', onClear: () => setDefectiveOnly(false) });
  if (connectedOnly) {
    activeFilters.push({ key: 'connected', label: 'Nur mit Gerät', onClear: () => setConnectedOnly(false) });
  }

  const actionItems: HeaderAction[] = [
    {
      key: 'toggle-all',
      label: allOpen ? 'Alle einklappen' : 'Alle ausklappen',
      icon: allOpen ? <UnfoldLessIcon /> : <UnfoldMoreIcon />,
      disabled: groups.length === 0,
      disabledReason: 'Keine Gruppen in der Liste',
      onClick: () => toggleAll(groupKeys),
    },
  ];
  if (canWrite) {
    actionItems.push(...bulk.actions);
    actionItems.push(
      { key: 'import', label: 'CSV-Import', icon: <UploadFileIcon />, onClick: () => setImportOpen(true) },
      { key: 'create', label: 'Neue Datendose', icon: <AddIcon />, primary: true, onClick: () => openCreate() },
    );
  }

  return (
    <Box>
      {bulk.dialog}
      <PageHeader
        title="Datendosen"
        meta={
          q.data && (
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              {filtered.length} von {q.data.length}
            </Typography>
          )
        }
        search={
          <TableSearch
            value={search}
            onChange={setSearch}
            placeholder="Bezeichnung, Raum, Standort, Gerät …"
            label="Datendosen durchsuchen"
          />
        }
        filters={
          <>
            <LocationFilter siteId={siteId} onChange={setSiteId} />
            <Chip
              icon={<ReportProblemIcon />}
              label={`Nur defekte${defectiveCount ? ` (${defectiveCount})` : ''}`}
              color={defectiveOnly ? 'error' : 'default'}
              variant={defectiveOnly ? 'filled' : 'outlined'}
              onClick={() => setDefectiveOnly(!defectiveOnly)}
              aria-pressed={defectiveOnly}
            />
            <Chip
              icon={<ComputerIcon />}
              label={`Nur mit Gerät${connectedCount ? ` (${connectedCount})` : ''}`}
              color={connectedOnly ? 'primary' : 'default'}
              variant={connectedOnly ? 'filled' : 'outlined'}
              onClick={() => setConnectedOnly(!connectedOnly)}
              aria-pressed={connectedOnly}
            />
            <Chip icon={<ComputerIcon />} label={`Nur mehrfach belegte${sharedCount ? ` (${sharedCount})` : ''}`}
              color={sharedOnly ? 'info' : 'default'} variant={sharedOnly ? 'filled' : 'outlined'}
              onClick={() => setSharedOnly(!sharedOnly)} aria-pressed={sharedOnly} />
            <SavedViews
              scope="outlets"
              fields={{
                site: viewId(siteId, setSiteId),
                search: viewText(search, setSearch),
                defectiveOnly: viewFlag(defectiveOnly, setDefectiveOnly),
                connectedOnly: viewFlag(connectedOnly, setConnectedOnly),
                sharedOnly: viewFlag(sharedOnly, setSharedOnly),
                sortBy: viewText(sortBy, setSortBy),
                sortOrder: viewText(sortOrder, setSortOrder),
              }}
            />
          </>
        }
        activeFilters={activeFilters}
        actionItems={actionItems}
        exportContext={{ kind: 'outlets', visibleIds: filtered.map((d) => d.id) }}
      />
      <Card>
        <CardContent>
          <QueryState query={q}>
            {(all) =>
              all.length === 0 ? (
                <EmptyState
                  icon={<SettingsInputHdmiIcon fontSize="inherit" />}
                  title="Noch keine Datendosen"
                  description="Datendosen sind die Anschlüsse in den Räumen. Sie werden mit einem Patchfeld-Port verbunden; Endgeräte werden an Datendosen angeschlossen."
                  action={
                    canWrite && (
                      <Stack direction="row" spacing={1}>
                        <Button startIcon={<UploadFileIcon />} onClick={() => setImportOpen(true)}>
                          CSV-Import
                        </Button>
                        <Button variant="contained" startIcon={<AddIcon />} onClick={() => openCreate()}>
                          Neue Datendose
                        </Button>
                      </Stack>
                    )
                  }
                />
              ) : groups.length === 0 ? (
                <EmptyState variant="filtered" onResetFilter={resetFilters} />
              ) : (
                <ScrollTable scope="outlets" size="small" aria-label="Datendosen">
                  <caption style={{ captionSide: 'bottom', textAlign: 'left' }}>
                    Räume unter den Etagen aufklappen. Über die Spaltenüberschriften Räume und Datendosen sortieren.
                  </caption>
                  <TableHead>
                    <TableRow>
                      {bulk.header}
                      {OUTLET_SORT_COLUMNS.map((column) => (
                        <TableCell key={column.key} sortDirection={sortKey === column.key ? sortDirection : false}>
                          <TableSortLabel
                            active={sortKey === column.key}
                            direction={sortKey === column.key ? sortDirection : 'asc'}
                            onClick={() => handleSort(column.key)}
                            aria-label={`${column.label} ${
                              sortKey === column.key && sortDirection === 'asc' ? 'absteigend' : 'aufsteigend'
                            } sortieren`}
                          >
                            {column.label}
                          </TableSortLabel>
                        </TableCell>
                      ))}
                      <TableCell align="right">Aktionen</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {groups.map((site) => (
                      <Fragment key={site.key}>
                        <GroupRow
                          colSpan={colSpan}
                          label={site.siteName}
                          count={site.count}
                          open={isOpen(site.key)}
                          level={0}
                          onToggle={() => toggle(site.key)}
                        />
                        {isOpen(site.key) &&
                          site.floors.map((f) => (
                            <Fragment key={f.key}>
                              <GroupRow
                                colSpan={colSpan}
                                label={f.label}
                                count={f.items.length}
                                open={isOpen(f.key)}
                                level={1}
                                onToggle={() => toggle(f.key)}
                              />
                              {isOpen(f.key) &&
                                f.rooms.map((room) => (
                                  <Fragment key={room.key}>
                                    <GroupRow
                                      colSpan={colSpan}
                                      label={room.label}
                                      count={room.items.length}
                                      open={isOpen(room.key)}
                                      level={2}
                                      onToggle={() => toggle(room.key)}
                                    />
                                    {isOpen(room.key) &&
                                      room.items.map((o) => (
                                        <TableRow
                                          key={o.id}
                                          hover
                                          sx={{ cursor: 'pointer' }}
                                          onClick={() => navigate(`/outlets/${o.id}`)}
                                        >
                                          {bulk.cell(o)}
                                          <TableCell>
                                            <EntityLink
                                              to={`/outlets/${o.id}`}
                                              fontWeight={600}
                                              sx={
                                                o.defective
                                                  ? { textDecoration: 'line-through', color: 'text.disabled' }
                                                  : undefined
                                              }
                                            >
                                              {o.label}
                                            </EntityLink>
                                          </TableCell>
                                          <TableCell>
                                            {o.room ? (
                                              <EntityLink to={`/rooms/${o.room.id}`}>{o.room.name}</EntityLink>
                                            ) : (
                                              '-'
                                            )}
                                          </TableCell>
                                          <TableCell>
                                            {o.patchPanelPort ? (
                                              <EntityLink
                                                to={panelPortPath(
                                                  o.patchPanelPort.patchPanel?.id ?? o.patchPanelPort.patchPanelId,
                                                  o.patchPanelPort.number,
                                                )}
                                              >
                                                {o.patchPanelPort.patchPanel?.name ?? 'Patchfeld'} · Port{' '}
                                                {o.patchPanelPort.number}
                                              </EntityLink>
                                            ) : (
                                              '-'
                                            )}
                                          </TableCell>
                                          <TableCell>
                                            {o.defective ? (
                                              <Chip
                                                size="small"
                                                color="error"
                                                icon={<ReportProblemIcon />}
                                                label="Defekt"
                                              />
                                            ) : (
                                              <Chip size="small" color="success" variant="outlined" label="OK" />
                                            )}
                                          </TableCell>
                                          <TableCell align="right">
                                            <OutletOccupancy outlet={o} />
                                          </TableCell>
                                          <TableCell align="right" onClick={(e) => e.stopPropagation()}>
                                            {canWrite && (
                                              <Tooltip
                                                title={
                                                  o.defective ? 'Als funktionsfähig markieren' : 'Als defekt markieren'
                                                }
                                              >
                                                <IconButton
                                                  size="small"
                                                  color={o.defective ? 'success' : 'warning'}
                                                  aria-label={
                                                    o.defective
                                                      ? `${o.label} als funktionsfähig markieren`
                                                      : `${o.label} als defekt markieren`
                                                  }
                                                  disabled={toggleDefective.isPending}
                                                  onClick={() => toggleDefective.mutate(o)}
                                                >
                                                  {o.defective ? (
                                                    <CheckCircleIcon fontSize="small" />
                                                  ) : (
                                                    <ReportProblemIcon fontSize="small" />
                                                  )}
                                                </IconButton>
                                              </Tooltip>
                                            )}
                                            {canWrite && (
                                              <Tooltip title="Bearbeiten">
                                                <IconButton
                                                  size="small"
                                                  aria-label={`Datendose ${o.label} bearbeiten`}
                                                  onClick={() => {
                                                    setCreateMode('single');
                                                    crud.openEdit(o);
                                                  }}
                                                >
                                                  <EditIcon fontSize="small" />
                                                </IconButton>
                                              </Tooltip>
                                            )}
                                            {canDelete && (
                                              <Tooltip title="Löschen">
                                                <IconButton
                                                  size="small"
                                                  color="error"
                                                  aria-label={`Datendose ${o.label} löschen`}
                                                  onClick={() => crud.askRemove(o)}
                                                >
                                                  <DeleteIcon fontSize="small" />
                                                </IconButton>
                                              </Tooltip>
                                            )}
                                          </TableCell>
                                        </TableRow>
                                      ))}
                                  </Fragment>
                                ))}
                            </Fragment>
                          ))}
                      </Fragment>
                    ))}
                  </TableBody>
                </ScrollTable>
              )
            }
          </QueryState>
        </CardContent>
      </Card>

      <FormDialog
        {...crud.dialogProps}
        onSubmit={handleSubmit}
        loading={crud.isSaving || bulkSave.isPending}
        title={
          crud.isEdit
            ? 'Datendose bearbeiten'
            : createMode === 'multi'
              ? 'Mehrere Datendosen anlegen'
              : 'Neue Datendose'
        }
      >
        <Stack spacing={2} sx={{ mt: 1 }}>
          {!crud.isEdit && (
            <ToggleButtonGroup
              exclusive
              size="small"
              color="primary"
              value={createMode}
              aria-label="Anlege-Modus"
              onChange={(_, v) => {
                if (v) {
                  setCreateMode(v);
                  crud.setError(undefined);
                }
              }}
            >
              <ToggleButton value="single">Einzeln</ToggleButton>
              <ToggleButton value="multi">Mehrere</ToggleButton>
            </ToggleButtonGroup>
          )}
          {!crud.isEdit && createMode === 'multi' ? (
            <BulkOutletFields
              rooms={rooms ?? []}
              onChange={handleBulkChange}
              allowCreateRoom={canWrite}
              initialRoomId={crud.form.roomId}
            />
          ) : (
            <OutletFormFields
              form={crud.form}
              patch={crud.patch}
              isEdit={crud.isEdit}
              rooms={rooms ?? []}
              allowCreateRoom={canWrite}
            />
          )}
        </Stack>
      </FormDialog>

      <ConfirmDialog
        {...crud.confirmProps}
        title="Datendose löschen"
        confirmLabel="Löschen"
        message={
          crud.toDelete
            ? `Datendose „${crud.toDelete.label}" wirklich löschen?` +
              (crud.toDelete.devices?.length
                ? ` Es sind noch ${crud.toDelete.devices.length} Gerät(e) zugeordnet.`
                : '')
            : ''
        }
      />

      <OutletImportDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={() => {
          void qc.invalidateQueries({ queryKey: queryKeys.outlets.all });
          void qc.invalidateQueries({ queryKey: queryKeys.rooms.details });
        }}
      />
    </Box>
  );
}

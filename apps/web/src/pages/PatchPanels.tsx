import { Fragment, useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  IconButton,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import QrCode2Icon from '@mui/icons-material/QrCode2';
import UnfoldMoreIcon from '@mui/icons-material/UnfoldMore';
import UnfoldLessIcon from '@mui/icons-material/UnfoldLess';
import SettingsInputComponentIcon from '@mui/icons-material/SettingsInputComponent';
import { queryKeys, useOutlets, usePatchPanels, useRacks, useRooms, useSites } from '../api/queries';
import { useRole } from '../lib/useRole';
import { useCrudDialog } from '../lib/useCrudDialog';
import { useUrlFilters } from '../lib/useUrlFilters';
import { useMetadataBulkEdit } from '../components/bulk/useMetadataBulkEdit';
import { patchPanelMediumLabel } from '../lib/labels';
import { allGroupKeys, groupBySiteThenFloor, matchesSite } from '../lib/location';
import { shouldStartExpanded, useCollapse } from '../lib/useCollapse';
import { ScrollTable } from '../components/ScrollTable';
import { EquipmentCreateDialog } from '../components/equipment/EquipmentCreateDialog';
import { FormDialog } from '../components/FormDialog';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { QrLabelsDialog, type QrLabel } from '../components/QrLabelsDialog';
import { LocationFilter, useSiteFilter } from '../components/LocationFilter';
import { GroupRow } from '../components/GroupRow';
import { PageHeader, type ActiveFilter, type HeaderAction } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { EmptyState } from '../components/EmptyState';
import { EntityLink } from '../components/EntityLink';
import { TableSearch, matchesSearch } from '../components/TableSearch';
import { SavedViews, viewId, viewText } from '../components/SavedViews';
import type { PanelOutletInput } from '../components/PanelOutletFields';
import {
  EMPTY_PANEL_FORM,
  PatchPanelFormFields,
  panelToForm,
  panelToPayload,
  validatePanelForm,
  type PanelForm,
} from '../components/patchpanel/PatchPanelFormFields';
import type { PatchPanel } from '../types';

const panelLabel = (p: PatchPanel): QrLabel => ({
  id: p.id,
  title: p.name,
  sub: [p.rack?.name, p.rack?.room?.name].filter(Boolean).join(' · '),
  path: `/patchpanels/${p.id}`,
});

export function PatchPanels() {
  const navigate = useNavigate();
  const [create, setCreate] = useState<Partial<PanelForm>>();
  const { canWrite, canDelete } = useRole();
  const [params, setParams] = useSearchParams();

  const q = usePatchPanels();
  const { data: racks } = useRacks({ enabled: canWrite });
  // Räume & Dosen nur für den Anlegedialog (direkt Datendosen mit anlegen/verknüpfen).
  const { data: rooms } = useRooms({ enabled: canWrite });
  const { data: outlets } = useOutlets({ enabled: canWrite });
  // Nur für die Beschriftung des aktiven Standortfilters (gleicher Cache wie der LocationFilter).
  const { data: sites } = useSites();

  const { siteId, setSiteId } = useSiteFilter('nv_filter_patchpanels');
  const [filters, updateFilters] = useUrlFilters('nv_list_patchpanels', { q: '' });
  const search = filters.q;
  const setSearch = (q: string) => updateFilters({ q }, true);
  const deferredSearch = useDeferredValue(search);
  const [qr, setQr] = useState<{ title: string; labels: QrLabel[] } | null>(null);
  const [panelOutlets, setPanelOutlets] = useState<PanelOutletInput[]>([]);
  const handlePanelOutletsChange = useCallback((o: PanelOutletInput[]) => setPanelOutlets(o), []);

  const crud = useCrudDialog<PatchPanel, PanelForm>({
    endpoint: '/patchpanels',
    invalidate: [
      queryKeys.patchpanels.all,
      queryKeys.patchpanels.details,
      queryKeys.outlets.all,
      queryKeys.racks.details,
    ],
    empty: EMPTY_PANEL_FORM,
    toForm: panelToForm,
    toPayload: (f, { editing }) => panelToPayload(f, editing, panelOutlets),
    validate: validatePanelForm,
    entityLabel: 'Patchfeld',
  });
  const { form, patch } = crud;

  // „Neues Patchfeld" ist ohne Standortfilter möglich – der Standort wird im Dialog gewählt
  // (vorbelegt mit dem aktuellen Filter).
  const openCreate = useCallback(
    (initial?: Partial<PanelForm>) => {
      setPanelOutlets([]);
      setCreate({ siteId: siteId != null ? String(siteId) : '', ...initial });
    },
    [siteId],
  );

  // Deep-Link aus der Rack-Ansicht: /patchpanels?rackId=12 öffnet den Dialog mit vorbelegtem Rack.
  const presetRackId = params.get('rackId');
  useEffect(() => {
    if (!presetRackId || !canWrite || racks == null) return;
    const rack = racks.find((r) => String(r.id) === presetRackId);
    const site = rack?.room?.floor?.building?.site?.id;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Deep-Link ?rackId= öffnet den Dialog einmalig und räumt den Parameter ab
    openCreate({ rackId: presetRackId, siteId: site != null ? String(site) : '' });
    setParams(
      (p) => {
        p.delete('rackId');
        return p;
      },
      { replace: true },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetRackId, canWrite, racks == null]);

  const getRoom = (p: PatchPanel) => p.rack?.room;
  // Patchfelder ohne Rack haben keinen Standort und bleiben (wie Racks ohne Raum) immer sichtbar.
  const filtered = useMemo(
    () =>
      (q.data ?? []).filter(
        (p) =>
          (!p.rack || matchesSite(p.rack.room, siteId)) &&
          matchesSearch(deferredSearch, [
            p.name,
            p.description,
            p.rack?.name,
            p.rack?.room?.name,
            p.rack?.room?.floor?.name,
            p.rack?.room?.floor?.building?.name,
            p.rack?.room?.floor?.building?.site?.name,
            patchPanelMediumLabel[p.medium ?? 'COPPER'],
          ]),
      ),
    [q.data, siteId, deferredSearch],
  );
  const groups = useMemo(() => groupBySiteThenFloor(filtered, getRoom), [filtered]);
  const groupKeys = useMemo(() => allGroupKeys(groups), [groups]);
  // Kleine Bestände starten aufgeklappt (Gruppen und Zeilen sind hier schon berechnet).
  const { isOpen, toggle, allOpen, toggleAll } = useCollapse('nv_collapse_patchpanels', {
    defaultOpen: shouldStartExpanded(groups.length, filtered.length),
  });
  const bulk = useMetadataBulkEdit('patchpanels', filtered, canWrite);
  const colCount = 8 + (canWrite ? 1 : 0);

  // Gesetzte Filter für Zähler und Chips im Seitenkopf (die Suche bleibt ohnehin sichtbar).
  const activeFilters: ActiveFilter[] = [];
  if (siteId != null) {
    activeFilters.push({
      key: 'site',
      label: `Standort: ${sites?.find((s) => s.id === siteId)?.name ?? siteId}`,
      onClear: () => setSiteId(null),
    });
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
    {
      key: 'labels',
      label: 'Etiketten drucken',
      icon: <QrCode2Icon />,
      disabled: !filtered.length,
      disabledReason: 'Keine Patchfelder in der Liste',
      onClick: () => setQr({ title: 'QR-Etiketten – Patchfelder', labels: filtered.map(panelLabel) }),
    },
  ];
  if (canWrite) {
    actionItems.push(...bulk.actions);
    actionItems.push({
      key: 'create',
      label: 'Neues Patchfeld',
      icon: <AddIcon />,
      primary: true,
      onClick: () => openCreate(),
    });
  }

  return (
    <Box>
      {bulk.dialog}
      <PageHeader
        title="Patchfelder"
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
            placeholder="Name, Rack, Raum, Beschreibung …"
            label="Patchfelder durchsuchen"
          />
        }
        filters={
          <>
            <LocationFilter siteId={siteId} onChange={setSiteId} />
            <SavedViews
              scope="patchpanels"
              fields={{ site: viewId(siteId, setSiteId), search: viewText(search, setSearch) }}
            />
          </>
        }
        activeFilters={activeFilters}
        actionItems={actionItems}
        exportContext={{ kind: 'patchpanels', visibleIds: filtered.map(d => d.id) }}
      />
      <Card>
        <CardContent>
          <QueryState query={q}>
            {(panels) =>
              panels.length === 0 ? (
                <EmptyState
                  icon={<SettingsInputComponentIcon fontSize="inherit" />}
                  title="Noch keine Patchfelder"
                  description="Ein Patchfeld sitzt im Rack und verbindet Switch-Ports mit den Datendosen in den Räumen. Beim Anlegen können die Datendosen je Port direkt mit angelegt werden."
                  action={
                    canWrite && (
                      <Button variant="contained" startIcon={<AddIcon />} onClick={() => openCreate()}>
                        Neues Patchfeld
                      </Button>
                    )
                  }
                />
              ) : groups.length === 0 ? (
                <EmptyState
                  variant="filtered"
                  onResetFilter={() => {
                    setSiteId(null);
                    setSearch('');
                  }}
                />
              ) : (
                <ScrollTable scope="patchpanels" size="small" aria-label="Patchfelder">
                  <TableHead>
                    <TableRow>
                      {bulk.header}
                      <TableCell>Name</TableCell>
                      <TableCell>Beschreibung</TableCell>
                      <TableCell>Typ</TableCell>
                      <TableCell>Rack</TableCell>
                      <TableCell>Raum</TableCell>
                      <TableCell align="right" sx={{ display: { xs: 'none', md: 'table-cell' } }}>
                        Position (HE)
                      </TableCell>
                      <TableCell align="right">Ports</TableCell>
                      <TableCell align="right">Aktionen</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {groups.map((site) => (
                      <Fragment key={site.key}>
                        <GroupRow
                          colSpan={colCount}
                          label={site.siteName}
                          count={site.count}
                          open={isOpen(site.key)}
                          level={0}
                          onToggle={() => toggle(site.key)}
                        />
                        {isOpen(site.key) &&
                          site.floors.map((fl) => (
                            <Fragment key={fl.key}>
                              <GroupRow
                                colSpan={colCount}
                                label={fl.label}
                                count={fl.items.length}
                                open={isOpen(fl.key)}
                                level={1}
                                onToggle={() => toggle(fl.key)}
                              />
                              {isOpen(fl.key) &&
                                fl.items.map((p) => (
                                  <TableRow
                                    key={p.id}
                                    hover
                                    sx={{ cursor: 'pointer' }}
                                    onClick={() => navigate(`/patchpanels/${p.id}`)}
                                  >
                                    {bulk.cell(p)}
                                    <TableCell>
                                      <EntityLink to={`/patchpanels/${p.id}`} fontWeight={600}>
                                        {p.name}
                                      </EntityLink>
                                    </TableCell>
                                    <TableCell>
                                      <Typography
                                        variant="body2"
                                        noWrap
                                        sx={{
                                          color: 'text.secondary',
                                          maxWidth: 260,
                                        }}
                                      >
                                        {p.description ?? ''}
                                      </Typography>
                                    </TableCell>
                                    <TableCell>
                                      <Chip
                                        size="small"
                                        variant="outlined"
                                        color={p.medium === 'FIBER' ? 'info' : 'default'}
                                        label={patchPanelMediumLabel[p.medium ?? 'COPPER']}
                                      />
                                    </TableCell>
                                    <TableCell>
                                      {p.rack ? <EntityLink to={`/racks/${p.rack.id}`}>{p.rack.name}</EntityLink> : '-'}
                                    </TableCell>
                                    <TableCell>
                                      {p.rack?.room ? (
                                        <EntityLink to={`/rooms/${p.rack.room.id}`}>{p.rack.room.name}</EntityLink>
                                      ) : (
                                        '-'
                                      )}
                                    </TableCell>
                                    <TableCell align="right" sx={{ display: { xs: 'none', md: 'table-cell' } }}>
                                      {p.rackPosition ?? '-'}
                                    </TableCell>
                                    <TableCell align="right">
                                      <Chip size="small" label={p._count?.ports ?? p.portCount} />
                                    </TableCell>
                                    <TableCell align="right" onClick={(e) => e.stopPropagation()}>
                                      <Tooltip title="QR-Etikett">
                                        <IconButton
                                          size="small"
                                          aria-label={`QR-Etikett für ${p.name}`}
                                          onClick={() =>
                                            setQr({ title: `QR-Etikett – ${p.name}`, labels: [panelLabel(p)] })
                                          }
                                        >
                                          <QrCode2Icon fontSize="small" />
                                        </IconButton>
                                      </Tooltip>
                                      {canWrite && (
                                        <Tooltip title="Bearbeiten">
                                          <IconButton
                                            size="small"
                                            aria-label={`Patchfeld ${p.name} bearbeiten`}
                                            onClick={() => crud.openEdit(p)}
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
                                            aria-label={`Patchfeld ${p.name} löschen`}
                                            onClick={() => crud.askRemove(p)}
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
                  </TableBody>
                </ScrollTable>
              )
            }
          </QueryState>
        </CardContent>
      </Card>

      {create && <EquipmentCreateDialog target="patchpanel" initial={{ rackId: create.rackId ? Number(create.rackId) : undefined }} onClose={() => setCreate(undefined)} />}
      <FormDialog {...crud.dialogProps} title={crud.isEdit ? 'Patchfeld bearbeiten' : 'Neues Patchfeld'} maxWidth="md">
        <PatchPanelFormFields
          form={form}
          patch={patch}
          editing={crud.editing}
          racks={racks ?? []}
          rooms={rooms ?? []}
          outlets={outlets ?? []}
          canWrite={canWrite}
          onOutletsChange={handlePanelOutletsChange}
        />
      </FormDialog>

      <ConfirmDialog
        {...crud.confirmProps}
        title="Patchfeld löschen"
        confirmLabel="Löschen"
        message={
          crud.toDelete
            ? `Patchfeld „${crud.toDelete.name}" mit ${crud.toDelete._count?.ports ?? crud.toDelete.portCount} Ports wirklich löschen? Alle Ports und deren Verbindungen werden mit entfernt.`
            : ''
        }
      />

      <QrLabelsDialog
        open={qr !== null}
        title={qr?.title ?? ''}
        labels={qr?.labels ?? []}
        onClose={() => setQr(null)}
      />
    </Box>
  );
}

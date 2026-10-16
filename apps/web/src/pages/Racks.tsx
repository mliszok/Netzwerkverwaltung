import { Fragment, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  FormControlLabel,
  Switch,
  IconButton,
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
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import ViewModuleIcon from '@mui/icons-material/ViewModule';
import QrCode2Icon from '@mui/icons-material/QrCode2';
import UnfoldMoreIcon from '@mui/icons-material/UnfoldMore';
import UnfoldLessIcon from '@mui/icons-material/UnfoldLess';
import DnsIcon from '@mui/icons-material/Dns';
import { queryKeys, useRacks, useRooms, useSites } from '../api/queries';
import { useRole } from '../lib/useRole';
import { numberOrNull, numberOrUndefined, useCrudDialog } from '../lib/useCrudDialog';
import { useUrlFilters } from '../lib/useUrlFilters';
import { useMetadataBulkEdit } from '../components/bulk/useMetadataBulkEdit';
import { roomLabel } from '../lib/format';
import { allGroupKeys, groupBySiteThenFloor, matchesSite } from '../lib/location';
import { shouldStartExpanded, useCollapse } from '../lib/useCollapse';
import { ScrollTable } from '../components/ScrollTable';
import { FormDialog } from '../components/FormDialog';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { QrLabelsDialog, type QrLabel } from '../components/QrLabelsDialog';
import { LocationFilter, useSiteFilter } from '../components/LocationFilter';
import { GroupRow } from '../components/GroupRow';
import { PageHeader, type ActiveFilter, type HeaderAction } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { EmptyState } from '../components/EmptyState';
import { EntityLink } from '../components/EntityLink';
import { ConnectionCounts } from '../components/ConnectionStatus';
import { RoomPicker } from '../components/RoomPicker';
import { TableSearch, matchesSearch } from '../components/TableSearch';
import { SavedViews, viewFlag, viewId, viewText } from '../components/SavedViews';
import { rackPhotoStatus } from '../lib/rackPhoto';
import type { Rack } from '../types';

const rackLabel = (r: Rack): QrLabel => ({
  id: r.id,
  title: r.name,
  sub: r.room ? roomLabel(r.room) : undefined,
  path: `/racks/${r.id}`,
});

interface RackForm {
  name: string;
  heightUnits: string;
  roomId: string;
  description: string;
}
const EMPTY: RackForm = { name: '', heightUnits: '42', roomId: '', description: '' };

function toForm(r: Rack): RackForm {
  return {
    name: r.name,
    heightUnits: String(r.heightUnits),
    roomId: r.roomId != null ? String(r.roomId) : '',
    description: r.description ?? '',
  };
}

export function Racks() {
  const { canWrite, canDelete } = useRole();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();

  const q = useRacks();
  const { data: rooms } = useRooms({ enabled: canWrite });
  // Nur für die Beschriftung des aktiven Standortfilters (gleicher Cache wie der LocationFilter).
  const { data: sites } = useSites();

  const { siteId, setSiteId } = useSiteFilter('nv_filter_racks');
  const [filters, updateFilters] = useUrlFilters('nv_list_racks', { q: '', photos: false });
  const search = filters.q;
  const setSearch = (q: string) => updateFilters({ q }, true);
  const deferredSearch = useDeferredValue(search);
  const photoActionOnly = filters.photos;
  const setPhotoActionOnly = (photos: boolean) => updateFilters({ photos });
  const [qr, setQr] = useState<{ title: string; labels: QrLabel[] } | null>(null);

  const crud = useCrudDialog<Rack, RackForm>({
    endpoint: '/racks',
    invalidate: [queryKeys.racks.all, queryKeys.racks.details, queryKeys.rooms.details],
    empty: EMPTY,
    toForm,
    toPayload: (f) => ({
      name: f.name,
      heightUnits: numberOrUndefined(f.heightUnits),
      roomId: numberOrNull(f.roomId),
      description: f.description,
    }),
    validate: (f) => {
      if (!f.name.trim()) return 'Name ist erforderlich.';
      if (f.heightUnits.trim() !== '' && (!Number.isInteger(Number(f.heightUnits)) || Number(f.heightUnits) < 1)) {
        return 'Höheneinheiten müssen eine positive ganze Zahl sein.';
      }
      return null;
    },
    entityLabel: 'Rack',
  });
  const { form, patch } = crud;

  // Deep-Link aus der Raum-Detailseite: /racks?roomId=12 öffnet den Dialog mit vorbelegtem Raum.
  const presetRoomId = params.get('roomId');
  useEffect(() => {
    if (!presetRoomId || !canWrite || rooms == null) return;
    crud.open({ roomId: presetRoomId });
    setParams(
      (p) => {
        p.delete('roomId');
        return p;
      },
      { replace: true },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetRoomId, canWrite, rooms == null]);

  // Racks ohne Raum haben keinen Standort und würden vom Standortfilter sonst
  // verschwinden (frisch angelegtes Rack scheinbar „weg"). Sie bleiben daher in
  // der Gruppe „Nicht zugeordnet" immer sichtbar.
  const filtered = useMemo(
    () =>
      (q.data ?? []).filter(
        (r) =>
          (!r.room || matchesSite(r.room, siteId)) &&
          (!photoActionOnly || ['stale', 'unverified'].includes(rackPhotoStatus(r))) &&
          matchesSearch(deferredSearch, [r.name, r.description, r.room?.name, r.room ? roomLabel(r.room) : null]),
      ),
    [q.data, siteId, deferredSearch, photoActionOnly],
  );
  const groups = useMemo(() => groupBySiteThenFloor(filtered, (r) => r.room), [filtered]);
  const groupKeys = useMemo(() => allGroupKeys(groups), [groups]);
  // Kleine Bestände starten aufgeklappt (Gruppen und Zeilen sind hier schon berechnet).
  const { isOpen, toggle, allOpen, toggleAll } = useCollapse('nv_collapse_racks', {
    defaultOpen: shouldStartExpanded(groups.length, filtered.length),
  });
  const filterActive = siteId != null || deferredSearch.trim() !== '' || photoActionOnly;

  const bulk = useMetadataBulkEdit('racks', filtered, canWrite);
  const colSpan = 6 + (canWrite ? 1 : 0);

  // Gesetzte Filter für Zähler und Chips im Seitenkopf (die Suche bleibt ohnehin sichtbar).
  const activeFilters: ActiveFilter[] = [];
  if (photoActionOnly) activeFilters.push({ key: 'photos', label: 'Fotos aktualisieren / prüfen', onClear: () => setPhotoActionOnly(false) });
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
      disabledReason: 'Keine Racks in der Liste',
      onClick: () => setQr({ title: 'QR-Etiketten – Racks', labels: filtered.map(rackLabel) }),
    },
  ];
  if (canWrite) {
    actionItems.push(...bulk.actions);
    actionItems.push({
      key: 'create',
      label: 'Neues Rack',
      icon: <AddIcon />,
      primary: true,
      onClick: () => crud.open(),
    });
  }

  return (
    <Box>
      {bulk.dialog}
      <PageHeader
        title="Racks"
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
            placeholder="Name, Raum, Beschreibung …"
            label="Racks durchsuchen"
          />
        }
        filters={
          <>
            <LocationFilter siteId={siteId} onChange={setSiteId} />
            <FormControlLabel control={<Switch checked={photoActionOnly} onChange={e => setPhotoActionOnly(e.target.checked)} />} label="Fotos aktualisieren / prüfen" />
            <SavedViews
              scope="racks"
              fields={{ site: viewId(siteId, setSiteId), search: viewText(search, setSearch), photoActionOnly: viewFlag(photoActionOnly, setPhotoActionOnly) }}
            />
          </>
        }
        activeFilters={activeFilters}
        actionItems={actionItems}
        exportContext={{ kind: 'racks', visibleIds: filtered.map(d => d.id) }}
      />
      <Card>
        <CardContent>
          <QueryState query={q}>
            {(racks) =>
              racks.length === 0 ? (
                <EmptyState
                  icon={<DnsIcon fontSize="inherit" />}
                  title="Noch keine Racks"
                  description="Ein Rack ist der Verteilerschrank in einem Raum; darin werden Netzwerkgeräte, Patchfelder und weitere Geräte positioniert."
                  action={
                    canWrite && (
                      <Button variant="contained" startIcon={<AddIcon />} onClick={() => crud.open()}>
                        Neues Rack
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
                    setPhotoActionOnly(false);
                  }}
                />
              ) : (
                <ScrollTable scope="racks" size="small" aria-label="Racks">
                  <TableHead>
                    <TableRow>
                      {bulk.header}
                      <TableCell>Name</TableCell>
                      <TableCell>Raum</TableCell>
                      <TableCell align="right">HE</TableCell>
                      <TableCell align="right">Netzwerkgeräte</TableCell>
                      <TableCell align="right">Patchfelder</TableCell>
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
                          site.floors.map((fl) => (
                            <Fragment key={fl.key}>
                              <GroupRow
                                colSpan={colSpan}
                                label={fl.label}
                                count={fl.items.length}
                                open={isOpen(fl.key)}
                                level={1}
                                onToggle={() => toggle(fl.key)}
                              />
                              {isOpen(fl.key) &&
                                fl.items.map((r) => (
                                  <TableRow
                                    key={r.id}
                                    hover
                                    sx={{ cursor: 'pointer' }}
                                    onClick={() => navigate(`/racks/${r.id}`)}
                                  >
                                    {bulk.cell(r)}
                                    <TableCell>
                                      <EntityLink to={`/racks/${r.id}`} fontWeight={600}>
                                        {r.name}
                                      </EntityLink>
                                      <Box sx={{ mt: 0.75, maxWidth: 350 }}><ConnectionCounts counts={r.connectionSummary} compact /></Box>
                                      <Box sx={{ mt: 0.5 }}>
                                        {rackPhotoStatus(r) === 'stale' && <Chip size="small" color="warning" label="Foto aktualisieren" />}
                                        {rackPhotoStatus(r) === 'unverified' && <Chip size="small" color="info" label="Foto ungeprüft" />}
                                      </Box>
                                    </TableCell>
                                    <TableCell>
                                      {r.room ? <EntityLink to={`/rooms/${r.room.id}`}>{r.room.name}</EntityLink> : '-'}
                                    </TableCell>
                                    <TableCell align="right">{r.heightUnits}</TableCell>
                                    <TableCell align="right">
                                      <Chip size="small" label={r._count?.switches ?? 0} />
                                    </TableCell>
                                    <TableCell align="right">
                                      <Chip size="small" label={r._count?.patchPanels ?? 0} />
                                    </TableCell>
                                    <TableCell align="right" onClick={(e) => e.stopPropagation()}>
                                      <Tooltip title="Rack-Ansicht öffnen">
                                        <IconButton
                                          size="small"
                                          aria-label={`Rack-Ansicht ${r.name} öffnen`}
                                          onClick={() => navigate(`/racks/${r.id}`)}
                                        >
                                          <ViewModuleIcon fontSize="small" />
                                        </IconButton>
                                      </Tooltip>
                                      <Tooltip title="QR-Etikett">
                                        <IconButton
                                          size="small"
                                          aria-label={`QR-Etikett für ${r.name}`}
                                          onClick={() =>
                                            setQr({ title: `QR-Etikett – ${r.name}`, labels: [rackLabel(r)] })
                                          }
                                        >
                                          <QrCode2Icon fontSize="small" />
                                        </IconButton>
                                      </Tooltip>
                                      {canWrite && (
                                        <Tooltip title="Bearbeiten">
                                          <IconButton
                                            size="small"
                                            aria-label={`Rack ${r.name} bearbeiten`}
                                            onClick={() => crud.openEdit(r)}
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
                                            aria-label={`Rack ${r.name} löschen`}
                                            onClick={() => crud.askRemove(r)}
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
          {filterActive && groups.length > 0 && (
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
                display: 'block',
                mt: 1,
              }}
            >
              Filter aktiv – Racks ohne Raum bleiben immer sichtbar.
            </Typography>
          )}
        </CardContent>
      </Card>

      <FormDialog {...crud.dialogProps} title={crud.isEdit ? 'Rack bearbeiten' : 'Neues Rack'}>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField
            label="Name"
            value={form.name}
            required
            fullWidth
            // eslint-disable-next-line jsx-a11y/no-autofocus -- gewollt: Fokus ins erste Feld des gerade geöffneten Dialogs
            autoFocus
            onChange={(e) => patch({ name: e.target.value })}
          />
          <TextField
            label="Höheneinheiten (HE)"
            type="number"
            value={form.heightUnits}
            fullWidth
            onChange={(e) => patch({ heightUnits: e.target.value })}
            slotProps={{
              htmlInput: { min: 1 },
            }}
          />
          <RoomPicker
            rooms={rooms ?? []}
            value={form.roomId}
            onChange={(roomId) => patch({ roomId })}
            allowCreate={canWrite}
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
        title="Rack löschen"
        confirmLabel="Löschen"
        message={
          crud.toDelete
            ? `Rack „${crud.toDelete.name}" wirklich löschen?` +
              (crud.toDelete._count?.switches || crud.toDelete._count?.patchPanels
                ? ` Enthält ${crud.toDelete._count?.switches ?? 0} Netzwerkgeräte und ${crud.toDelete._count?.patchPanels ?? 0} Patchfeld(er) — deren Rack-Zuordnung wird entfernt.`
                : '')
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

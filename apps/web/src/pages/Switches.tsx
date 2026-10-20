import { Fragment, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Drawer,
  IconButton,
  Stack,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
} from '@mui/material';
import RouterIcon from '@mui/icons-material/Router';
import LanIcon from '@mui/icons-material/Lan';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import QrCode2Icon from '@mui/icons-material/QrCode2';
import NetworkPingIcon from '@mui/icons-material/NetworkPing';
import VisibilityIcon from '@mui/icons-material/Visibility';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import CloseIcon from '@mui/icons-material/Close';
import UnfoldMoreIcon from '@mui/icons-material/UnfoldMore';
import UnfoldLessIcon from '@mui/icons-material/UnfoldLess';
import { api } from '../api/client';
import { queryKeys, useSites, useSwitches } from '../api/queries';
import { useRole } from '../lib/useRole';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { SwitchFormDialog } from '../components/SwitchFormDialog';
import { EquipmentForm } from '../components/equipment/EquipmentForm';
import { EquipmentEditBridge } from '../components/equipment/EquipmentEditBridge';
import { QrLabelsDialog, type QrLabel } from '../components/QrLabelsDialog';
import { LocationFilter, useSiteFilter } from '../components/LocationFilter';
import { TableSearch, matchesSearch } from '../components/TableSearch';
import { SavedViews, viewId, viewText } from '../components/SavedViews';
import { GroupRow } from '../components/GroupRow';
import { PageHeader, type ActiveFilter, type HeaderAction } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { EmptyState } from '../components/EmptyState';
import { EntityLink } from '../components/EntityLink';
import { SwitchConnectionSummary } from '../components/switch/SwitchConnectionSummary';
import { ScrollTable } from '../components/ScrollTable';
import { KeyValueRow } from '../components/KeyValueRow';
import { errorMessage, roomLabel } from '../lib/format';
import { allGroupKeys, groupBySiteThenFloor, matchesSite } from '../lib/location';
import { shouldStartExpanded, useCollapse } from '../lib/useCollapse';
import { useUrlFilters } from '../lib/useUrlFilters';
import type { ReachabilityResult, SwitchModel } from '../types';

const switchLabel = (sw: SwitchModel): QrLabel => ({
  id: sw.id,
  title: sw.hostname,
  sub: [[sw.vendor, sw.model].filter(Boolean).join(' '), sw.managementIp].filter(Boolean).join(' · '),
  path: `/switches/${sw.id}`,
});

function ReachChip({ r }: { r?: ReachabilityResult }) {
  const state = r == null ? 'unknown' : r.reachable ? 'online' : 'offline';
  return (
    <Chip
      size="small"
      color={state === 'offline' ? 'error' : state === 'online' ? 'success' : 'default'}
      label={state === 'offline' ? 'Offline' : state === 'online' ? 'Online' : 'Ungeprüft'}
      variant={r ? 'filled' : 'outlined'}
      title={r?.latencyMs != null ? `${r.latencyMs} ms (TCP ${r.port ?? ''})` : undefined}
    />
  );
}

/** Liste der Netzwerkgeräte (Switches und SD-REDs), gruppiert nach Standort/Etage. */
export function Switches() {
  const [templateOpen, setTemplateOpen] = useState(false);
  const navigate = useNavigate();
  const { canWrite, canDelete } = useRole();
  const qc = useQueryClient();

  const q = useSwitches();
  // Nur für die Beschriftung des aktiven Standortfilters (gleicher Cache wie der LocationFilter).
  const { data: sites } = useSites();
  const { siteId, setSiteId } = useSiteFilter('nv_filter_switches');
  // Suchbegriff bleibt (wie der Standortfilter) über Besuche hinweg erhalten.
  const [filters, updateFilters] = useUrlFilters('nv_list_switches', { q: '' });
  const search = filters.q;
  const setSearch = (q: string) => updateFilters({ q }, true);
  const deferredSearch = useDeferredValue(search);

  const [editing, setEditing] = useState<{ id?: number } | null>(null);
  const [toDelete, setToDelete] = useState<SwitchModel | null>(null);
  const [deleteError, setDeleteError] = useState<string>();
  const [qr, setQr] = useState<{ title: string; labels: QrLabel[] } | null>(null);
  const [previewId, setPreviewId] = useState<number | null>(null);
  // Ergebnis des Erreichbarkeits-Checks (TCP), je Switch-ID.
  const [reach, setReach] = useState<Record<number, ReachabilityResult>>({});

  const checkReach = useMutation({
    mutationFn: async () => (await api.get<ReachabilityResult[]>('/reachability/switches')).data,
    onSuccess: (results) => setReach(Object.fromEntries(results.map((r) => [r.id, r]))),
  });

  // Erreichbarkeit beim ersten Laden der Liste automatisch prüfen.
  const autoChecked = useRef(false);
  useEffect(() => {
    if (!autoChecked.current && (q.data?.length ?? 0) > 0) {
      autoChecked.current = true;
      checkReach.mutate();
    }
  }, [q.data, checkReach]);

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      await api.delete(`/switches/${id}`);
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.switches.all }),
        qc.invalidateQueries({ queryKey: queryKeys.racks.details }),
        qc.invalidateQueries({ queryKey: queryKeys.dashboard.stats }),
      ]);
      setToDelete(null);
      if (previewId === toDelete?.id) setPreviewId(null);
    },
    onError: (e) => setDeleteError(errorMessage(e)),
  });

  const filtered = useMemo(
    () =>
      (q.data ?? [])
        .filter((sw) => matchesSite(sw.rack?.room, siteId))
        .filter((sw) =>
          matchesSearch(deferredSearch, [
            sw.hostname,
            sw.vendor,
            sw.model,
            sw.managementIp,
            sw.serialNumber,
            sw.description,
            sw.rack?.name,
            sw.rack?.room?.name,
          ]),
        ),
    [q.data, siteId, deferredSearch],
  );
  const groups = useMemo(() => groupBySiteThenFloor(filtered, (sw) => sw.rack?.room), [filtered]);
  const groupKeys = useMemo(() => allGroupKeys(groups), [groups]);
  // Kleine Bestände starten aufgeklappt (Gruppen und Zeilen sind hier schon berechnet).
  const { isOpen, toggle, allOpen, toggleAll } = useCollapse('nv_collapse_switches', {
    defaultOpen: shouldStartExpanded(groups.length, filtered.length),
  });

  const editingSwitch = editing?.id != null ? ((q.data ?? []).find((s) => s.id === editing.id) ?? null) : null;
  const preview = previewId != null ? ((q.data ?? []).find((s) => s.id === previewId) ?? null) : null;
  const openCreate = () => setTemplateOpen(true);
  const openEdit = (sw: SwitchModel) => setEditing({ id: sw.id });

  const colSpan = 8;
  const total = q.data?.length ?? 0;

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
      // Feste, kurze Beschriftung – der Knopf wechselt nicht mehr die Breite;
      // Details zum Lauf stehen im Tooltip des (währenddessen deaktivierten) Knopfs.
      key: 'reachability',
      label: checkReach.isPending ? 'Prüfe …' : 'Erreichbarkeit',
      icon: <NetworkPingIcon />,
      disabled: total === 0 || checkReach.isPending,
      disabledReason: checkReach.isPending
        ? `${total} Netzwerkgeräte werden per TCP geprüft …`
        : 'Keine Netzwerkgeräte vorhanden',
      onClick: () => checkReach.mutate(),
    },
    {
      key: 'labels',
      label: 'Etiketten drucken',
      icon: <QrCode2Icon />,
      disabled: !filtered.length,
      disabledReason: 'Keine Netzwerkgeräte in der Liste',
      onClick: () => setQr({ title: 'QR-Etiketten – Netzwerkgeräte', labels: filtered.map(switchLabel) }),
    },
  ];
  if (canWrite) {
    actionItems.push({
      key: 'create',
      label: 'Neues Netzwerkgerät',
      icon: <AddIcon />,
      primary: true,
      onClick: openCreate,
    });
  }

  return (
    <Box>
      <PageHeader
        title="Netzwerkgeräte"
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
            placeholder="Hostname, IP, Modell, Rack …"
            label="Netzwerkgeräte durchsuchen"
          />
        }
        filters={
          <>
            <LocationFilter siteId={siteId} onChange={setSiteId} />
            <SavedViews
              scope="switches"
              fields={{ site: viewId(siteId, setSiteId), search: viewText(search, setSearch) }}
            />
          </>
        }
        activeFilters={activeFilters}
        actionItems={actionItems}
        exportContext={{ kind: 'switches', visibleIds: filtered.map(d => d.id) }}
      />

      <Card>
        <CardContent>
          <QueryState query={q}>
            {(switches) =>
              switches.length === 0 ? (
                <EmptyState
                  icon={<RouterIcon fontSize="inherit" />}
                  title="Noch keine Netzwerkgeräte"
                  description="Ein Netzwerkgerät ist ein Switch oder eine SD-RED mit seinen Ports. Nach dem Anlegen lassen sich Ports mit Patchfeldern, Datendosen und Endgeräten verbinden."
                  action={
                    canWrite && (
                      <Button variant="contained" startIcon={<AddIcon />} onClick={openCreate}>
                        Neues Netzwerkgerät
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
                <ScrollTable scope="switches" size="small" aria-label="Netzwerkgeräte">
                  <TableHead>
                    <TableRow>
                      <TableCell>Status</TableCell>
                      <TableCell>Hostname</TableCell>
                      <TableCell>Management-IP</TableCell>
                      <TableCell>Modell</TableCell>
                      <TableCell>Raum</TableCell>
                      <TableCell>Rack</TableCell>
                      <TableCell align="right">Ports</TableCell>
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
                                fl.items.map((sw) => (
                                  <TableRow
                                    key={sw.id}
                                    hover
                                    selected={previewId === sw.id}
                                    sx={{
                                      cursor: 'pointer',
                                      '& > td:first-of-type': {
                                        boxShadow: previewId === sw.id ? (theme) => `inset 3px 0 ${theme.palette.primary.main}` : undefined,
                                      },
                                    }}
                                    onClick={() => navigate(`/switches/${sw.id}`)}
                                  >
                                    <TableCell>
                                      <ReachChip r={reach[sw.id]} />
                                    </TableCell>
                                    <TableCell data-sort-value={sw.hostname} sx={{ minWidth: 220, verticalAlign: 'top' }}>
                                      <Box sx={{ display: 'grid', gridTemplateColumns: '20px minmax(0, 1fr)', columnGap: 1, rowGap: 0.5, py: 0.5 }}>
                                        {sw.kind === 'SD_RED' ? (
                                          <LanIcon fontSize="small" color="secondary" titleAccess="SD-RED" sx={{ mt: 0.25 }} />
                                        ) : (
                                          <RouterIcon fontSize="small" color="primary" titleAccess="Switch" sx={{ mt: 0.25 }} />
                                        )}
                                        <EntityLink
                                          to={`/switches/${sw.id}`}
                                          fontWeight={700}
                                          sx={{ color: 'text.primary', fontSize: '0.9375rem', lineHeight: 1.5, overflowWrap: 'anywhere' }}
                                        >
                                          {sw.hostname}
                                        </EntityLink>
                                        <Box sx={{ gridColumn: 2, maxWidth: 350 }}>
                                          <SwitchConnectionSummary counts={sw.connectionSummary} />
                                        </Box>
                                      </Box>
                                    </TableCell>
                                    <TableCell>{sw.managementIp ?? '–'}</TableCell>
                                    <TableCell>{[sw.vendor, sw.model].filter(Boolean).join(' ') || '–'}</TableCell>
                                    <TableCell>
                                      {sw.rack?.room ? (
                                        <EntityLink to={`/rooms/${sw.rack.room.id}`}>{sw.rack.room.name}</EntityLink>
                                      ) : (
                                        '–'
                                      )}
                                    </TableCell>
                                    <TableCell>
                                      {sw.rack ? (
                                        <EntityLink to={`/racks/${sw.rack.id}`}>{sw.rack.name}</EntityLink>
                                      ) : (
                                        '–'
                                      )}
                                      {sw.rack && sw.rackPosition != null && (
                                        <Typography
                                          component="span"
                                          variant="caption"
                                          sx={{
                                            color: 'text.secondary',
                                          }}
                                        >
                                          {' '}
                                          · HE {sw.rackPosition}
                                        </Typography>
                                      )}
                                    </TableCell>
                                    <TableCell align="right">{sw._count?.ports ?? sw.portCount}</TableCell>
                                    <TableCell align="right" onClick={(event) => event.stopPropagation()}>
                                      <Tooltip title="Schnellansicht">
                                        <IconButton
                                          size="small"
                                          aria-label={`Schnellansicht ${sw.hostname}`}
                                          onClick={() => setPreviewId(sw.id)}
                                        >
                                          <VisibilityIcon fontSize="small" />
                                        </IconButton>
                                      </Tooltip>
                                      <Tooltip title="QR-Etikett">
                                        <IconButton
                                          size="small"
                                          aria-label={`QR-Etikett für ${sw.hostname}`}
                                          onClick={() =>
                                            setQr({ title: `QR-Etikett – ${sw.hostname}`, labels: [switchLabel(sw)] })
                                          }
                                        >
                                          <QrCode2Icon fontSize="small" />
                                        </IconButton>
                                      </Tooltip>
                                      {canWrite && (
                                        <Tooltip title="Bearbeiten">
                                          <IconButton
                                            size="small"
                                            aria-label={`${sw.hostname} bearbeiten`}
                                            onClick={() => openEdit(sw)}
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
                                            aria-label={`${sw.hostname} löschen`}
                                            onClick={() => {
                                              setDeleteError(undefined);
                                              setToDelete(sw);
                                            }}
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

      {/* Schnellansicht (über das Augen-Symbol erreichbar; Zeilenklick öffnet die Detailseite) */}
      <Drawer
        anchor="right"
        open={preview !== null}
        onClose={() => setPreviewId(null)}
        sx={(theme) => ({ zIndex: theme.zIndex.drawer + 2 })}
        slotProps={{
          paper: { sx: { bgcolor: 'background.paper' }, 'aria-label': 'Schnellansicht' },
        }}
      >
        <Box sx={{ width: { xs: '100vw', sm: 380 }, maxWidth: '100vw', p: 2.5, boxSizing: 'border-box' }}>
          {preview && (
            <Stack spacing={2}>
              <Stack
                direction="row"
                spacing={1}
                sx={{
                  alignItems: 'center',
                }}
              >
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Typography variant="h6" component="h2" noWrap>
                    {preview.hostname}
                  </Typography>
                  <Typography
                    variant="caption"
                    sx={{
                      color: 'text.secondary',
                    }}
                  >
                    Schnellansicht
                  </Typography>
                </Box>
                <IconButton aria-label="Schnellansicht schließen" onClick={() => setPreviewId(null)}>
                  <CloseIcon />
                </IconButton>
              </Stack>
              <Stack
                direction="row"
                spacing={1}
                useFlexGap
                sx={{
                  flexWrap: 'wrap',
                }}
              >
                <ReachChip r={reach[preview.id]} />
                {preview.kind === 'SD_RED' && <Chip size="small" color="secondary" label="SD-RED" />}
                <Chip size="small" variant="outlined" label={`${preview._count?.ports ?? preview.portCount} Ports`} />
                {(preview.sfpPortCount ?? 0) > 0 && (
                  <Chip size="small" variant="outlined" label={`${preview.sfpPortCount} SFP`} />
                )}
              </Stack>
              <Box>
                <Typography variant="subtitle2" gutterBottom>
                  Allgemein
                </Typography>
                <Stack spacing={0.75}>
                  <KeyValueRow label="Management-IP" value={preview.managementIp} />
                  <KeyValueRow label="Modell" value={[preview.vendor, preview.model].filter(Boolean).join(' ')} />
                  <KeyValueRow label="Seriennummer" value={preview.serialNumber} />
                  <KeyValueRow label="Firmware" value={preview.firmware} />
                  <KeyValueRow
                    label="Rack"
                    value={
                      preview.rack ? (
                        <EntityLink to={`/racks/${preview.rack.id}`}>
                          {preview.rack.name}
                          {preview.rackPosition != null ? ` · HE ${preview.rackPosition}` : ''}
                        </EntityLink>
                      ) : null
                    }
                  />
                  <KeyValueRow
                    label="Raum"
                    value={
                      preview.rack?.room ? (
                        <EntityLink to={`/rooms/${preview.rack.room.id}`}>{roomLabel(preview.rack.room)}</EntityLink>
                      ) : null
                    }
                  />
                  <KeyValueRow label="Beschreibung" value={preview.description} />
                </Stack>
              </Box>
              <Button
                variant="contained"
                startIcon={<OpenInNewIcon />}
                onClick={() => navigate(`/switches/${preview.id}`)}
              >
                Vollständige Details
              </Button>
              <Button
                startIcon={<QrCode2Icon />}
                onClick={() => setQr({ title: `QR-Etikett – ${preview.hostname}`, labels: [switchLabel(preview)] })}
              >
                QR-Etikett
              </Button>
              {canWrite && (
                <Button startIcon={<EditIcon />} onClick={() => openEdit(preview)}>
                  Bearbeiten
                </Button>
              )}
            </Stack>
          )}
        </Box>
      </Drawer>

      {editingSwitch?.kind === 'CUSTOM' && editingSwitch.equipmentProfile ? <EquipmentEditBridge id={editingSwitch.equipmentProfile.id} onClose={() => setEditing(null)} /> : <SwitchFormDialog open={editing !== null} value={editingSwitch} onClose={() => setEditing(null)} />}
      {templateOpen && <EquipmentForm value={null} target="switch" onClose={() => setTemplateOpen(false)} onSaved={() => undefined} />}

      <ConfirmDialog
        open={toDelete !== null}
        title="Netzwerkgerät löschen"
        message={
          toDelete
            ? `Netzwerkgerät „${toDelete.hostname}" mit ${toDelete._count?.ports ?? toDelete.portCount} Ports wirklich löschen? ` +
              'Alle Ports und deren Verbindungen werden mit entfernt.'
            : ''
        }
        destructive
        confirmLabel="Löschen"
        loading={deleteMutation.isPending}
        error={deleteError}
        onConfirm={async () => {
          if (toDelete) await deleteMutation.mutateAsync(toDelete.id);
        }}
        onCancel={() => setToDelete(null)}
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

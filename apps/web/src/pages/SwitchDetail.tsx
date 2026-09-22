import { useCallback, useMemo, useRef, useState, type MouseEvent } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import DoneAllIcon from '@mui/icons-material/DoneAll';
import PrintIcon from '@mui/icons-material/Print';
import DriveFileRenameOutlineIcon from '@mui/icons-material/DriveFileRenameOutline';
import RouterIcon from '@mui/icons-material/Router';
import GridViewIcon from '@mui/icons-material/GridView';
import TableRowsIcon from '@mui/icons-material/TableRows';
import LanIcon from '@mui/icons-material/Lan';
import { queryKeys, useDetail, useVlans } from '../api/queries';
import { useRole } from '../lib/useRole';
import { useRecentlyOpened } from '../lib/useRecentlyOpened';
import { roomLabel } from '../lib/format';
import { nodeKindLabel } from '../lib/labels';
import { ExportMenu } from '../components/ExportMenu';
import { SnmpConfigCard } from '../components/SnmpConfigCard';
import { SwitchFormDialog } from '../components/SwitchFormDialog';
import { HistoryPanel } from '../components/HistoryPanel';
import { PageHeader } from '../components/PageHeader';
import { QueryState } from '../components/QueryState';
import { EntityLink } from '../components/EntityLink';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { rackCrumbs, type Crumb } from '../components/Breadcrumbs';
import { PortGrid } from '../components/switch/PortGrid';
import { PortLegend } from '../components/switch/PortLegend';
import { PortDrawer } from '../components/switch/PortDrawer';
import { PortSelectionBar } from '../components/switch/PortSelectionBar';
import { BulkPortDialog } from '../components/switch/BulkPortDialog';
import { PortRenameDialog } from '../components/switch/PortRenameDialog';
import { PortTable } from '../components/switch/PortTable';
import { usePortDraft } from '../components/switch/portDraft';
import { portsInDisplayOrder } from '../components/switch/portUtils';
import type { Port, SwitchModel, Vlan } from '../types';

const PORT_PARAM = 'port';
// Ansicht der Ports-Karte: Raster (Default) oder Tabelle (`?view=table`).
const VIEW_PARAM = 'view';
type PortView = 'grid' | 'table';
// Stabile Referenz, solange die VLANs noch laden (memoisierte Tabellenzeilen).
const NO_VLANS: Vlan[] = [];

/** Detailseite eines Netzwerkknotens (Switch/SD-RED) mit grafischer Port-Ansicht. */
export function SwitchDetail() {
  const { id } = useParams();
  const q = useDetail<SwitchModel>(queryKeys.switches.detail(id), `/switches/${id}`);

  useRecentlyOpened(
    q.data && {
      path: `/switches/${q.data.id}`,
      label: q.data.hostname,
      type: 'Netzwerkknoten',
      sub:
        [q.data.rack?.name, q.data.rack?.room ? roomLabel(q.data.rack.room) : null].filter(Boolean).join(' · ') ||
        undefined,
    },
  );

  return (
    <QueryState
      query={q}
      backTo="/switches"
      backLabel="Zurück zu den Netzwerkknoten"
      notFoundTitle="Netzwerkknoten nicht gefunden"
    >
      {/* key: Entwurf/Auswahl gehören zu genau einem Knoten – beim Wechsel (z. B. Uplink-Link) neu aufsetzen. */}
      {(sw) => <SwitchDetailView key={sw.id} sw={sw} />}
    </QueryState>
  );
}

function SwitchDetailView({ sw }: { sw: SwitchModel }) {
  const { canWrite: canEdit } = useRole();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: vlanData } = useVlans();
  const vlans = vlanData ?? NO_VLANS;

  const [editOpen, setEditOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  // Mehrfachauswahl für Sammelaktionen (VLAN/Modus/… auf mehrere Ports anwenden).
  const [multiMode, setMultiMode] = useState(false);
  const [multiIds, setMultiIds] = useState<Set<number>>(new Set());
  // Anker für Shift-Klick (zuletzt einzeln angeklickter Port).
  const anchorRef = useRef<number | null>(null);

  // Ports in Anzeige-Reihenfolge (Hauptgruppe, dann SFP bzw. WAN) – für Vor/Zurück und Bereiche.
  const ordered = useMemo(() => portsInDisplayOrder(sw), [sw]);

  // Der geöffnete Port steht in der URL (`?port=`), damit Deep-Links aus Suche/Kette
  // funktionieren und Zurück/Vor des Browsers den Drawer mitführen.
  const portParam = searchParams.get(PORT_PARAM);
  const selectedId = portParam != null && portParam !== '' ? Number(portParam) : null;
  const selectedIndex = selectedId == null ? -1 : ordered.findIndex((p) => p.id === selectedId);
  const selected: Port | null = selectedIndex >= 0 ? ordered[selectedIndex] : null;

  // Tabellenmodus („Portliste bearbeiten"): Ansicht in der URL, Entwurf getrennt von den Query-Daten.
  const view: PortView = searchParams.get(VIEW_PARAM) === 'table' ? 'table' : 'grid';
  const portDraft = usePortDraft(ordered);
  const [confirmLeaveTable, setConfirmLeaveTable] = useState(false);

  const applyView = useCallback(
    (next: PortView) => {
      // Umschalten beendet die Mehrfachauswahl und schließt den Drawer.
      setMultiMode(false);
      setMultiIds(new Set());
      setSearchParams(
        (p) => {
          if (next === 'table') p.set(VIEW_PARAM, 'table');
          else p.delete(VIEW_PARAM);
          p.delete(PORT_PARAM);
          return p;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const onViewChange = (next: PortView | null) => {
    if (next == null || next === view) return;
    if (view === 'table' && portDraft.dirty) {
      setConfirmLeaveTable(true);
      return;
    }
    applyView(next);
  };

  const setPort = useCallback(
    (pid: number | null) => {
      setSearchParams(
        (p) => {
          if (pid == null) p.delete(PORT_PARAM);
          else p.set(PORT_PARAM, String(pid));
          return p;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const closeDrawer = useCallback(() => setPort(null), [setPort]);
  const prevPort = selectedIndex > 0 ? ordered[selectedIndex - 1] : null;
  const nextPort = selectedIndex >= 0 && selectedIndex < ordered.length - 1 ? ordered[selectedIndex + 1] : null;
  const onPrev = useMemo(() => (prevPort ? () => setPort(prevPort.id) : undefined), [prevPort, setPort]);
  const onNext = useMemo(() => (nextPort ? () => setPort(nextPort.id) : undefined), [nextPort, setPort]);

  const toggleMulti = (pid: number) =>
    setMultiIds((prev) => {
      const next = new Set(prev);
      if (next.has(pid)) next.delete(pid);
      else next.add(pid);
      return next;
    });

  // Klick auf eine Kachel: Shift = Bereich ab Anker, Strg/Cmd oder Mehrfachmodus = umschalten,
  // sonst Port im Drawer öffnen.
  const onPortClick = useCallback(
    (port: Port, e: MouseEvent<HTMLButtonElement>) => {
      if (e.shiftKey) {
        const anchorId = anchorRef.current ?? ordered[0]?.id;
        const ai = Math.max(
          0,
          ordered.findIndex((p) => p.id === anchorId),
        );
        const bi = ordered.findIndex((p) => p.id === port.id);
        const [from, to] = ai <= bi ? [ai, bi] : [bi, ai];
        if (!multiMode) setMultiMode(true);
        setMultiIds((prev) => new Set([...prev, ...ordered.slice(from, to + 1).map((p) => p.id)]));
        return;
      }
      anchorRef.current = port.id;
      if (multiMode || e.ctrlKey || e.metaKey) {
        if (!multiMode) setMultiMode(true);
        toggleMulti(port.id);
        return;
      }
      setPort(port.id);
    },
    [ordered, multiMode, setPort],
  );

  const isRed = sw.kind === 'SD_RED';
  const crumbs: Crumb[] = sw.rack
    ? [...rackCrumbs(sw.rack), { label: sw.hostname }]
    : [{ label: 'Netzwerkknoten', to: '/switches' }, { label: sw.hostname }];

  const subtitle = (
    <>
      {[sw.vendor, sw.model].filter(Boolean).join(' ') || nodeKindLabel[sw.kind ?? 'SWITCH']}
      {sw.managementIp ? ` · ${sw.managementIp}` : ''}
      {` · SN ${sw.serialNumber || '–'}`}
      {!isRed ? ` · FW ${sw.firmware || '–'}` : ''}
      {sw.rack && (
        <>
          {' · Rack '}
          <EntityLink to={`/racks/${sw.rack.id}`}>{sw.rack.name}</EntityLink>
          {sw.rackPosition != null ? ` (HE ${sw.rackPosition})` : ''}
          {sw.rack.room && (
            <>
              {' · '}
              <EntityLink to={`/rooms/${sw.rack.room.id}`}>{sw.rack.room.name}</EntityLink>
            </>
          )}
        </>
      )}
      {sw.description ? (
        <Box component="span" sx={{ display: 'block' }}>
          {sw.description}
        </Box>
      ) : null}
    </>
  );

  return (
    <Box>
      <PageHeader
        breadcrumbs={crumbs}
        icon={isRed ? <LanIcon /> : <RouterIcon />}
        title={sw.hostname}
        meta={isRed ? <Chip size="small" color="secondary" label="SD-RED" /> : undefined}
        subtitle={subtitle}
        actions={
          <>
            <Button size="small" startIcon={<PrintIcon />} onClick={() => window.print()}>
              Drucken
            </Button>
            <ExportMenu
              basePath={`/export/switches/${sw.id}/ports`}
              baseName={`portliste-${sw.hostname}`}
              label="Portliste exportieren"
            />
            {canEdit && (
              // span: Tooltip braucht ein Element, das auch bei deaktiviertem Button Ereignisse liefert.
              <Tooltip
                title={
                  portDraft.dirty ? 'Erst die ungespeicherten Änderungen der Portliste speichern oder verwerfen.' : ''
                }
              >
                <span>
                  <Button
                    size="small"
                    startIcon={<DriveFileRenameOutlineIcon />}
                    onClick={() => setRenameOpen(true)}
                    disabled={(sw.ports?.length ?? 0) === 0 || portDraft.dirty}
                  >
                    Ports umbenennen
                  </Button>
                </span>
              </Tooltip>
            )}
            {canEdit && (
              <Button size="small" variant="contained" startIcon={<EditIcon />} onClick={() => setEditOpen(true)}>
                Bearbeiten
              </Button>
            )}
          </>
        }
      />

      <SwitchFormDialog open={editOpen} value={sw} onClose={() => setEditOpen(false)} />
      {canEdit && <PortRenameDialog open={renameOpen} onClose={() => setRenameOpen(false)} sw={sw} />}

      {/* SNMP-Zugangsdaten, Test und Link-Status an einem Ort.
          Eine SD-RED hat kein lokales SNMP/LLDP -> Karte ausblenden. */}
      {!isRed && (
        <Box sx={{ displayPrint: 'none' }}>
          <SnmpConfigCard switchId={sw.id} canEdit={canEdit} />
        </Box>
      )}

      {/* Grafische Switchansicht */}
      <Card sx={{ mb: 2, bgcolor: 'background.default' }}>
        <CardContent>
          <Stack
            direction="row"
            spacing={1}
            sx={{
              alignItems: 'center',
              mb: 1.5,
              flexWrap: 'wrap',
              rowGap: 1,
            }}
          >
            <Typography variant="h6" component="h2" sx={{ flex: 1 }}>
              Ports{' '}
              <Typography
                component="span"
                variant="body2"
                sx={{
                  color: 'text.secondary',
                }}
              >
                ({sw.ports?.length ?? 0})
              </Typography>
            </Typography>
            {(sw.ports?.length ?? 0) > 0 && (
              <ToggleButtonGroup
                size="small"
                exclusive
                value={view}
                aria-label="Ansicht der Ports"
                sx={{ displayPrint: 'none' }}
                onChange={(_, v: PortView | null) => onViewChange(v)}
              >
                <ToggleButton value="grid">
                  <GridViewIcon fontSize="small" sx={{ mr: 0.5 }} />
                  Raster
                </ToggleButton>
                <ToggleButton value="table">
                  <TableRowsIcon fontSize="small" sx={{ mr: 0.5 }} />
                  Tabelle
                </ToggleButton>
              </ToggleButtonGroup>
            )}
            {canEdit && view === 'grid' && (sw.ports?.length ?? 0) > 0 && (
              <Button
                size="small"
                variant={multiMode ? 'contained' : 'outlined'}
                startIcon={<DoneAllIcon />}
                aria-pressed={multiMode}
                sx={{ displayPrint: 'none' }}
                onClick={() => {
                  setMultiMode(!multiMode);
                  setMultiIds(new Set());
                }}
              >
                {multiMode ? 'Mehrfachauswahl beenden' : 'Mehrfachauswahl'}
              </Button>
            )}
          </Stack>
          {canEdit && multiMode && view === 'grid' && (
            <PortSelectionBar
              ports={ordered}
              selected={multiIds}
              onChange={setMultiIds}
              onBulk={() => setBulkOpen(true)}
            />
          )}
          {(sw.ports?.length ?? 0) === 0 ? (
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
              }}
            >
              Dieser Netzwerkknoten hat noch keine Ports. Die Portanzahl lässt sich über „Bearbeiten" setzen.
            </Typography>
          ) : view === 'table' ? (
            <PortTable sw={sw} ports={ordered} vlans={vlans} canEdit={canEdit} draft={portDraft} />
          ) : (
            <PortGrid
              sw={sw}
              activeId={selected?.id ?? null}
              selectedIds={multiIds}
              multiMode={multiMode}
              onPortClick={onPortClick}
            />
          )}
          <PortLegend ports={sw.ports ?? []} />
        </CardContent>
      </Card>

      <Card sx={{ mb: 2, maxWidth: 600, displayPrint: 'none' }}>
        <CardContent>
          <Typography variant="h6" component="h2" gutterBottom>
            Verlauf
          </Typography>
          <HistoryPanel objectType="Switches" objectId={sw.id} />
        </CardContent>
      </Card>

      {canEdit && (
        <BulkPortDialog
          open={bulkOpen}
          onClose={() => setBulkOpen(false)}
          switchId={sw.id}
          ids={[...multiIds]}
          vlans={vlans}
          allowMedium={!isRed}
          onDone={() => setMultiIds(new Set())}
        />
      )}

      <ConfirmDialog
        open={confirmLeaveTable}
        title="Ungespeicherte Änderungen verwerfen?"
        message={`Die Portliste enthält ${portDraft.items.length} ungespeicherte ${portDraft.items.length === 1 ? 'Änderung' : 'Änderungen'}. Beim Wechsel zum Raster gehen sie verloren.`}
        confirmLabel="Verwerfen und wechseln"
        cancelLabel="Weiter bearbeiten"
        destructive
        onCancel={() => setConfirmLeaveTable(false)}
        onConfirm={() => {
          portDraft.reset();
          setConfirmLeaveTable(false);
          applyView('grid');
        }}
      />

      <PortDrawer
        sw={sw}
        port={selected}
        canEdit={canEdit}
        vlans={vlans}
        onClose={closeDrawer}
        onPrev={onPrev}
        onNext={onNext}
      />
    </Box>
  );
}

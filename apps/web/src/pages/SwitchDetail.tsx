import { useCallback, useMemo, useRef, useState, type MouseEvent } from 'react';
import { EquipmentLink } from '../components/equipment/EquipmentLink';
import { EquipmentEditBridge } from '../components/equipment/EquipmentEditBridge';
import { useQueryClient } from '@tanstack/react-query';
import { useParams, useSearchParams } from 'react-router-dom';
import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  List,
  ListItemButton,
  ListItemText,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import DoneAllIcon from '@mui/icons-material/DoneAll';
import PrintIcon from '@mui/icons-material/Print';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import DownloadIcon from '@mui/icons-material/Download';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import DriveFileRenameOutlineIcon from '@mui/icons-material/DriveFileRenameOutline';
import RouterIcon from '@mui/icons-material/Router';
import GridViewIcon from '@mui/icons-material/GridView';
import TableRowsIcon from '@mui/icons-material/TableRows';
import LanIcon from '@mui/icons-material/Lan';
import { queryKeys, useDetail, useVlans } from '../api/queries';
import { requestLeave } from '../lib/unsavedChanges';
import { useRole } from '../lib/useRole';
import { useRecentlyOpened } from '../lib/useRecentlyOpened';
import { errorMessage, roomLabel } from '../lib/format';
import { nodeKindLabel } from '../lib/labels';
import { downloadExport } from '../lib/download';
import { toast } from '../lib/toast';
import { SnmpConfigCard } from '../components/SnmpConfigCard';
import { SwitchFormDialog } from '../components/SwitchFormDialog';
import { HistoryPanel } from '../components/HistoryPanel';
import { PageHeader, type HeaderAction } from '../components/PageHeader';
import { ActionMenu } from '../components/ActionMenu';
import { DocumentationCard } from '../components/DocumentationCard';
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
import { ConfigImportDialog } from '../components/switch/ConfigImportDialog';
import { SshImportDialog } from '../components/switch/SshImportDialog';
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

/** Exportformate der Portliste (Endung → Beschriftung). */
const EXPORT_FORMATS: { ext: string; label: string }[] = [
  { ext: 'csv', label: 'CSV' },
  { ext: 'xlsx', label: 'Excel (XLSX)' },
  { ext: 'pdf', label: 'PDF' },
];

/** Detailseite eines Netzwerkgerätes (Switch/SD-RED) mit grafischer Port-Ansicht. */
export function SwitchDetail() {
  const { id } = useParams();
  const q = useDetail<SwitchModel>(queryKeys.switches.detail(id), `/switches/${id}`);

  useRecentlyOpened(
    q.data && {
      path: `/switches/${q.data.id}`,
      label: q.data.hostname,
      type: 'Netzwerkgeräte',
      sub:
        [q.data.rack?.name, q.data.rack?.room ? roomLabel(q.data.rack.room) : null].filter(Boolean).join(' · ') ||
        undefined,
    },
  );

  return (
    <QueryState
      query={q}
      backTo="/switches"
      backLabel="Zurück zu den Netzwerkgeräte"
      notFoundTitle="Netzwerkgeräte nicht gefunden"
    >
      {/* key: Entwurf/Auswahl gehören zu genau einem Knoten – beim Wechsel (z. B. Uplink-Link) neu aufsetzen. */}
      {(sw) => <SwitchDetailView key={sw.id} sw={sw} />}
    </QueryState>
  );
}

/**
 * Formatwahl für den Portlisten-Export als Dialog; kein verschachteltes Menü,
 * damit die Auswahl auch mit Tastatur und auf dem Tablet erreichbar bleibt.
 */
function PortListExportDialog({ open, onClose, sw }: { open: boolean; onClose: () => void; sw: SwitchModel }) {
  const [busy, setBusy] = useState(false);
  const download = async (ext: string) => {
    setBusy(true);
    try {
      await downloadExport(`/export/switches/${sw.id}/ports?format=${ext}`, `portliste-${sw.hostname}.${ext}`);
      onClose();
    } catch (e) {
      toast.error(`Export fehlgeschlagen: ${errorMessage(e)}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Portliste exportieren</DialogTitle>
      <DialogContent sx={{ pt: 0 }}>
        <List disablePadding aria-busy={busy}>
          {EXPORT_FORMATS.map((f) => (
            <ListItemButton key={f.ext} disabled={busy} onClick={() => download(f.ext)}>
              <ListItemText primary={f.label} />
            </ListItemButton>
          ))}
        </List>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          {busy ? 'Wird erstellt …' : 'Abbrechen'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function SwitchDetailView({ sw }: { sw: SwitchModel }) {
  const qc = useQueryClient();
  const { canWrite: canEdit } = useRole();
  const theme = useTheme();
  // Schmal (Smartphone/kleines Tablet): Ports zuerst, Kopf auf eine Metazeile,
  // SNMP und Verlauf eingeklappt – wer am Schrank den QR-Code scannt, will den Port sehen.
  const narrow = useMediaQuery(theme.breakpoints.down('md'));
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: vlanData } = useVlans();
  const vlans = vlanData ?? NO_VLANS;

  const [editOpen, setEditOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [configImportOpen, setConfigImportOpen] = useState(false);
  const [sshImportOpen, setSshImportOpen] = useState(false);
  const [cabinetBusy, setCabinetBusy] = useState(false);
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

  // Zuletzt von der Seite selbst gesetzter Port (Klick auf eine Kachel, Vor/Zurück im
  // Drawer). Weicht `?port=` davon ab, kam der Wert von außen – QR-Etikett, Suche,
  // Browser-Verlauf – und nur dann springt das Raster zur Kachel.
  const [internalPort, setInternalPort] = useState<number | null>(null);
  const revealId = selected != null && internalPort !== selected.id ? selected.id : null;

  // Tabellenmodus („Portliste bearbeiten"): Ansicht in der URL, Entwurf getrennt von den Query-Daten.
  const view: PortView = searchParams.get(VIEW_PARAM) === 'table' ? 'table' : 'grid';
  const portDraft = usePortDraft(ordered);
  const [confirmLeaveTable, setConfirmLeaveTable] = useState(false);

  const applyView = useCallback(
    (next: PortView) => {
      // Umschalten beendet die Mehrfachauswahl und schließt den Drawer.
      setMultiMode(false);
      setMultiIds(new Set());
      setInternalPort(null);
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
      requestLeave(() => {
        setInternalPort(pid);
        setSearchParams(
          (p) => {
            if (pid == null) p.delete(PORT_PARAM);
            else p.set(PORT_PARAM, String(pid));
            return p;
          },
          { replace: true },
        );
      });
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
    : [{ label: 'Netzwerkgeräte', to: '/switches' }, { label: sw.hostname }];

  const modelText = [sw.vendor, sw.model].filter(Boolean).join(' ') || nodeKindLabel[sw.kind ?? 'SWITCH'];
  // Rack ohne Beschriftung „Rack": Racknamen enthalten das Wort meist selbst („Rack OG2-A").
  const rackText = sw.rack && (
    <>
      <EntityLink to={`/racks/${sw.rack.id}`}>{sw.rack.name}</EntityLink>
      {sw.rackPosition != null ? ` (HE ${sw.rackPosition})` : ''}
    </>
  );

  // Schmal: eine Zeile (Modell · Management-IP · Rack) – SN, Firmware, Raum und
  // Beschreibung stehen in der Bearbeiten-Ansicht. Breit: alles wie gehabt.
  const subtitle = narrow ? (
    <>
      {modelText}
      {sw.managementIp ? ` · ${sw.managementIp}` : ''}
      {rackText && (
        <>
          {' · '}
          {rackText}
        </>
      )}
    </>
  ) : (
    <>
      {modelText}
      {sw.managementIp ? ` · ${sw.managementIp}` : ''}
      {` · SN ${sw.serialNumber || '–'}`}
      {!isRed ? ` · FW ${sw.firmware || '–'}` : ''}
      {rackText && (
        <>
          {' · '}
          {rackText}
        </>
      )}
      {sw.rack?.room && (
        <>
          {' · '}
          <EntityLink to={`/rooms/${sw.rack.room.id}`}>{sw.rack.room.name}</EntityLink>
        </>
      )}
      {sw.description ? (
        <Box component="span" sx={{ display: 'block' }}>
          {sw.description}
        </Box>
      ) : null}
    </>
  );

  const portCount = sw.ports?.length ?? 0;
  const downloadCabinet = async () => {
    setCabinetBusy(true);
    try {
      await downloadExport(
        '/export/switches/' + sw.id + '/cabinet.pdf',
        'schrankdokumentation-' + sw.hostname.replace(/[^\p{L}\p{N}._-]+/gu, '_') + '.pdf',
      );
      await qc.invalidateQueries({ queryKey: ['documentation', 'switch', sw.id] });
    } catch (e) {
      toast.error('Schrankdokumentation fehlgeschlagen: ' + errorMessage(e));
    } finally {
      setCabinetBusy(false);
    }
  };
  const headerActions: HeaderAction[] = [
    {
      key: 'cabinet',
      label: cabinetBusy ? 'PDF wird erstellt …' : 'Schrankdokumentation (PDF)',
      icon: <PictureAsPdfIcon />,
      onClick: () => void downloadCabinet(),
      disabled: cabinetBusy || portDraft.dirty,
      disabledReason: portDraft.dirty ? 'Erst die Änderungen der Portliste speichern oder verwerfen.' : undefined,
    },
    { key: 'print', label: 'Ansicht drucken', icon: <PrintIcon />, onClick: () => window.print(), dividerBefore: true },
    {
      key: 'export',
      label: 'Portliste exportieren',
      icon: <DownloadIcon />,
      onClick: () => setExportOpen(true),
    },
    ...(canEdit
      ? [
          {
            key: 'configuration-import', label: 'Aus Datei importieren …', icon: <UploadFileIcon />,
            onClick: () => setConfigImportOpen(true), disabled: portDraft.dirty,
            disabledReason: portDraft.dirty ? 'Erst die Änderungen der Portliste speichern oder verwerfen.' : undefined,
          } satisfies HeaderAction,
          {
            key: 'ssh-import', label: 'Per SSH abrufen …', icon: <UploadFileIcon />,
            onClick: () => setSshImportOpen(true), disabled: portDraft.dirty,
            disabledReason: portDraft.dirty ? 'Erst die Änderungen der Portliste speichern oder verwerfen.' : undefined,
          } satisfies HeaderAction,
          {
            key: 'rename',
            label: 'Ports umbenennen',
            icon: <DriveFileRenameOutlineIcon />,
            onClick: () => setRenameOpen(true),
            disabled: portCount === 0 || portDraft.dirty,
            disabledReason: portDraft.dirty
              ? 'Erst die ungespeicherten Änderungen der Portliste speichern oder verwerfen.'
              : portCount === 0
                ? 'Dieses Netzwerkgerät hat noch keine Ports.'
                : undefined,
            variant: 'text',
          } satisfies HeaderAction,
          {
            key: 'edit',
            label: 'Bearbeiten',
            icon: <EditIcon />,
            onClick: () => setEditOpen(true),
            primary: true,
          } satisfies HeaderAction,
        ]
      : []),
  ];
  const portActions = headerActions.filter(action => action.key === 'rename');
  if (canEdit && view === 'grid' && portCount > 0 && !multiMode) {
    portActions.push({ key: 'select', label: 'Mehrfachauswahl', icon: <DoneAllIcon />,
      onClick: () => { setMultiMode(true); setMultiIds(new Set()); } });
  }

  // Die drei Blöcke tragen feste keys: React ordnet sie beim Breitenwechsel nur um,
  // statt sie neu aufzubauen – Klappzustand, Formular und Auswahl bleiben erhalten.
  // SNMP-Zugangsdaten, Test und Link-Status an einem Ort; eine SD-RED hat kein
  // lokales SNMP/LLDP -> Karte ausblenden.
  const snmpBlock = (sw.equipmentProfile?.type.capabilities.snmp ?? (!isRed && sw.kind !== 'CUSTOM')) ? (
    <Box key="snmp" sx={{ displayPrint: 'none' }}>
      <SnmpConfigCard switchId={sw.id} canEdit={canEdit} />
    </Box>
  ) : null;

  // Grafische Switchansicht
  const portsBlock = (
    <Card key="ports" sx={{ mb: 2, bgcolor: 'background.default' }}>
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
              ({portCount})
            </Typography>
          </Typography>
          {portCount > 0 && (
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
          {canEdit && <ActionMenu label="Portaktionen" items={portActions} />}
          {canEdit && view === 'grid' && portCount > 0 && multiMode && (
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
        {portCount === 0 ? (
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
            }}
          >
            Dieses Netzwerkgerät hat noch keine Ports. Die Portanzahl lässt sich über „Bearbeiten" setzen.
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
            revealId={revealId}
          />
        )}
        <PortLegend ports={sw.ports ?? []} />
      </CardContent>
    </Card>
  );

  const historyBlock = (
    <Card key="history" sx={{ mb: 2, maxWidth: 600, displayPrint: 'none' }}>
      <CardContent>
        <HistoryPanel objectType="Switches" objectId={sw.id} defaultCollapsed={narrow} />
      </CardContent>
    </Card>
  );

  // Schmal: Ports zuerst, dann SNMP, dann Verlauf. Breit: bisherige Reihenfolge.
  const sections = narrow ? [portsBlock, snmpBlock, historyBlock] : [snmpBlock, portsBlock, historyBlock];

  return (
    <Box>
      <PageHeader
        breadcrumbs={crumbs}
        icon={isRed ? <LanIcon /> : <RouterIcon />}
        title={sw.displayName || sw.hostname}
        meta={sw.equipmentProfile ? <Chip size="small" label={sw.equipmentProfile.type.name} /> : isRed ? <Chip size="small" color="secondary" label="SD-RED" /> : undefined}
        subtitle={subtitle}
        actionItems={headerActions.filter(action => action.key !== 'rename')}
        actionGroups={[
          { label: 'Export & Druck', keys: ['cabinet', 'export', 'inventory-export', 'print'] },
          { label: 'Konfiguration', keys: ['configuration-import', 'ssh-import'] },
        ]}
      />

      {editOpen && sw.kind === 'CUSTOM' && sw.equipmentProfile ? <EquipmentEditBridge id={sw.equipmentProfile.id} onClose={() => setEditOpen(false)} /> : <SwitchFormDialog open={editOpen} value={sw} onClose={() => setEditOpen(false)} />}
      {canEdit && <PortRenameDialog open={renameOpen} onClose={() => setRenameOpen(false)} sw={sw} />}
      {canEdit && configImportOpen && <ConfigImportDialog sw={sw} onClose={() => setConfigImportOpen(false)} />}
      {canEdit && sshImportOpen && <SshImportDialog sw={sw} onClose={() => setSshImportOpen(false)} />}
      <PortListExportDialog open={exportOpen} onClose={() => setExportOpen(false)} sw={sw} />

      {sections}
      <EquipmentLink kind="switch" objectId={sw.id} />
      <DocumentationCard kind="switch" id={sw.id} />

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

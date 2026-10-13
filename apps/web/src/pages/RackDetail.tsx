import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Box, Button, Card, CardContent, Chip, Dialog, IconButton, Stack, Tooltip, Typography } from '@mui/material';
import RouterIcon from '@mui/icons-material/Router';
import SettingsInputComponentIcon from '@mui/icons-material/SettingsInputComponent';
import DeveloperBoardIcon from '@mui/icons-material/DeveloperBoard';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import PhotoCameraIcon from '@mui/icons-material/PhotoCamera';
import PrintIcon from '@mui/icons-material/Print';
import {
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type KeyboardCoordinateGetter,
} from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { api } from '../api/client';
import { queryKeys, useDetail } from '../api/queries';
import { useRole } from '../lib/useRole';
import { RackDeviceDialog } from '../components/RackDeviceDialog';
import { RackAddDialog } from '../components/RackAddDialog';
import { HistoryPanel } from '../components/HistoryPanel';
import { PageHeader } from '../components/PageHeader';
import { DocumentationCard } from '../components/DocumentationCard';
import { CabinetBundleDialog } from '../components/CabinetBundleDialog';
import { QueryState } from '../components/QueryState';
import { roomCrumbs } from '../components/Breadcrumbs';
import { errorMessage, roomLabel } from '../lib/format';
import { toast } from '../lib/toast';
import { useRecentlyOpened } from '../lib/useRecentlyOpened';
import { contrastText, statusColors } from '../theme';
import type { PatchPanel, Rack, RackDevice, SwitchModel } from '../types';

const ROW_H = 26; // Pixel pro Höheneinheit (HE)
const RACK_BORDER = 3;
type ItemType = 'switch' | 'patchpanel' | 'rackdevice';

const TYPE_LABEL: Record<ItemType, string> = {
  switch: 'Netzwerkknoten',
  patchpanel: 'Patchfeld',
  rackdevice: 'Rack-Gerät',
};

interface RackItem {
  key: string;
  type: ItemType;
  id: number;
  label: string;
  sub: string;
  rackUnits: number;
  rackPosition: number | null;
  color: string;
  /** Detailseite (Switch/Patchfeld); Rack-Geräte haben keine. */
  to?: string;
}

function collectItems(rack: Rack): RackItem[] {
  const switches = (rack.switches ?? []).map<RackItem>((s: SwitchModel) => ({
    key: `switch:${s.id}`,
    type: 'switch',
    id: s.id,
    label: s.hostname,
    sub: [s.vendor, s.model].filter(Boolean).join(' ') || `${s.portCount} Ports`,
    rackUnits: s.rackUnits,
    rackPosition: s.rackPosition ?? null,
    color: statusColors.rackItem.switch,
    to: `/switches/${s.id}`,
  }));
  const panels = (rack.patchPanels ?? []).map<RackItem>((p: PatchPanel) => ({
    key: `patchpanel:${p.id}`,
    type: 'patchpanel',
    id: p.id,
    label: p.name,
    sub: `${p.portCount} Ports`,
    rackUnits: p.rackUnits,
    rackPosition: p.rackPosition ?? null,
    color: statusColors.rackItem.patchpanel,
    to: `/patchpanels/${p.id}`,
  }));
  const devices = (rack.rackDevices ?? []).map<RackItem>((d: RackDevice) => ({
    key: `rackdevice:${d.id}`,
    type: 'rackdevice',
    id: d.id,
    label: d.name,
    sub: d.category?.name ?? '',
    rackUnits: d.rackUnits,
    rackPosition: d.rackPosition ?? null,
    color: d.category?.color ?? statusColors.rackItem.device,
  }));
  return [...switches, ...panels, ...devices];
}

const iconFor = (t: ItemType) =>
  t === 'switch' ? (
    <RouterIcon fontSize="small" />
  ) : t === 'patchpanel' ? (
    <SettingsInputComponentIcon fontSize="small" />
  ) : (
    <DeveloperBoardIcon fontSize="small" />
  );

// Tastatur-Drag: Pfeil hoch/runter = eine Höheneinheit, links/rechts = zur Ablage bzw. zurück.
const rackKeyboardCoordinates: KeyboardCoordinateGetter = (event, { currentCoordinates }) => {
  switch (event.code) {
    case 'ArrowUp':
      return { ...currentCoordinates, y: currentCoordinates.y - ROW_H };
    case 'ArrowDown':
      return { ...currentCoordinates, y: currentCoordinates.y + ROW_H };
    case 'ArrowLeft':
      return { ...currentCoordinates, x: currentCoordinates.x - 120 };
    case 'ArrowRight':
      return { ...currentCoordinates, x: currentCoordinates.x + 120 };
    default:
      return undefined;
  }
};

const screenReaderInstructions = {
  draggable:
    'Leertaste oder Enter drücken, um das Element aufzunehmen; mit den Pfeiltasten hoch/runter je eine Höheneinheit verschieben, ' +
    'rechts zur Ablage „Nicht montiert" bewegen; Leertaste oder Enter zum Ablegen, Escape zum Abbrechen.',
};

export function RackDetail() {
  const [addOpen, setAddOpen] = useState(false);
  const { id } = useParams();
  const qc = useQueryClient();
  const { canWrite: canEdit } = useRole();
  const [deviceDialog, setDeviceDialog] = useState<{ open: boolean; device: RackDevice | null }>({
    open: false,
    device: null,
  });

  const q = useDetail<Rack>(queryKeys.racks.detail(id), `/racks/${id}`);
  const rack = q.data;
  const rackKey = queryKeys.racks.detail(id);

  useRecentlyOpened(
    rack && {
      path: `/racks/${rack.id}`,
      label: rack.name,
      type: 'Rack',
      sub: rack.room ? roomLabel(rack.room) : undefined,
    },
  );

  const move = useMutation({
    mutationFn: async (item: { type: ItemType; id: number; rackPosition: number | null }) =>
      (await api.patch(`/racks/${id}/layout`, { items: [item] })).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: rackKey }),
    onError: (e) => toast.error(errorMessage(e)),
  });

  const items = useMemo(() => (rack ? collectItems(rack) : []), [rack]);
  const mounted = useMemo(() => items.filter((i) => i.rackPosition != null), [items]);
  const tray = useMemo(() => items.filter((i) => i.rackPosition == null), [items]);

  // Maus: Drag ab 4px Bewegung (ein Klick ohne Bewegung öffnet die Detailseite).
  // Touch: Drag erst nach kurzem Halten, damit ein Wisch über das Rack die Seite scrollt.
  // Tastatur: Leertaste/Enter nimmt auf, Pfeiltasten verschieben.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: rackKeyboardCoordinates }),
  );

  const onEditDevice = (deviceId: number) => {
    const d = (rack?.rackDevices ?? []).find((x) => x.id === deviceId) ?? null;
    setDeviceDialog({ open: true, device: d });
  };

  const handleDragEnd = (e: DragEndEvent) => {
    if (!canEdit || !e.over || !rack) return;
    const item = items.find((i) => i.key === e.active.id);
    if (!item) return;
    const overId = String(e.over.id);

    if (overId === 'tray') {
      if (item.rackPosition != null) move.mutate({ type: item.type, id: item.id, rackPosition: null });
      return;
    }
    if (overId.startsWith('u-')) {
      let pos = Number(overId.slice(2));
      // Innerhalb der Rack-Grenzen halten (Oberkante darf nicht überstehen).
      pos = Math.min(pos, rack.heightUnits - item.rackUnits + 1);
      pos = Math.max(1, pos);
      if (pos !== item.rackPosition) move.mutate({ type: item.type, id: item.id, rackPosition: pos });
    }
  };

  return (
    <QueryState query={q} backTo="/racks" backLabel="Zurück zu den Racks" notFoundTitle="Rack nicht gefunden">
      {(r) => (
        <Box>
          <PageHeader
            breadcrumbs={[...roomCrumbs(r.room), { label: r.name }]}
            title={r.name}
            subtitle={[
              `${r.heightUnits} HE`,
              r.room ? roomLabel(r.room) : null,
              canEdit ? 'Einbauten per Drag & Drop oder Tastatur positionieren' : null,
            ]
              .filter(Boolean)
              .join(' · ')}
            actionItems={[
              { key: 'print', label: 'Drucken', icon: <PrintIcon />, onClick: () => window.print() },
              ...(canEdit ? [{ key: 'add', label: 'Einbau hinzuf\u00fcgen', icon: <AddIcon />, primary: true, onClick: () => setAddOpen(true) }] : []),
            ]}
            actions={<CabinetBundleDialog initialIds={[r.id]} />}
          />

          <DocumentationCard kind="rack" id={r.id} />
          {addOpen && <RackAddDialog rack={r} onClose={() => setAddOpen(false)} />}
          <DndContext sensors={sensors} onDragEnd={handleDragEnd} accessibility={{ screenReaderInstructions }}>
            {/* Umbrechen statt Abschneiden: Rack, Ablage und Foto stehen nebeneinander, sobald Platz ist. */}
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 3, alignItems: 'flex-start' }}>
              <RackFrame rack={r} mounted={mounted} canEdit={canEdit} onEditDevice={onEditDevice} />
              {/* Ablage, Foto und Verlauf gehören nicht auf den Ausdruck – dort zählt nur die Rack-Belegung. */}
              <Box sx={{ displayPrint: 'none', flex: '1 1 240px', maxWidth: 360 }}>
                <Tray items={tray} canEdit={canEdit} onEditDevice={onEditDevice} />
              </Box>
              <Box sx={{ displayPrint: 'none', flex: '1 1 240px', maxWidth: 360 }}>
                <RackPhotoCard rack={r} canEdit={canEdit} />
              </Box>
            </Box>
          </DndContext>

          <Card sx={{ mt: 3, maxWidth: 600, displayPrint: 'none' }}>
            <CardContent>
              <Typography variant="h6" component="h2" gutterBottom>
                Verlauf
              </Typography>
              <HistoryPanel objectType="Racks" objectId={r.id} />
            </CardContent>
          </Card>

          <RackDeviceDialog
            open={deviceDialog.open}
            onClose={() => setDeviceDialog({ open: false, device: null })}
            rackId={r.id}
            device={deviceDialog.device}
          />
        </Box>
      )}
    </QueryState>
  );
}

function RackFrame({
  rack,
  mounted,
  canEdit,
  onEditDevice,
}: {
  rack: Rack;
  mounted: RackItem[];
  canEdit: boolean;
  onEditDevice: (id: number) => void;
}) {
  const units = Array.from({ length: rack.heightUnits }, (_, i) => rack.heightUnits - i); // oben = höchste HE
  const rackInnerHeight = rack.heightUnits * ROW_H;
  const rackOuterHeight = rackInnerHeight + RACK_BORDER * 2;
  return (
    <Card sx={{ flex: '0 0 auto' }}>
      <CardContent>
        <Box sx={{ display: 'flex' }} role="group" aria-label={`Rack ${rack.name}, ${rack.heightUnits} Höheneinheiten`}>
          {/* HE-Nummerierung */}
          <Box sx={{ mr: 0.5, pt: `${RACK_BORDER}px`, pb: `${RACK_BORDER}px` }} aria-hidden>
            {units.map((u) => (
              <Box
                key={u}
                sx={{
                  height: ROW_H,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'flex-end',
                  pr: 0.5,
                  fontSize: 11,
                  color: 'text.secondary',
                  fontVariantNumeric: 'tabular-nums',
                  minWidth: 22,
                }}
              >
                {u}
              </Box>
            ))}
          </Box>

          {/* Rack-Körper: Slots als Hintergrund, Geräte absolut positioniert */}
          <Box
            sx={(t) => ({
              position: 'relative',
              width: { xs: 260, sm: 320 },
              border: `${RACK_BORDER}px solid`,
              borderColor: 'grey.700',
              borderRadius: 1,
              bgcolor: t.palette.surfaces.rackBody,
              height: rackOuterHeight,
            })}
          >
            {units.map((u) => (
              <Slot key={u} u={u} canEdit={canEdit} />
            ))}
            {mounted.map((item) => (
              <MountedItem
                key={item.key}
                item={item}
                heightUnits={rack.heightUnits}
                canEdit={canEdit}
                onEditDevice={onEditDevice}
              />
            ))}
          </Box>
        </Box>
      </CardContent>
    </Card>
  );
}

function Slot({ u, canEdit }: { u: number; canEdit: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: `u-${u}`, disabled: !canEdit });
  return (
    <Box
      ref={setNodeRef}
      sx={(t) => ({
        height: ROW_H,
        borderBottom: '1px dashed',
        borderColor: t.palette.surfaces.rackSlotBorder,
        bgcolor: isOver ? t.palette.surfaces.dropHighlight : 'transparent',
      })}
    />
  );
}

/** Kleine Schaltfläche in einem Einbau (Bearbeiten/Öffnen), die keinen Drag auslöst. */
function ItemAction({
  label,
  onClick,
  children,
  color,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  color: string;
}) {
  return (
    <Tooltip title={label}>
      <IconButton
        size="small"
        aria-label={label}
        sx={{ color, p: 0.25, '@media (pointer: coarse)': { p: 0.75 } }}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onClick();
        }}
      >
        {children}
      </IconButton>
    </Tooltip>
  );
}

function MountedItem({
  item,
  heightUnits,
  canEdit,
  onEditDevice,
}: {
  item: RackItem;
  heightUnits: number;
  canEdit: boolean;
  onEditDevice: (id: number) => void;
}) {
  const navigate = useNavigate();
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: item.key,
    disabled: !canEdit,
  });
  // Oberkante: vom oberen Rand bis zur obersten belegten HE.
  const top = (heightUnits - (item.rackPosition! + item.rackUnits - 1)) * ROW_H;
  const fg = contrastText(item.color);
  const openItem = () => {
    if (item.to) navigate(item.to);
  };
  return (
    <Box
      ref={setNodeRef}
      id={item.type + '-' + item.id}
      {...listeners}
      {...attributes}
      aria-label={`${TYPE_LABEL[item.type]} ${item.label}, HE ${item.rackPosition}${item.rackUnits > 1 ? ` bis ${item.rackPosition! + item.rackUnits - 1}` : ''}`}
      // Klick ohne Drag (Maus-Sensor startet erst ab 4 px) öffnet die Detailseite.
      onClick={openItem}
      onKeyDown={(e) => {
        if (!canEdit && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          openItem();
        }
      }}
      sx={{
        position: 'absolute',
        left: 4,
        right: 4,
        top,
        height: item.rackUnits * ROW_H - 4,
        mt: '2px',
        bgcolor: item.color,
        color: fg,
        borderRadius: 0.75,
        px: 1,
        display: 'flex',
        alignItems: 'center',
        gap: 0.75,
        overflow: 'hidden',
        cursor: canEdit ? 'grab' : item.to ? 'pointer' : 'default',
        userSelect: 'none',
        // 'manipulation' statt 'none': Wischen scrollt weiter, erst Halten startet den Drag.
        touchAction: 'manipulation',
        boxShadow: 2,
        opacity: isDragging ? 0.4 : 1,
        transform: CSS.Translate.toString(transform),
        zIndex: isDragging ? 10 : 1,
        '&:hover': item.to || canEdit ? { filter: 'brightness(1.1)' } : undefined,
        '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.light', outlineOffset: 1 },
      }}
    >
      {iconFor(item.type)}
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography
          variant="caption"
          sx={{
            fontWeight: 700,
            display: 'block',
            lineHeight: 1.1,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {item.label}
        </Typography>
        {item.rackUnits > 1 && (
          <Typography variant="caption" sx={{ fontSize: 10, opacity: 0.85, whiteSpace: 'nowrap' }}>
            {item.sub}
          </Typography>
        )}
      </Box>
      {item.to && (
        <ItemAction label={`${TYPE_LABEL[item.type]} ${item.label} öffnen`} onClick={openItem} color={fg}>
          <OpenInNewIcon sx={{ fontSize: 14, '@media (pointer: coarse)': { fontSize: 18 } }} />
        </ItemAction>
      )}
      {canEdit && item.type === 'rackdevice' && (
        <ItemAction label={`${item.label} bearbeiten`} onClick={() => onEditDevice(item.id)} color={fg}>
          <EditIcon sx={{ fontSize: 14, '@media (pointer: coarse)': { fontSize: 18 } }} />
        </ItemAction>
      )}
    </Box>
  );
}

/**
 * Foto-Karte neben dem Rack: Bild wird (authentifiziert) als Blob geladen,
 * Hochladen/Ersetzen per Datei-Dialog, Klick öffnet eine Vollbild-Vorschau.
 */
function RackPhotoCard({ rack, canEdit }: { rack: Rack; canEdit: boolean }) {
  const qc = useQueryClient();
  const [blobUrl, setUrl] = useState<string | null>(null);
  const [zoom, setZoom] = useState(false);
  // Ohne Foto wird nichts angezeigt (eine evtl. noch gesetzte alte Object-URL wurde im Cleanup widerrufen).
  const photoStamp = rack.photo?.updatedAt ?? null;
  const url = rack.photo ? blobUrl : null;
  const inputRef = useRef<HTMLInputElement>(null);

  // Bilddaten als Blob laden (mit Auth-/Tenant-Header) und als Object-URL anzeigen.
  // updatedAt im Dep-Array sorgt nach Ersetzen für ein frisches Bild.
  useEffect(() => {
    if (photoStamp == null) return;
    let active = true;
    let created: string | null = null;
    api
      .get(`/racks/${rack.id}/photo`, { responseType: 'blob' })
      .then((res) => {
        if (!active) return;
        created = URL.createObjectURL(res.data);
        setUrl(created);
      })
      .catch(() => {
        if (active) setUrl(null);
      });
    return () => {
      active = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [rack.id, photoStamp]);

  const refresh = () => qc.invalidateQueries({ queryKey: queryKeys.racks.detail(rack.id) });
  const upload = useMutation({
    mutationFn: async (file: File) => {
      const fd = new FormData();
      fd.append('file', file);
      await api.post(`/racks/${rack.id}/photo`, fd);
    },
    onSuccess: () => {
      refresh();
      toast.success('Foto gespeichert.');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const del = useMutation({
    mutationFn: async () => {
      await api.delete(`/racks/${rack.id}/photo`);
    },
    onSuccess: () => {
      refresh();
      toast.success('Foto entfernt.');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) upload.mutate(file);
    e.target.value = ''; // gleiche Datei erneut wählbar machen
  };

  return (
    <Card>
      <CardContent>
        <Stack
          direction="row"
          sx={{
            alignItems: 'center',
            mb: 1,
          }}
        >
          <Typography variant="subtitle2" component="h2" sx={{ flex: 1 }}>
            Foto
          </Typography>
          {canEdit && (
            <Button
              size="small"
              startIcon={<PhotoCameraIcon />}
              disabled={upload.isPending}
              onClick={() => inputRef.current?.click()}
            >
              {rack.photo ? 'Ersetzen' : 'Hochladen'}
            </Button>
          )}
        </Stack>
        <input ref={inputRef} type="file" accept="image/*" hidden onChange={pick} aria-label="Rack-Foto auswählen" />
        {url ? (
          <>
            <Box
              component="button"
              type="button"
              onClick={() => setZoom(true)}
              aria-label="Foto vergrößern"
              sx={{
                p: 0,
                border: 0,
                bgcolor: 'transparent',
                width: '100%',
                cursor: 'zoom-in',
                display: 'block',
                borderRadius: 1,
                overflow: 'hidden',
              }}
            >
              <Box component="img" src={url} alt={`Foto ${rack.name}`} sx={{ width: '100%', display: 'block' }} />
            </Box>
            {canEdit && (
              <Button
                size="small"
                color="error"
                startIcon={<DeleteIcon />}
                sx={{ mt: 1 }}
                disabled={del.isPending}
                onClick={() => del.mutate()}
              >
                Foto entfernen
              </Button>
            )}
            <Dialog open={zoom} onClose={() => setZoom(false)} maxWidth="lg" aria-label={`Foto ${rack.name}`}>
              <Box
                component="img"
                src={url}
                alt={`Foto ${rack.name}`}
                sx={{ maxWidth: '90vw', maxHeight: '90vh', display: 'block' }}
              />
            </Dialog>
          </>
        ) : (
          <Typography
            variant="caption"
            sx={{
              color: 'text.secondary',
            }}
          >
            {upload.isPending ? 'Wird hochgeladen…' : 'Kein Foto hinterlegt.'}
          </Typography>
        )}
      </CardContent>
    </Card>
  );
}

function Tray({
  items,
  canEdit,
  onEditDevice,
}: {
  items: RackItem[];
  canEdit: boolean;
  onEditDevice: (id: number) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: 'tray', disabled: !canEdit });
  return (
    <Card>
      <CardContent ref={setNodeRef} sx={{ bgcolor: isOver ? 'action.hover' : undefined, minHeight: 120 }}>
        <Typography variant="subtitle2" component="h2" sx={{ mb: 1 }}>
          Nicht montiert
        </Typography>
        {items.length === 0 ? (
          <Typography
            variant="caption"
            sx={{
              color: 'text.secondary',
            }}
          >
            {canEdit ? 'Einbauten hierher ziehen, um sie aus dem Rack zu nehmen.' : 'Alle Einbauten sind montiert.'}
          </Typography>
        ) : (
          <Stack spacing={1}>
            {items.map((item) => (
              <TrayItem key={item.key} item={item} canEdit={canEdit} onEditDevice={onEditDevice} />
            ))}
          </Stack>
        )}
      </CardContent>
    </Card>
  );
}

function TrayItem({
  item,
  canEdit,
  onEditDevice,
}: {
  item: RackItem;
  canEdit: boolean;
  onEditDevice: (id: number) => void;
}) {
  const navigate = useNavigate();
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: item.key,
    disabled: !canEdit,
  });
  const fg = contrastText(item.color);
  const openItem = () => {
    if (item.to) navigate(item.to);
  };
  return (
    <Box
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      aria-label={`${TYPE_LABEL[item.type]} ${item.label}, nicht montiert`}
      id={item.type + '-' + item.id}
      onClick={openItem}
      onKeyDown={(e) => {
        if (!canEdit && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          openItem();
        }
      }}
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        p: 1,
        borderRadius: 1,
        bgcolor: item.color,
        color: fg,
        cursor: canEdit ? 'grab' : item.to ? 'pointer' : 'default',
        userSelect: 'none',
        touchAction: 'manipulation',
        opacity: isDragging ? 0.4 : 1,
        transform: CSS.Translate.toString(transform),
        '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.light', outlineOffset: 1 },
      }}
    >
      {iconFor(item.type)}
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="caption" sx={{ fontWeight: 700, display: 'block', lineHeight: 1.1 }}>
          {item.label}
        </Typography>
        <Typography variant="caption" sx={{ fontSize: 10, opacity: 0.85 }}>
          {item.sub}
        </Typography>
      </Box>
      {item.to && (
        <ItemAction label={`${TYPE_LABEL[item.type]} ${item.label} öffnen`} onClick={openItem} color={fg}>
          <OpenInNewIcon sx={{ fontSize: 14, '@media (pointer: coarse)': { fontSize: 18 } }} />
        </ItemAction>
      )}
      {canEdit && item.type === 'rackdevice' && (
        <ItemAction label={`${item.label} bearbeiten`} onClick={() => onEditDevice(item.id)} color={fg}>
          <EditIcon sx={{ fontSize: 14, '@media (pointer: coarse)': { fontSize: 18 } }} />
        </ItemAction>
      )}
      <Chip
        size="small"
        label={item.rackUnits === 0 ? 'Seitlich / 0U' : `${item.rackUnits} HE`}
        sx={{ bgcolor: 'rgba(0,0,0,0.25)', color: fg, height: 18, fontSize: 10 }}
      />
    </Box>
  );
}

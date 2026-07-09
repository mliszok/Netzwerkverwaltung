import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Box, Button, Card, CardContent, Chip, Dialog, IconButton, LinearProgress, Snackbar, Stack, Tooltip, Typography,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import RouterIcon from '@mui/icons-material/Router';
import SettingsInputComponentIcon from '@mui/icons-material/SettingsInputComponent';
import DeveloperBoardIcon from '@mui/icons-material/DeveloperBoard';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import PhotoCameraIcon from '@mui/icons-material/PhotoCamera';
import PrintIcon from '@mui/icons-material/Print';
import {
  DndContext, MouseSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { api } from '../api/client';
import { useRole } from '../lib/useRole';
import { RackDeviceDialog } from '../components/RackDeviceDialog';
import { HistoryPanel } from '../components/HistoryPanel';
import { errorMessage, roomLabel } from '../lib/format';
import type { PatchPanel, Rack, RackDevice, SwitchModel } from '../types';

const ROW_H = 26; // Pixel pro Höheneinheit (HE)
const RACK_BORDER = 3;
type ItemType = 'switch' | 'patchpanel' | 'rackdevice';

interface RackItem {
  key: string;
  type: ItemType;
  id: number;
  label: string;
  sub: string;
  rackUnits: number;
  rackPosition: number | null;
  color: string;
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
    color: '#1565c0',
  }));
  const panels = (rack.patchPanels ?? []).map<RackItem>((p: PatchPanel) => ({
    key: `patchpanel:${p.id}`,
    type: 'patchpanel',
    id: p.id,
    label: p.name,
    sub: `${p.portCount} Ports`,
    rackUnits: p.rackUnits,
    rackPosition: p.rackPosition ?? null,
    color: '#ad7000',
  }));
  const devices = (rack.rackDevices ?? []).map<RackItem>((d: RackDevice) => ({
    key: `rackdevice:${d.id}`,
    type: 'rackdevice',
    id: d.id,
    label: d.name,
    sub: d.category?.name ?? '',
    rackUnits: d.rackUnits,
    rackPosition: d.rackPosition ?? null,
    color: d.category?.color ?? '#607d8b',
  }));
  return [...switches, ...panels, ...devices];
}

const iconFor = (t: ItemType) =>
  t === 'switch' ? <RouterIcon fontSize="small" />
    : t === 'patchpanel' ? <SettingsInputComponentIcon fontSize="small" />
      : <DeveloperBoardIcon fontSize="small" />;

export function RackDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { canWrite: canEdit } = useRole();
  const [error, setError] = useState<string>();
  const [deviceDialog, setDeviceDialog] = useState<{ open: boolean; device: RackDevice | null }>({ open: false, device: null });

  const { data: rack, isLoading } = useQuery({
    queryKey: ['rack', id],
    queryFn: async () => (await api.get<Rack>(`/racks/${id}`)).data,
  });

  const move = useMutation({
    mutationFn: async (item: { type: ItemType; id: number; rackPosition: number | null }) =>
      (await api.patch(`/racks/${id}/layout`, { items: [item] })).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['rack', id] }),
    onError: (e) => setError(errorMessage(e)),
  });

  const items = useMemo(() => (rack ? collectItems(rack) : []), [rack]);
  const mounted = items.filter((i) => i.rackPosition != null);
  const tray = items.filter((i) => i.rackPosition == null);

  // Maus: Drag ab 4px Bewegung. Touch: Drag erst nach kurzem Halten,
  // damit ein Wisch über das Rack die Seite scrollt statt zu draggen.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 6 } }),
  );

  if (isLoading || !rack) return <LinearProgress />;

  const onEditDevice = (id: number) => {
    const d = (rack.rackDevices ?? []).find((x) => x.id === id) ?? null;
    setDeviceDialog({ open: true, device: d });
  };

  const handleDragEnd = (e: DragEndEvent) => {
    if (!canEdit || !e.over) return;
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
    <Box>
      <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 0.5 }}>
        <Button startIcon={<ArrowBackIcon />} size="small" sx={{ displayPrint: 'none' }}
          onClick={() => navigate('/racks')}>Racks</Button>
        <Typography variant="h5">{rack.name}</Typography>
        <Box sx={{ flex: 1 }} />
        <Button size="small" startIcon={<PrintIcon />} sx={{ displayPrint: 'none', mr: 1 }}
          onClick={() => window.print()}>
          Drucken
        </Button>
        {canEdit && (
          <Button variant="contained" size="small" startIcon={<AddIcon />}
            onClick={() => setDeviceDialog({ open: true, device: null })}>
            Gerät hinzufügen
          </Button>
        )}
      </Stack>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        {rack.heightUnits} HE{rack.room ? ` · ${roomLabel(rack.room)}` : ''}
        {canEdit ? ' · Geräte per Drag & Drop positionieren' : ''}
      </Typography>

      <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={3} alignItems="flex-start">
          <RackFrame rack={rack} mounted={mounted} canEdit={canEdit} onEditDevice={onEditDevice} />
          {/* Ablage, Foto und Verlauf gehören nicht auf den Ausdruck – dort zählt nur die Rack-Belegung. */}
          <Box sx={{ displayPrint: 'none' }}>
            <Tray items={tray} canEdit={canEdit} onEditDevice={onEditDevice} />
          </Box>
          <Box sx={{ displayPrint: 'none' }}>
            <RackPhotoCard rack={rack} canEdit={canEdit} onError={setError} />
          </Box>
        </Stack>
      </DndContext>

      <Card sx={{ mt: 3, maxWidth: 600, displayPrint: 'none' }}>
        <CardContent>
          <Typography variant="h6" gutterBottom>Verlauf</Typography>
          <HistoryPanel objectType="Racks" objectId={rack.id} />
        </CardContent>
      </Card>

      <RackDeviceDialog
        open={deviceDialog.open}
        onClose={() => setDeviceDialog({ open: false, device: null })}
        rackId={rack.id}
        device={deviceDialog.device}
      />

      <Snackbar open={!!error} autoHideDuration={5000} onClose={() => setError(undefined)}>
        <Alert severity="error" onClose={() => setError(undefined)}>{error}</Alert>
      </Snackbar>
    </Box>
  );
}

function RackFrame({ rack, mounted, canEdit, onEditDevice }: {
  rack: Rack; mounted: RackItem[]; canEdit: boolean; onEditDevice: (id: number) => void;
}) {
  const units = Array.from({ length: rack.heightUnits }, (_, i) => rack.heightUnits - i); // oben = höchste HE
  const rackInnerHeight = rack.heightUnits * ROW_H;
  const rackOuterHeight = rackInnerHeight + RACK_BORDER * 2;
  return (
    <Card>
      <CardContent>
        <Box sx={{ display: 'flex' }}>
          {/* HE-Nummerierung */}
          <Box sx={{ mr: 0.5, pt: `${RACK_BORDER}px`, pb: `${RACK_BORDER}px` }}>
            {units.map((u) => (
              <Box key={u} sx={{ height: ROW_H, display: 'flex', alignItems: 'center', justifyContent: 'flex-end',
                pr: 0.5, fontSize: 11, color: 'text.secondary', fontVariantNumeric: 'tabular-nums', minWidth: 22 }}>
                {u}
              </Box>
            ))}
          </Box>

          {/* Rack-Körper: Slots als Hintergrund, Geräte absolut positioniert */}
          <Box sx={{ position: 'relative', width: 320, border: `${RACK_BORDER}px solid`, borderColor: 'grey.700',
            borderRadius: 1, bgcolor: '#11141a', height: rackOuterHeight }}>
            {units.map((u) => <Slot key={u} u={u} canEdit={canEdit} />)}
            {mounted.map((item) => (
              <MountedItem key={item.key} item={item} heightUnits={rack.heightUnits} canEdit={canEdit} onEditDevice={onEditDevice} />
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
    <Box ref={setNodeRef} sx={{
      height: ROW_H, borderBottom: '1px dashed', borderColor: 'rgba(255,255,255,0.06)',
      bgcolor: isOver ? 'rgba(25,118,210,0.25)' : 'transparent',
    }} />
  );
}

function MountedItem({ item, heightUnits, canEdit, onEditDevice }: {
  item: RackItem; heightUnits: number; canEdit: boolean; onEditDevice: (id: number) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: item.key, disabled: !canEdit,
  });
  // Oberkante: vom oberen Rand bis zur obersten belegten HE.
  const top = (heightUnits - (item.rackPosition! + item.rackUnits - 1)) * ROW_H;
  return (
    <Box
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      sx={{
        position: 'absolute', left: 4, right: 4, top, height: item.rackUnits * ROW_H - 4, mt: '2px',
        bgcolor: item.color, color: '#fff', borderRadius: 0.75, px: 1,
        display: 'flex', alignItems: 'center', gap: 0.75, overflow: 'hidden',
        cursor: canEdit ? 'grab' : 'default', userSelect: 'none',
        // 'manipulation' statt 'none': Wischen scrollt weiter, erst Halten startet den Drag.
        touchAction: 'manipulation',
        boxShadow: 2, opacity: isDragging ? 0.4 : 1,
        transform: CSS.Translate.toString(transform), zIndex: isDragging ? 10 : 1,
        '&:hover': canEdit ? { filter: 'brightness(1.1)' } : undefined,
      }}
    >
      {iconFor(item.type)}
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography variant="caption" sx={{ fontWeight: 700, display: 'block', lineHeight: 1.1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {item.label}
        </Typography>
        {item.rackUnits > 1 && (
          <Typography variant="caption" sx={{ fontSize: 10, opacity: 0.85, whiteSpace: 'nowrap' }}>{item.sub}</Typography>
        )}
      </Box>
      {canEdit && item.type === 'rackdevice' && (
        <IconButton
          size="small" sx={{ color: '#fff', p: 0.25, '@media (pointer: coarse)': { p: 0.75 } }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); onEditDevice(item.id); }}
        >
          <EditIcon sx={{ fontSize: 14, '@media (pointer: coarse)': { fontSize: 18 } }} />
        </IconButton>
      )}
    </Box>
  );
}

/**
 * Foto-Karte neben dem Rack: Bild wird (authentifiziert) als Blob geladen,
 * Hochladen/Ersetzen per Datei-Dialog, Klick öffnet eine Vollbild-Vorschau.
 */
function RackPhotoCard({ rack, canEdit, onError }: {
  rack: Rack; canEdit: boolean; onError: (m: string) => void;
}) {
  const qc = useQueryClient();
  const [url, setUrl] = useState<string | null>(null);
  const [zoom, setZoom] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Bilddaten als Blob laden (mit Auth-/Tenant-Header) und als Object-URL anzeigen.
  // updatedAt im Dep-Array sorgt nach Ersetzen für ein frisches Bild.
  useEffect(() => {
    if (!rack.photo) { setUrl(null); return; }
    let active = true;
    let created: string | null = null;
    api.get(`/racks/${rack.id}/photo`, { responseType: 'blob' })
      .then((res) => { if (!active) return; created = URL.createObjectURL(res.data); setUrl(created); })
      .catch(() => { if (active) setUrl(null); });
    return () => { active = false; if (created) URL.revokeObjectURL(created); };
  }, [rack.id, rack.photo?.updatedAt]);

  const refresh = () => qc.invalidateQueries({ queryKey: ['rack', String(rack.id)] });
  const upload = useMutation({
    mutationFn: async (file: File) => {
      const fd = new FormData();
      fd.append('file', file);
      await api.post(`/racks/${rack.id}/photo`, fd);
    },
    onSuccess: refresh,
    onError: (e) => onError(errorMessage(e)),
  });
  const del = useMutation({
    mutationFn: async () => { await api.delete(`/racks/${rack.id}/photo`); },
    onSuccess: refresh,
    onError: (e) => onError(errorMessage(e)),
  });

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) upload.mutate(file);
    e.target.value = ''; // gleiche Datei erneut wählbar machen
  };

  return (
    <Card sx={{ minWidth: 240, maxWidth: 360 }}>
      <CardContent>
        <Stack direction="row" alignItems="center" sx={{ mb: 1 }}>
          <Typography variant="subtitle2" sx={{ flex: 1 }}>Foto</Typography>
          {canEdit && (
            <Button size="small" startIcon={<PhotoCameraIcon />} disabled={upload.isPending}
              onClick={() => inputRef.current?.click()}>
              {rack.photo ? 'Ersetzen' : 'Hochladen'}
            </Button>
          )}
        </Stack>
        <input ref={inputRef} type="file" accept="image/*" hidden onChange={pick} />
        {url ? (
          <>
            <Box
              component="img" src={url} alt={`Foto ${rack.name}`}
              onClick={() => setZoom(true)}
              sx={{ width: '100%', borderRadius: 1, cursor: 'zoom-in', display: 'block' }}
            />
            {canEdit && (
              <Button size="small" color="error" startIcon={<DeleteIcon />} sx={{ mt: 1 }}
                disabled={del.isPending} onClick={() => del.mutate()}>
                Foto entfernen
              </Button>
            )}
            <Dialog open={zoom} onClose={() => setZoom(false)} maxWidth="lg">
              <Box component="img" src={url} alt={`Foto ${rack.name}`}
                sx={{ maxWidth: '90vw', maxHeight: '90vh', display: 'block' }} />
            </Dialog>
          </>
        ) : (
          <Typography variant="caption" color="text.secondary">
            {upload.isPending ? 'Wird hochgeladen…' : 'Kein Foto hinterlegt.'}
          </Typography>
        )}
      </CardContent>
    </Card>
  );
}

function Tray({ items, canEdit, onEditDevice }: {
  items: RackItem[]; canEdit: boolean; onEditDevice: (id: number) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: 'tray', disabled: !canEdit });
  return (
    <Card sx={{ minWidth: 240 }}>
      <CardContent ref={setNodeRef} sx={{ bgcolor: isOver ? 'action.hover' : undefined, minHeight: 120 }}>
        <Typography variant="subtitle2" sx={{ mb: 1 }}>Nicht montiert</Typography>
        {items.length === 0 ? (
          <Typography variant="caption" color="text.secondary">
            {canEdit ? 'Geräte hierher ziehen, um sie aus dem Rack zu nehmen.' : 'Alle Geräte sind montiert.'}
          </Typography>
        ) : (
          <Stack spacing={1}>
            {items.map((item) => <TrayItem key={item.key} item={item} canEdit={canEdit} onEditDevice={onEditDevice} />)}
          </Stack>
        )}
      </CardContent>
    </Card>
  );
}

function TrayItem({ item, canEdit, onEditDevice }: {
  item: RackItem; canEdit: boolean; onEditDevice: (id: number) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: item.key, disabled: !canEdit,
  });
  return (
    <Box
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      sx={{
        display: 'flex', alignItems: 'center', gap: 1, p: 1, borderRadius: 1,
        bgcolor: item.color, color: '#fff', cursor: canEdit ? 'grab' : 'default',
        userSelect: 'none', touchAction: 'manipulation',
        opacity: isDragging ? 0.4 : 1, transform: CSS.Translate.toString(transform),
      }}
    >
      {iconFor(item.type)}
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="caption" sx={{ fontWeight: 700, display: 'block', lineHeight: 1.1 }}>{item.label}</Typography>
        <Typography variant="caption" sx={{ fontSize: 10, opacity: 0.85 }}>{item.sub}</Typography>
      </Box>
      {canEdit && item.type === 'rackdevice' && (
        <IconButton
          size="small" sx={{ color: '#fff', p: 0.25, '@media (pointer: coarse)': { p: 0.75 } }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); onEditDevice(item.id); }}
        >
          <EditIcon sx={{ fontSize: 14, '@media (pointer: coarse)': { fontSize: 18 } }} />
        </IconButton>
      )}
      <Chip size="small" label={`${item.rackUnits} HE`} sx={{ bgcolor: 'rgba(0,0,0,0.25)', color: '#fff', height: 18, fontSize: 10 }} />
    </Box>
  );
}

import { useMemo, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Box, Button, Card, CardContent, Chip, LinearProgress, Snackbar, Stack, Tooltip, Typography,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import RouterIcon from '@mui/icons-material/Router';
import SettingsInputComponentIcon from '@mui/icons-material/SettingsInputComponent';
import {
  DndContext, PointerSensor, useDraggable, useDroppable, useSensor, useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { api } from '../api/client';
import { useAuth } from '../store/auth';
import { errorMessage, roomLabel } from '../lib/format';
import type { PatchPanel, Rack, SwitchModel } from '../types';

const ROW_H = 26; // Pixel pro Höheneinheit (HE)
type ItemType = 'switch' | 'patchpanel';

interface RackItem {
  key: string;
  type: ItemType;
  id: number;
  label: string;
  sub: string;
  rackUnits: number;
  rackPosition: number | null;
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
  }));
  const panels = (rack.patchPanels ?? []).map<RackItem>((p: PatchPanel) => ({
    key: `patchpanel:${p.id}`,
    type: 'patchpanel',
    id: p.id,
    label: p.name,
    sub: `${p.portCount} Ports`,
    rackUnits: p.rackUnits,
    rackPosition: p.rackPosition ?? null,
  }));
  return [...switches, ...panels];
}

const colorFor = (t: ItemType) => (t === 'switch' ? '#1565c0' : '#ad7000');
const iconFor = (t: ItemType) =>
  t === 'switch' ? <RouterIcon fontSize="small" /> : <SettingsInputComponentIcon fontSize="small" />;

export function RackDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const role = useAuth((s) => s.user?.role);
  const canEdit = role === 'ADMIN' || role === 'TECHNICIAN';
  const [error, setError] = useState<string>();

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

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));

  if (isLoading || !rack) return <LinearProgress />;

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
        <Button startIcon={<ArrowBackIcon />} size="small" onClick={() => navigate('/racks')}>Racks</Button>
        <Typography variant="h5">{rack.name}</Typography>
      </Stack>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        {rack.heightUnits} HE{rack.room ? ` · ${roomLabel(rack.room)}` : ''}
        {canEdit ? ' · Geräte per Drag & Drop positionieren' : ''}
      </Typography>

      <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={3} alignItems="flex-start">
          <RackFrame rack={rack} mounted={mounted} canEdit={canEdit} />
          <Tray items={tray} canEdit={canEdit} />
        </Stack>
      </DndContext>

      <Snackbar open={!!error} autoHideDuration={5000} onClose={() => setError(undefined)}>
        <Alert severity="error" onClose={() => setError(undefined)}>{error}</Alert>
      </Snackbar>
    </Box>
  );
}

function RackFrame({ rack, mounted, canEdit }: { rack: Rack; mounted: RackItem[]; canEdit: boolean }) {
  const units = Array.from({ length: rack.heightUnits }, (_, i) => rack.heightUnits - i); // oben = höchste HE
  return (
    <Card>
      <CardContent>
        <Box sx={{ display: 'flex' }}>
          {/* HE-Nummerierung */}
          <Box sx={{ mr: 0.5 }}>
            {units.map((u) => (
              <Box key={u} sx={{ height: ROW_H, display: 'flex', alignItems: 'center', justifyContent: 'flex-end',
                pr: 0.5, fontSize: 11, color: 'text.secondary', fontVariantNumeric: 'tabular-nums', minWidth: 22 }}>
                {u}
              </Box>
            ))}
          </Box>

          {/* Rack-Körper: Slots als Hintergrund, Geräte absolut positioniert */}
          <Box sx={{ position: 'relative', width: 320, border: '3px solid', borderColor: 'grey.700',
            borderRadius: 1, bgcolor: '#11141a', height: rack.heightUnits * ROW_H }}>
            {units.map((u) => <Slot key={u} u={u} canEdit={canEdit} />)}
            {mounted.map((item) => (
              <MountedItem key={item.key} item={item} heightUnits={rack.heightUnits} canEdit={canEdit} />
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

function MountedItem({ item, heightUnits, canEdit }: { item: RackItem; heightUnits: number; canEdit: boolean }) {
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
        bgcolor: colorFor(item.type), color: '#fff', borderRadius: 0.75, px: 1,
        display: 'flex', alignItems: 'center', gap: 0.75, overflow: 'hidden',
        cursor: canEdit ? 'grab' : 'default', userSelect: 'none',
        boxShadow: 2, opacity: isDragging ? 0.4 : 1,
        transform: CSS.Translate.toString(transform), zIndex: isDragging ? 10 : 1,
        '&:hover': canEdit ? { filter: 'brightness(1.1)' } : undefined,
      }}
    >
      {iconFor(item.type)}
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="caption" sx={{ fontWeight: 700, display: 'block', lineHeight: 1.1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {item.label}
        </Typography>
        {item.rackUnits > 1 && (
          <Typography variant="caption" sx={{ fontSize: 10, opacity: 0.85, whiteSpace: 'nowrap' }}>{item.sub}</Typography>
        )}
      </Box>
    </Box>
  );
}

function Tray({ items, canEdit }: { items: RackItem[]; canEdit: boolean }) {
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
            {items.map((item) => <TrayItem key={item.key} item={item} canEdit={canEdit} />)}
          </Stack>
        )}
      </CardContent>
    </Card>
  );
}

function TrayItem({ item, canEdit }: { item: RackItem; canEdit: boolean }) {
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
        bgcolor: colorFor(item.type), color: '#fff', cursor: canEdit ? 'grab' : 'default',
        userSelect: 'none', opacity: isDragging ? 0.4 : 1, transform: CSS.Translate.toString(transform),
      }}
    >
      {iconFor(item.type)}
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="caption" sx={{ fontWeight: 700, display: 'block', lineHeight: 1.1 }}>{item.label}</Typography>
        <Typography variant="caption" sx={{ fontSize: 10, opacity: 0.85 }}>{item.sub}</Typography>
      </Box>
      <Chip size="small" label={`${item.rackUnits} HE`} sx={{ bgcolor: 'rgba(0,0,0,0.25)', color: '#fff', height: 18, fontSize: 10 }} />
    </Box>
  );
}

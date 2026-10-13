import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, Box, Button, Chip, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import { api } from '../../api/client';
import { errorMessage } from '../../lib/format';
import { requestLeave, useUnsavedChanges } from '../../lib/unsavedChanges';
import { downloadExport } from '../../lib/download';
import { useRole } from '../../lib/useRole';
import { usePersistentState } from '../../lib/usePersistentState';
import { ConfirmDialog } from '../ConfirmDialog';
import type { FloorPlan, PlanArea } from './types';
import type { Room } from '../../types';

const clean = (areas: PlanArea[]) => areas.map(({ roomId, x, y, width, height }) => ({ roomId, x, y, width, height }));
const validRect = (a: Omit<PlanArea, 'roomId'>) =>
  [a.x, a.y, a.width, a.height].every(Number.isFinite) &&
  a.x >= 0 &&
  a.y >= 0 &&
  a.width >= 0.001 &&
  a.height >= 0.001 &&
  a.x + a.width <= 1.000001 &&
  a.y + a.height <= 1.000001;
export function PlanViewer({
  plan,
  rooms,
  buildingId,
  selectedRoomId,
  startEditing,
  onRemoved,
}: {
  plan: FloorPlan;
  rooms: Room[];
  buildingId: number;
  selectedRoomId: number;
  startEditing: boolean;
  onRemoved: () => void;
}) {
  const { canWrite, canDelete } = useRole(),
    qc = useQueryClient();
  const [editing, setEditing] = useState(startEditing && canWrite);
  const [areas, setAreas] = useState(() => clean(plan.areas ?? []));
  const [baseline, setBaseline] = useState(() => ({ areas: clean(plan.areas ?? []), updatedAt: plan.updatedAt }));
  const [selected, setSelected] = useState(selectedRoomId || plan.areas?.[0]?.roomId || rooms[0]?.id || 0);
  const [rect, setRect] = useState({ x: 0.1, y: 0.1, width: 0.2, height: 0.2 });
  const [history, setHistory] = useState<PlanArea[][]>([]);
  const [savedZoom, setZoom] = usePersistentState<unknown>(`nv_plan_zoom_${plan.id}`, 100);
  const zoom =
    typeof savedZoom === 'number' && Number.isInteger(savedZoom) && savedZoom >= 25 && savedZoom <= 300 && savedZoom % 25 === 0
      ? savedZoom
      : 100;
  const [url, setUrl] = useState(''),
    [imageError, setImageError] = useState(''),
    [error, setError] = useState('');
  const [remove, setRemove] = useState(false);
  const surface = useRef<HTMLDivElement>(null),
    start = useRef<{ x: number; y: number } | null>(null);
  const visible = editing ? areas : clean(plan.areas ?? []);
  const dirty = editing && JSON.stringify(areas) !== JSON.stringify(baseline.areas);
  const selectedRoom = rooms.find((r) => r.id === selected);
  const save = useMutation({
    mutationFn: async () =>
      (
        await api.put<FloorPlan>(`/floor-plans/${plan.id}/areas`, {
          areas: clean(areas),
          expectedUpdatedAt: baseline.updatedAt,
        })
      ).data,
    onSuccess: async (updated) => {
      setBaseline({ areas: clean(areas), updatedAt: updated.updatedAt });
      setHistory([]);
      await qc.invalidateQueries({ queryKey: ['floor-plans'] });
      setEditing(false);
    },
  });
  const owner = useUnsavedChanges(dirty, 'Raumflächen im Etagenplan', () => save.mutateAsync());
  const del = useMutation({
    mutationFn: async () => api.delete(`/floor-plans/${plan.id}`, { data: { expectedUpdatedAt: plan.updatedAt } }),
    onSuccess: async () => {
      setRemove(false);
      onRemoved();
      await qc.invalidateQueries({ queryKey: ['floor-plans'] });
    },
  });
  useEffect(() => {
    let live = true,
      objectUrl: string | undefined;
    const controller = new AbortController();
    void api
      .get<Blob>(`/floor-plans/${plan.id}/preview`, { responseType: 'blob', signal: controller.signal })
      .then((res) => {
        if (live) {
          objectUrl = URL.createObjectURL(res.data);
          setUrl(objectUrl);
        }
      })
      .catch((e) => {
        if (live) setImageError(errorMessage(e));
      });
    return () => {
      live = false;
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [plan.id]);
  const change = (next: PlanArea[]) => {
    setHistory((h) => [...h, areas]);
    setAreas(clean(next));
    save.reset();
  };
  const point = (e: PointerEvent) => {
    const b = surface.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)),
      y: Math.max(0, Math.min(1, (e.clientY - b.top) / b.height)),
    };
  };
  const roomLink = selectedRoom ? `/rooms/${selectedRoom.id}?planId=${plan.id}` : '';
  return (
    <Stack spacing={2}>
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
        <Typography variant="h6" sx={{ flex: '1 1 200px', overflowWrap: 'anywhere' }}>
          {plan.name}
        </Typography>
        <Button
          onClick={() =>
            void downloadExport(`/floor-plans/${plan.id}/file`, plan.fileName).catch((e) => setError(errorMessage(e)))
          }
        >
          Original herunterladen
        </Button>
        {canWrite && !editing && (
          <Button
            variant="outlined"
            onClick={() => {
              setAreas(clean(plan.areas ?? []));
              setBaseline({ areas: clean(plan.areas ?? []), updatedAt: plan.updatedAt });
              setEditing(true);
            }}
          >
            Räume zuordnen
          </Button>
        )}
        {canDelete && !editing && (
          <Button color="error" onClick={() => setRemove(true)}>
            Plan löschen
          </Button>
        )}
      </Stack>
      <Typography variant="body2" color="text.secondary">
        Seite {plan.page} · Hochgeladen am {new Date(plan.createdAt).toLocaleString('de-DE')} · {visible.length} von{' '}
        {rooms.length} Räumen verknüpft
      </Typography>
      {(error || save.isError) && (
        <Alert severity="error">
          {error || errorMessage(save.error)}
          {save.isError && (
            <Button
              onClick={() =>
                requestLeave(() => {
                  setEditing(false);
                  void qc.invalidateQueries({ queryKey: ['floor-plans'] });
                }, owner)
              }
            >
              Neu laden
            </Button>
          )}
        </Alert>
      )}
      {editing && (
        <Alert severity="info">
          Raum wählen und eine Fläche aufziehen. Alternativ Position und Größe in Prozent eingeben. Eine bestehende
          Fläche desselben Raums wird beim Übernehmen ersetzt. {dirty ? 'Änderungen noch nicht gespeichert.' : ''}
        </Alert>
      )}
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) 280px' },
          gap: 2,
          alignItems: 'start',
        }}
      >
        <Paper variant="outlined" sx={{ minWidth: 0, overflow: 'hidden' }}>
          <Stack direction="row" spacing={1} sx={{ p: 1, alignItems: 'center' }}>
            <Button aria-label="Plan verkleinern" disabled={zoom <= 25} onClick={() => setZoom(Math.max(25, zoom - 25))}>
              −
            </Button>
            <Typography variant="body2">{zoom}%</Typography>
            <Button aria-label="Plan vergrößern" disabled={zoom >= 300} onClick={() => setZoom(Math.min(300, zoom + 25))}>
              +
            </Button>
            <Button onClick={() => setZoom(100)}>Einpassen</Button>
          </Stack>
          {imageError ? (
            <Alert severity="error">{imageError}</Alert>
          ) : !url ? (
            <Typography sx={{ p: 2 }} role="status">
              Plan wird geladen …
            </Typography>
          ) : (
            <Box sx={{ overflow: 'auto', maxHeight: '70vh' }}>
              <Box
                ref={surface}
                sx={{
                  position: 'relative',
                  width: `${zoom}%`,
                  mx: 'auto',
                  lineHeight: 0,
                  touchAction: editing ? 'none' : 'auto',
                  cursor: editing ? 'crosshair' : 'auto',
                }}
                onPointerDown={(e) => {
                  if (
                    !editing ||
                    save.isPending ||
                    e.button !== 0 ||
                    !selected ||
                    (e.target as HTMLElement).closest('button')
                  )
                    return;
                  start.current = point(e);
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={(e) => {
                  if (!start.current) return;
                  const p = point(e),
                    s = start.current;
                  setRect({
                    x: Math.min(s.x, p.x),
                    y: Math.min(s.y, p.y),
                    width: Math.abs(p.x - s.x),
                    height: Math.abs(p.y - s.y),
                  });
                }}
                onPointerUp={() => {
                  start.current = null;
                }}
                onPointerCancel={() => {
                  start.current = null;
                }}
              >
                <Box
                  component="img"
                  src={url}
                  alt={`Etagenplan ${plan.name}`}
                  draggable={false}
                  onError={() => setImageError('Die Planvorschau konnte nicht angezeigt werden.')}
                  sx={{ display: 'block', width: '100%', bgcolor: '#fff', userSelect: 'none', pointerEvents: 'none' }}
                />
                {visible.map((a) => (
                  <Button
                    key={a.roomId}
                    aria-label={`Raum ${rooms.find((r) => r.id === a.roomId)?.name ?? a.roomId} auswählen`}
                    aria-pressed={a.roomId === selected}
                    onClick={() => {
                      setSelected(a.roomId);
                      setRect({ x: a.x, y: a.y, width: a.width, height: a.height });
                    }}
                    sx={{
                      position: 'absolute',
                      left: `${a.x * 100}%`,
                      top: `${a.y * 100}%`,
                      width: `${a.width * 100}%`,
                      height: `${a.height * 100}%`,
                      minWidth: 0,
                      p: 0,
                      border: 2,
                      borderColor: a.roomId === selected ? 'primary.main' : 'rgba(25,118,210,.7)',
                      bgcolor: a.roomId === selected ? 'rgba(25,118,210,.3)' : 'rgba(25,118,210,.1)',
                      borderRadius: 0.5,
                      '&:hover': { bgcolor: 'rgba(25,118,210,.4)' },
                      overflow: 'hidden',
                    }}
                  >
                    <Box
                      component="span"
                      sx={{
                        bgcolor: 'background.paper',
                        color: 'text.primary',
                        px: 0.5,
                        lineHeight: 1.4,
                        fontSize: 12,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {rooms.find((r) => r.id === a.roomId)?.name}
                    </Box>
                  </Button>
                ))}
                {editing && validRect(rect) && (
                  <Box
                    sx={{
                      position: 'absolute',
                      left: `${rect.x * 100}%`,
                      top: `${rect.y * 100}%`,
                      width: `${rect.width * 100}%`,
                      height: `${rect.height * 100}%`,
                      border: '2px dashed',
                      borderColor: 'warning.main',
                      bgcolor: 'rgba(255,167,38,.12)',
                      pointerEvents: 'none',
                    }}
                  />
                )}
              </Box>
            </Box>
          )}
          <Stack direction="row" sx={{ p: 1, flexWrap: 'wrap', gap: 1 }} aria-label="Raumliste">
            {rooms.map((r) => (
              <Button
                key={r.id}
                size="small"
                variant={selected === r.id ? 'outlined' : 'text'}
                onClick={() => {
                  setSelected(r.id);
                  const a = visible.find((a) => a.roomId === r.id);
                  if (a) setRect({ x: a.x, y: a.y, width: a.width, height: a.height });
                }}
              >
                {r.name}
                {!visible.some((a) => a.roomId === r.id) ? ' · ohne Fläche' : ''}
              </Button>
            ))}
          </Stack>
        </Paper>
        <Paper variant="outlined" sx={{ p: 2 }}>
          {editing ? (
            <Stack spacing={2}>
              <Typography variant="h6">Raumfläche</Typography>
              <TextField
                select
                label="Raum dieser Etage"
                value={selected || ''}
                disabled={save.isPending}
                onChange={(e) => setSelected(Number(e.target.value))}
              >
                {rooms.map((r) => (
                  <MenuItem key={r.id} value={r.id}>
                    {r.name}
                  </MenuItem>
                ))}
              </TextField>
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
                {(['x', 'y', 'width', 'height'] as const).map((key, i) => (
                  <TextField
                    key={key}
                    label={['Links (%)', 'Oben (%)', 'Breite (%)', 'Höhe (%)'][i]}
                    type="number"
                    disabled={save.isPending}
                    value={Number((rect[key] * 100).toFixed(2))}
                    slotProps={{ htmlInput: { min: 0, max: 100, step: 0.1 } }}
                    onChange={(e) => setRect((r) => ({ ...r, [key]: Number(e.target.value) / 100 }))}
                  />
                ))}
              </Box>
              <Button
                variant="outlined"
                disabled={!selected || !validRect(rect) || save.isPending || !url}
                onClick={() => change([...areas.filter((a) => a.roomId !== selected), { roomId: selected, ...rect }])}
              >
                Fläche übernehmen
              </Button>
              <Button
                color="error"
                disabled={!areas.some((a) => a.roomId === selected) || save.isPending}
                onClick={() => change(areas.filter((a) => a.roomId !== selected))}
              >
                Zuordnung entfernen
              </Button>
              <Button
                disabled={!history.length || save.isPending}
                onClick={() => {
                  setAreas(clean(history[history.length - 1]));
                  setHistory((h) => h.slice(0, -1));
                }}
              >
                Letzte Änderung zurück
              </Button>
              <Button variant="contained" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
                Zuordnungen speichern
              </Button>
              <Button disabled={save.isPending} onClick={() => requestLeave(() => setEditing(false), owner)}>
                Bearbeitung beenden
              </Button>
            </Stack>
          ) : selectedRoom ? (
            <Stack spacing={2}>
              <Typography variant="overline">Raumvorschau</Typography>
              <Typography variant="h6">{selectedRoom.name}</Typography>
              {selectedRoom.description && <Typography variant="body2">{selectedRoom.description}</Typography>}
              <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
                <Chip size="small" label={`${selectedRoom._count?.racks ?? 0} Racks`} />
                <Chip size="small" label={`${selectedRoom._count?.outlets ?? 0} Dosen`} />
                <Chip size="small" label={`${selectedRoom._count?.devices ?? 0} Geräte`} />
              </Stack>
              <Button component={RouterLink} to={roomLink} variant="contained">
                Raumübersicht öffnen
              </Button>
              <Typography variant="body2" color="text.secondary">
                Racks, Netzwerkknoten, Patchfelder, Datendosen, Geräte und Begehung
              </Typography>
            </Stack>
          ) : (
            <Typography>Raum auf dem Plan oder in der Raumliste auswählen.</Typography>
          )}
        </Paper>
      </Box>
      {!rooms.length && (
        <Alert severity="info">
          Diese Etage enthält noch keine Räume.{' '}
          <Button component={RouterLink} to={`/sites?buildingId=${buildingId}`}>
            Räume unter Standorte anlegen
          </Button>
        </Alert>
      )}
      <ConfirmDialog
        open={remove}
        title="Planstand löschen?"
        message="Originaldatei, Vorschau und die Raumflächen dieses Planstands werden gelöscht. Die Räume und ihr Inventar bleiben erhalten."
        destructive
        confirmLabel="Plan löschen"
        onCancel={() => setRemove(false)}
        onConfirm={() => del.mutateAsync().then(() => undefined)}
        loading={del.isPending}
        error={del.isError ? errorMessage(del.error) : undefined}
      />
    </Stack>
  );
}

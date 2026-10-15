import { useMemo, useRef, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  FormControlLabel,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { api } from '../../api/client';
import { errorMessage } from '../../lib/format';
import { requestLeave, useUnsavedChanges } from '../../lib/unsavedChanges';
import { downloadExport } from '../../lib/download';
import { useRole } from '../../lib/useRole';
import { usePersistentState } from '../../lib/usePersistentState';
import { ConfirmDialog } from '../ConfirmDialog';
import { RoomPlanOverlay } from './RoomPlanOverlay';
import { usePlanPreview } from './usePlanPreview';
import { roomComponentCount, snapRoomRect } from './roomGeometry';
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
  const [activePart, setActivePart] = useState<number | null>(null);
  const [partsEditing, setPartsEditing] = useState(false);
  const [snapEdges, setSnapEdges] = useState(true);
  const [draftActive, setDraftActive] = useState(false);
  const [savedMessage, setSavedMessage] = useState('');
  const [history, setHistory] = useState<PlanArea[][]>([]);
  const [savedZoom, setZoom] = usePersistentState<unknown>(`nv_plan_zoom_${plan.id}`, 100);
  const zoom =
    typeof savedZoom === 'number' &&
    Number.isInteger(savedZoom) &&
    savedZoom >= 25 &&
    savedZoom <= 300 &&
    savedZoom % 25 === 0
      ? savedZoom
      : 100;
  const preview = usePlanPreview(plan.id);
  const url = preview.url;
  const [imageError, setImageError] = useState(''),
    [error, setError] = useState('');
  const [remove, setRemove] = useState(false);
  const surface = useRef<HTMLDivElement>(null),
    start = useRef<{ x: number; y: number } | null>(null);
  const suppressRoomClick = useRef(false);
  const visible = useMemo(() => (editing ? areas : clean(plan.areas ?? [])), [editing, areas, plan.areas]);
  const rendered = useMemo(() => {
    if (!editing || !draftActive || !selected || !validRect(rect)) return visible;
    const next = [...visible];
    const candidate = { roomId: selected, ...rect };
    if (activePart === null) next.push(candidate);
    else next[activePart] = candidate;
    return next;
  }, [editing, draftActive, selected, rect, visible, activePart]);
  const separateRooms = useMemo(() => {
    const grouped = new Map<number, PlanArea[]>();
    for (const a of rendered) grouped.set(a.roomId, [...(grouped.get(a.roomId) ?? []), a]);
    return [...grouped].filter(([, parts]) => roomComponentCount(parts) > 1).map(([id]) => id);
  }, [rendered]);
  const names = useMemo(() => new Map(rooms.map((r) => [r.id, r.name])), [rooms]);
  const dirty = editing && (draftActive || JSON.stringify(areas) !== JSON.stringify(baseline.areas));
  const selectedRoom = rooms.find((r) => r.id === selected);
  const withRect = () => {
    if (!selected || !validRect(rect))
      throw new Error('Bitte einen Raum und eine gültige Teilfläche innerhalb des Plans wählen.');
    const next = clean(areas);
    const candidate = { roomId: selected, ...rect };
    if (next.some((a, i) => i !== activePart && JSON.stringify(a) === JSON.stringify(candidate)))
      throw new Error('Diese Teilfläche ist diesem Raum bereits zugeordnet.');
    if (activePart === null) next.push(candidate);
    else next[activePart] = candidate;
    if (next.length > 500) throw new Error('Pro Plan sind maximal 500 Teilflächen möglich.');
    return next;
  };
  const save = useMutation({
    mutationFn: async (finish: boolean) => {
      const next = draftActive ? withRect() : clean(areas);
      const updated = (
        await api.put<FloorPlan>(`/floor-plans/${plan.id}/areas`, {
          areas: next,
          expectedUpdatedAt: baseline.updatedAt,
        })
      ).data;
      return { updated, next, finish };
    },
    onSuccess: async ({ updated, next, finish }) => {
      setAreas(next);
      setBaseline({ areas: next, updatedAt: updated.updatedAt });
      setDraftActive(false);
      setActivePart(null);
      setHistory([]);
      setSavedMessage('Zuordnungen gespeichert. Weitere Teilflächen und Räume können zugeordnet werden.');
      await qc.invalidateQueries({ queryKey: ['floor-plans'] });
      if (finish) setEditing(false);
    },
  });
  const owner = useUnsavedChanges(dirty, 'Raumflächen im Etagenplan', () => save.mutateAsync(false));
  const del = useMutation({
    mutationFn: async () => api.delete(`/floor-plans/${plan.id}`, { data: { expectedUpdatedAt: plan.updatedAt } }),
    onSuccess: async () => {
      setRemove(false);
      onRemoved();
      await qc.invalidateQueries({ queryKey: ['floor-plans'] });
    },
  });
  const change = (next: PlanArea[]) => {
    setHistory((h) => [...h, areas]);
    setAreas(clean(next));
    setDraftActive(false);
    setActivePart(null);
    setSavedMessage('');
    setError('');
    save.reset();
  };
  const point = (e: { clientX: number; clientY: number }) => {
    const b = surface.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)),
      y: Math.max(0, Math.min(1, (e.clientY - b.top) / b.height)),
    };
  };
  const drawnRect = (s: { x: number; y: number }, p: { x: number; y: number }) => {
    const draft = {
      x: Math.min(s.x, p.x),
      y: Math.min(s.y, p.y),
      width: Math.abs(p.x - s.x),
      height: Math.abs(p.y - s.y),
    };
    if (!snapEdges) return draft;
    const b = surface.current!.getBoundingClientRect();
    return snapRoomRect(
      draft,
      areas.filter((a) => a.roomId === selected),
      { x: 6 / b.width, y: 6 / b.height },
    );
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
              setActivePart(null);
              setPartsEditing(false);
              setDraftActive(false);
              setSavedMessage('');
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
        Seite {plan.page} · Hochgeladen am {new Date(plan.createdAt).toLocaleString('de-DE')} ·{' '}
        {new Set(visible.map((a) => a.roomId)).size} von {rooms.length} Räumen verknüpft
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
          Raum wählen und seine Fläche aufziehen oder erweitern. Zusammengehörige Bereiche erscheinen sofort als eine
          gemeinsame Raumkontur mit einer Beschriftung. Einzelne Rechtecke sind über „Teilflächen bearbeiten“
          erreichbar. Zwischenspeichern lässt die Zuordnung geöffnet; erst „Fertig“ schließt sie.
          {dirty ? ' Änderungen noch nicht gespeichert.' : ''}
        </Alert>
      )}
      {editing && savedMessage && (
        <Alert severity="success" role="status">
          {savedMessage}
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
            <Button
              aria-label="Plan verkleinern"
              disabled={zoom <= 25}
              onClick={() => setZoom(Math.max(25, zoom - 25))}
            >
              −
            </Button>
            <Typography variant="body2">{zoom}%</Typography>
            <Button
              aria-label="Plan vergrößern"
              disabled={zoom >= 300}
              onClick={() => setZoom(Math.min(300, zoom + 25))}
            >
              +
            </Button>
            <Button onClick={() => setZoom(100)}>Einpassen</Button>
          </Stack>
          {imageError || preview.error ? (
            <Alert severity="error">
              {imageError || preview.error}
              <Button
                onClick={() => {
                  setImageError('');
                  preview.retry();
                }}
              >
                Erneut laden
              </Button>
            </Alert>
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
                  if (!editing || save.isPending || e.button !== 0 || !selected) return;
                  start.current = point(e);
                }}
                onPointerMove={(e) => {
                  if (!start.current) return;
                  const p = point(e),
                    s = start.current,
                    b = e.currentTarget.getBoundingClientRect();
                  if (Math.hypot((p.x - s.x) * b.width, (p.y - s.y) * b.height) < 3) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setActivePart(null);
                  setDraftActive(true);
                  setRect(drawnRect(s, p));
                }}
                onPointerUp={(e) => {
                  if (start.current) {
                    const p = point(e),
                      s = start.current,
                      b = surface.current!.getBoundingClientRect();
                    if (Math.hypot((p.x - s.x) * b.width, (p.y - s.y) * b.height) >= 3) {
                      setRect(drawnRect(s, p));
                      setActivePart(null);
                      setDraftActive(true);
                      suppressRoomClick.current = true;
                    }
                  }
                  start.current = null;
                }}
                onClick={() => {
                  suppressRoomClick.current = false;
                }}
                onPointerCancel={() => {
                  start.current = null;
                  suppressRoomClick.current = false;
                }}
                onPointerLeave={(e) => {
                  if (!e.currentTarget.hasPointerCapture(e.pointerId)) start.current = null;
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
                <RoomPlanOverlay
                  areas={rendered}
                  names={names}
                  selectedRoomId={selected}
                  onSelect={(roomId, e) => {
                    if (suppressRoomClick.current || save.isPending || draftActive) return;
                    setSelected(roomId);
                    if (editing && partsEditing) {
                      const p = 'clientX' in e ? point(e) : undefined;
                      const index = visible.findIndex(
                        (a) =>
                          a.roomId === roomId &&
                          (!p || (p.x >= a.x && p.x <= a.x + a.width && p.y >= a.y && p.y <= a.y + a.height)),
                      );
                      if (index >= 0) {
                        setActivePart(index);
                        const a = visible[index];
                        setRect({ x: a.x, y: a.y, width: a.width, height: a.height });
                        setDraftActive(false);
                      }
                    }
                  }}
                />
                {editing &&
                  partsEditing &&
                  areas.map((a, i) =>
                    a.roomId === selected && i !== activePart ? (
                      <Box
                        key={i}
                        sx={{
                          position: 'absolute',
                          left: `${a.x * 100}%`,
                          top: `${a.y * 100}%`,
                          width: `${a.width * 100}%`,
                          height: `${a.height * 100}%`,
                          border: '1px dashed',
                          borderColor: 'warning.main',
                          pointerEvents: 'none',
                        }}
                      />
                    ) : null,
                  )}
                {editing && partsEditing && (draftActive || activePart !== null) && validRect(rect) && (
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
                disabled={editing && (draftActive || save.isPending)}
                onClick={() => {
                  setSelected(r.id);
                  const a = visible.find((a) => a.roomId === r.id);
                  setActivePart(null);
                  if (a && !draftActive) setRect({ x: a.x, y: a.y, width: a.width, height: a.height });
                }}
              >
                {r.name}
                {visible.some((a) => a.roomId === r.id)
                  ? ` · zugeordnet (${visible.filter((a) => a.roomId === r.id).length})`
                  : ' · ohne Fläche'}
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
                disabled={save.isPending || draftActive}
                onChange={(e) => {
                  setSelected(Number(e.target.value));
                  setActivePart(null);
                }}
              >
                {rooms.map((r) => (
                  <MenuItem key={r.id} value={r.id}>
                    {r.name}
                    {areas.some((a) => a.roomId === r.id)
                      ? ` · zugeordnet (${areas.filter((a) => a.roomId === r.id).length} Teilflächen)`
                      : ' · noch nicht zugeordnet'}
                  </MenuItem>
                ))}
              </TextField>
              <Button
                variant={partsEditing ? 'outlined' : 'contained'}
                disabled={!selected || draftActive || save.isPending}
                onClick={() => {
                  setPartsEditing(false);
                  setActivePart(null);
                  setSavedMessage('');
                }}
              >
                Raumfläche erweitern
              </Button>
              <Button
                variant={partsEditing ? 'contained' : 'outlined'}
                disabled={!areas.some((a) => a.roomId === selected) || draftActive || save.isPending}
                onClick={() => {
                  setPartsEditing(true);
                  const index = areas.findIndex((a) => a.roomId === selected);
                  setActivePart(index);
                  const a = areas[index];
                  setRect({ x: a.x, y: a.y, width: a.width, height: a.height });
                }}
              >
                Teilflächen bearbeiten
              </Button>
              <FormControlLabel
                control={
                  <Checkbox
                    checked={snapEdges}
                    disabled={save.isPending}
                    onChange={(e) => setSnapEdges(e.target.checked)}
                  />
                }
                label="Kanten einrasten"
              />
              {separateRooms.length > 0 && (
                <Alert severity="warning">
                  Getrennte Bereiche bei {separateRooms.map((id) => names.get(id) ?? `Raum ${id}`).join(', ')}. Für eine
                  zusammenhängende Raumform müssen die Flächen sich überlappen oder an einer Kante berühren. Lücken
                  werden nicht automatisch überbrückt.
                </Alert>
              )}
              {partsEditing && (
                <TextField
                  select
                  label="Teilfläche bearbeiten"
                  value={activePart ?? ''}
                  slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
                  disabled={save.isPending || draftActive}
                  onChange={(e) => {
                    const index = e.target.value === '' ? null : Number(e.target.value);
                    setActivePart(index);
                    setDraftActive(false);
                    if (index !== null) {
                      const a = areas[index];
                      setRect({ x: a.x, y: a.y, width: a.width, height: a.height });
                    }
                  }}
                >
                  <MenuItem value="">Neue Teilfläche hinzufügen</MenuItem>
                  {areas.map((a, i) =>
                    a.roomId === selected ? (
                      <MenuItem key={i} value={i}>
                        Teilfläche {areas.slice(0, i + 1).filter((p) => p.roomId === selected).length}
                      </MenuItem>
                    ) : null,
                  )}
                </TextField>
              )}
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
                {(['x', 'y', 'width', 'height'] as const).map((key, i) => (
                  <TextField
                    key={key}
                    label={['Links (%)', 'Oben (%)', 'Breite (%)', 'Höhe (%)'][i]}
                    type="number"
                    disabled={save.isPending}
                    value={Number((rect[key] * 100).toFixed(2))}
                    slotProps={{ htmlInput: { min: 0, max: 100, step: 0.1 } }}
                    onChange={(e) => {
                      setRect((r) => ({ ...r, [key]: Number(e.target.value) / 100 }));
                      setDraftActive(true);
                      setSavedMessage('');
                    }}
                  />
                ))}
              </Box>
              <Button
                variant="outlined"
                disabled={!selected || !validRect(rect) || save.isPending || !url}
                onClick={() => {
                  try {
                    change(withRect());
                  } catch (e) {
                    setError((e as Error).message);
                  }
                }}
              >
                {activePart !== null
                  ? 'Teilfläche aktualisieren'
                  : areas.some((a) => a.roomId === selected)
                    ? 'Erweiterung übernehmen'
                    : 'Fläche hinzufügen'}
              </Button>
              {draftActive && (
                <Button
                  disabled={save.isPending}
                  onClick={() => {
                    setDraftActive(false);
                    setActivePart(null);
                    setRect({ x: 0.1, y: 0.1, width: 0.2, height: 0.2 });
                  }}
                >
                  Flächenentwurf verwerfen
                </Button>
              )}
              {partsEditing && (
                <Button
                  color="error"
                  disabled={activePart === null || save.isPending}
                  onClick={() => change(areas.filter((_, i) => i !== activePart))}
                >
                  Teilfläche entfernen
                </Button>
              )}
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
                  setActivePart(null);
                  setDraftActive(false);
                  setSavedMessage('');
                }}
              >
                Letzte Änderung zurück
              </Button>
              <Button variant="outlined" disabled={!dirty || save.isPending} onClick={() => save.mutate(false)}>
                Zuordnungen speichern
              </Button>
              <Button
                variant="contained"
                disabled={save.isPending}
                onClick={() => {
                  if (dirty) save.mutate(true);
                  else setEditing(false);
                }}
              >
                Fertig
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
                Racks, Netzwerkgeräte, Patchfelder, Datendosen, Geräte und Begehung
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

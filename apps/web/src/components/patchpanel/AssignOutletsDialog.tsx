import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import PlaylistAddCheckIcon from '@mui/icons-material/PlaylistAddCheck';
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import { api } from '../../api/client';
import { queryKeys } from '../../api/queries';
import { errorMessage } from '../../lib/format';
import { toast } from '../../lib/toast';
import { EntitySelect } from '../EntitySelect';
import { EntityLink } from '../EntityLink';
import { generateOutletLabels } from '../PanelOutletFields';
import { RoomGroupsEditor, RoomSelect, resolveRoomGroups, roomOptions, type RoomGroup } from '../outlet/RoomSelect';
import { BulkStatusChip, type BulkRowStatus } from './BulkPatchDialog';
import type { Outlet, PatchPanel, PatchPanelPort, Room } from '../../types';

// Antwort von POST /patchpanels/:id/assign-outlets (lokal, bis types.ts erweitert ist).
export interface AssignOutletRow {
  panelPortNumber: number;
  outletId: number | null;
  outletLabel: string | null;
  status: BulkRowStatus;
  reason?: string;
}
export interface AssignOutletsResult {
  items: AssignOutletRow[];
  applied: number;
}

type RowAction = 'keep' | 'existing' | 'new';
interface RowState {
  action: RowAction;
  outletId: number | '';
  label: string;
  roomId: number | '';
}
const EMPTY_ROW: RowState = { action: 'keep', outletId: '', label: '', roomId: '' };

/** Ports mit Strecke oder bereits verknüpfter Datendose können hier nicht (um)belegt werden. */
const isEditable = (p: PatchPanelPort) => !p.linkedPanelPort && !p.outlet;

/**
 * „Datendosen zuordnen" auf der Patchfeld-Detailseite: je Panel-Port eine
 * bestehende Datendose wählen oder eine neue (Bezeichnung + Raum) anlegen.
 * Ausfüllhilfen: Bezeichnungsmuster (Präfix/Start/Stellen) und Raum für alle
 * bzw. Raumgruppen („Ports 1–4 → Raum 214"); Raum je Zeile bleibt editierbar.
 * Zweistufig: Probelauf → Übernehmen (POST /patchpanels/:id/assign-outlets).
 */
export function AssignOutletsDialog({
  open,
  onClose,
  panel,
  rooms,
  outlets,
  canCreateRoom = false,
  onApplied,
}: {
  open: boolean;
  onClose: () => void;
  panel: PatchPanel;
  rooms: Room[];
  outlets: Outlet[];
  canCreateRoom?: boolean;
  onApplied: () => void;
}) {
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));
  const qc = useQueryClient();
  const ports = useMemo(() => [...(panel.ports ?? [])].sort((a, b) => a.number - b.number), [panel.ports]);
  const max = ports.length ? ports[ports.length - 1].number : 1;

  const [rows, setRows] = useState<Record<number, RowState>>({});
  const [error, setError] = useState<string>();
  const [preview, setPreview] = useState<AssignOutletRow[] | null>(null);
  // Ausfüllhilfen
  const [prefix, setPrefix] = useState('');
  const [start, setStart] = useState('1');
  const [padding, setPadding] = useState('2');
  const [from, setFrom] = useState('1');
  const [to, setTo] = useState(String(max));
  const [roomMode, setRoomMode] = useState<'single' | 'groups'>('single');
  const [singleRoom, setSingleRoom] = useState<number | ''>('');
  const [groups, setGroups] = useState<RoomGroup[]>([]);
  // Inline angelegte Räume, bis die Raumliste neu geladen ist.
  const [extraRooms, setExtraRooms] = useState<Room[]>([]);
  const allRooms = useMemo(() => {
    if (extraRooms.length === 0) return rooms;
    const ids = new Set(rooms.map((r) => r.id));
    return [...rooms, ...extraRooms.filter((r) => !ids.has(r.id))];
  }, [rooms, extraRooms]);
  const roomOpts = useMemo(() => roomOptions(allRooms), [allRooms]);
  const addRoom = (room: Room) => setExtraRooms((prev) => [...prev, room]);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Formular beim Öffnen zurücksetzen; der Dialog bleibt gemountet
    setRows({});
    setError(undefined);
    setPreview(null);
    setPrefix('');
    setStart('1');
    setPadding('2');
    setFrom('1');
    setTo(String(max));
    setRoomMode('single');
    setSingleRoom('');
    setGroups([]);
  }, [open, max]);

  const rowOf = (n: number): RowState => rows[n] ?? EMPTY_ROW;
  const setRow = (n: number, fields: Partial<RowState>) => {
    setPreview(null);
    setRows((r) => ({ ...r, [n]: { ...rowOf(n), ...fields } }));
  };

  const freeOutlets = useMemo(() => outlets.filter((o) => !o.patchPanelPort), [outlets]);
  const chosen = useMemo(() => {
    const m = new Map<number, number>();
    for (const [n, r] of Object.entries(rows))
      if (r.action === 'existing' && r.outletId !== '') m.set(r.outletId, Number(n));
    return m;
  }, [rows]);

  const editablePorts = useMemo(() => ports.filter(isEditable), [ports]);
  const inRange = (n: number) => n >= Number(from) && n <= Number(to);

  /** Bezeichnungsmuster auf die freien Ports im Bereich anwenden (Aktion → „neu"). */
  const applyPattern = () => {
    const targets = editablePorts.filter((p) => inRange(p.number));
    const labels = generateOutletLabels(prefix, Number(start) || 0, targets.length, Number(padding) || 0);
    setPreview(null);
    setRows((r) => {
      const next = { ...r };
      targets.forEach((p, i) => {
        next[p.number] = { ...(next[p.number] ?? EMPTY_ROW), action: 'new', label: labels[i] };
      });
      return next;
    });
  };
  /** Raum (einer für alle bzw. Raumgruppen) in die „neu"-Zeilen übernehmen. */
  const applyRooms = () => {
    const map = roomMode === 'groups' ? resolveRoomGroups(groups, 1, max) : null;
    setPreview(null);
    setRows((r) => {
      const next = { ...r };
      for (const p of editablePorts) {
        const cur = next[p.number] ?? EMPTY_ROW;
        if (cur.action !== 'new') continue;
        const rid = map ? map.get(p.number) : inRange(p.number) && singleRoom !== '' ? singleRoom : undefined;
        if (rid != null) next[p.number] = { ...cur, roomId: rid };
      }
      return next;
    });
  };

  const buildItems = (): {
    items: { number: number; outletId?: number; newOutlet?: { label: string; roomId: number } }[];
    error?: string;
  } => {
    const items: { number: number; outletId?: number; newOutlet?: { label: string; roomId: number } }[] = [];
    const missingRoom: number[] = [];
    for (const p of editablePorts) {
      const r = rowOf(p.number);
      if (r.action === 'existing' && r.outletId !== '') items.push({ number: p.number, outletId: r.outletId });
      if (r.action === 'new' && r.label.trim()) {
        if (r.roomId === '') {
          missingRoom.push(p.number);
          continue;
        }
        items.push({ number: p.number, newOutlet: { label: r.label.trim(), roomId: r.roomId } });
      }
    }
    if (missingRoom.length)
      return { items, error: `Neue Datendosen brauchen einen Raum – fehlt bei Port ${missingRoom.join(', ')}.` };
    if (!items.length)
      return { items, error: 'Keine Zuordnung angegeben – bitte mindestens einem Port eine Datendose zuordnen.' };
    return { items };
  };

  const dryRun = useMutation({
    mutationFn: async (items: ReturnType<typeof buildItems>['items']) =>
      (await api.post<AssignOutletsResult>(`/patchpanels/${panel.id}/assign-outlets`, { items, dryRun: true })).data,
    onSuccess: (r) => {
      setError(undefined);
      setPreview(r.items);
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const apply = useMutation({
    mutationFn: async (items: ReturnType<typeof buildItems>['items']) =>
      (await api.post<AssignOutletsResult>(`/patchpanels/${panel.id}/assign-outlets`, { items, dryRun: false })).data,
    onSuccess: (r) => {
      toast.success(`${r.applied} Datendose(n) zugeordnet.`);
      void qc.invalidateQueries({ queryKey: queryKeys.patchpanels.all });
      void qc.invalidateQueries({ queryKey: queryKeys.outlets.all });
      void qc.invalidateQueries({ queryKey: queryKeys.rooms.details });
      onApplied();
      onClose();
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const runPreview = () => {
    const { items, error: msg } = buildItems();
    if (msg) {
      setError(msg);
      return;
    }
    dryRun.mutate(items);
  };
  const runApply = () => {
    const { items, error: msg } = buildItems();
    if (msg) {
      setError(msg);
      return;
    }
    apply.mutate(items);
  };
  const busy = dryRun.isPending || apply.isPending;
  const okCount = preview?.filter((r) => r.status === 'ok').length ?? 0;
  const previewByPort = useMemo(() => new Map((preview ?? []).map((r) => [r.panelPortNumber, r])), [preview]);

  return (
    <Dialog
      open={open}
      onClose={busy ? undefined : onClose}
      maxWidth="lg"
      fullWidth
      fullScreen={fullScreen}
      aria-labelledby="assign-outlets-title"
    >
      <DialogTitle id="assign-outlets-title">Datendosen zuordnen – {panel.name}</DialogTitle>
      <DialogContent>
        {error && (
          <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(undefined)}>
            {error}
          </Alert>
        )}

        <Typography variant="subtitle2" sx={{ mb: 1 }}>
          Ausfüllhilfe: Bezeichnungen
        </Typography>
        <Stack
          direction={{ xs: 'column', md: 'row' }}
          spacing={1.5}
          sx={{
            alignItems: { md: 'flex-start' },
            mb: 2,
          }}
        >
          <TextField
            size="small"
            label="Präfix"
            value={prefix}
            placeholder="z. B. D-214-"
            sx={{ flex: 1 }}
            onChange={(e) => setPrefix(e.target.value)}
          />
          <TextField
            size="small"
            label="Start"
            type="number"
            value={start}
            sx={{ width: { md: 90 } }}
            onChange={(e) => setStart(e.target.value)}
          />
          <TextField
            size="small"
            label="Stellen"
            type="number"
            value={padding}
            sx={{ width: { md: 90 } }}
            onChange={(e) => setPadding(e.target.value)}
          />
          <TextField
            size="small"
            label="Ports von"
            type="number"
            value={from}
            sx={{ width: { md: 100 } }}
            onChange={(e) => setFrom(e.target.value)}
            slotProps={{
              htmlInput: { min: 1, max },
            }}
          />
          <TextField
            size="small"
            label="bis"
            type="number"
            value={to}
            sx={{ width: { md: 90 } }}
            onChange={(e) => setTo(e.target.value)}
            slotProps={{
              htmlInput: { min: 1, max },
            }}
          />
          <Button startIcon={<AutoFixHighIcon />} onClick={applyPattern} sx={{ flexShrink: 0 }}>
            Muster ausfüllen
          </Button>
        </Stack>

        <Typography variant="subtitle2" sx={{ mb: 1 }}>
          Ausfüllhilfe: Raum
        </Typography>
        <Stack spacing={1.5} sx={{ mb: 2 }}>
          <ToggleButtonGroup
            exclusive
            size="small"
            color="primary"
            value={roomMode}
            aria-label="Raumzuordnung"
            onChange={(_, v) => {
              if (v) setRoomMode(v);
            }}
          >
            <ToggleButton value="single">Ein Raum (im Bereich)</ToggleButton>
            <ToggleButton value="groups">Raumgruppen</ToggleButton>
          </ToggleButtonGroup>
          {roomMode === 'single' ? (
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1.5}
              sx={{
                alignItems: { sm: 'center' },
              }}
            >
              <Box sx={{ flex: 1 }}>
                <RoomSelect
                  rooms={allRooms}
                  options={roomOpts}
                  value={singleRoom}
                  onChange={setSingleRoom}
                  allowCreate={canCreateRoom}
                  onCreated={addRoom}
                />
              </Box>
              <Button onClick={applyRooms} disabled={singleRoom === ''} sx={{ flexShrink: 0 }}>
                Raum übernehmen
              </Button>
            </Stack>
          ) : (
            <Stack spacing={1}>
              <RoomGroupsEditor
                groups={groups}
                onChange={setGroups}
                rooms={allRooms}
                max={max}
                allowCreate={canCreateRoom}
                onRoomCreated={addRoom}
              />
              <Box>
                <Button onClick={applyRooms} disabled={groups.length === 0}>
                  Räume übernehmen
                </Button>
              </Box>
            </Stack>
          )}
          <Typography
            variant="caption"
            sx={{
              color: 'text.secondary',
            }}
          >
            Die Ausfüllhilfen setzen nur Zeilen mit Aktion „Neue Datendose"; jede Zeile bleibt danach einzeln änderbar.
          </Typography>
        </Stack>

        <Divider sx={{ mb: 1 }} />
        <Box sx={{ maxHeight: 420, overflow: 'auto' }}>
          <Table size="small" stickyHeader aria-label="Zuordnung je Patchfeld-Port">
            <TableHead>
              <TableRow>
                <TableCell sx={{ width: 70 }}>Port</TableCell>
                <TableCell sx={{ width: 180 }}>Aktuelle Datendose</TableCell>
                <TableCell sx={{ width: 170 }}>Aktion</TableCell>
                <TableCell sx={{ minWidth: 200 }}>Datendose / Bezeichnung</TableCell>
                <TableCell sx={{ minWidth: 200 }}>Raum</TableCell>
                {preview && <TableCell sx={{ minWidth: 200 }}>Probelauf</TableCell>}
              </TableRow>
            </TableHead>
            <TableBody>
              {ports.map((p) => {
                const r = rowOf(p.number);
                const editable = isEditable(p);
                const pv = previewByPort.get(p.number);
                return (
                  <TableRow key={p.id} hover>
                    <TableCell>{p.number}</TableCell>
                    <TableCell>
                      {p.outlet ? (
                        <EntityLink to={`/outlets/${p.outlet.id}`}>{p.outlet.label}</EntityLink>
                      ) : p.linkedPanelPort ? (
                        <Chip
                          size="small"
                          variant="outlined"
                          label={`Strecke → ${p.linkedPanelPort.patchPanel?.name ?? 'Patchfeld'} ${p.linkedPanelPort.number}`}
                        />
                      ) : (
                        <Typography
                          variant="body2"
                          sx={{
                            color: 'text.secondary',
                          }}
                        >
                          –
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell>
                      {editable ? (
                        <TextField
                          select
                          size="small"
                          fullWidth
                          value={r.action}
                          onChange={(e) => setRow(p.number, { action: e.target.value as RowAction })}
                          slotProps={{
                            htmlInput: { 'aria-label': `Aktion Port ${p.number}` },
                          }}
                        >
                          <MenuItem value="keep">Keine</MenuItem>
                          <MenuItem value="existing">Bestehende Datendose</MenuItem>
                          <MenuItem value="new">Neue Datendose</MenuItem>
                        </TextField>
                      ) : (
                        <Typography
                          variant="caption"
                          sx={{
                            color: 'text.secondary',
                          }}
                        >
                          {p.outlet
                            ? 'bereits verknüpft (im Port-Drawer trennen)'
                            : 'Strecke – keine Datendose möglich'}
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell>
                      {editable && r.action === 'existing' && (
                        <EntitySelect
                          label="Datendose"
                          value={r.outletId}
                          onChange={(id) => setRow(p.number, { outletId: id })}
                          options={freeOutlets.map((o) => ({
                            id: o.id,
                            label: o.label,
                            group: o.room?.name ?? 'Ohne Raum',
                            disabled: chosen.has(o.id) && chosen.get(o.id) !== p.number,
                          }))}
                        />
                      )}
                      {editable && r.action === 'new' && (
                        <TextField
                          size="small"
                          fullWidth
                          label="Bezeichnung"
                          value={r.label}
                          required
                          onChange={(e) => setRow(p.number, { label: e.target.value })}
                          slotProps={{
                            htmlInput: { 'aria-label': `Bezeichnung Port ${p.number}` },
                          }}
                        />
                      )}
                    </TableCell>
                    <TableCell>
                      {editable && r.action === 'new' && (
                        <RoomSelect
                          rooms={allRooms}
                          options={roomOpts}
                          value={r.roomId}
                          required
                          onChange={(id) => setRow(p.number, { roomId: id })}
                          allowCreate={canCreateRoom}
                          onCreated={addRoom}
                        />
                      )}
                      {editable && r.action === 'existing' && r.outletId !== '' && (
                        <Typography
                          variant="body2"
                          sx={{
                            color: 'text.secondary',
                          }}
                        >
                          {freeOutlets.find((o) => o.id === r.outletId)?.room?.name ?? '–'}
                        </Typography>
                      )}
                    </TableCell>
                    {preview && (
                      <TableCell>
                        {pv && (
                          <Stack
                            direction="row"
                            spacing={1}
                            sx={{
                              alignItems: 'center',
                            }}
                          >
                            <BulkStatusChip status={pv.status} />
                            <Typography
                              variant="caption"
                              sx={{
                                color: 'text.secondary',
                              }}
                            >
                              {pv.reason ?? pv.outletLabel ?? ''}
                            </Typography>
                          </Stack>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Box>
        {preview && (
          <Alert
            sx={{ mt: 2 }}
            severity={okCount === 0 ? 'warning' : preview.some((r) => r.status === 'conflict') ? 'info' : 'success'}
          >
            Probelauf: {okCount} von {preview.length} Zuordnung(en) möglich
            {preview.filter((r) => r.status === 'conflict').length > 0
              ? `, ${preview.filter((r) => r.status === 'conflict').length} Konflikt(e)`
              : ''}
            . Es wurde noch nichts geändert.
          </Alert>
        )}
      </DialogContent>
      <DialogActions sx={{ gap: 1, px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={busy}>
          Abbrechen
        </Button>
        <Box sx={{ flex: 1 }} />
        <Button startIcon={<PlaylistAddCheckIcon />} disabled={busy} onClick={runPreview}>
          {dryRun.isPending ? 'Prüfe …' : 'Probelauf'}
        </Button>
        <Button variant="contained" disabled={!preview || okCount === 0 || busy} onClick={runApply}>
          {apply.isPending ? 'Übernehme …' : `Übernehmen${preview ? ` (${okCount})` : ''}`}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

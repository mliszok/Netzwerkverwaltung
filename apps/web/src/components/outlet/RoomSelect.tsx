/* eslint-disable react-refresh/only-export-components -- Formular-/Hilfsfunktionen gehören fachlich zur Komponente; Fast Refresh lädt diese Datei dann vollständig neu. */
import { useMemo, useState } from 'react';
import { Box, Button, IconButton, Stack, TextField, Tooltip, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import { EntitySelect, type EntityOption } from '../EntitySelect';
import { RoomCreateDialog } from '../RoomPicker';
import type { Room } from '../../types';

/**
 * Raum-Optionen für ein kompaktes Auswahlfeld (eine Zeile statt der vierstufigen
 * RoomPicker-Kaskade) – gruppiert nach „Standort / Gebäude / Etage".
 */
export function roomOptions(rooms: Room[]): EntityOption[] {
  return rooms.map((r) => ({
    id: r.id,
    label: r.name,
    group:
      [r.floor?.building?.site?.name, r.floor?.building?.name, r.floor?.name].filter(Boolean).join(' / ') ||
      'Ohne Standort',
  }));
}

/**
 * Kompakte Raumauswahl (durchsuchbar) für Tabellenzeilen und Raumgruppen.
 * Mit `allowCreate` erscheint „+ Raum anlegen" als letzte Option; der neue Raum
 * wird sofort gewählt und über `onCreated` gemeldet (Aufrufer ergänzt seine Raumliste).
 */
export function RoomSelect({
  rooms,
  options,
  value,
  onChange,
  label = 'Raum',
  allowCreate = false,
  onCreated,
  disabled,
  required,
  size = 'small',
}: {
  rooms: Room[];
  /** Vorberechnete Optionen (Performance bei vielen Zeilen); Standard: roomOptions(rooms). */
  options?: EntityOption[];
  value: number | '';
  onChange: (roomId: number | '') => void;
  label?: string;
  allowCreate?: boolean;
  onCreated?: (room: Room) => void;
  disabled?: boolean;
  required?: boolean;
  size?: 'small' | 'medium';
}) {
  const [createOpen, setCreateOpen] = useState(false);
  const opts = useMemo(() => options ?? roomOptions(rooms), [options, rooms]);
  return (
    <>
      <EntitySelect
        label={label}
        options={opts}
        value={value}
        onChange={onChange}
        size={size}
        disabled={disabled}
        required={required}
        placeholder="Raum suchen …"
        onCreateNew={allowCreate ? () => setCreateOpen(true) : undefined}
        createLabel="Raum anlegen"
      />
      {allowCreate && (
        <RoomCreateDialog
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          onCreated={(room) => {
            setCreateOpen(false);
            onCreated?.(room);
            onChange(room.id);
          }}
        />
      )}
    </>
  );
}

/** Eine Raumgruppe: Ports von–bis → Raum. */
export interface RoomGroup {
  from: string;
  to: string;
  roomId: number | '';
}

/** Neue Raumgruppe mit Vorbelegung des Bereichs ab dem ersten noch nicht zugeordneten Port. */
export function nextRoomGroup(groups: RoomGroup[], max: number): RoomGroup {
  const covered = new Set<number>();
  for (const g of groups) {
    const a = Number(g.from),
      b = Number(g.to);
    if (!Number.isInteger(a) || !Number.isInteger(b)) continue;
    for (let n = Math.min(a, b); n <= Math.max(a, b); n++) covered.add(n);
  }
  let first = 1;
  while (first <= max && covered.has(first)) first++;
  return { from: String(Math.min(first, max)), to: String(max), roomId: '' };
}

/** Port-Nr → Raum-ID aus den Raumgruppen (spätere Gruppen überschreiben frühere). */
export function resolveRoomGroups(groups: RoomGroup[], min: number, max: number): Map<number, number> {
  const map = new Map<number, number>();
  for (const g of groups) {
    if (g.roomId === '') continue;
    const a = Number(g.from),
      b = Number(g.to);
    if (!Number.isInteger(a) || !Number.isInteger(b)) continue;
    for (let n = Math.max(min, Math.min(a, b)); n <= Math.min(max, Math.max(a, b)); n++) map.set(n, g.roomId);
  }
  return map;
}

/**
 * Editor für Raumgruppen („Ports 1–4 → Raum 214, Ports 5–8 → Raum 215 …").
 * Meldet die Zeilen unverändert zurück; die Auflösung auf Ports macht
 * `resolveRoomGroups`.
 */
export function RoomGroupsEditor({
  groups,
  onChange,
  rooms,
  min = 1,
  max,
  allowCreate = false,
  onRoomCreated,
}: {
  groups: RoomGroup[];
  onChange: (groups: RoomGroup[]) => void;
  rooms: Room[];
  min?: number;
  max: number;
  allowCreate?: boolean;
  onRoomCreated?: (room: Room) => void;
}) {
  const opts = useMemo(() => roomOptions(rooms), [rooms]);
  const update = (i: number, fields: Partial<RoomGroup>) =>
    onChange(groups.map((g, k) => (k === i ? { ...g, ...fields } : g)));
  const assigned = resolveRoomGroups(groups, min, max).size;
  const total = Math.max(0, max - min + 1);
  return (
    <Stack spacing={1}>
      {groups.map((g, i) => (
        <Stack
          key={i}
          direction="row"
          spacing={1}
          useFlexGap
          sx={{
            alignItems: 'center',
            flexWrap: 'wrap',
          }}
        >
          <Typography variant="body2" sx={{ flexShrink: 0 }}>
            Ports
          </Typography>
          <TextField
            size="small"
            type="number"
            label="von"
            value={g.from}
            sx={{ width: 84 }}
            onChange={(e) => update(i, { from: e.target.value })}
            slotProps={{
              htmlInput: { min, max, 'aria-label': `Gruppe ${i + 1}: von Port` },
            }}
          />
          <TextField
            size="small"
            type="number"
            label="bis"
            value={g.to}
            sx={{ width: 84 }}
            onChange={(e) => update(i, { to: e.target.value })}
            slotProps={{
              htmlInput: { min, max, 'aria-label': `Gruppe ${i + 1}: bis Port` },
            }}
          />
          <Box sx={{ flex: '1 1 200px', minWidth: 180 }}>
            <RoomSelect
              rooms={rooms}
              options={opts}
              value={g.roomId}
              onChange={(roomId) => update(i, { roomId })}
              allowCreate={allowCreate}
              onCreated={onRoomCreated}
            />
          </Box>
          <Tooltip title="Gruppe entfernen">
            <IconButton
              size="small"
              aria-label={`Raumgruppe ${i + 1} entfernen`}
              onClick={() => onChange(groups.filter((_, k) => k !== i))}
            >
              <DeleteIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Stack>
      ))}
      <Stack
        direction="row"
        spacing={1}
        sx={{
          alignItems: 'center',
        }}
      >
        <Button size="small" startIcon={<AddIcon />} onClick={() => onChange([...groups, nextRoomGroup(groups, max)])}>
          Raumgruppe hinzufügen
        </Button>
        <Typography
          variant="caption"
          sx={{
            color: 'text.secondary',
          }}
        >
          {assigned} von {total} Ports mit Raum
        </Typography>
      </Stack>
    </Stack>
  );
}

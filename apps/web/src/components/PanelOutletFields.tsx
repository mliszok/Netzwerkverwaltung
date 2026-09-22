/* eslint-disable react-refresh/only-export-components -- Formular-/Hilfsfunktionen gehören fachlich zur Komponente; Fast Refresh lädt diese Datei dann vollständig neu. */
import { useEffect, useMemo, useState } from 'react';
import { Box, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import type { Outlet, Room } from '../types';
import { RoomPicker } from './RoomPicker';
import { EntitySelect } from './EntitySelect';
import { RoomGroupsEditor, RoomSelect, resolveRoomGroups, roomOptions, type RoomGroup } from './outlet/RoomSelect';

// Eine beim Patchfeld-Anlegen direkt mitgegebene Dose je Port: entweder eine neue
// (label [+ roomId]) oder eine bestehende (outletId). Port-Nr -> Dose.
export interface PanelOutletInput {
  portNumber: number;
  label?: string;
  outletId?: number;
  roomId?: number;
}

type Mode = 'none' | 'create' | 'link';
/** Raumzuordnung beim Neu-Anlegen: ein Raum für alle, Raumgruppen (Ports von–bis) oder je Port. */
export type RoomMode = 'single' | 'groups' | 'perPort';

/** Erzeugt fortlaufende Bezeichnungen: Präfix + Nummer (mit Nullen aufgefüllt). */
export function generateOutletLabels(prefix: string, start: number, count: number, padding: number): string[] {
  const out: string[] = [];
  const safe = Math.max(0, Math.min(count, 500));
  for (let i = 0; i < safe; i++) out.push(`${prefix}${String(start + i).padStart(padding, '0')}`);
  return out;
}

/**
 * Optionaler Abschnitt im Patchfeld-Anlegedialog: pro Port direkt eine Datendose
 * anlegen (Bezeichnung aus Muster, Raum für alle / je Raumgruppe / je Port) oder
 * eine bestehende verknüpfen. Zeile/Reihe N entspricht Port N. Meldet das
 * Ergebnis über `onChange`.
 */
export function PanelOutletFields({
  portCount,
  rooms,
  outlets,
  onChange,
  allowCreateRoom = false,
}: {
  portCount: number;
  rooms: Room[];
  outlets: Outlet[];
  onChange: (outlets: PanelOutletInput[]) => void;
  /** „Raum anlegen" in den Raumfeldern anbieten (Rollen mit Schreibrecht). */
  allowCreateRoom?: boolean;
}) {
  const [mode, setMode] = useState<Mode>('none');
  // Inline angelegte Räume, bis die Raumliste des Aufrufers neu geladen ist.
  const [extraRooms, setExtraRooms] = useState<Room[]>([]);
  const allRooms = useMemo(() => {
    if (extraRooms.length === 0) return rooms;
    const ids = new Set(rooms.map((r) => r.id));
    return [...rooms, ...extraRooms.filter((r) => !ids.has(r.id))];
  }, [rooms, extraRooms]);
  const roomOpts = useMemo(() => roomOptions(allRooms), [allRooms]);
  const addRoom = (room: Room) => setExtraRooms((prev) => [...prev, room]);

  // Neu-Anlegen
  const [roomMode, setRoomMode] = useState<RoomMode>('single');
  const [roomId, setRoomId] = useState('');
  const [groups, setGroups] = useState<RoomGroup[]>([]);
  const [perPortRooms, setPerPortRooms] = useState<Record<number, number>>({});
  const [prefix, setPrefix] = useState('');
  const [start, setStart] = useState('1');
  const [padding, setPadding] = useState('2');
  // Manuell editierte Liste; solange `manual` false ist, gilt die aus dem Muster erzeugte.
  const [manualText, setManualText] = useState('');
  const [manual, setManual] = useState(false);
  // Verknüpfen: Port-Nr -> Dosen-ID
  const [links, setLinks] = useState<Record<number, number>>({});

  const safePortCount = Math.max(0, Math.min(portCount || 0, 500));
  const portNumbers = useMemo(() => Array.from({ length: safePortCount }, (_, i) => i + 1), [safePortCount]);

  const generated = useMemo(
    () => generateOutletLabels(prefix, Number(start) || 0, safePortCount, Number(padding) || 0),
    [prefix, start, safePortCount, padding],
  );
  const text = manual ? manualText : generated.join('\n');
  const lines = useMemo(() => text.split('\n'), [text]);
  const setLine = (index: number, value: string) => {
    const arr = text.split('\n');
    while (arr.length <= index) arr.push('');
    arr[index] = value;
    setManual(true);
    setManualText(arr.join('\n'));
  };

  const freeOutlets = useMemo(() => outlets.filter((o) => !o.patchPanelPort), [outlets]);
  const groupMap = useMemo(() => resolveRoomGroups(groups, 1, safePortCount), [groups, safePortCount]);

  // Ergebnis nach außen melden, sobald sich etwas Relevantes ändert.
  useEffect(() => {
    let result: PanelOutletInput[] = [];
    if (mode === 'create') {
      const singleRoom = roomId ? Number(roomId) : undefined;
      const roomFor = (pn: number): number | undefined =>
        roomMode === 'single' ? singleRoom : roomMode === 'groups' ? groupMap.get(pn) : perPortRooms[pn];
      result = lines
        .map((l, i) => ({ portNumber: i + 1, label: l.trim(), roomId: roomFor(i + 1) }))
        .filter((e) => e.portNumber <= safePortCount && !!e.label);
    } else if (mode === 'link') {
      result = Object.entries(links)
        .filter(([, oid]) => !!oid)
        .map(([pn, oid]) => ({ portNumber: Number(pn), outletId: oid }));
    }
    onChange(result);
  }, [mode, lines, roomMode, roomId, groupMap, perPortRooms, links, safePortCount, onChange]);

  const labelCount = lines.slice(0, safePortCount).filter((l) => l.trim()).length;

  return (
    <Stack spacing={2}>
      <Box>
        <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
          Datendosen (optional)
        </Typography>
        <ToggleButtonGroup
          exclusive
          size="small"
          color="primary"
          value={mode}
          aria-label="Datendosen"
          onChange={(_, v) => {
            if (v) setMode(v);
          }}
        >
          <ToggleButton value="none">Keine</ToggleButton>
          <ToggleButton value="create">Neu anlegen</ToggleButton>
          <ToggleButton value="link">Verknüpfen</ToggleButton>
        </ToggleButtonGroup>
      </Box>

      {mode === 'create' && (
        <>
          <Typography
            variant="caption"
            sx={{
              color: 'text.secondary',
            }}
          >
            Je Port eine Datendose – Zeile 1 = Port 1 usw. Bezeichnungen aus dem Muster erzeugt und frei editierbar.
          </Typography>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              label="Präfix"
              value={prefix}
              placeholder="z. B. D-214-"
              fullWidth
              onChange={(e) => {
                setManual(false);
                setPrefix(e.target.value);
              }}
            />
            <TextField
              label="Start"
              type="number"
              value={start}
              sx={{ maxWidth: { sm: 110 } }}
              onChange={(e) => {
                setManual(false);
                setStart(e.target.value);
              }}
            />
            <TextField
              label="Stellen"
              type="number"
              value={padding}
              sx={{ maxWidth: { sm: 110 } }}
              onChange={(e) => {
                setManual(false);
                setPadding(e.target.value);
              }}
            />
          </Stack>

          <Box>
            <Typography variant="subtitle2" sx={{ mb: 0.5 }}>
              Raumzuordnung
            </Typography>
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
              <ToggleButton value="single">Ein Raum</ToggleButton>
              <ToggleButton value="groups">Raumgruppen</ToggleButton>
              <ToggleButton value="perPort">Je Port</ToggleButton>
            </ToggleButtonGroup>
          </Box>

          {roomMode === 'single' && (
            <RoomPicker
              rooms={allRooms}
              value={roomId}
              onChange={setRoomId}
              allowCreate={allowCreateRoom}
              onCreated={addRoom}
            />
          )}
          {roomMode === 'groups' && (
            <>
              <Typography
                variant="caption"
                sx={{
                  color: 'text.secondary',
                }}
              >
                Ports bereichsweise Räumen zuordnen, z. B. „Ports 1–4 → Raum 214". Ports ohne Gruppe erhalten keinen
                Raum.
              </Typography>
              <RoomGroupsEditor
                groups={groups}
                onChange={setGroups}
                rooms={allRooms}
                max={Math.max(1, safePortCount)}
                allowCreate={allowCreateRoom}
                onRoomCreated={addRoom}
              />
            </>
          )}

          {roomMode === 'perPort' ? (
            <Stack
              spacing={1}
              sx={{ maxHeight: 360, overflowY: 'auto', pr: 1 }}
              role="list"
              aria-label="Datendosen je Port"
            >
              {portNumbers.map((pn) => (
                <Stack
                  key={pn}
                  direction="row"
                  spacing={1}
                  role="listitem"
                  sx={{
                    alignItems: 'center',
                  }}
                >
                  <Typography variant="body2" sx={{ width: 56, flexShrink: 0 }}>
                    Port {pn}
                  </Typography>
                  <TextField
                    size="small"
                    label="Bezeichnung"
                    value={lines[pn - 1] ?? ''}
                    sx={{ flex: '1 1 140px' }}
                    onChange={(e) => setLine(pn - 1, e.target.value)}
                    slotProps={{
                      htmlInput: { 'aria-label': `Bezeichnung Port ${pn}` },
                    }}
                  />
                  <Box sx={{ flex: '1 1 180px', minWidth: 160 }}>
                    <RoomSelect
                      rooms={allRooms}
                      options={roomOpts}
                      value={perPortRooms[pn] ?? ''}
                      onChange={(id) =>
                        setPerPortRooms((m) => {
                          const next = { ...m };
                          if (id === '') delete next[pn];
                          else next[pn] = id;
                          return next;
                        })
                      }
                      allowCreate={allowCreateRoom}
                      onCreated={addRoom}
                    />
                  </Box>
                </Stack>
              ))}
            </Stack>
          ) : (
            <TextField
              value={text}
              onChange={(e) => {
                setManual(true);
                setManualText(e.target.value);
              }}
              multiline
              minRows={4}
              maxRows={14}
              fullWidth
              label="Bezeichnungen (eine je Zeile)"
              helperText={`${labelCount} von ${safePortCount} Ports mit Datendose – leere Zeilen lassen den jeweiligen Port frei`}
            />
          )}
        </>
      )}

      {mode === 'link' && (
        <>
          <Typography
            variant="caption"
            sx={{
              color: 'text.secondary',
            }}
          >
            Bestehende Datendose je Port zuordnen (bereits verbundene Datendosen werden nicht angeboten).
          </Typography>
          <Stack
            spacing={1}
            sx={{ maxHeight: 320, overflowY: 'auto', pr: 1 }}
            role="list"
            aria-label="Datendosen verknüpfen"
          >
            {portNumbers.map((pn) => {
              // Schon anderswo gewählte Dosen für diesen Port sperren (Doppelbelegung vermeiden).
              const chosenElsewhere = new Set(
                Object.entries(links)
                  .filter(([p]) => Number(p) !== pn)
                  .map(([, id]) => id),
              );
              return (
                <Box key={pn} sx={{ display: 'flex', alignItems: 'center', gap: 1 }} role="listitem">
                  <Typography variant="body2" sx={{ width: 64, flexShrink: 0 }}>
                    Port {pn}
                  </Typography>
                  <Box sx={{ flex: 1 }}>
                    <EntitySelect
                      label="Datendose"
                      value={links[pn] ?? ''}
                      onChange={(id) =>
                        setLinks((m) => {
                          const next = { ...m };
                          if (id === '') delete next[pn];
                          else next[pn] = id;
                          return next;
                        })
                      }
                      options={freeOutlets.map((o) => ({
                        id: o.id,
                        label: o.label,
                        group: o.room?.name ?? 'Ohne Raum',
                        disabled: chosenElsewhere.has(o.id),
                      }))}
                    />
                  </Box>
                </Box>
              );
            })}
          </Stack>
        </>
      )}
    </Stack>
  );
}

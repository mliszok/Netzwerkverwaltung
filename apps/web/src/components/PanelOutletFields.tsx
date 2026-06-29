import { useEffect, useMemo, useState } from 'react';
import { Box, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import type { Outlet, Room } from '../types';
import { RoomPicker } from './RoomPicker';
import { EntitySelect } from './EntitySelect';

// Eine beim Patchfeld-Anlegen direkt mitgegebene Dose je Port: entweder eine neue
// (label [+ roomId]) oder eine bestehende (outletId). Port-Nr -> Dose.
export interface PanelOutletInput {
  portNumber: number;
  label?: string;
  outletId?: number;
  roomId?: number;
}

type Mode = 'none' | 'create' | 'link';

/** Erzeugt fortlaufende Bezeichnungen: Präfix + Nummer (mit Nullen aufgefüllt). */
function generateLabels(prefix: string, start: number, count: number, padding: number): string[] {
  const out: string[] = [];
  const safe = Math.max(0, Math.min(count, 500));
  for (let i = 0; i < safe; i++) out.push(`${prefix}${String(start + i).padStart(padding, '0')}`);
  return out;
}

/**
 * Optionaler Abschnitt im Patchfeld-Anlegedialog: pro Port direkt eine Datendose
 * anlegen (gleiche Beschriftung wie der Port) oder eine bestehende verknüpfen.
 * Zeile/Reihe N entspricht Port N. Meldet das Ergebnis über `onChange`.
 */
export function PanelOutletFields({ portCount, rooms, outlets, onChange }: {
  portCount: number;
  rooms: Room[];
  outlets: Outlet[];
  onChange: (outlets: PanelOutletInput[]) => void;
}) {
  const [mode, setMode] = useState<Mode>('none');
  // Neu-Anlegen
  const [roomId, setRoomId] = useState('');
  const [prefix, setPrefix] = useState('');
  const [start, setStart] = useState('1');
  const [padding, setPadding] = useState('2');
  const [text, setText] = useState('');
  const [manual, setManual] = useState(false);
  // Verknüpfen: Port-Nr -> Dosen-ID
  const [links, setLinks] = useState<Record<number, number>>({});

  const safePortCount = Math.max(0, Math.min(portCount || 0, 500));

  const generated = useMemo(
    () => generateLabels(prefix, Number(start) || 0, safePortCount, Number(padding) || 0),
    [prefix, start, safePortCount, padding],
  );
  useEffect(() => { if (!manual) setText(generated.join('\n')); }, [generated, manual]);

  const freeOutlets = useMemo(() => outlets.filter((o) => !o.patchPanelPort), [outlets]);

  // Ergebnis nach außen melden, sobald sich etwas Relevantes ändert.
  useEffect(() => {
    let result: PanelOutletInput[] = [];
    if (mode === 'create') {
      const rid = roomId ? Number(roomId) : undefined;
      result = text.split('\n')
        .map((l, i) => ({ portNumber: i + 1, label: l.trim(), roomId: rid }))
        .filter((e) => e.portNumber <= safePortCount && !!e.label);
    } else if (mode === 'link') {
      result = Object.entries(links)
        .filter(([, oid]) => !!oid)
        .map(([pn, oid]) => ({ portNumber: Number(pn), outletId: oid }));
    }
    onChange(result);
  }, [mode, text, roomId, links, safePortCount, onChange]);

  return (
    <Stack spacing={2}>
      <Box>
        <Typography variant="subtitle2" sx={{ mb: 0.5 }}>Datendosen (optional)</Typography>
        <ToggleButtonGroup exclusive size="small" color="primary" value={mode}
          onChange={(_, v) => { if (v) setMode(v); }}>
          <ToggleButton value="none">Keine</ToggleButton>
          <ToggleButton value="create">Neu anlegen</ToggleButton>
          <ToggleButton value="link">Verknüpfen</ToggleButton>
        </ToggleButtonGroup>
      </Box>

      {mode === 'create' && (
        <>
          <Typography variant="caption" color="text.secondary">
            Je Port eine Dose – Zeile 1 = Port 1 usw. Aus dem Muster erzeugt und frei editierbar.
          </Typography>
          <RoomPicker rooms={rooms} value={roomId} onChange={setRoomId} />
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField label="Präfix" value={prefix} placeholder="z. B. D-214-" fullWidth
              onChange={(e) => { setManual(false); setPrefix(e.target.value); }} />
            <TextField label="Start" type="number" value={start} sx={{ maxWidth: { sm: 110 } }}
              onChange={(e) => { setManual(false); setStart(e.target.value); }} />
            <TextField label="Stellen" type="number" value={padding} sx={{ maxWidth: { sm: 110 } }}
              onChange={(e) => { setManual(false); setPadding(e.target.value); }} />
          </Stack>
          <TextField value={text} onChange={(e) => { setManual(true); setText(e.target.value); }}
            multiline minRows={4} maxRows={14} fullWidth
            helperText={`${safePortCount} Ports – leere Zeilen lassen den jeweiligen Port frei`} />
        </>
      )}

      {mode === 'link' && (
        <>
          <Typography variant="caption" color="text.secondary">
            Bestehende Dose je Port zuordnen (bereits verbundene Dosen werden nicht angeboten).
          </Typography>
          <Stack spacing={1} sx={{ maxHeight: 320, overflowY: 'auto', pr: 1 }}>
            {Array.from({ length: safePortCount }, (_, i) => i + 1).map((pn) => {
              // Schon anderswo gewählte Dosen für diesen Port sperren (Doppelbelegung vermeiden).
              const chosenElsewhere = new Set(
                Object.entries(links).filter(([p]) => Number(p) !== pn).map(([, id]) => id),
              );
              return (
                <Box key={pn} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <Typography variant="body2" sx={{ width: 64, flexShrink: 0 }}>Port {pn}</Typography>
                  <Box sx={{ flex: 1 }}>
                    <EntitySelect
                      label="Dose"
                      value={links[pn] ?? ''}
                      onChange={(id) => setLinks((m) => {
                        const next = { ...m };
                        if (id === '') delete next[pn]; else next[pn] = id;
                        return next;
                      })}
                      options={freeOutlets.map((o) => ({
                        id: o.id, label: o.label, group: o.room?.name ?? 'Ohne Raum',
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

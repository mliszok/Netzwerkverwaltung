import { useEffect, useMemo, useState } from 'react';
import { Box, Button, Stack, TextField, Typography } from '@mui/material';
import type { Room } from '../types';
import { RoomPicker } from './RoomPicker';

export interface BulkOutletData {
  roomId: string;
  description: string;
  labels: string[];
}

/** Erzeugt fortlaufende Bezeichnungen: Präfix + Nummer (mit Nullen aufgefüllt). */
function generateLabels(prefix: string, start: number, count: number, padding: number): string[] {
  const out: string[] = [];
  const safeCount = Math.max(0, Math.min(count, 500));
  for (let i = 0; i < safeCount; i++) {
    out.push(`${prefix}${String(start + i).padStart(padding, '0')}`);
  }
  return out;
}

/**
 * Eingabefelder für das Anlegen mehrerer Datendosen in einem Raum: Muster-
 * Generator (Präfix/Start/Anzahl/Stellen) mit live erzeugter, aber frei
 * editierbarer Bezeichnungsliste. Meldet den aktuellen Stand über `onChange`.
 */
export function BulkOutletFields({
  rooms,
  onChange,
  allowCreateRoom = false,
  initialRoomId = '',
}: {
  rooms: Room[];
  onChange: (data: BulkOutletData) => void;
  /** „Raum anlegen" im RoomPicker anbieten (Rollen mit Schreibrecht). */
  allowCreateRoom?: boolean;
  /** Vorbelegter Raum (z. B. aus `?roomId=`). */
  initialRoomId?: string;
}) {
  const [roomId, setRoomId] = useState(initialRoomId);
  const [description, setDescription] = useState('');
  const [prefix, setPrefix] = useState('');
  const [start, setStart] = useState('1');
  const [count, setCount] = useState('2');
  const [padding, setPadding] = useState('2');
  // Manuell editierte Liste; solange `manual` false ist, gilt die aus dem Muster erzeugte.
  const [manualText, setManualText] = useState('');
  const [manual, setManual] = useState(false);

  const generated = useMemo(
    () => generateLabels(prefix, Number(start) || 0, Number(count) || 0, Number(padding) || 0),
    [prefix, start, count, padding],
  );

  const text = manual ? manualText : generated.join('\n');

  const labels = useMemo(
    () =>
      text
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean),
    [text],
  );

  useEffect(() => {
    onChange({ roomId, description, labels });
  }, [roomId, description, labels, onChange]);

  const fromPattern = () => {
    setManual(false);
  };

  return (
    <Stack spacing={2}>
      <RoomPicker rooms={rooms} value={roomId} onChange={setRoomId} allowCreate={allowCreateRoom} required />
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
          label="Anzahl"
          type="number"
          value={count}
          sx={{ maxWidth: { sm: 110 } }}
          onChange={(e) => {
            setManual(false);
            setCount(e.target.value);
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
      <TextField
        label="Beschreibung (für alle, optional)"
        value={description}
        fullWidth
        onChange={(e) => setDescription(e.target.value)}
      />
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Typography variant="subtitle2">Bezeichnungen ({labels.length})</Typography>
        {manual && (
          <Button size="small" onClick={fromPattern}>
            Neu aus Muster
          </Button>
        )}
      </Box>
      <TextField
        value={text}
        onChange={(e) => {
          setManual(true);
          setManualText(e.target.value);
        }}
        multiline
        minRows={4}
        maxRows={12}
        fullWidth
        helperText="Eine Bezeichnung pro Zeile – aus dem Muster erzeugt und frei editierbar"
        slotProps={{
          htmlInput: { 'aria-label': 'Bezeichnungen, eine je Zeile' },
        }}
      />
    </Stack>
  );
}

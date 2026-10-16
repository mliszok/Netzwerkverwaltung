import { useState, type KeyboardEvent } from 'react';
import { Box, Button, Stack, TextField, Typography } from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import type { Port } from '../../types';
import { isSfpPort, parsePortRange, portNumber } from './portUtils';
import { portConnection } from '../../lib/connectionStatus';

export interface PortSelectionBarProps {
  /** Ports in Anzeige-Reihenfolge. */
  ports: Port[];
  selected: ReadonlySet<number>;
  onChange: (next: Set<number>) => void;
  /** Öffnet den Sammelaktions-Dialog. */
  onBulk: () => void;
  disabled?: boolean;
}

/**
 * Werkzeugleiste der Mehrfachauswahl: Bereichseingabe („1-24, 30"), Auswahl nach
 * Status (ergänzt die aktuelle Auswahl), Umkehren/Aufheben und die Sammelaktion.
 * Shift-Klick auf Kacheln wählt Bereiche direkt im Raster.
 */
export function PortSelectionBar({ ports, selected, onChange, onBulk, disabled = false }: PortSelectionBarProps) {
  const [range, setRange] = useState('');
  const [rangeHint, setRangeHint] = useState<string>();

  const add = (ids: number[]) => onChange(new Set([...selected, ...ids]));

  const applyRange = () => {
    const numbers = parsePortRange(range);
    if (numbers.length === 0) {
      setRangeHint('Bitte Portnummern angeben, z. B. „1-24, 30".');
      return;
    }
    const wanted = new Set(numbers);
    const hits = ports.filter((p) => {
      const n = portNumber(p);
      return n != null && wanted.has(n);
    });
    if (hits.length === 0) {
      setRangeHint('Keine Ports mit diesen Nummern gefunden.');
      return;
    }
    setRangeHint(hits.length < numbers.length ? `${hits.length} von ${numbers.length} Nummern gefunden.` : undefined);
    add(hits.map((p) => p.id));
    setRange('');
  };
  const onRangeKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      applyRange();
    }
  };

  const selectWhere = (pred: (p: Port) => boolean) => add(ports.filter(pred).map((p) => p.id));
  const invert = () => onChange(new Set(ports.filter((p) => !selected.has(p.id)).map((p) => p.id)));

  const has = (pred: (p: Port) => boolean) => ports.some(pred);

  return (
    <Stack spacing={1} sx={{ mb: 1.5, displayPrint: 'none' }} role="toolbar" aria-label="Mehrfachauswahl">
      <Stack
        direction="row"
        spacing={1}
        useFlexGap
        sx={{
          alignItems: 'center',
          flexWrap: 'wrap',
          rowGap: 1,
        }}
      >
        <Typography variant="body2" sx={{ fontWeight: 600, minWidth: 130 }} aria-live="polite">
          {selected.size} {selected.size === 1 ? 'Port' : 'Ports'} ausgewählt
        </Typography>
        <TextField
          size="small"
          label="Ports (Bereich)"
          placeholder="z. B. 1-24, 30"
          value={range}
          onChange={(e) => {
            setRange(e.target.value);
            setRangeHint(undefined);
          }}
          onKeyDown={onRangeKey}
          error={!!rangeHint && rangeHint.startsWith('Bitte')}
          helperText={rangeHint}
          sx={{ width: 190 }}
          slotProps={{
            htmlInput: { 'aria-label': 'Portnummern-Bereich, z. B. 1-24, 30' },
          }}
        />
        <Button size="small" variant="outlined" onClick={applyRange} disabled={disabled || !range.trim()}>
          Hinzufügen
        </Button>
        <Box sx={{ flex: '1 1 8px' }} />
        <Button
          size="small"
          variant="contained"
          startIcon={<EditIcon />}
          disabled={disabled || selected.size === 0}
          onClick={onBulk}
        >
          {selected.size > 0 ? `${selected.size} Ports bearbeiten …` : 'Ports bearbeiten …'}
        </Button>
      </Stack>
      <Stack
        direction="row"
        spacing={1}
        useFlexGap
        sx={{
          alignItems: 'center',
          flexWrap: 'wrap',
          rowGap: 1,
        }}
      >
        <Typography
          variant="caption"
          sx={{
            color: 'text.secondary',
          }}
        >
          Auswählen:
        </Typography>
        <Button
          size="small"
          disabled={disabled || !has((p) => portConnection(p).state === 'FREE')}
          onClick={() => selectWhere((p) => portConnection(p).state === 'FREE')}
        >
          Alle freien
        </Button>
        <Button
          size="small"
          disabled={disabled || !has((p) => portConnection(p).state === 'CONNECTED')}
          onClick={() => selectWhere((p) => portConnection(p).state === 'CONNECTED')}
        >
          Alle mit Endgerät
        </Button>
        <Button
          size="small"
          disabled={disabled || !has((p) => portConnection(p).state === 'UPLINK')}
          onClick={() => selectWhere((p) => portConnection(p).state === 'UPLINK')}
        >
          Alle Trunk/Uplink
        </Button>
        {has(isSfpPort) && (
          <Button size="small" disabled={disabled} onClick={() => selectWhere(isSfpPort)}>
            Alle SFP
          </Button>
        )}
        <Button size="small" disabled={disabled} onClick={() => selectWhere(() => true)}>
          Alle
        </Button>
        <Button size="small" disabled={disabled} onClick={invert}>
          Auswahl umkehren
        </Button>
        <Button size="small" disabled={disabled || selected.size === 0} onClick={() => onChange(new Set())}>
          Auswahl aufheben
        </Button>
        <Typography
          variant="caption"
          sx={{
            color: 'text.secondary',
            ml: 'auto',
          }}
        >
          Tipp: Shift-Klick wählt einen Bereich, Strg-Klick einzelne Ports.
        </Typography>
      </Stack>
    </Stack>
  );
}

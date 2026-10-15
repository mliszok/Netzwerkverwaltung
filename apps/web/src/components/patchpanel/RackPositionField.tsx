/* eslint-disable react-refresh/only-export-components -- Formular-/Hilfsfunktionen gehören fachlich zur Komponente; Fast Refresh lädt diese Datei dann vollständig neu. */
import { useEffect, useMemo, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MenuItem, TextField } from '@mui/material';
import { api } from '../../api/client';

/** Antwort von GET /racks/:id/free-slots (lokal, bis types.ts erweitert ist). */
export interface FreeSlot {
  position: number;
  units: number;
}

/** Query-Key der freien HE-Blöcke eines Racks. */
export const freeSlotsKey = (rackId: number | null, units: number) => ['rack-free-slots', rackId, units] as const;

/**
 * Rack-Position (HE) als Auswahl der freien Startpositionen: Über
 * `GET /racks/:id/free-slots?units=N` werden nur Positionen angeboten, an denen
 * ein Objekt mit N HE passt. Beim Bearbeiten bleibt die aktuelle Position wählbar
 * (sie ist im Rack ja durch das Objekt selbst belegt). Ohne Rack ist das Feld
 * deaktiviert; bei Ladefehler fällt es auf eine freie Zahleneingabe zurück.
 */
export function RackPositionField({
  rackId,
  units,
  value,
  onChange,
  currentPosition,
  disabled = false,
  label = 'Position (HE)',
  suggest = false,
}: {
  rackId: number | null;
  /** Höhe des Objekts in HE (bestimmt die passenden Startpositionen). */
  units: number;
  value: string;
  onChange: (v: string) => void;
  /** Aktuelle Position beim Bearbeiten (bleibt wählbar). */
  currentPosition?: number | null;
  disabled?: boolean;
  label?: string;
  /** Beim neuen Einbau einmal je Rack/Bauhöhe die höchste freie Startposition vorschlagen. */
  suggest?: boolean;
}) {
  const safeUnits = Number.isInteger(units) && units > 0 ? units : 1;
  const q = useQuery({
    queryKey: freeSlotsKey(rackId, safeUnits),
    queryFn: async () =>
      (await api.get<FreeSlot[]>(`/racks/${rackId}/free-slots`, { params: { units: safeUnits } })).data,
    enabled: rackId != null && !disabled,
  });

  const positions = useMemo(() => {
    const set = new Set<number>();
    for (const b of q.data ?? []) {
      for (let p = b.position; p <= b.position + b.units - safeUnits; p++) set.add(p);
    }
    if (currentPosition != null) set.add(currentPosition);
    return [...set].sort((a, b) => a - b);
  }, [q.data, safeUnits, currentPosition]);
  const suggested = useRef('');
  useEffect(() => {
    const key = `${rackId}:${safeUnits}`;
    if (!suggest || !q.isSuccess || suggested.current === key) return;
    suggested.current = key;
    if (!value && positions.length) onChange(String(positions[positions.length - 1]));
  }, [suggest, q.isSuccess, rackId, safeUnits, value, positions, onChange]);

  if (rackId == null) {
    return <TextField label={label} value="" fullWidth disabled helperText="Zuerst ein Rack wählen" />;
  }
  if (q.isError) {
    return (
      <TextField
        label={label}
        type="number"
        value={value}
        fullWidth
        disabled={disabled}
        helperText="Freie Positionen konnten nicht geladen werden"
        onChange={(e) => onChange(e.target.value)}
        slotProps={{
          htmlInput: { min: 1 },
        }}
      />
    );
  }
  // Ein unbekannter Wert (z. B. bei noch ladender Liste) bleibt als Option sichtbar.
  const known = value !== '' && positions.includes(Number(value));
  return (
    <TextField
      select
      label={label}
      value={value}
      fullWidth
      disabled={disabled}
      helperText={
        q.isLoading
          ? 'Freie Positionen werden geladen …'
          : positions.length === 0
            ? `Kein freier Block mit ${safeUnits} HE`
            : `${positions.length} freie Startposition(en) für ${safeUnits} HE`
      }
      onChange={(e) => onChange(e.target.value)}
    >
      <MenuItem value="">— keine (nicht montiert) —</MenuItem>
      {!known && value !== '' && <MenuItem value={value}>HE {value}</MenuItem>}
      {positions.map((p) => (
        <MenuItem key={p} value={String(p)}>
          HE {p}
          {currentPosition === p ? ' (aktuell)' : ''}
        </MenuItem>
      ))}
    </TextField>
  );
}

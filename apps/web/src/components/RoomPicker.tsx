import { useMemo, useState } from 'react';
import { MenuItem, Stack, TextField } from '@mui/material';
import type { Room } from '../types';

/**
 * Kaskadierende Raumauswahl: Standort → Gebäude → Etage → Raum.
 * Die Optionen werden aus der übergebenen Raumliste abgeleitet (jeder Raum
 * trägt seine Standort-Kette über `floor.building.site`). Nach außen wird nur
 * die gewählte `roomId` (als String, '' = keiner) gemeldet.
 *
 * Hinweis: Die oberen Ebenen werden beim Mounten aus dem aktuellen Raum
 * vorbelegt – der FormDialog hängt seinen Inhalt beim Schließen aus, daher
 * mountet die Komponente bei jedem Öffnen neu (Bearbeiten = Kette vorausgefüllt).
 */
export function RoomPicker({ rooms, value, onChange }: {
  rooms: Room[];
  value: string;
  onChange: (roomId: string) => void;
}) {
  const current = rooms.find((r) => String(r.id) === value);
  const [siteId, setSiteId] = useState(current?.floor?.building?.site ? String(current.floor.building.site.id) : '');
  const [buildingId, setBuildingId] = useState(current?.floor?.building ? String(current.floor.building.id) : '');
  const [floorId, setFloorId] = useState(current?.floor ? String(current.floor.id) : '');

  const sites = useMemo(() => {
    const m = new Map<number, { name: string; sortOrder: number }>();
    for (const r of rooms) {
      const s = r.floor?.building?.site;
      if (s) m.set(s.id, { name: s.name, sortOrder: s.sortOrder ?? 0 });
    }
    // Wie auf der Standorte-Seite: manuelle Reihenfolge (sortOrder), dann Name.
    return [...m].map(([id, v]) => ({ id, name: v.name, sortOrder: v.sortOrder }))
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  }, [rooms]);

  const buildings = useMemo(() => {
    if (!siteId) return [];
    const m = new Map<number, string>();
    for (const r of rooms) {
      const b = r.floor?.building;
      if (b && String(b.siteId) === siteId) m.set(b.id, b.name);
    }
    return [...m].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [rooms, siteId]);

  const floors = useMemo(() => {
    if (!buildingId) return [];
    const m = new Map<number, { name: string; level: number | null }>();
    for (const r of rooms) {
      const f = r.floor;
      if (f && String(f.buildingId) === buildingId) m.set(f.id, { name: f.name, level: f.level ?? null });
    }
    // Reihenfolge wie im Standort-Baum: nach Ebene (level), dann Name.
    return [...m].map(([id, v]) => ({ id, name: v.name, level: v.level }))
      .sort((a, b) => {
        if (a.level == null && b.level == null) return a.name.localeCompare(b.name);
        if (a.level == null) return 1;
        if (b.level == null) return -1;
        return a.level - b.level || a.name.localeCompare(b.name);
      });
  }, [rooms, buildingId]);

  const floorRooms = useMemo(() => {
    if (!floorId) return [];
    return rooms
      .filter((r) => String(r.floorId) === floorId)
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [rooms, floorId]);

  return (
    <Stack spacing={2}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
        <TextField
          select label="Standort" value={siteId} fullWidth
          onChange={(e) => { setSiteId(e.target.value); setBuildingId(''); setFloorId(''); onChange(''); }}
        >
          <MenuItem value="">— keiner —</MenuItem>
          {sites.map((s) => <MenuItem key={s.id} value={String(s.id)}>{s.name}</MenuItem>)}
        </TextField>
        <TextField
          select label="Gebäude" value={buildingId} fullWidth disabled={!siteId}
          onChange={(e) => { setBuildingId(e.target.value); setFloorId(''); onChange(''); }}
        >
          <MenuItem value="">— keines —</MenuItem>
          {buildings.map((b) => <MenuItem key={b.id} value={String(b.id)}>{b.name}</MenuItem>)}
        </TextField>
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
        <TextField
          select label="Etage" value={floorId} fullWidth disabled={!buildingId}
          onChange={(e) => { setFloorId(e.target.value); onChange(''); }}
        >
          <MenuItem value="">— keine —</MenuItem>
          {floors.map((f) => <MenuItem key={f.id} value={String(f.id)}>{f.name}</MenuItem>)}
        </TextField>
        <TextField
          select label="Raum" value={value} fullWidth disabled={!floorId}
          onChange={(e) => onChange(e.target.value)}
        >
          <MenuItem value="">— keiner —</MenuItem>
          {floorRooms.map((r) => <MenuItem key={r.id} value={String(r.id)}>{r.name}</MenuItem>)}
        </TextField>
      </Stack>
    </Stack>
  );
}

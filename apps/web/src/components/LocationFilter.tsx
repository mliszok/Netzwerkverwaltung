import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MenuItem, TextField } from '@mui/material';
import { api } from '../api/client';
import type { Site } from '../types';

/**
 * Standort-Filter mit Persistenz in localStorage (analog zum Mandanten-Umschalter).
 * `null` = „Alle Standorte". Jede Seite nutzt einen eigenen `storageKey`.
 */
export function useSiteFilter(storageKey: string) {
  const [siteId, setSiteIdState] = useState<number | null>(() => {
    const raw = localStorage.getItem(storageKey);
    return raw ? Number(raw) : null;
  });
  const setSiteId = (v: number | null) => {
    setSiteIdState(v);
    if (v == null) localStorage.removeItem(storageKey);
    else localStorage.setItem(storageKey, String(v));
  };
  return { siteId, setSiteId };
}

/** Dropdown zur Auswahl des Standorts. Quelle: GET /sites (gleicher Query-Cache wie die Standortseite). */
export function LocationFilter({
  siteId,
  onChange,
  label = 'Standort',
}: {
  siteId: number | null;
  onChange: (v: number | null) => void;
  label?: string;
}) {
  const { data: sites } = useQuery({
    queryKey: ['sites'],
    queryFn: async () => (await api.get<Site[]>('/sites')).data,
  });
  return (
    <TextField
      select
      size="small"
      label={label}
      value={siteId == null ? '' : String(siteId)}
      onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
      sx={{ minWidth: 220 }}
    >
      <MenuItem value="">Alle Standorte</MenuItem>
      {sites?.map((s) => (
        <MenuItem key={s.id} value={String(s.id)}>{s.name}</MenuItem>
      ))}
    </TextField>
  );
}

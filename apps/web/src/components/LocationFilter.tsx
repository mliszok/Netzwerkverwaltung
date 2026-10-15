/* eslint-disable react-refresh/only-export-components -- Formular-/Hilfsfunktionen gehören fachlich zur Komponente; Fast Refresh lädt diese Datei dann vollständig neu. */
import { useCallback, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MenuItem, TextField } from '@mui/material';
import { useSites } from '../api/queries';
import { usePersistentState } from '../lib/usePersistentState';

const PARAM = 'site';

/**
 * Standort-Filter mit URL als Quelle (`?site=<id>`, teilbar/verlinkbar) und
 * localStorage als Vorgabe beim ersten Aufruf ohne Parameter (analog zum
 * Mandanten-Umschalter). `null` = „Alle Standorte". Jede Seite nutzt einen
 * eigenen `storageKey` (Präfix `nv_filter_`, wird beim Login zurückgesetzt).
 */
export function useSiteFilter(storageKey: string) {
  const [params, setParams] = useSearchParams();
  const [stored, setStored] = usePersistentState<number | null>(storageKey, null);

  const raw = params.get(PARAM);
  const fromUrl = raw == null ? (params.has('filters') ? null : undefined) : raw === '' || !Number.isSafeInteger(Number(raw)) || Number(raw) <= 0 ? null : Number(raw);
  const siteId = fromUrl !== undefined ? fromUrl : stored;

  // Gespeicherte Vorgabe beim Einstieg ohne Parameter in die URL übernehmen.
  useEffect(() => {
    if (fromUrl === undefined && stored != null) {
      setParams(
        () => {
          const p = new URLSearchParams(window.location.search);
          p.set(PARAM, String(stored));
          return p;
        },
        { replace: true },
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setSiteId = useCallback(
    (v: number | null) => {
      setStored(v);
      setParams(
        () => {
          const p = new URLSearchParams(window.location.search);
          p.set(PARAM, v == null ? '' : String(v));
          return p;
        },
        { replace: false },
      );
    },
    [setStored, setParams],
  );

  return { siteId, setSiteId };
}

/** Dropdown zur Auswahl des Standorts. Quelle: GET /sites (gleicher Query-Cache wie die Standortseite). */
export function LocationFilter({
  siteId,
  onChange,
  label = 'Standort',
  includeAll = true,
  allLabel = 'Alle Standorte',
  helperText,
}: {
  siteId: number | null;
  onChange: (v: number | null) => void;
  label?: string;
  /** „Alle Standorte"-Option anbieten (Standard). Bei `false` ist eine konkrete Auswahl erforderlich. */
  includeAll?: boolean;
  allLabel?: string;
  helperText?: string;
}) {
  const { data: sites } = useSites();
  return (
    <TextField
      select
      size="small"
      label={label}
      value={siteId == null ? '' : String(siteId)}
      onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
      sx={{ minWidth: 220 }}
      helperText={helperText}
      slotProps={{
        select: { displayEmpty: true },
        inputLabel: { shrink: true },
      }}
    >
      {includeAll ? (
        <MenuItem value="">{allLabel}</MenuItem>
      ) : (
        <MenuItem value="" disabled>
          <em>— bitte wählen —</em>
        </MenuItem>
      )}
      {sites?.map((s) => (
        <MenuItem key={s.id} value={String(s.id)}>
          {s.name}
        </MenuItem>
      ))}
    </TextField>
  );
}

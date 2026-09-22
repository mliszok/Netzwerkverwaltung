/* eslint-disable react-refresh/only-export-components -- Formular-/Hilfsfunktionen gehören fachlich zur Komponente; Fast Refresh lädt diese Datei dann vollständig neu. */
import { IconButton, InputAdornment, TextField, type SxProps, type Theme } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import ClearIcon from '@mui/icons-material/Clear';

/**
 * Kompaktes Freitext-Suchfeld für Tabellen-Filter (mit Lösch-Knopf).
 * Aufrufer sollten den Wert mit `useDeferredValue` filtern, damit das Tippen
 * bei großen Tabellen flüssig bleibt.
 */
export function TableSearch({
  value,
  onChange,
  placeholder,
  label = 'Suche',
  autoFocus,
  sx,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  /** Zugängliche Bezeichnung (aria-label), Standard „Suche". */
  label?: string;
  autoFocus?: boolean;
  sx?: SxProps<Theme>;
}) {
  return (
    <TextField
      size="small"
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder ?? 'Suchen…'}
      // eslint-disable-next-line jsx-a11y/no-autofocus -- gewollt: Opt-in über Prop, nur für reine Suchseiten
      autoFocus={autoFocus}
      sx={{ minWidth: 220, ...sx }}
      slotProps={{
        input: {
          startAdornment: (
            <InputAdornment position="start">
              <SearchIcon fontSize="small" color="disabled" />
            </InputAdornment>
          ),
          endAdornment: value ? (
            <InputAdornment position="end">
              <IconButton size="small" edge="end" onClick={() => onChange('')} aria-label="Suche löschen">
                <ClearIcon fontSize="small" />
              </IconButton>
            </InputAdornment>
          ) : null,
        },

        htmlInput: { 'aria-label': label, autoComplete: 'off' },
      }}
    />
  );
}

/** True, wenn alle Suchbegriffe (Leerzeichen-getrennt) in einem der Felder vorkommen. */
export function matchesSearch(query: string, fields: (string | null | undefined)[]): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = fields.filter(Boolean).join(' ').toLowerCase();
  return q.split(/\s+/).every((term) => hay.includes(term));
}

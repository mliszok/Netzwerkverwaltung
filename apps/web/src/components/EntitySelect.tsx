import { useMemo } from 'react';
import { Autocomplete, Box, TextField, Typography, useMediaQuery } from '@mui/material';

export interface EntityOption {
  id: number;
  label: string; // Haupttext (z.B. Dosen-Bezeichnung)
  group?: string; // Gruppenüberschrift (z.B. Raum/Standort) für groupBy
  sub?: string; // Sekundärzeile (z.B. Raum, IP)
  color?: string; // optionaler Farb-Swatch (z.B. VLAN/Kategorie)
  disabled?: boolean; // ausgegraut (z.B. bereits belegt)
}

// Natürliche Sortierung: "Port 2" vor "Port 10".
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/**
 * Durchsuchbares Auswahlfeld (MUI Autocomplete) als Ersatz für lange, flache
 * `Select`-Listen: Tippsuche, natürliche Sortierung, optionale Gruppierung
 * (`group`), Sekundärtext und Farb-Swatch. Nach außen wird nur die `id`
 * gemeldet ('' = nichts gewählt).
 */
export function EntitySelect({
  label, options, value, onChange, size = 'small', fullWidth = true, disabled, placeholder,
}: {
  label: string;
  options: EntityOption[];
  value: number | '';
  onChange: (id: number | '') => void;
  size?: 'small' | 'medium';
  fullWidth?: boolean;
  disabled?: boolean;
  placeholder?: string;
}) {
  const touchDropdown = useMediaQuery('(pointer: coarse)');
  const grouped = options.some((o) => o.group);
  const sorted = useMemo(() => {
    const arr = [...options];
    arr.sort((a, b) =>
      (grouped ? collator.compare(a.group ?? '', b.group ?? '') : 0) || collator.compare(a.label, b.label));
    return arr;
  }, [options, grouped]);

  const selected = sorted.find((o) => o.id === value) ?? null;

  return (
    <Autocomplete
      size={size}
      fullWidth={fullWidth}
      disabled={disabled}
      options={sorted}
      value={selected}
      onChange={(_, v) => onChange(v ? v.id : '')}
      groupBy={grouped ? (o) => o.group ?? '—' : undefined}
      getOptionLabel={(o) => o.label}
      getOptionDisabled={(o) => !!o.disabled}
      isOptionEqualToValue={(o, v) => o.id === v.id}
      noOptionsText="Keine Treffer"
      renderInput={(params) => (
        <TextField
          {...params}
          label={label}
          placeholder={placeholder}
          inputProps={{ ...params.inputProps, readOnly: touchDropdown }}
        />
      )}
      renderOption={(props, o) => {
        const { key: _key, ...rest } = props as typeof props & { key?: string };
        return (
          <Box component="li" key={o.id} {...rest} sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
            {o.color && (
              <Box sx={{ width: 12, height: 12, borderRadius: '3px', bgcolor: o.color, flexShrink: 0 }} />
            )}
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="body2" noWrap>{o.label}</Typography>
              {o.sub && <Typography variant="caption" color="text.secondary" noWrap display="block">{o.sub}</Typography>}
            </Box>
          </Box>
        );
      }}
    />
  );
}

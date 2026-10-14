import { useMemo } from 'react';
import { Autocomplete, Box, ListSubheader, TextField, Typography, createFilterOptions } from '@mui/material';
import type { Rack } from '../types';
import { useTouchSelection } from '../lib/useTouchSelection';

interface RackOption {
  id: string;
  label: string;
  group: string;
  site: string;
  location: string;
  order: number;
}
const WITHOUT_RACK: RackOption = { id: '', label: 'Ohne Rackzuordnung', group: 'empty', site: '', location: '', order: 0 };
const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });
const filterOptions = createFilterOptions<RackOption>({ stringify: option => [option.label, option.site, option.location].join(' ') });

/** Durchsuchbare Rackauswahl mit Standortgruppen und vollständigem Raumpfad. */
export function RackSelect({ racks, value, onChange, loading, error, disabled }: {
  racks: Rack[];
  value: string;
  onChange: (id: string) => void;
  loading?: boolean;
  error?: string;
  disabled?: boolean;
}) {
  const touch = useTouchSelection();
  const options = useMemo(() => {
    const choices = racks.map((rack): RackOption => {
      const room = rack.room, building = room?.floor?.building, site = building?.site;
      return {
        id: String(rack.id), label: rack.name,
        group: site ? `site-${site.id}` : 'unassigned', site: site?.name ?? 'Nicht zugeordnet',
        location: [building ? `Gebäude ${building.name}` : '', room?.floor?.name, room?.name].filter(Boolean).join(' · ') || 'Ohne Raumzuordnung',
        order: site?.sortOrder ?? 0,
      };
    });
    choices.sort((a, b) => {
      if (a.group !== b.group) {
        if (a.group === 'unassigned') return 1;
        if (b.group === 'unassigned') return -1;
        return a.order - b.order || collator.compare(a.site, b.site) || collator.compare(a.group, b.group);
      }
      return collator.compare(a.label, b.label) || collator.compare(a.location, b.location) || collator.compare(a.id, b.id);
    });
    return [WITHOUT_RACK, ...choices];
  }, [racks]);
  const selected = options.find(option => option.id === value) ?? null;
  const groups = new Map(options.map(option => [option.group, option.site]));
  return (
    <Autocomplete
      {...touch.selectionProps}
      disabled={disabled}
      fullWidth
      sx={{ minWidth: 0, flex: 1, '@media (any-pointer: coarse)': { '& .MuiAutocomplete-clearIndicator': { visibility: 'visible' } } }}
      options={options}
      value={selected}
      onChange={(_, option) => onChange(option?.id ?? '')}
      getOptionLabel={option => option.label}
      isOptionEqualToValue={(option, current) => option.id === current.id}
      getOptionKey={option => option.id || 'without-rack'}
      filterOptions={filterOptions}
      groupBy={option => option.group}
      selectOnFocus
      openOnFocus
      disableClearable={value === ''}
      loading={loading}
      loadingText="Racks werden geladen …"
      noOptionsText={error ? 'Racks konnten nicht geladen werden' : 'Keine passenden Racks gefunden'}
      clearText="Rackzuordnung entfernen"
      openText="Rackauswahl öffnen"
      closeText="Rackauswahl schließen"
      renderGroup={params => (
        <li key={params.key}>
          {params.group !== 'empty' && (
            <ListSubheader component="div" sx={{ fontWeight: 700, lineHeight: '36px', overflowWrap: 'anywhere' }}>
              {groups.get(params.group)}
            </ListSubheader>
          )}
          <ul style={{ padding: 0, margin: 0, listStyle: 'none' }}>{params.children}</ul>
        </li>
      )}
      renderOption={(props, option) => {
        const { key, ...rest } = props;
        return (
          <Box component="li" key={key} {...rest}>
            <Box sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
              <Typography variant="body2" sx={{ fontWeight: option.id ? 600 : 400 }}>{option.label}</Typography>
              {option.id && <Typography variant="caption" sx={{ display: 'block', color: 'text.secondary' }}>{option.location}</Typography>}
            </Box>
          </Box>
        );
      }}
      renderInput={params => (
        <TextField
          {...params}
          label="Rack"
          placeholder="Rack, Standort, Gebäude oder Raum suchen"
          error={!!error}
          helperText={error || (selected?.id ? [selected.site, selected.location].join(' · ') : loading ? 'Racks werden geladen …' : racks.length === 0 ? 'Keine Racks für diesen Standort vorhanden. Ohne Rackzuordnung bleibt möglich.' : 'Nach Rackname, Standort, Gebäude, Etage oder Raum suchen.')}
          slotProps={{ ...params.slotProps, htmlInput: { ...params.slotProps.htmlInput, ...touch.inputProps, autoComplete: 'off' }, formHelperText: { sx: { overflowWrap: 'anywhere' } } }}
        />
      )}
    />
  );
}

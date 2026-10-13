import { Link as RouterLink } from 'react-router-dom';
import {
  Autocomplete,
  Box,
  Button,
  Checkbox,
  FormControlLabel,
  Link,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { fieldVisible, objectValues, type EquipmentField, type Reference, type Values } from './types';
export function DynamicFields({
  fields,
  values,
  onChange,
  references = [],
  disabled = false,
  enforceRequired = true,
  grouped = true,
  prefix = '',
}: {
  fields: EquipmentField[];
  values: Values;
  onChange: (v: Values) => void;
  references?: Reference[];
  disabled?: boolean;
  enforceRequired?: boolean;
  grouped?: boolean;
  prefix?: string;
}) {
  const visible = fields.filter((f) => fieldVisible(f, values));
  const sections = grouped ? [...new Set(visible.map((f) => f.section))] : [''];
  const set = (key: string, value: unknown) => onChange({ ...values, [key]: value });
  return (
    <Stack spacing={2}>
      {sections.map((section) => (
        <Stack key={section} spacing={2}>
          {grouped && (
            <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
              {section}
            </Typography>
          )}
          {visible
            .filter((f) => !grouped || f.section === section)
            .map((f) => {
              const value = values[f.key],
                label = prefix + f.label + (f.unit ? ` (${f.unit})` : '');
              const required = !!f.required && (enforceRequired || f.key === 'name');
              if (f.kind === 'boolean')
                return (
                  <FormControlLabel
                    key={f.key}
                    control={
                      <Checkbox
                        checked={value === true}
                        onChange={(e) => set(f.key, e.target.checked)}
                        disabled={disabled}
                      />
                    }
                    label={label}
                  />
                );
              if (f.kind === 'reference') {
                const current = value && typeof value === 'object' ? (value as Reference) : null;
                const resolved = current
                  ? (references.find((r) => r.kind === current.kind && r.id === current.id) ?? {
                      ...current,
                      label: current.label || `${current.kind} #${current.id} (nicht verfügbar)`,
                    })
                  : null;
                return (
                  <Autocomplete
                    key={f.key}
                    options={[...references].sort(
                      (a, b) => a.kind.localeCompare(b.kind) || a.label.localeCompare(b.label, 'de'),
                    )}
                    value={resolved}
                    disabled={disabled}
                    getOptionLabel={(r) => r.label}
                    isOptionEqualToValue={(a, b) => a.kind === b.kind && a.id === b.id}
                    groupBy={(r) => r.kind}
                    onChange={(_, r) => set(f.key, r ? { kind: r.kind, id: r.id, label: r.label } : null)}
                    renderInput={(params) => (
                      <TextField {...params} label={label} required={required} helperText={f.help} />
                    )}
                  />
                );
              }
              if (f.kind === 'list') {
                const rows = Array.isArray(value) ? (value as Values[]) : [];
                return (
                  <Paper variant="outlined" key={f.key} sx={{ p: 2 }}>
                    <Stack spacing={2}>
                      <Typography sx={{ fontWeight: 600 }}>{label}</Typography>
                      {rows.map((row, index) => (
                        <Box key={index} sx={{ borderBottom: 1, borderColor: 'divider', pb: 1 }}>
                          <DynamicFields
                            fields={f.columns ?? []}
                            values={row}
                            references={references}
                            disabled={disabled}
                            grouped={false}
                            prefix={`${f.label} ${index + 1} · `}
                            onChange={(next) =>
                              set(
                                f.key,
                                rows.map((r, i) => (i === index ? next : r)),
                              )
                            }
                          />
                          <Button
                            color="error"
                            disabled={disabled}
                            onClick={() =>
                              set(
                                f.key,
                                rows.filter((_, i) => i !== index),
                              )
                            }
                          >
                            {f.label}: Eintrag {index + 1} entfernen
                          </Button>
                        </Box>
                      ))}
                      <Button disabled={disabled || rows.length >= 100} onClick={() => set(f.key, [...rows, {}])}>
                        {f.label}: Eintrag hinzufügen
                      </Button>
                    </Stack>
                  </Paper>
                );
              }
              if (f.kind === 'measurement') {
                const m = objectValues(value);
                const date =
                  typeof m.measuredAt === 'string' && Number.isFinite(Date.parse(m.measuredAt))
                    ? new Date(Date.parse(m.measuredAt) - new Date(m.measuredAt).getTimezoneOffset() * 60000)
                        .toISOString()
                        .slice(0, 16)
                    : '';
                return (
                  <Paper key={f.key} variant="outlined" sx={{ p: 2 }}>
                    <Stack spacing={1}>
                      <Typography>{label}</Typography>
                      <TextField
                        label={`${label}: Wert`}
                        type="number"
                        disabled={disabled}
                        value={m.value ?? ''}
                        onChange={(e) =>
                          set(f.key, {
                            ...m,
                            source: m.source ?? 'Manuell',
                            value: e.target.value === '' ? null : Number(e.target.value),
                          })
                        }
                      />
                      <TextField
                        label={`${f.label}: Quelle`}
                        disabled={disabled}
                        value={m.source ?? ''}
                        onChange={(e) => set(f.key, { ...m, source: e.target.value })}
                      />
                      <TextField
                        label={`${f.label}: Zeitpunkt`}
                        type="datetime-local"
                        slotProps={{ inputLabel: { shrink: true } }}
                        disabled={disabled}
                        value={date}
                        onChange={(e) =>
                          set(f.key, {
                            ...m,
                            measuredAt:
                              e.target.value && Number.isFinite(Date.parse(e.target.value))
                                ? new Date(e.target.value).toISOString()
                                : '',
                          })
                        }
                      />
                      <Typography variant="caption" color="text.secondary">
                        {f.help}
                      </Typography>
                      <Button disabled={disabled} onClick={() => set(f.key, null)}>
                        Messwert entfernen
                      </Button>
                    </Stack>
                  </Paper>
                );
              }
              return (
                <TextField
                  key={f.key}
                  fullWidth
                  label={label}
                  required={required}
                  disabled={disabled}
                  value={value ?? ''}
                  multiline={f.key === 'description'}
                  minRows={f.key === 'description' ? 2 : undefined}
                  select={f.kind === 'choice'}
                  type={f.kind === 'date' ? 'date' : f.kind === 'number' ? 'number' : 'text'}
                  helperText={f.help}
                  slotProps={{
                    inputLabel: f.kind === 'date' ? { shrink: true } : undefined,
                    htmlInput:
                      f.kind === 'number'
                        ? { min: f.min, max: f.max, step: f.integer ? 1 : 'any' }
                        : { maxLength: f.key === 'description' ? 1000 : 500 },
                  }}
                  onChange={(e) =>
                    set(
                      f.key,
                      f.kind === 'number' ? (e.target.value === '' ? null : Number(e.target.value)) : e.target.value,
                    )
                  }
                >
                  {f.kind === 'choice' && [
                    <MenuItem key="empty" value="">
                      — keine Angabe —
                    </MenuItem>,
                    ...[
                      ...new Set([
                        ...(f.options ?? []),
                        ...(typeof value === 'string' && value && !f.options?.includes(value) ? [value] : []),
                      ]),
                    ].map((option) => (
                      <MenuItem key={option} value={option}>
                        {option}
                      </MenuItem>
                    )),
                  ]}
                </TextField>
              );
            })}
        </Stack>
      ))}
    </Stack>
  );
}
function ValueDisplay({ field, value }: { field: EquipmentField; value: unknown }) {
  if (value === undefined || value === null || value === '') return <Typography color="text.secondary">—</Typography>;
  if (field.kind === 'reference') {
    const r = value as Reference;
    const path = ['switch', 'rackdevice', 'device'].includes(r.kind)
      ? `/equipment/object/${r.kind}/${r.id}`
      : `/${({ switch: 'switches', device: 'devices', room: 'rooms', rack: 'racks' } as Record<string, string>)[r.kind]}/${r.id}`;
    return (
      <Link component={RouterLink} to={path}>
        {r.label || `${r.kind} #${r.id}`}
      </Link>
    );
  }
  if (field.kind === 'list')
    return (
      <Stack spacing={1}>
        {(Array.isArray(value) ? value : []).map((row, i) => (
          <Paper variant="outlined" key={i} sx={{ p: 1 }}>
            <FieldSummary fields={field.columns ?? []} values={objectValues(row)} />
          </Paper>
        ))}
      </Stack>
    );
  if (field.kind === 'measurement') {
    const m = objectValues(value);
    return (
      <Typography>
        {String(m.value ?? '—')} {field.unit} · {String(m.source ?? '')} ·{' '}
        {m.measuredAt ? new Date(String(m.measuredAt)).toLocaleString('de-DE') : 'Zeitpunkt fehlt'}
      </Typography>
    );
  }
  if (field.kind === 'url' && typeof value === 'string' && /^https?:\/\//i.test(value))
    return (
      <Link href={value} target="_blank" rel="noopener noreferrer" sx={{ overflowWrap: 'anywhere' }}>
        {value}
      </Link>
    );
  return (
    <Typography sx={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>
      {typeof value === 'boolean' ? (value ? 'Ja' : 'Nein') : String(value)}
      {field.kind === 'number' && field.unit ? ` ${field.unit}` : ''}
    </Typography>
  );
}
export function FieldSummary({ fields, values }: { fields: EquipmentField[]; values: Values }) {
  return (
    <Stack spacing={1}>
      {fields
        .filter(
          (f) =>
            fieldVisible(f, values) && values[f.key] !== undefined && values[f.key] !== null && values[f.key] !== '',
        )
        .map((f) => (
          <Box key={f.key}>
            <Typography variant="caption" color="text.secondary">
              {f.label}
            </Typography>
            <ValueDisplay field={f} value={values[f.key]} />
          </Box>
        ))}
    </Stack>
  );
}

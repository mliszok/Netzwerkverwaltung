import { useState } from 'react';
import { flushSync } from 'react-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Checkbox,
  FormControlLabel,
  MenuItem,
  Paper,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import { api } from '../../api/client';
import { errorMessage } from '../../lib/format';
import { FormDialog } from '../FormDialog';
import { DynamicFields } from './DynamicFields';
import { useEquipmentCatalog, useEquipmentReferences } from './queries';
import {
  CAPABILITY_LABELS,
  TARGET_LABELS,
  defaultsFor,
  type EquipmentField,
  type EquipmentType,
  type FieldKind,
} from './types';
const KINDS: Record<FieldKind, string> = {
  text: 'Text',
  number: 'Zahl',
  boolean: 'Ja/Nein',
  date: 'Datum',
  choice: 'Auswahl',
  url: 'Webadresse',
  ip: 'IP-Adresse',
  reference: 'Objektzuordnung',
  list: 'Wiederholbare Liste',
  measurement: 'Messwert mit Quelle/Zeitpunkt',
};
function FieldEditor({
  field,
  fields,
  onChange,
  depth = 0,
}: {
  field: EquipmentField;
  fields: EquipmentField[];
  onChange: (f: EquipmentField) => void;
  depth?: number;
}) {
  const set = (next: Partial<EquipmentField>) => onChange({ ...field, ...next });
  return (
    <Stack spacing={1} sx={{ mt: 1 }}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
        <TextField
          label="Feldkennung"
          value={field.key}
          disabled={!!field.binding}
          onChange={(e) => set({ key: e.target.value })}
          helperText="Stabile Kennung, z.B. custom_contract"
        />
        <TextField label="Beschriftung" value={field.label} onChange={(e) => set({ label: e.target.value })} />
        <TextField label="Abschnitt" value={field.section} onChange={(e) => set({ section: e.target.value })} />
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
        <TextField
          select
          label="Feldtyp"
          value={field.kind}
          disabled={!!field.binding}
          onChange={(e) =>
            set({
              kind: e.target.value as FieldKind,
              defaultValue: undefined,
              ...(e.target.value === 'choice' ? { options: ['Option 1'] } : {}),
              ...(e.target.value === 'list'
                ? { columns: [{ key: 'name', label: 'Bezeichnung', kind: 'text', section: field.section }] }
                : {}),
            })
          }
        >
          {Object.entries(KINDS)
            .filter(([k]) => !depth || k !== 'list')
            .map(([k, label]) => (
              <MenuItem key={k} value={k}>
                {label}
              </MenuItem>
            ))}
        </TextField>
        <TextField label="Einheit" value={field.unit ?? ''} onChange={(e) => set({ unit: e.target.value })} />
        <FormControlLabel
          control={
            <Checkbox
              checked={!!field.required}
              disabled={field.key === 'name' && !depth}
              onChange={(e) => set({ required: e.target.checked })}
            />
          }
          label="Pflichtfeld"
        />
      </Stack>
      <TextField label="Hilfetext" value={field.help ?? ''} onChange={(e) => set({ help: e.target.value })} />
      {field.kind === 'choice' && (
        <TextField
          label="Auswahlwerte (ein Wert pro Zeile)"
          multiline
          value={(field.options ?? []).join('\n')}
          onChange={(e) => set({ options: e.target.value.split('\n') })}
        />
      )}
      {field.kind === 'number' && (
        <Stack direction="row" spacing={1}>
          <TextField
            label="Minimum"
            type="number"
            value={field.min ?? ''}
            onChange={(e) => set({ min: e.target.value === '' ? undefined : Number(e.target.value) })}
          />
          <TextField
            label="Maximum"
            type="number"
            value={field.max ?? ''}
            onChange={(e) => set({ max: e.target.value === '' ? undefined : Number(e.target.value) })}
          />
          <FormControlLabel
            control={<Checkbox checked={!!field.integer} onChange={(e) => set({ integer: e.target.checked })} />}
            label="Ganze Zahl"
          />
        </Stack>
      )}
      {!['list', 'reference', 'measurement'].includes(field.kind) &&
        (field.kind === 'boolean' ? (
          <FormControlLabel
            label="Standardwert: Ja"
            control={
              <Checkbox
                checked={field.defaultValue === true}
                onChange={(e) => set({ defaultValue: e.target.checked })}
              />
            }
          />
        ) : (
          <TextField
            label="Standardwert"
            type={field.kind === 'number' ? 'number' : field.kind === 'date' ? 'date' : 'text'}
            slotProps={{ inputLabel: { shrink: true } }}
            value={field.defaultValue ?? ''}
            onChange={(e) =>
              set({
                defaultValue:
                  e.target.value === '' ? undefined : field.kind === 'number' ? Number(e.target.value) : e.target.value,
              })
            }
          />
        ))}
      <TextField
        select
        label="Nur anzeigen, wenn Feld …"
        value={field.condition?.field ?? ''}
        onChange={(e) =>
          set({
            condition: e.target.value
              ? {
                  field: e.target.value,
                  equals: fields.find((f) => f.key === e.target.value)?.kind === 'boolean' ? true : '',
                }
              : undefined,
          })
        }
      >
        <MenuItem value="">Immer anzeigen</MenuItem>
        {fields
          .filter((f) => f.key !== field.key && !['list', 'reference', 'measurement'].includes(f.kind))
          .map((f) => (
            <MenuItem key={f.key} value={f.key}>
              {f.label}
            </MenuItem>
          ))}
      </TextField>
      {field.condition && (
        <TextField
          label="… diesen Wert hat"
          select={fields.find((f) => f.key === field.condition!.field)?.kind === 'boolean'}
          value={String(field.condition.equals)}
          onChange={(e) => {
            const other = fields.find((f) => f.key === field.condition!.field);
            set({
              condition: {
                ...field.condition!,
                equals:
                  other?.kind === 'boolean'
                    ? e.target.value === 'true'
                    : other?.kind === 'number'
                      ? Number(e.target.value)
                      : e.target.value,
              },
            });
          }}
          helperText="Bei Ja/Nein: true oder false"
        >
          {fields.find((f) => f.key === field.condition!.field)?.kind === 'boolean' && [
            <MenuItem key="true" value="true">
              Ja
            </MenuItem>,
            <MenuItem key="false" value="false">
              Nein
            </MenuItem>,
          ]}
        </TextField>
      )}
      {field.kind === 'list' && (
        <Stack spacing={2}>
          {(field.columns ?? []).map((column, i) => (
            <Paper key={i} variant="outlined" sx={{ p: 1 }}>
              <Typography>Listenspalte {i + 1}</Typography>
              <FieldEditor
                field={column}
                fields={field.columns ?? []}
                depth={1}
                onChange={(next) => set({ columns: field.columns!.map((c, j) => (j === i ? next : c)) })}
              />
              <Button color="error" onClick={() => set({ columns: field.columns!.filter((_, j) => j !== i) })}>
                Spalte entfernen
              </Button>
            </Paper>
          ))}
          <Button
            disabled={(field.columns?.length ?? 0) >= 20}
            onClick={() =>
              set({
                columns: [
                  ...(field.columns ?? []),
                  {
                    key: `column${(field.columns?.length ?? 0) + 1}`,
                    label: 'Neue Spalte',
                    kind: 'text',
                    section: field.section,
                  },
                ],
              })
            }
          >
            Listenspalte hinzufügen
          </Button>
        </Stack>
      )}
    </Stack>
  );
}
export function TypeBuilder({ value, onClose, initialTarget }: { value: EquipmentType | null; onClose: () => void; initialTarget?: EquipmentType['target'] }) {
  const catalog = useEquipmentCatalog(),
    refs = useEquipmentReferences(),
    qc = useQueryClient();
  const empty: EquipmentType = {
    id: 0,
    key: '',
    name: '',
    icon: 'equipment',
    color: '#607d8b',
    target: initialTarget ?? 'rackdevice',
    fields: [
      { key: 'name', label: 'Bezeichnung', kind: 'text', section: 'Allgemein', required: true, binding: 'name' },
    ],
    capabilities: {
      networkPorts: false,
      vlans: false,
      snmp: false,
      lldp: false,
      power: false,
      kvm: false,
      console: false,
      telephony: false,
    },
    builtin: false,
    archived: false,
    updatedAt: '',
  };
  const [draft, setDraft] = useState<EquipmentType>(() => (value ? structuredClone(value) : empty));
  const [baseline, setBaseline] = useState(() => JSON.stringify(draft));
  const [tab, setTab] = useState('fields'),
    [expanded, setExpanded] = useState<string>(),
    [search, setSearch] = useState(''),
    [preview, setPreview] = useState<Record<string, unknown>>({});
  const set = (next: Partial<EquipmentType>) => setDraft((d) => ({ ...d, ...next }));
  const save = useMutation({
    mutationFn: async (): Promise<unknown> => {
      const payload = {
        name: draft.name,
        target: draft.target,
        icon: draft.icon,
        color: draft.color,
        fields: draft.fields,
        capabilities: draft.capabilities,
        archived: draft.archived,
      };
      return value
        ? api.patch(`/equipment-types/${value.id}`, { ...payload, expectedUpdatedAt: value.updatedAt })
        : api.post('/equipment-types', payload);
    },
    onSuccess: async () => {
      flushSync(() => setBaseline(JSON.stringify(draft)));
      onClose();
      await qc.invalidateQueries({ queryKey: ['equipment-types'] });
      await qc.invalidateQueries({ queryKey: ['equipment'] });
    },
  });
  const selectedFields = draft.fields.filter((f) => !f.archived);
  const fieldChange = (key: string, next: EquipmentField) => {
    set({ fields: draft.fields.map((f) => (f.key === key ? next : f)) });
    if (expanded === key) setExpanded(next.key);
  };
  const move = (key: string, direction: number) => {
    const next = [...draft.fields],
      i = next.findIndex((f) => f.key === key),
      j = i + direction;
    if (j >= 0 && j < next.length) {
      [next[i], next[j]] = [next[j], next[i]];
      set({ fields: next });
    }
  };
  return (
    <FormDialog
      open
      title={value ? 'Gerätetyp bearbeiten' : 'Neuer Gerätetyp'}
      maxWidth="lg"
      dirty={JSON.stringify(draft) !== baseline}
      loading={save.isPending}
      error={save.isError ? errorMessage(save.error) : undefined}
      onCancel={onClose}
      onSubmit={() => save.mutateAsync().then(() => undefined)}
    >
      <Stack spacing={2} sx={{ mt: 1 }}>
        {catalog.isError && (
          <Alert severity="error">
            Vorlagenkatalog nicht erreichbar.<Button onClick={() => void catalog.refetch()}>Erneut versuchen</Button>
          </Alert>
        )}
        {!value && (
          <TextField
            select
            label="Mit Vorlage beginnen"
            value={draft.key}
            disabled={catalog.isPending || catalog.isError || save.isPending}
            onChange={(e) => {
              const preset = catalog.data?.presets.find((p) => p.key === e.target.value);
              if (!preset) return;
              setDraft({
                ...empty,
                ...structuredClone(preset),
                id: 0,
                name: preset.name + ' (eigene Vorlage)',
                builtin: false,
                archived: false,
              });
              setPreview(defaultsFor(preset.fields));
              setSearch('');
              setExpanded(undefined);
            }}
          >
            <MenuItem value="" disabled>
              Vorlage auswählen
            </MenuItem>
            {catalog.data?.presets.map((p) => (
              <MenuItem key={p.key} value={p.key}>
                {p.name}
              </MenuItem>
            ))}
          </TextField>
        )}
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField
            label="Typbezeichnung"
            required
            value={draft.name}
            onChange={(e) => set({ name: e.target.value })}
            fullWidth
          />
          <TextField
            select
            label="Erfassungsbereich"
            value={draft.target}
            disabled={!!value?._count?.profiles}
            onChange={(e) =>
              set({
                target: e.target.value as EquipmentType['target'],
                fields:
                  e.target.value === 'switch'
                    ? [
                        ...draft.fields,
                        ...(catalog.data?.fields.filter(
                          (f) =>
                            ['portCount', 'portNamePattern'].includes(f.key) &&
                            !draft.fields.some((other) => other.key === f.key),
                        ) ?? []),
                      ]
                    : draft.fields.filter((f) => !['portCount', 'portNamePattern'].includes(f.key)),
                capabilities: {
                  ...draft.capabilities,
                  networkPorts: e.target.value === 'switch',
                  vlans: false,
                  snmp: false,
                  lldp: false,
                },
              })
            }
          >
            {Object.entries(TARGET_LABELS).map(([key, label]) => (
              <MenuItem key={key} value={key}>
                {label}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            label="Farbe"
            type="color"
            value={draft.color}
            onChange={(e) => set({ color: e.target.value })}
            sx={{ minWidth: 100 }}
          />
        </Stack>
        <TextField select label="Symbol" value={draft.icon} onChange={(e) => set({ icon: e.target.value })}>
          {[...new Set(['equipment', draft.icon, ...(catalog.data?.presets.map((p) => p.icon) ?? [])])].map((icon) => (
            <MenuItem key={icon} value={icon}>
              {catalog.data?.presets.find((p) => p.icon === icon)?.name ?? 'Allgemeines Gerät'}
            </MenuItem>
          ))}
        </TextField>
        <Box sx={{ display: 'flex', flexWrap: 'wrap' }}>
          {Object.entries(CAPABILITY_LABELS).map(([key, label]) => (
            <FormControlLabel
              key={key}
              label={label}
              control={
                <Checkbox
                  checked={draft.capabilities[key as keyof typeof draft.capabilities]}
                  disabled={
                    key === 'networkPorts' || (['vlans', 'snmp', 'lldp'].includes(key) && draft.target !== 'switch')
                  }
                  onChange={(e) =>
                    set({
                      capabilities: {
                        ...draft.capabilities,
                        [key]: e.target.checked,
                        ...(key === 'snmp' && !e.target.checked ? { lldp: false } : {}),
                        ...(key === 'lldp' && e.target.checked ? { snmp: true } : {}),
                      },
                    })
                  }
                />
              }
            />
          ))}
        </Box>
        <FormControlLabel
          label="Für neue Geräte verfügbar"
          control={<Checkbox checked={!draft.archived} onChange={(e) => set({ archived: !e.target.checked })} />}
        />
        <Alert severity="info">
          Typen gelten für den aktuellen Mandanten. Entfernte Felder behalten ihre gespeicherten Werte. Neue
          Pflichtfelder bestehender Geräte werden als fehlende Angaben angezeigt. SNMP und LLDP/CDP verwenden die vorhandenen
          Netzwerkabfragen; Strom- und Sensorwerte werden mit Quelle und Zeitpunkt dokumentiert.
        </Alert>
        <Tabs
          value={tab}
          onChange={(_, next: string) => {
            setTab(next);
            if (next === 'preview') setPreview({ ...defaultsFor(draft.fields), ...preview });
          }}
          aria-label="Vorlagenbearbeitung"
        >
          <Tab value="fields" label="Felder" />
          <Tab value="preview" label="Formularvorschau" />
        </Tabs>
        {tab === 'preview' ? (
          <DynamicFields
            fields={draft.fields}
            values={preview}
            onChange={setPreview}
            references={refs.data}
            enforceRequired={false}
          />
        ) : (
          <Stack spacing={2}>
            <Autocomplete
              options={(catalog.data?.fields ?? [])
                .filter((f) => !selectedFields.some((s) => s.key === f.key))
                .filter((f) => draft.target === 'switch' || !['portCount', 'portNamePattern'].includes(f.key))
                .sort((a, b) => a.section.localeCompare(b.section))}
              groupBy={(f) => f.section}
              getOptionLabel={(f) => f.label}
              value={null}
              onChange={(_, field) => {
                if (!field) return;
                const all = draft.fields.filter((f) => f.key !== field.key);
                set({ fields: [...all, structuredClone(field)] });
              }}
              renderInput={(params) => <TextField {...params} label="Feld aus Sammlung hinzufügen" />}
            />
            <Button
              onClick={() => {
                const field: EquipmentField = {
                  key: 'custom_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12),
                  label: 'Eigenes Feld',
                  kind: 'text',
                  section: 'Weitere Angaben',
                };
                set({ fields: [...draft.fields, field] });
                setExpanded(field.key);
              }}
            >
              Eigenes Feld hinzufügen
            </Button>
            <TextField
              label="Ausgewählte Felder durchsuchen"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {selectedFields
              .filter((f) => `${f.label} ${f.key} ${f.section}`.toLowerCase().includes(search.toLowerCase()))
              .map((f) => (
                <Paper variant="outlined" key={expanded === f.key ? 'editing-field' : f.key} sx={{ p: 2 }}>
                  <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
                    <Typography sx={{ flex: 1 }}>
                      {f.label} · {KINDS[f.kind]}
                      {f.required ? ' · Pflichtfeld' : ''}
                      {f.binding ? ' · Funktionsfeld' : ''}
                    </Typography>
                    <Button onClick={() => setExpanded(expanded === f.key ? undefined : f.key)}>Konfigurieren</Button>
                    <Button aria-label={`${f.label} nach oben`} onClick={() => move(f.key, -1)}>
                      ↑
                    </Button>
                    <Button aria-label={`${f.label} nach unten`} onClick={() => move(f.key, 1)}>
                      ↓
                    </Button>
                    <Button
                      color="error"
                      disabled={f.key === 'name' || (f.key === 'portCount' && draft.target === 'switch')}
                      onClick={() => set({ fields: draft.fields.filter((other) => other.key !== f.key) })}
                    >
                      Entfernen
                    </Button>
                  </Stack>
                  {expanded === f.key && (
                    <FieldEditor field={f} fields={selectedFields} onChange={(next) => fieldChange(f.key, next)} />
                  )}
                </Paper>
              ))}
          </Stack>
        )}
      </Stack>
    </FormDialog>
  );
}

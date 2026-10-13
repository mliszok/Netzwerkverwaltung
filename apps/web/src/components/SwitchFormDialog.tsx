import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Autocomplete, Box, Button, MenuItem, Stack, TextField, Typography } from '@mui/material';
import RemoveCircleOutlineIcon from '@mui/icons-material/RemoveCircleOutlined';
import { api } from '../api/client';
import { queryKeys, useRacks, useSites, useSwitches } from '../api/queries';
import { FormDialog } from './FormDialog';
import { RackSelect } from './RackSelect';
import { errorMessage, errorStatus } from '../lib/format';
import { toast } from '../lib/toast';
import {
  DEFAULT_PORT_PATTERN,
  PORT_PATTERN_MAX_LENGTH,
  PORT_PATTERN_PRESETS,
  isValidPortPattern,
  previewPortNames,
} from './switch/portUtils';
import type { NodeKind, SwitchModel } from '../types';

/** Freier HE-Block aus GET /racks/:id/free-slots. */
interface FreeSlot {
  position: number;
  units: number;
}

const CUSTOM_PATTERN = 'custom';

interface SwitchForm {
  kind: NodeKind;
  hostname: string;
  vendor: string;
  model: string;
  managementIp: string;
  serialNumber: string;
  firmware: string;
  siteId: string;
  rackId: string;
  rackPosition: string;
  rackUnits: string;
  portCount: string;
  wanPortCount: string;
  sfpPortCount: string;
  /** Namensschema der Ports (nur beim Anlegen), Platzhalter {n}. */
  portNamePattern: string;
  /** Gewählte Vorlage (Schlüssel aus PORT_PATTERN_PRESETS) oder 'custom'. */
  patternPreset: string;
  description: string;
}

const DEFAULT_PORT_COUNT: Record<NodeKind, number> = { SWITCH: 48, SD_RED: 4, CUSTOM: 0 };

const EMPTY: SwitchForm = {
  kind: 'SWITCH',
  hostname: '',
  vendor: '',
  model: '',
  managementIp: '',
  serialNumber: '',
  firmware: '',
  siteId: '',
  rackId: '',
  rackPosition: '',
  rackUnits: '1',
  portCount: String(DEFAULT_PORT_COUNT.SWITCH),
  wanPortCount: '1',
  sfpPortCount: '0',
  portNamePattern: DEFAULT_PORT_PATTERN.SWITCH,
  patternPreset: presetKeyFor(DEFAULT_PORT_PATTERN.SWITCH),
  description: '',
};

const RED_VENDOR = 'Sophos';
const RED_MODELS: Record<string, { lan: number; wan: number }> = {
  'SD-RED 20': { lan: 4, wan: 1 },
  'SD-RED 60': { lan: 4, wan: 2 },
};
const DEFAULT_RED_MODEL = 'SD-RED 20';

function presetKeyFor(pattern: string): string {
  return PORT_PATTERN_PRESETS.find((p) => p.pattern === pattern)?.key ?? CUSTOM_PATTERN;
}

function toForm(sw: SwitchModel): SwitchForm {
  const kind = sw.kind ?? 'SWITCH';
  return {
    kind,
    hostname: sw.hostname,
    vendor: sw.vendor ?? '',
    model: sw.model ?? '',
    managementIp: sw.managementIp ?? '',
    serialNumber: sw.serialNumber ?? '',
    firmware: sw.firmware ?? '',
    siteId: sw.rack?.room?.floor?.building?.site?.id != null ? String(sw.rack.room.floor.building.site.id) : '',
    rackId: sw.rackId != null ? String(sw.rackId) : '',
    rackPosition: sw.rackPosition != null ? String(sw.rackPosition) : '',
    rackUnits: String(sw.rackUnits ?? 1),
    portCount: String(sw.portCount),
    wanPortCount: '1',
    sfpPortCount: String(sw.sfpPortCount ?? 0),
    portNamePattern: DEFAULT_PORT_PATTERN[kind],
    patternPreset: presetKeyFor(DEFAULT_PORT_PATTERN[kind]),
    description: sw.description ?? '',
  };
}

/**
 * Anlegen/Bearbeiten eines Netzwerkknotens (Switch oder Sophos SD-RED).
 * Wiederverwendbar in der Liste und in der Switch-Detailansicht.
 * `value === null` => Anlegen, sonst Bearbeiten.
 *
 * Beim Anlegen: Port-Namensschema (Vorlagen + frei) mit Vorschau, sichtbarer
 * Portanzahl-Default. Rack-Position: freie HE-Blöcke des Racks als Auswahl
 * (GET /racks/:id/free-slots), Überschneidungen (409) erscheinen am Feld.
 */
export function SwitchFormDialog({
  open,
  value,
  onClose,
  initial,
}: {
  open: boolean;
  value: SwitchModel | null;
  onClose: () => void;
  initial?: Partial<SwitchForm>;
}) {
  const qc = useQueryClient();
  const isEdit = value != null;
  const [form, setForm] = useState<SwitchForm>(EMPTY);
  const [baseline, setBaseline] = useState<SwitchForm>(EMPTY);
  const [formError, setFormError] = useState<string>();
  const [fieldErrors, setFieldErrors] = useState<{ hostname?: string; rackPosition?: string }>({});
  const [copyFromId, setCopyFromId] = useState('');

  const { data: switchList } = useSwitches({ enabled: open });
  const racksQ = useRacks({ enabled: open });
  const racks = racksQ.data;
  const { data: sites } = useSites({ enabled: open });

  // Freie HE-Blöcke des gewählten Racks, passend zur Höhe des Geräts.
  const units = Math.max(1, Math.trunc(Number(form.rackUnits)) || 1);
  const freeSlotsQ = useQuery<FreeSlot[]>({
    queryKey: [...queryKeys.racks.detail(form.rackId), 'free-slots', units],
    queryFn: async () => (await api.get<FreeSlot[]>(`/racks/${form.rackId}/free-slots`, { params: { units } })).data,
    enabled: open && form.rackId !== '',
  });

  // Formular bei jedem Öffnen (oder Wechsel des bearbeiteten Switches) befüllen.
  useEffect(() => {
    if (open) {
      const next = value ? toForm(value) : { ...EMPTY, ...initial };
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Formular beim Öffnen zurücksetzen; der Dialog bleibt gemountet
      setForm(next);
      setBaseline(next);
      setCopyFromId('');
      setFormError(undefined);
      setFieldErrors({});
    }
    // Hintergrundabfragen dürfen den beim Öffnen eingefrorenen Entwurf nicht zurücksetzen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, value?.id]);

  // Daten eines bestehenden Switches übernehmen – außer Seriennummer, Management-IP,
  // den Rack-/Standort-Feldern und der Beschreibung.
  const applyCopyFrom = (id: string) => {
    setCopyFromId(id);
    const src = (switchList ?? []).find((sw) => String(sw.id) === id);
    if (!src) return;
    setForm((f) => ({
      ...toForm(src),
      serialNumber: '',
      managementIp: '',
      siteId: '',
      rackId: '',
      rackPosition: '',
      description: '',
      // Namensschema des Vorbilds aus dessen Portnamen ist hier nicht bekannt – die Wahl des Nutzers behalten.
      portNamePattern: f.portNamePattern,
      patternPreset: f.patternPreset,
    }));
  };

  const num = (s: string) => (s.trim() === '' ? undefined : Number(s));
  const orNullStr = (s: string) => (s.trim() === '' ? null : s.trim());
  const orNullNum = (s: string) => (s.trim() === '' ? null : Number(s));

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload: Record<string, unknown> = {
        kind: form.kind,
        hostname: form.hostname.trim(),
        vendor: orNullStr(form.vendor),
        model: orNullStr(form.model),
        managementIp: orNullStr(form.managementIp),
        serialNumber: orNullStr(form.serialNumber),
        firmware: orNullStr(form.firmware),
        rackUnits: num(form.rackUnits),
        portCount: num(form.portCount),
        description: orNullStr(form.description),
      };
      if (isEdit) {
        // Rack-Felder nur senden, wenn tatsächlich geändert (sonst „verbaut"-Schutz);
        // `null` löst den Knoten aus dem Rack.
        const newRackId = orNullNum(form.rackId);
        const newPos = orNullNum(form.rackPosition);
        if (newRackId !== (value?.rackId ?? null)) payload.rackId = newRackId;
        if (newPos !== (value?.rackPosition ?? null)) payload.rackPosition = newPos;
        if (form.kind === 'SWITCH') {
          const newSfp = num(form.sfpPortCount) ?? 0;
          if (newSfp !== (value?.sfpPortCount ?? 0)) payload.sfpPortCount = newSfp;
        }
        return (await api.patch<SwitchModel>(`/switches/${value!.id}`, payload)).data;
      }
      payload.rackId = orNullNum(form.rackId);
      payload.rackPosition = orNullNum(form.rackPosition);
      payload.portNamePattern = form.portNamePattern.trim();
      if (form.kind === 'SD_RED') payload.wanPortCount = num(form.wanPortCount) ?? 1;
      if (form.kind === 'SWITCH') payload.sfpPortCount = num(form.sfpPortCount) ?? 0;
      return (await api.post<SwitchModel>('/switches', payload)).data;
    },
    onSuccess: async (saved) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.switches.all }),
        qc.invalidateQueries({ queryKey: queryKeys.switches.detail(saved?.id ?? value?.id) }),
        qc.invalidateQueries({ queryKey: queryKeys.racks.details }),
        qc.invalidateQueries({ queryKey: queryKeys.dashboard.stats }),
      ]);
      toast.success(
        isEdit
          ? 'Netzwerkknoten gespeichert.'
          : `Netzwerkknoten „${saved?.hostname ?? form.hostname.trim()}" angelegt.`,
      );
      onClose();
    },
    onError: (e) => {
      const msg = errorMessage(e);
      setFormError(msg);
      // 409: Hostname doppelt oder HE-Überschneidung – am passenden Feld markieren.
      if (errorStatus(e) === 409) {
        if (/hostname/i.test(msg)) setFieldErrors({ hostname: msg });
        else if (/HE|Position|überschneid|belegt|Rack/i.test(msg)) setFieldErrors({ rackPosition: msg });
      }
    },
  });

  const removeFromRack = useMutation({
    mutationFn: async (id: number) => {
      await api.post(`/switches/${id}/remove-from-rack`);
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.switches.all }),
        qc.invalidateQueries({ queryKey: queryKeys.switches.detail(value?.id) }),
        qc.invalidateQueries({ queryKey: queryKeys.racks.details }),
      ]);
      setForm((f) => ({ ...f, siteId: '', rackId: '', rackPosition: '' }));
      toast.success('Aus dem Rack entfernt.');
    },
    onError: (e) => setFormError(errorMessage(e)),
  });

  // Racks des gewählten Standorts; ohne Standortwahl alle Racks (mit Raum-Pfad).
  const formRacks = useMemo(() => {
    const all = racks ?? [];
    if (form.siteId === '') return all;
    return all.filter((r) => r.room?.floor?.building?.site?.id === Number(form.siteId));
  }, [racks, form.siteId]);

  // Startpositionen, an denen ein Gerät mit `units` HE passt (aus den freien Blöcken);
  // beim Bearbeiten zusätzlich die aktuelle Position (vom Gerät selbst belegt).
  const positionOptions = useMemo(() => {
    const opts: { value: string; hint: string }[] = [];
    const seen = new Set<string>();
    if (isEdit && value?.rackId != null && String(value.rackId) === form.rackId && value.rackPosition != null) {
      opts.push({ value: String(value.rackPosition), hint: 'aktuelle Position' });
      seen.add(String(value.rackPosition));
    }
    for (const block of freeSlotsQ.data ?? []) {
      for (let pos = block.position; pos <= block.position + block.units - units; pos++) {
        const v = String(pos);
        if (seen.has(v)) continue;
        seen.add(v);
        opts.push({
          value: v,
          hint: `frei: HE ${block.position}–${block.position + block.units - 1} (${block.units} HE)`,
        });
      }
    }
    return opts;
  }, [freeSlotsQ.data, units, isEdit, value, form.rackId]);
  const positionHint =
    form.rackId === ''
      ? 'Erst ein Rack wählen'
      : freeSlotsQ.isLoading
        ? 'Freie Plätze werden geladen …'
        : freeSlotsQ.isError
          ? 'Freie Plätze konnten nicht geladen werden – Position frei eingeben.'
          : positionOptions.length === 0
            ? `Kein freier Block mit ${units} HE – Position frei eingeben oder Rack anpassen.`
            : `${positionOptions.length} freie Startpositionen (unterste HE des Geräts)`;

  const patternValid = isValidPortPattern(form.portNamePattern);
  const patternPreview = previewPortNames(form.portNamePattern, 1, Math.min(3, Number(form.portCount) || 3));

  const handleSubmit = async () => {
    setFormError(undefined);
    setFieldErrors({});
    if (!form.hostname.trim()) {
      setFieldErrors({ hostname: 'Hostname ist erforderlich.' });
      setFormError('Hostname ist erforderlich.');
      return;
    }
    if (!isEdit && !patternValid) {
      setFormError(
        `Das Port-Namensschema muss den Platzhalter {n} enthalten (max. ${PORT_PATTERN_MAX_LENGTH} Zeichen).`,
      );
      return;
    }
    if (
      form.rackPosition.trim() !== '' &&
      (!Number.isInteger(Number(form.rackPosition)) || Number(form.rackPosition) < 1)
    ) {
      setFieldErrors({ rackPosition: 'Die Position muss eine ganze Zahl ≥ 1 sein.' });
      setFormError('Die Rack-Position ist ungültig.');
      return;
    }
    try {
      await saveMutation.mutateAsync();
    } catch {
      /* Meldung steht in formError */
    }
  };

  const setKind = (kind: NodeKind) => {
    if (kind === 'SD_RED') {
      const preset = RED_MODELS[DEFAULT_RED_MODEL];
      setForm((f) => ({
        ...f,
        kind,
        vendor: RED_VENDOR,
        model: DEFAULT_RED_MODEL,
        managementIp: '',
        firmware: '',
        portCount: isEdit ? f.portCount : String(preset.lan),
        wanPortCount: String(preset.wan),
        portNamePattern: DEFAULT_PORT_PATTERN.SD_RED,
        patternPreset: presetKeyFor(DEFAULT_PORT_PATTERN.SD_RED),
      }));
    } else {
      setForm((f) => ({
        ...f,
        kind,
        portCount: isEdit ? f.portCount : String(DEFAULT_PORT_COUNT.SWITCH),
        portNamePattern: DEFAULT_PORT_PATTERN.SWITCH,
        patternPreset: presetKeyFor(DEFAULT_PORT_PATTERN.SWITCH),
      }));
    }
  };

  return (
    <FormDialog
      open={open}
      dirty={JSON.stringify({ ...form, siteId: '' }) !== JSON.stringify({ ...baseline, siteId: '' })}
      title={isEdit ? `Netzwerkknoten bearbeiten – ${value.hostname}` : 'Neuer Netzwerkknoten'}
      onSubmit={handleSubmit}
      onCancel={onClose}
      loading={saveMutation.isPending}
      error={formError}
    >
      <Stack spacing={2} sx={{ mt: 1 }}>
        {/* Typ zuerst – steuert, welche Felder darunter erscheinen. */}
        <TextField
          select
          label="Typ"
          value={form.kind}
          onChange={(e) => setKind(e.target.value as NodeKind)}
          helperText={
            form.kind === 'SD_RED' ? 'Sophos SD-RED: wenige LAN-Ports + WAN-Uplink, kein lokales SNMP' : undefined
          }
          fullWidth
          // eslint-disable-next-line jsx-a11y/no-autofocus -- gewollt: Fokus ins erste Feld des gerade geöffneten Dialogs
          autoFocus
        >
          <MenuItem value="SWITCH">Switch</MenuItem>
          <MenuItem value="SD_RED">Sophos SD-RED</MenuItem>
        </TextField>

        {/* „Von Switch kopieren" nur für echte Switche beim Anlegen. */}
        {form.kind === 'SWITCH' && !isEdit && (switchList?.length ?? 0) > 0 && (
          <TextField
            select
            label="Von Switch kopieren"
            value={copyFromId}
            onChange={(e) => applyCopyFrom(e.target.value)}
            helperText="Übernimmt alle Daten außer Seriennummer, Management-IP und Rack"
            fullWidth
          >
            <MenuItem value="">— leer beginnen —</MenuItem>
            {switchList
              ?.filter((sw) => sw.kind !== 'SD_RED')
              .map((sw) => (
                <MenuItem key={sw.id} value={String(sw.id)}>
                  {sw.hostname}
                </MenuItem>
              ))}
          </TextField>
        )}

        <TextField
          label="Hostname"
          value={form.hostname}
          required
          fullWidth
          error={!!fieldErrors.hostname}
          helperText={fieldErrors.hostname}
          onChange={(e) => {
            setForm((f) => ({ ...f, hostname: e.target.value }));
            setFieldErrors((fe) => ({ ...fe, hostname: undefined }));
          }}
          slotProps={{
            htmlInput: { maxLength: 100, spellCheck: false },
          }}
        />

        {form.kind === 'SWITCH' ? (
          <>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                label="Hersteller"
                value={form.vendor}
                fullWidth
                onChange={(e) => setForm((f) => ({ ...f, vendor: e.target.value }))}
              />
              <TextField
                label="Modell"
                value={form.model}
                fullWidth
                onChange={(e) => setForm((f) => ({ ...f, model: e.target.value }))}
              />
            </Stack>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                label="Management-IP"
                value={form.managementIp}
                fullWidth
                onChange={(e) => setForm((f) => ({ ...f, managementIp: e.target.value }))}
                slotProps={{
                  htmlInput: { inputMode: 'decimal', spellCheck: false },
                }}
              />
              <TextField
                label="Firmware"
                value={form.firmware}
                fullWidth
                onChange={(e) => setForm((f) => ({ ...f, firmware: e.target.value }))}
              />
            </Stack>
            <TextField
              label="Seriennummer"
              value={form.serialNumber}
              fullWidth
              onChange={(e) => setForm((f) => ({ ...f, serialNumber: e.target.value }))}
            />
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                label="Port-Anzahl"
                type="number"
                value={form.portCount}
                fullWidth
                helperText={
                  isEdit
                    ? 'Erhöhen legt neue Ports an, Verringern entfernt nur freie Ports am Ende'
                    : 'Legt die Ports beim Anlegen an (Standard 48)'
                }
                onChange={(e) => setForm((f) => ({ ...f, portCount: e.target.value }))}
                slotProps={{
                  htmlInput: { min: 0, max: 512 },
                }}
              />
              <TextField
                label="davon SFP-Ports"
                type="number"
                value={form.sfpPortCount}
                fullWidth
                helperText={isEdit ? 'setzt die letzten N Ports auf SFP' : 'die letzten N Ports als SFP'}
                onChange={(e) => setForm((f) => ({ ...f, sfpPortCount: e.target.value }))}
                slotProps={{
                  htmlInput: { min: 0, max: 8 },
                }}
              />
            </Stack>
          </>
        ) : (
          <>
            <TextField
              select
              label="Modell"
              value={RED_MODELS[form.model] ? form.model : DEFAULT_RED_MODEL}
              onChange={(e) => {
                const model = e.target.value;
                const preset = RED_MODELS[model];
                setForm((f) => ({
                  ...f,
                  model,
                  ...(isEdit || !preset ? {} : { portCount: String(preset.lan), wanPortCount: String(preset.wan) }),
                }));
              }}
              fullWidth
            >
              {Object.keys(RED_MODELS).map((m) => (
                <MenuItem key={m} value={m}>
                  {m}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label="RED-ID"
              value={form.serialNumber}
              fullWidth
              onChange={(e) => setForm((f) => ({ ...f, serialNumber: e.target.value }))}
            />
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                label="LAN-Ports"
                type="number"
                value={form.portCount}
                fullWidth
                helperText={
                  isEdit
                    ? 'Erhöhen legt neue Ports an, Verringern entfernt nur freie Ports am Ende'
                    : 'aus Modell vorbelegt'
                }
                onChange={(e) => setForm((f) => ({ ...f, portCount: e.target.value }))}
                slotProps={{
                  htmlInput: { min: 0, max: 512 },
                }}
              />
              {!isEdit && (
                <TextField
                  label="WAN-Ports"
                  type="number"
                  value={form.wanPortCount}
                  fullWidth
                  helperText="aus Modell vorbelegt"
                  onChange={(e) => setForm((f) => ({ ...f, wanPortCount: e.target.value }))}
                  slotProps={{
                    htmlInput: { min: 0, max: 4 },
                  }}
                />
              )}
            </Stack>
          </>
        )}

        {/* Namensschema der Ports – nur beim Anlegen; später über „Ports umbenennen". */}
        {!isEdit && (
          <Box>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                select
                fullWidth
                label="Port-Namensschema"
                value={form.patternPreset}
                onChange={(e) => {
                  const key = e.target.value;
                  const p = PORT_PATTERN_PRESETS.find((x) => x.key === key);
                  setForm((f) => ({ ...f, patternPreset: key, portNamePattern: p ? p.pattern : f.portNamePattern }));
                }}
              >
                {PORT_PATTERN_PRESETS.map((p) => (
                  <MenuItem key={p.key} value={p.key}>
                    {p.label}
                  </MenuItem>
                ))}
                <MenuItem value={CUSTOM_PATTERN}>Frei (eigenes Muster)</MenuItem>
              </TextField>
              <TextField
                fullWidth
                label="Muster"
                value={form.portNamePattern}
                required
                error={form.portNamePattern !== '' && !patternValid}
                onChange={(e) =>
                  setForm((f) => ({ ...f, portNamePattern: e.target.value, patternPreset: CUSTOM_PATTERN }))
                }
                slotProps={{
                  htmlInput: { maxLength: PORT_PATTERN_MAX_LENGTH, spellCheck: false },
                }}
              />
            </Stack>
            <Typography
              variant="caption"
              color={patternValid ? 'text.secondary' : 'error'}
              sx={{ display: 'block', mt: 0.5 }}
            >
              {patternValid
                ? `Vorschau: ${patternPreview.join(', ')}${(Number(form.portCount) || 0) > 3 ? ', …' : ''}${form.kind === 'SD_RED' ? ' (WAN-Ports heißen WAN bzw. WAN1, WAN2)' : ''}`
                : 'Das Muster muss den Platzhalter {n} für die Portnummer enthalten.'}
            </Typography>
          </Box>
        )}

        <Typography variant="subtitle2" component="h3">Rackzuordnung</Typography>
        <TextField
          select
          label="Standort"
          value={form.siteId}
          onChange={(e) => {
            const siteId = e.target.value;
            setForm(f => {
              const rack = racks?.find(r => String(r.id) === f.rackId);
              const keepRack = !siteId || String(rack?.room?.floor?.building?.site?.id) === siteId;
              return { ...f, siteId, rackId: keepRack ? f.rackId : '', rackPosition: keepRack ? f.rackPosition : '' };
            });
            setFieldErrors(fe => ({ ...fe, rackPosition: undefined }));
          }}
          helperText="Grenzt die Rackauswahl ein. Bei „Alle Standorte“ sind die Racks nach Standort gruppiert."
          slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
          fullWidth
        >
          <MenuItem value="">Alle Standorte</MenuItem>
          {sites?.map((s) => (
            <MenuItem key={s.id} value={String(s.id)}>
              {s.name}
            </MenuItem>
          ))}
        </TextField>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <RackSelect
            racks={formRacks}
            value={form.rackId}
            loading={racksQ.isLoading}
            error={racksQ.isError ? errorMessage(racksQ.error) : undefined}
            onChange={(rackId) => {
              setForm((f) => ({ ...f, rackId, rackPosition: rackId === f.rackId ? f.rackPosition : '' }));
              setFieldErrors((fe) => ({ ...fe, rackPosition: undefined }));
            }}
          />
          <TextField
            label="Höhe (HE)"
            type="number"
            value={form.rackUnits}
            sx={{ width: { sm: 140 } }}
            onChange={(e) => setForm((f) => ({ ...f, rackUnits: e.target.value }))}
            slotProps={{
              htmlInput: { min: 1 },
            }}
          />
        </Stack>
        <Autocomplete
          freeSolo
          disabled={form.rackId === ''}
          options={positionOptions.map((o) => o.value)}
          value={form.rackPosition}
          inputValue={form.rackPosition}
          onInputChange={(_, v) => {
            setForm((f) => ({ ...f, rackPosition: v }));
            setFieldErrors((fe) => ({ ...fe, rackPosition: undefined }));
          }}
          onChange={(_, v) => setForm((f) => ({ ...f, rackPosition: v ?? '' }))}
          getOptionLabel={(o) => `${o}`}
          renderOption={(props, option) => {
            const { key: _key, ...rest } = props as typeof props & { key?: string };
            const hint = positionOptions.find((o) => o.value === option)?.hint;
            return (
              <Box component="li" key={option} {...rest} sx={{ display: 'flex', gap: 1, alignItems: 'baseline' }}>
                <Typography variant="body2">HE {option}</Typography>
                {hint && (
                  <Typography
                    variant="caption"
                    sx={{
                      color: 'text.secondary',
                    }}
                  >
                    {hint}
                  </Typography>
                )}
              </Box>
            );
          }}
          renderInput={(params) => (
            <TextField
              {...params}
              label="Position (HE)"
              error={!!fieldErrors.rackPosition}
              helperText={fieldErrors.rackPosition ?? positionHint}
              slotProps={{
                ...params.slotProps,
                htmlInput: { ...params.slotProps.htmlInput, inputMode: 'numeric' },
              }}
            />
          )}
        />
        {form.rackId !== '' && freeSlotsQ.isSuccess && positionOptions.length === 0 && (
          <Alert severity="warning" sx={{ py: 0 }}>
            In diesem Rack ist kein zusammenhängender Block mit {units} HE frei. Eine freie Eingabe wird vom Server auf
            Überschneidungen geprüft.
          </Alert>
        )}
        {value?.rackId != null && (
          <Box>
            <Button
              size="small"
              color="warning"
              startIcon={<RemoveCircleOutlineIcon />}
              disabled={removeFromRack.isPending}
              onClick={() => value && removeFromRack.mutate(value.id)}
            >
              Aus Rack entfernen
            </Button>
          </Box>
        )}
        <TextField
          label="Beschreibung"
          value={form.description}
          multiline
          minRows={2}
          fullWidth
          onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
          slotProps={{
            htmlInput: { maxLength: 1000 },
          }}
        />
      </Stack>
    </FormDialog>
  );
}

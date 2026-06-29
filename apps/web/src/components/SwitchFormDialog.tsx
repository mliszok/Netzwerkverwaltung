import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Box, Button, MenuItem, Stack, TextField } from '@mui/material';
import RemoveCircleOutlineIcon from '@mui/icons-material/RemoveCircleOutline';
import { api } from '../api/client';
import { FormDialog } from './FormDialog';
import { errorMessage } from '../lib/format';
import type { NodeKind, Rack, Site, SwitchModel } from '../types';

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
  description: string;
}

const EMPTY: SwitchForm = {
  kind: 'SWITCH', hostname: '', vendor: '', model: '', managementIp: '', serialNumber: '', firmware: '',
  siteId: '', rackId: '', rackPosition: '', rackUnits: '1', portCount: '', wanPortCount: '1', sfpPortCount: '0',
  description: '',
};

const RED_VENDOR = 'Sophos';
const RED_MODELS: Record<string, { lan: number; wan: number }> = {
  'SD-RED 20': { lan: 4, wan: 1 },
  'SD-RED 60': { lan: 4, wan: 2 },
};
const DEFAULT_RED_MODEL = 'SD-RED 20';

function toForm(sw: SwitchModel): SwitchForm {
  return {
    kind: sw.kind ?? 'SWITCH',
    hostname: sw.hostname,
    vendor: sw.vendor ?? '',
    model: sw.model ?? '',
    managementIp: sw.managementIp ?? '',
    serialNumber: sw.serialNumber ?? '',
    firmware: sw.firmware ?? '',
    siteId: sw.rack?.room?.floor?.building?.site?.id != null
      ? String(sw.rack.room.floor.building.site.id)
      : '',
    rackId: sw.rackId != null ? String(sw.rackId) : '',
    rackPosition: sw.rackPosition != null ? String(sw.rackPosition) : '',
    rackUnits: String(sw.rackUnits ?? 1),
    portCount: String(sw.portCount),
    wanPortCount: '1',
    sfpPortCount: String(sw.sfpPortCount ?? 0),
    description: sw.description ?? '',
  };
}

/**
 * Anlegen/Bearbeiten eines Netzwerkknotens (Switch oder Sophos SD-RED).
 * Wiederverwendbar in der Liste und in der Switch-Detailansicht.
 * `value === null` => Anlegen, sonst Bearbeiten.
 */
export function SwitchFormDialog({ open, value, onClose }: {
  open: boolean;
  value: SwitchModel | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const isEdit = value != null;
  const [form, setForm] = useState<SwitchForm>(EMPTY);
  const [formError, setFormError] = useState<string>();
  const [copyFromId, setCopyFromId] = useState('');

  const { data: switchList } = useQuery({
    queryKey: ['switches'],
    queryFn: async () => (await api.get<SwitchModel[]>('/switches')).data,
    enabled: open,
  });
  const { data: racks } = useQuery({
    queryKey: ['racks'],
    queryFn: async () => (await api.get<Rack[]>('/racks')).data,
    enabled: open,
  });
  const { data: sites } = useQuery({
    queryKey: ['sites'],
    queryFn: async () => (await api.get<Site[]>('/sites')).data,
    enabled: open,
  });

  // Formular bei jedem Öffnen (oder Wechsel des bearbeiteten Switches) befüllen.
  useEffect(() => {
    if (open) { setForm(value ? toForm(value) : EMPTY); setCopyFromId(''); setFormError(undefined); }
  }, [open, value]);

  // Daten eines bestehenden Switches übernehmen – außer Seriennummer, Management-IP,
  // den Rack-/Standort-Feldern und der Beschreibung.
  const applyCopyFrom = (id: string) => {
    setCopyFromId(id);
    const src = (switchList ?? []).find((sw) => String(sw.id) === id);
    if (!src) return;
    setForm({ ...toForm(src), serialNumber: '', managementIp: '', siteId: '', rackId: '', rackPosition: '', description: '' });
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const num = (s: string) => (s.trim() === '' ? undefined : Number(s));
      const orNullStr = (s: string) => (s.trim() === '' ? null : s.trim());
      const orNullNum = (s: string) => (s.trim() === '' ? null : Number(s));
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
        // Rack-Felder nur senden, wenn tatsächlich geändert (sonst „verbaut"-Schutz).
        const newRackId = orNullNum(form.rackId);
        const newPos = orNullNum(form.rackPosition);
        if (newRackId !== (value?.rackId ?? null)) payload.rackId = newRackId;
        if (newPos !== (value?.rackPosition ?? null)) payload.rackPosition = newPos;
        if (form.kind === 'SWITCH') {
          const newSfp = num(form.sfpPortCount) ?? 0;
          if (newSfp !== (value?.sfpPortCount ?? 0)) payload.sfpPortCount = newSfp;
        }
        await api.patch(`/switches/${value!.id}`, payload);
      } else {
        payload.rackId = orNullNum(form.rackId);
        payload.rackPosition = orNullNum(form.rackPosition);
        if (form.kind === 'SD_RED') payload.wanPortCount = num(form.wanPortCount) ?? 1;
        if (form.kind === 'SWITCH') payload.sfpPortCount = num(form.sfpPortCount) ?? 0;
        await api.post('/switches', payload);
      }
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['switches'] });
      if (isEdit) await qc.invalidateQueries({ queryKey: ['switch', String(value!.id)] });
      onClose();
    },
    onError: (e) => setFormError(errorMessage(e)),
  });

  const removeFromRack = useMutation({
    mutationFn: async (id: number) => { await api.post(`/switches/${id}/remove-from-rack`); },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['switches'] });
      if (isEdit) await qc.invalidateQueries({ queryKey: ['switch', String(value!.id)] });
      setForm((f) => ({ ...f, siteId: '', rackId: '', rackPosition: '' }));
    },
    onError: (e) => setFormError(errorMessage(e)),
  });

  // Racks des gewählten Standorts (erst nach Standortwahl auswählbar).
  const formRacks = form.siteId === ''
    ? []
    : (racks ?? []).filter((r) => r.room?.floor?.building?.site?.id === Number(form.siteId));

  const handleSubmit = async () => {
    setFormError(undefined);
    if (!form.hostname.trim()) { setFormError('Hostname ist erforderlich.'); return; }
    await saveMutation.mutateAsync();
  };

  return (
    <FormDialog
      open={open}
      title={isEdit ? 'Netzwerkknoten bearbeiten' : 'Neuer Netzwerkknoten'}
      onSubmit={handleSubmit}
      onCancel={onClose}
      loading={saveMutation.isPending}
      error={formError}
    >
      <Stack spacing={2} sx={{ mt: 1 }}>
        {/* Typ zuerst – steuert, welche Felder darunter erscheinen. */}
        <TextField
          select label="Typ" value={form.kind}
          onChange={(e) => {
            const kind = e.target.value as NodeKind;
            if (kind === 'SD_RED') {
              const preset = RED_MODELS[DEFAULT_RED_MODEL];
              setForm((f) => ({
                ...f, kind, vendor: RED_VENDOR, model: DEFAULT_RED_MODEL, managementIp: '', firmware: '',
                portCount: isEdit ? f.portCount : String(preset.lan), wanPortCount: String(preset.wan),
              }));
            } else {
              setForm((f) => ({ ...f, kind }));
            }
          }}
          helperText={form.kind === 'SD_RED'
            ? 'Sophos SD-RED: wenige LAN-Ports + WAN-Uplink, kein lokales SNMP'
            : undefined}
          fullWidth autoFocus
        >
          <MenuItem value="SWITCH">Switch</MenuItem>
          <MenuItem value="SD_RED">Sophos SD-RED</MenuItem>
        </TextField>

        {/* „Von Switch kopieren" nur für echte Switche beim Anlegen. */}
        {form.kind === 'SWITCH' && !isEdit && (switchList?.length ?? 0) > 0 && (
          <TextField
            select label="Von Switch kopieren" value={copyFromId}
            onChange={(e) => applyCopyFrom(e.target.value)}
            helperText="Übernimmt alle Daten außer Seriennummer und Management-IP" fullWidth
          >
            <MenuItem value="">— leer beginnen —</MenuItem>
            {switchList?.map((sw) => <MenuItem key={sw.id} value={String(sw.id)}>{sw.hostname}</MenuItem>)}
          </TextField>
        )}

        <TextField label="Hostname" value={form.hostname} required fullWidth
          onChange={(e) => setForm((f) => ({ ...f, hostname: e.target.value }))} />

        {form.kind === 'SWITCH' ? (
          <>
            <Stack direction="row" spacing={2}>
              <TextField label="Hersteller" value={form.vendor} fullWidth
                onChange={(e) => setForm((f) => ({ ...f, vendor: e.target.value }))} />
              <TextField label="Modell" value={form.model} fullWidth
                onChange={(e) => setForm((f) => ({ ...f, model: e.target.value }))} />
            </Stack>
            <Stack direction="row" spacing={2}>
              <TextField label="Management-IP" value={form.managementIp} fullWidth
                onChange={(e) => setForm((f) => ({ ...f, managementIp: e.target.value }))} />
              <TextField label="Firmware" value={form.firmware} fullWidth
                onChange={(e) => setForm((f) => ({ ...f, firmware: e.target.value }))} />
            </Stack>
            <TextField label="Seriennummer" value={form.serialNumber} fullWidth
              onChange={(e) => setForm((f) => ({ ...f, serialNumber: e.target.value }))} />
            <Stack direction="row" spacing={2}>
              <TextField label="Port-Anzahl" type="number" value={form.portCount} fullWidth
                helperText={isEdit
                  ? 'Erhöhen legt neue Ports an, Verringern entfernt nur freie Ports am Ende'
                  : 'Legt die Ports beim Anlegen an'}
                onChange={(e) => setForm((f) => ({ ...f, portCount: e.target.value }))} />
              <TextField label="davon SFP-Ports" type="number" value={form.sfpPortCount} fullWidth
                helperText={isEdit ? 'setzt die letzten N Ports auf SFP' : 'die letzten N Ports als SFP'}
                onChange={(e) => setForm((f) => ({ ...f, sfpPortCount: e.target.value }))} />
            </Stack>
          </>
        ) : (
          <>
            <TextField
              select label="Modell" value={RED_MODELS[form.model] ? form.model : DEFAULT_RED_MODEL}
              onChange={(e) => {
                const model = e.target.value;
                const preset = RED_MODELS[model];
                setForm((f) => ({
                  ...f, model,
                  ...(isEdit || !preset ? {} : { portCount: String(preset.lan), wanPortCount: String(preset.wan) }),
                }));
              }}
              fullWidth
            >
              {Object.keys(RED_MODELS).map((m) => <MenuItem key={m} value={m}>{m}</MenuItem>)}
            </TextField>
            <TextField label="RED-ID" value={form.serialNumber} fullWidth
              onChange={(e) => setForm((f) => ({ ...f, serialNumber: e.target.value }))} />
            <Stack direction="row" spacing={2}>
              <TextField label="LAN-Ports" type="number" value={form.portCount} fullWidth
                helperText={isEdit
                  ? 'Erhöhen legt neue Ports an, Verringern entfernt nur freie Ports am Ende'
                  : 'aus Modell vorbelegt'}
                onChange={(e) => setForm((f) => ({ ...f, portCount: e.target.value }))} />
              {!isEdit && (
                <TextField label="WAN-Ports" type="number" value={form.wanPortCount} fullWidth
                  helperText="aus Modell vorbelegt"
                  onChange={(e) => setForm((f) => ({ ...f, wanPortCount: e.target.value }))} />
              )}
            </Stack>
          </>
        )}

        <TextField
          select label="Standort" value={form.siteId}
          onChange={(e) => setForm((f) => ({ ...f, siteId: e.target.value, rackId: '' }))} fullWidth
        >
          <MenuItem value="">— keiner —</MenuItem>
          {sites?.map((s) => <MenuItem key={s.id} value={String(s.id)}>{s.name}</MenuItem>)}
        </TextField>
        <Stack direction="row" spacing={2}>
          <TextField
            select label="Rack" value={form.rackId} disabled={form.siteId === ''}
            helperText={form.siteId === '' ? 'Erst einen Standort wählen' : undefined} fullWidth
            onChange={(e) => setForm((f) => ({ ...f, rackId: e.target.value }))}
          >
            <MenuItem value="">— keines —</MenuItem>
            {formRacks.map((r) => (
              <MenuItem key={r.id} value={String(r.id)}>{r.name}{r.room?.name ? ` · ${r.room.name}` : ''}</MenuItem>
            ))}
          </TextField>
          <TextField label="Position (HE)" type="number" value={form.rackPosition} fullWidth
            onChange={(e) => setForm((f) => ({ ...f, rackPosition: e.target.value }))} />
          <TextField label="Höhe (HE)" type="number" value={form.rackUnits} fullWidth
            onChange={(e) => setForm((f) => ({ ...f, rackUnits: e.target.value }))} />
        </Stack>
        {value?.rackId != null && (
          <Box>
            <Button size="small" color="warning" startIcon={<RemoveCircleOutlineIcon />}
              disabled={removeFromRack.isPending}
              onClick={() => value && removeFromRack.mutate(value.id)}>
              Aus Rack entfernen
            </Button>
          </Box>
        )}
        <TextField label="Beschreibung" value={form.description} multiline minRows={2} fullWidth
          onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
      </Stack>
    </FormDialog>
  );
}

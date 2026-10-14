/* eslint-disable react-refresh/only-export-components -- Formular-/Hilfsfunktionen gehören fachlich zur Komponente; Fast Refresh lädt diese Datei dann vollständig neu. */
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Button,
  Checkbox,
  Divider,
  FormControlLabel,
  IconButton,
  InputAdornment,
  MenuItem,
  Stack,
  Switch,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import ClearIcon from '@mui/icons-material/Clear';
import SettingsInputHdmiIcon from '@mui/icons-material/SettingsInputHdmi';
import SettingsEthernetIcon from '@mui/icons-material/SettingsEthernet';
import LinkOffIcon from '@mui/icons-material/LinkOff';
import { api } from '../../api/client';
import { queryKeys, useDevices, useOutlets, useRooms, useSwitches } from '../../api/queries';
import { emptyToNull, normalizePayload, numberOrNull } from '../../lib/useCrudDialog';
import { errorMessage, errorStatus, roomLabel } from '../../lib/format';
import { toast } from '../../lib/toast';
import { DEVICE_STATUSES, DEVICE_TYPES, deviceStatusLabel, labelDeviceType, nodeKindLabel } from '../../lib/labels';
import { FormDialog } from '../FormDialog';
import { RoomPicker } from '../RoomPicker';
import { EntitySelect, type EntityOption } from '../EntitySelect';
import { IpAddressField } from './IpAddressField';
import { OutletQuickCreateDialog } from './OutletQuickCreateDialog';
import type { Device, DeviceStatus, DeviceType, Port } from '../../types';

/** Anschlussart: keine, Datendose (strukturierte Verkabelung) oder direkt am Switch-Port. */
export type DeviceConnectionMode = 'none' | 'outlet' | 'port';

export interface DeviceFormValues {
  name: string;
  type: DeviceType;
  status: DeviceStatus;
  ipAddress: string;
  macAddress: string;
  roomId: string;
  connection: DeviceConnectionMode;
  outletId: string;
  /** Netzwerkknoten für die Port-Auswahl (nur UI, nicht Teil des Payloads). */
  switchId: string;
  portId: string;
  /** Datendose darf bereits von anderen Geräten belegt sein (Durchschleifung, z. B. Telefon + PC). */
  allowSharedOutlet: boolean;
  serialNumber: string;
  commissionedAt: string;
  decommissionedAt: string;
  warrantyUntil: string;
  replacedById: string;
}

export const EMPTY_DEVICE_FORM: DeviceFormValues = {
  name: '',
  type: 'PC',
  status: 'ACTIVE',
  ipAddress: '',
  macAddress: '',
  roomId: '',
  connection: 'none',
  outletId: '',
  switchId: '',
  portId: '',
  allowSharedOutlet: false,
  serialNumber: '',
  commissionedAt: '',
  decommissionedAt: '',
  warrantyUntil: '',
  replacedById: '',
};

// ISO-Datum (evtl. mit Uhrzeit) auf das reine yyyy-mm-dd für <input type="date"> kürzen.
const dateInput = (v?: string | null) => (v ? v.slice(0, 10) : '');

/** Gerät → Formularwerte (für „Bearbeiten"). */
export function deviceToForm(d: Device): DeviceFormValues {
  const sharedOutlet = (d.outlet?.devices ?? []).some((x) => x.id !== d.id);
  return {
    name: d.name,
    type: d.type,
    status: d.status,
    ipAddress: d.ipAddress ?? '',
    macAddress: d.macAddress ?? '',
    roomId: d.roomId != null ? String(d.roomId) : '',
    connection: d.portId != null ? 'port' : d.outletId != null ? 'outlet' : 'none',
    outletId: d.outletId != null ? String(d.outletId) : '',
    switchId:
      d.port?.switch?.id != null ? String(d.port.switch.id) : d.port?.switchId != null ? String(d.port.switchId) : '',
    portId: d.portId != null ? String(d.portId) : '',
    allowSharedOutlet: sharedOutlet,
    serialNumber: d.serialNumber ?? '',
    commissionedAt: dateInput(d.commissionedAt),
    decommissionedAt: dateInput(d.decommissionedAt),
    warrantyUntil: dateInput(d.warrantyUntil),
    replacedById: d.replacedById != null ? String(d.replacedById) : '',
  };
}

export interface DeviceFormDialogProps {
  open: boolean;
  onClose: () => void;
  /** Zu bearbeitendes Gerät; ohne Angabe wird angelegt. */
  device?: Device | null;
  /** Vorbelegung beim Anlegen (z. B. Raum aus `?roomId=`, IP/Hostname aus einer Reservierung). */
  initial?: Partial<DeviceFormValues>;
  reservationId?: number;
  purpose?: 'move';
  /** Nach erfolgreichem Speichern mit der Serverantwort. */
  onSaved?: (device: Device, info: { mode: 'create' | 'edit' }) => void;
}

/** Kurztext zur aktuellen Belegung eines Switch-Ports (für die Port-Auswahl). */
function portOccupancy(p: Port, selfDeviceId?: number): { text?: string; blocked: boolean } {
  if (p.linkedPort)
    return {
      text: `Uplink zu ${p.linkedPort.switch?.hostname ?? 'Netzwerkknoten'} ${p.linkedPort.name}`,
      blocked: true,
    };
  if (p.patchPanelPort) {
    return {
      text: `gepatcht: ${p.patchPanelPort.patchPanel?.name ?? 'Patchfeld'} · Port ${p.patchPanelPort.number}`,
      blocked: true,
    };
  }
  if (p.device && p.device.id !== selfDeviceId) return { text: `belegt: ${p.device.name}`, blocked: true };
  if (p.device) return { text: 'aktuell dieses Gerät', blocked: false };
  return { text: undefined, blocked: false };
}

/**
 * Geräteformular (Anlegen/Bearbeiten) als eigenständiger Dialog – genutzt von der
 * Geräteliste, der Gerätedetailseite und dem IPAM („Gerät aus Reservierung anlegen").
 *
 * - Anschluss wahlweise „Datendose" ODER „Switch-Port" (gegenseitig exklusiv; das
 *   Backend lehnt beides zugleich mit 400 ab, belegte Ports mit 409 → inline).
 * - „Datendose mehrfach belegen": belegte Dosen bleiben wählbar (Hinweis „bereits: …").
 * - IP-Feld mit Subnetz-Erkennung, Konfliktwarnung und „nächste freie".
 */
export function DeviceFormDialog({ open, onClose, device, initial, reservationId, purpose, onSaved }: DeviceFormDialogProps) {
  const qc = useQueryClient();
  const isEdit = !!device;
  const [form, setForm] = useState<DeviceFormValues>(EMPTY_DEVICE_FORM);
  const [error, setError] = useState<string>();
  const [portError, setPortError] = useState<string>();
  const [outletCreateOpen, setOutletCreateOpen] = useState(false);
  const [version, setVersion] = useState<string>();
  const [baseline, setBaseline] = useState<DeviceFormValues>(EMPTY_DEVICE_FORM);
  const [conflict, setConflict] = useState<Device>();
  const [moveConfirmed, setMoveConfirmed] = useState(false);
  const [showOtherRoomOutlets, setShowOtherRoomOutlets] = useState(false);
  const patch = (fields: Partial<DeviceFormValues>) => { setForm((f) => ({ ...f, ...fields })); setMoveConfirmed(false); };

  // Bei jedem Öffnen aus Gerät bzw. Vorbelegung neu befüllen.
  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Formular beim Öffnen zurücksetzen; der Dialog bleibt gemountet
    setError(undefined);
    setPortError(undefined);
    setForm(device ? deviceToForm(device) : { ...EMPTY_DEVICE_FORM, ...(initial ?? {}) });
    setBaseline(device ? deviceToForm(device) : { ...EMPTY_DEVICE_FORM, ...(initial ?? {}) });
    setVersion(device?.updatedAt);
    setConflict(undefined); setMoveConfirmed(false);
    setShowOtherRoomOutlets(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, device?.id]);

  const { data: rooms } = useRooms({ enabled: open });
  const { data: outlets } = useOutlets({ enabled: open });
  const { data: switches } = useSwitches({ enabled: open });
  const { data: devices } = useDevices({ enabled: open });
  const { data: ports, isFetching: portsLoading } = useQuery({
    queryKey: queryKeys.ports.bySwitch(form.switchId),
    queryFn: async () => (await api.get<Port[]>('/ports', { params: { switchId: form.switchId } })).data,
    enabled: open && form.switchId !== '',
  });

  const currentOutlet = outlets?.find((o) => String(o.id) === form.outletId);

  const outletOutsideRoom = !!currentOutlet && form.roomId !== '' && String(currentOutlet.roomId ?? '') !== form.roomId;

  // Außerhalb des Geräteraums nur freie, intakte Dosen ergänzen. Die aktuelle
  // Zuordnung bleibt auch beim Ausschalten des reinen Anzeigefilters sichtbar.
  const outletOptions = useMemo<EntityOption[]>(
    () =>
      (outlets ?? [])
        .filter((o) => form.roomId === '' || String(o.roomId) === form.roomId || String(o.id) === form.outletId ||
          (showOtherRoomOutlets && !o.defective && !(o.devices ?? []).some((d) => d.id !== device?.id)))
        .map((o) => {
          const others = (o.devices ?? []).filter((d) => d.id !== device?.id);
          const isCurrent = String(o.id) === form.outletId;
          const subParts: string[] = [];
          if (o.room) subParts.push(roomLabel(o.room));
          else subParts.push('Ohne Raum');
          if (others.length > 0) subParts.push(`bereits: ${others.map((d) => d.name).join(', ')}`);
          if (o.defective) subParts.push('defekt');
          return {
            id: o.id,
            label: o.label,
            group: form.roomId === '' || showOtherRoomOutlets || outletOutsideRoom ? (o.room ? roomLabel(o.room) : 'Ohne Raum') : undefined,
            sub: subParts.join(' · ') || undefined,
            // Defekte Dosen lehnt das Backend ab; belegte nur mit „mehrfach belegen".
            disabled: !isCurrent && (o.defective || (others.length > 0 && !form.allowSharedOutlet)),
          };
        }),
    [outlets, form.roomId, form.outletId, form.allowSharedOutlet, device?.id, showOtherRoomOutlets, outletOutsideRoom],
  );

  const portOptions = useMemo<EntityOption[]>(
    () =>
      (ports ?? []).map((p) => {
        const occ = portOccupancy(p, device?.id);
        return {
          id: p.id,
          label: p.name,
          sub: occ.text,
          disabled: occ.blocked && String(p.id) !== form.portId,
        };
      }),
    [ports, device?.id, form.portId],
  );

  const switchOptions = useMemo<EntityOption[]>(
    () =>
      (switches ?? []).map((s) => ({
        id: s.id,
        label: s.hostname,
        sub: [s.kind ? nodeKindLabel[s.kind] : null, s.rack?.room?.name].filter(Boolean).join(' · ') || undefined,
      })),
    [switches],
  );

  const successorOptions = useMemo<EntityOption[]>(
    () =>
      (devices ?? [])
        .filter((o) => o.id !== device?.id)
        .map((o) => ({
          id: o.id,
          label: o.name,
          sub: [labelDeviceType(o.type), o.ipAddress].filter(Boolean).join(' · ') || undefined,
        })),
    [devices, device?.id],
  );

  const save = useMutation({
    mutationFn: async () => {
      const base: Record<string, unknown> = {
        name: form.name,
        type: form.type,
        status: form.status,
        ipAddress: emptyToNull(form.ipAddress),
        macAddress: emptyToNull(form.macAddress),
        roomId: numberOrNull(form.roomId),
        serialNumber: emptyToNull(form.serialNumber),
        commissionedAt: emptyToNull(form.commissionedAt),
        decommissionedAt: emptyToNull(form.decommissionedAt),
        warrantyUntil: emptyToNull(form.warrantyUntil),
        replacedById: numberOrNull(form.replacedById),
      };
      // Anschluss exklusiv: die jeweils andere Verbindung wird gelöst.
      const outletId = form.connection === 'outlet' ? numberOrNull(form.outletId) : null;
      const portId = form.connection === 'port' ? numberOrNull(form.portId) : null;
      if (outletId != null && outletOutsideRoom) base.keepRoom = true;
      if (isEdit) {
        base.expectedUpdatedAt = version;
        base.outletId = outletId;
        base.portId = portId;
        return (await api.patch<Device>(`/devices/${device!.id}`, normalizePayload(base))).data;
      }
      // Beim Anlegen null-Werte weglassen (CreateDeviceDto kennt für outletId kein null).
      if (outletId != null) base.outletId = outletId;
      if (portId != null) base.portId = portId;
      if (reservationId != null) base.reservationId = reservationId;
      return (await api.post<Device>('/devices', normalizePayload(base))).data;
    },
    onSuccess: async (result) => {
      const touchedSwitches = new Set<number>();
      if (form.switchId) touchedSwitches.add(Number(form.switchId));
      // Die Liste liefert den Port nur als Kurzreferenz { id, name, switch } – ohne switchId.
      const prevSwitchId = device?.port?.switch?.id ?? device?.port?.switchId;
      if (prevSwitchId) touchedSwitches.add(prevSwitchId);
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.devices.all }),
        qc.invalidateQueries({ queryKey: queryKeys.devices.details }),
        qc.invalidateQueries({ queryKey: queryKeys.outlets.all }),
        qc.invalidateQueries({ queryKey: queryKeys.outlets.details }),
        qc.invalidateQueries({ queryKey: queryKeys.switches.details }),
        qc.invalidateQueries({ queryKey: queryKeys.rooms.details }),
        qc.invalidateQueries({ queryKey: queryKeys.dashboard.stats }),
        ...[...touchedSwitches].map((id) => qc.invalidateQueries({ queryKey: queryKeys.ports.bySwitch(id) })),
      ]);
      toast.success(reservationId ? 'Gerät angelegt und Reservierung übernommen.' : `Gerät ${isEdit ? 'gespeichert' : 'angelegt'}.`);
      onSaved?.(result, { mode: isEdit ? 'edit' : 'create' });
      onClose();
    },
    onError: async (e) => {
      const msg = errorMessage(e);
      setError(msg);
      // Belegter Port (409) zusätzlich direkt am Port-Feld anzeigen.
      if (form.connection === 'port' && errorStatus(e) === 409) setPortError(msg);
      if (device && errorStatus(e) === 409) {
        try { const latest = (await api.get<Device>(`/devices/${device.id}`)).data; if (latest.updatedAt !== version) setConflict(latest); } catch { /* ursprünglichen Konflikt anzeigen */ }
      }
    },
  });

  const submit = async () => {
    setError(undefined);
    setPortError(undefined);
    if (!form.name.trim()) {
      setError('Name ist erforderlich.');
      return;
    }
    if (purpose === 'move' && !moveConfirmed) { setError('Die Umzugsvorschau bitte prüfen und bewusst bestätigen.'); return; }
    if (form.connection === 'outlet' && form.outletId === '') {
      setError('Bitte eine Datendose wählen oder den Anschluss auf „keiner" stellen.');
      return;
    }
    if (form.connection === 'port' && form.portId === '') {
      setError('Bitte einen Switch-Port wählen oder den Anschluss auf „keiner" stellen.');
      return;
    }
    try {
      await save.mutateAsync();
    } catch {
      /* Meldung steht in `error` */
    }
  };

  return (
    <>
      <FormDialog
        open={open}
        dirty={JSON.stringify(form) !== JSON.stringify(baseline)}
        title={purpose === 'move' ? 'Gerät umziehen' : isEdit ? 'Gerät bearbeiten' : 'Neues Gerät'}
        submitLabel={purpose === 'move' ? 'Umzug bestätigen' : 'Speichern'}
        onSubmit={submit}
        onCancel={onClose}
        loading={save.isPending}
        error={error}
      >
          <Stack spacing={2} sx={{ mt: 1 }}>
            {purpose === 'move' && <Alert severity="info"><Typography>1. Zielraum und Anschluss wählen. Mit „Freie Datendosen außerhalb des Raums anzeigen“ bleibt der gewählte Geräteraum erhalten; „keiner“ trennt den bisherigen Anschluss.</Typography><Typography>2. Vorschau: {device?.room?.name ?? 'ohne Raum'} → {rooms?.find(r => String(r.id) === form.roomId)?.name ?? 'ohne Raum'} · {device?.outlet?.label ?? device?.port?.name ?? 'kein Anschluss'} → {form.connection === 'outlet' ? currentOutlet?.label ?? 'Dose wählen' : form.connection === 'port' ? ports?.find(p => String(p.id) === form.portId)?.name ?? 'Port wählen' : 'kein Anschluss'} · IP {device?.ipAddress ?? 'keine'} → {form.ipAddress || 'keine'}</Typography><FormControlLabel label="3. Zielanschluss und IP geprüft" control={<Checkbox checked={moveConfirmed} onChange={e => setMoveConfirmed(e.target.checked)} />} /></Alert>}
            {conflict && <Alert severity="warning"><Typography>Aktueller Serverstand: {conflict.name} · {conflict.room?.name ?? 'ohne Raum'} · {conflict.ipAddress ?? 'keine IP'}</Typography>{(Object.keys(form) as (keyof DeviceFormValues)[]).filter(key => deviceToForm(conflict)[key] !== baseline[key]).map(key => <Typography key={key} variant="body2">{key}: Server {String(deviceToForm(conflict)[key]) || 'leer'} · Entwurf {String(form[key]) || 'leer'}</Typography>)}<Button onClick={() => { const latest = deviceToForm(conflict); const next = { ...latest }; for (const key of Object.keys(form) as (keyof DeviceFormValues)[]) if (form[key] !== baseline[key]) Object.assign(next, { [key]: form[key] }); setForm(next); setBaseline(latest); setVersion(conflict.updatedAt); setConflict(undefined); setError(undefined); setPortError(undefined); setMoveConfirmed(false); }}>Meine geänderten Felder nach Vergleich übernehmen</Button><Button onClick={() => { const latest = deviceToForm(conflict); setForm(latest); setBaseline(latest); setVersion(conflict.updatedAt); setConflict(undefined); setError(undefined); setPortError(undefined); }}>Serverstand laden und Entwurf verwerfen</Button></Alert>}
          <TextField
            label="Name"
            value={form.name}
            onChange={(e) => patch({ name: e.target.value })}
            required
            fullWidth
            // eslint-disable-next-line jsx-a11y/no-autofocus -- gewollt: Fokus ins erste Feld des gerade geöffneten Dialogs
            autoFocus
          />
          <Stack direction="row" spacing={2}>
            <TextField
              select
              label="Typ"
              value={form.type}
              fullWidth
              onChange={(e) => patch({ type: e.target.value as DeviceType })}
            >
              {DEVICE_TYPES.map((t) => (
                <MenuItem key={t.value} value={t.value}>
                  {t.label}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              label="Status"
              value={form.status}
              fullWidth
              onChange={(e) => patch({ status: e.target.value as DeviceStatus })}
            >
              {DEVICE_STATUSES.map((s) => (
                <MenuItem key={s} value={s}>
                  {deviceStatusLabel[s]}
                </MenuItem>
              ))}
            </TextField>
          </Stack>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{
              alignItems: 'flex-start',
            }}
          >
            <IpAddressField
              value={form.ipAddress}
              onChange={(ipAddress) => patch({ ipAddress })}
              excludeDeviceId={device?.id}
            />
            <TextField
              label="MAC-Adresse"
              value={form.macAddress}
              fullWidth
              placeholder="aa:bb:cc:dd:ee:ff"
              onChange={(e) => patch({ macAddress: e.target.value })}
              slotProps={{
                htmlInput: { spellCheck: false, autoComplete: 'off' },
              }}
            />
          </Stack>

          {/* Raumwechsel darf bei bewusst erweitertem Filter die Verbindung behalten. */}
          <RoomPicker
            rooms={rooms ?? []}
            value={form.roomId}
            allowCreate
            onChange={(roomId) => {
              const keep = currentOutlet && (showOtherRoomOutlets || String(currentOutlet.roomId) === roomId);
              patch({ roomId, outletId: keep ? form.outletId : '' });
            }}
          />

          <Divider textAlign="left">
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
              }}
            >
              Anschluss
            </Typography>
          </Divider>
          <ToggleButtonGroup
            exclusive
            size="small"
            value={form.connection}
            onChange={(_, v: DeviceConnectionMode | null) => {
              if (v) {
                patch({ connection: v });
                setPortError(undefined);
              }
            }}
            aria-label="Anschlussart"
          >
            <ToggleButton value="none" aria-label="Kein Anschluss">
              <LinkOffIcon fontSize="small" sx={{ mr: 0.5 }} /> keiner
            </ToggleButton>
            <ToggleButton value="outlet" aria-label="Datendose">
              <SettingsInputHdmiIcon fontSize="small" sx={{ mr: 0.5 }} /> Datendose
            </ToggleButton>
            <ToggleButton value="port" aria-label="Switch-Port">
              <SettingsEthernetIcon fontSize="small" sx={{ mr: 0.5 }} /> Switch-Port (direkt)
            </ToggleButton>
          </ToggleButtonGroup>

          {form.connection === 'outlet' && (
            <>
              <FormControlLabel
                control={<Switch size="small" checked={showOtherRoomOutlets} disabled={form.roomId === ''}
                  onChange={(e) => setShowOtherRoomOutlets(e.target.checked)} />}
                label={<Typography variant="body2">Freie Datendosen außerhalb des Raums anzeigen</Typography>}
              />
              <Typography variant="caption" color="text.secondary">
                {form.roomId === '' ? 'Ohne gewählten Geräteraum werden bereits alle Räume angezeigt.' :
                  showOtherRoomOutlets ? 'Zusätzlich werden freie, intakte Datendosen aller Räume dieses Mandanten angezeigt. Der Geräteraum bleibt erhalten.' :
                    'Die Auswahl ist auf den Geräteraum beschränkt. Eine bestehende Zuordnung bleibt sichtbar.'}
              </Typography>
              <EntitySelect
                label="Datendose"
                required
                value={form.outletId === '' ? '' : Number(form.outletId)}
                onChange={(id) => {
                  const o = outlets?.find((x) => x.id === id);
                  // Bei erweitertem Filter Geräteraum und Anschlussraum getrennt
                  // halten; ohne Geräteraum weiterhin den Raum der Dose übernehmen.
                  patch({
                    outletId: id === '' ? '' : String(id),
                    ...(o && !(form.roomId !== '' && (showOtherRoomOutlets || outletOutsideRoom)) ?
                      { roomId: o.roomId != null ? String(o.roomId) : '' } : {}),
                  });
                }}
                placeholder={form.roomId === '' || showOtherRoomOutlets ? 'alle Räume durchsuchen…' : 'Datendose im Raum suchen…'}
                options={outletOptions}
                onCreateNew={() => setOutletCreateOpen(true)}
                createLabel="Datendose anlegen"
              />
              {outletOutsideRoom && <Alert severity="info" variant="outlined">
                Datendose in {currentOutlet.room ? roomLabel(currentOutlet.room) : 'einem nicht zugeordneten Raum'}.
                {' '}Das Gerät bleibt im gewählten Raum.
              </Alert>}
              <FormControlLabel
                control={
                  <Checkbox
                    size="small"
                    checked={form.allowSharedOutlet}
                    onChange={(e) => patch({ allowSharedOutlet: e.target.checked })}
                  />
                }
                label={
                  <Typography variant="body2">
                    Datendose mehrfach belegen (Durchschleifung, z. B. Telefon + PC)
                  </Typography>
                }
              />
              {currentOutlet && (currentOutlet.devices ?? []).some((d) => d.id !== device?.id) && (
                <Alert severity="info" variant="outlined" sx={{ py: 0 }}>
                  An dieser Datendose hängt bereits:{' '}
                  {(currentOutlet.devices ?? [])
                    .filter((d) => d.id !== device?.id)
                    .map((d) => d.name)
                    .join(', ')}
                  .
                </Alert>
              )}
            </>
          )}

          {form.connection === 'port' && (
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <EntitySelect
                label="Netzwerkknoten"
                required
                value={form.switchId === '' ? '' : Number(form.switchId)}
                onChange={(id) => {
                  patch({ switchId: id === '' ? '' : String(id), portId: '' });
                  setPortError(undefined);
                }}
                placeholder="suchen…"
                options={switchOptions}
              />
              <Stack sx={{ width: '100%' }} spacing={0.5}>
                <EntitySelect
                  label={portsLoading ? 'Ports werden geladen …' : 'Freier Port'}
                  required
                  disabled={form.switchId === ''}
                  value={form.portId === '' ? '' : Number(form.portId)}
                  onChange={(id) => {
                    patch({ portId: id === '' ? '' : String(id) });
                    setPortError(undefined);
                  }}
                  placeholder="Port suchen…"
                  options={portOptions}
                />
                {portError && (
                  <Typography
                    variant="caption"
                    role="alert"
                    sx={{
                      color: 'error.main',
                    }}
                  >
                    {portError}
                  </Typography>
                )}
              </Stack>
            </Stack>
          )}

          <Divider textAlign="left">
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
              }}
            >
              Lebenszyklus / Inventar
            </Typography>
          </Divider>
          <TextField
            label="Seriennummer"
            value={form.serialNumber}
            fullWidth
            onChange={(e) => patch({ serialNumber: e.target.value })}
          />
          <Stack spacing={0.5}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                type="date"
                label="In Betrieb seit"
                fullWidth
                value={form.commissionedAt}
                onChange={(e) => patch({ commissionedAt: e.target.value })}
                slotProps={{
                  inputLabel: { shrink: true },
                }}
              />
              <TextField
                type="date"
                label="Außer Betrieb am"
                fullWidth
                value={form.decommissionedAt}
                onChange={(e) => patch({ decommissionedAt: e.target.value })}
                slotProps={{
                  inputLabel: { shrink: true },
                }}
              />
              <TextField
                type="date"
                label="Garantie bis"
                fullWidth
                value={form.warrantyUntil}
                onChange={(e) => patch({ warrantyUntil: e.target.value })}
                slotProps={{
                  input: {
                    endAdornment: form.warrantyUntil ? (
                      <InputAdornment position="end">
                        <IconButton
                          size="small"
                          edge="end"
                          aria-label="Garantie-Datum entfernen"
                          onClick={() => patch({ warrantyUntil: '' })}
                        >
                          <ClearIcon fontSize="small" />
                        </IconButton>
                      </InputAdornment>
                    ) : null,
                  },

                  inputLabel: { shrink: true },
                }}
              />
            </Stack>
            {/* Native Datumsfelder: Anzeigeformat (z. B. mm/dd/yyyy) kommt vom Browser, nicht von der App. */}
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              Das Datumsformat richtet sich nach der Sprache Ihres Browsers.
            </Typography>
          </Stack>
          {/* Nachfolgegerät (Selbst-Referenz); das aktuelle Gerät ist ausgeschlossen. */}
          <EntitySelect
            label="Ersetzt durch (Nachfolgegerät)"
            value={form.replacedById === '' ? '' : Number(form.replacedById)}
            onChange={(id) => patch({ replacedById: id === '' ? '' : String(id) })}
            placeholder="Gerät suchen…"
            options={successorOptions}
          />
        </Stack>
      </FormDialog>

      <OutletQuickCreateDialog
        open={outletCreateOpen}
        onClose={() => setOutletCreateOpen(false)}
        roomId={form.roomId}
        rooms={rooms ?? []}
        onCreated={(o) => {
          setOutletCreateOpen(false);
          patch({ outletId: String(o.id), roomId: o.roomId != null ? String(o.roomId) : form.roomId });
        }}
      />
    </>
  );
}

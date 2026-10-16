/* eslint-disable react-refresh/only-export-components -- Formular-/Hilfsfunktionen gehören fachlich zur Komponente; Fast Refresh lädt diese Datei dann vollständig neu. */
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Box,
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
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { EquipmentCreateDialog } from '../equipment/EquipmentCreateDialog';
import { CreationSteps, type CreationFlow } from '../equipment/CreationSteps';
import { DynamicFields, FieldSummary } from '../equipment/DynamicFields';
import { defaultsFor, type EquipmentType, type Values } from '../equipment/types';
import { endpointTypeKeys, legacyDeviceType, nativeEndpointFields, requiredFieldError } from '../equipment/catalog';
import { useEquipmentTypes, useEquipmentReferences } from '../equipment/queries';
import { useRacks } from '../../api/queries';
import { RackSelect } from '../RackSelect';
import { RackPositionField } from '../patchpanel/RackPositionField';
import ClearIcon from '@mui/icons-material/Clear';
import SettingsInputHdmiIcon from '@mui/icons-material/SettingsInputHdmi';
import SettingsEthernetIcon from '@mui/icons-material/SettingsEthernet';
import LinkOffIcon from '@mui/icons-material/LinkOff';
import { api } from '../../api/client';
import { queryKeys, useDevices, useOutlets, useRooms, useSwitches } from '../../api/queries';
import { emptyToNull, normalizePayload, numberOrNull } from '../../lib/useCrudDialog';
import { errorMessage, errorStatus, roomLabel } from '../../lib/format';
import { toast } from '../../lib/toast';
import { DEVICE_STATUSES, deviceStatusLabel, labelDeviceType, nodeKindLabel } from '../../lib/labels';
import { FormDialog } from '../FormDialog';
import { RoomPicker } from '../RoomPicker';
import { EntitySelect, type EntityOption } from '../EntitySelect';
import { IpAddressField } from './IpAddressField';
import { OutletQuickCreateDialog } from './OutletQuickCreateDialog';
import type { Device, DeviceStatus, DeviceType, Port } from '../../types';

/** Anschlussart: keine, Datendose (strukturierte Verkabelung) oder direkt am Switch-Port. */
export type DeviceConnectionMode = 'none' | 'outlet' | 'port';

export interface DeviceFormValues {
  equipmentTypeId: string;
  equipmentValues: Values;
  rackId: string;
  rackPosition: string;
  rackUnits: string;
  mountMode: string;
  name: string;
  type: DeviceType;
  status: DeviceStatus;
  ipAddress: string;
  macAddress: string;
  roomId: string;
  connection: DeviceConnectionMode;
  wiredConnectionExpected: boolean;
  outletId: string;
  /** Netzwerkgeräte für die Port-Auswahl (nur UI, nicht Teil des Payloads). */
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
  equipmentTypeId: '',
  equipmentValues: {},
  rackId: '',
  rackPosition: '',
  rackUnits: '1',
  mountMode: 'Freistehend',
  name: '',
  type: 'PC',
  status: 'ACTIVE',
  ipAddress: '',
  macAddress: '',
  roomId: '',
  connection: 'none',
  wiredConnectionExpected: true,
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
    equipmentTypeId: String(d.equipmentProfile?.typeId ?? ''),
    equipmentValues: d.equipmentProfile?.values ?? {},
    rackId: String(d.equipmentProfile?.rackId ?? ''),
    rackPosition: String(d.equipmentProfile?.rackPosition ?? ''),
    rackUnits: String(d.equipmentProfile?.rackUnits || 1),
    mountMode: String(d.equipmentProfile?.values.mountMode ?? 'Freistehend'),
    name: d.name,
    type: d.type,
    status: d.status,
    ipAddress: d.ipAddress ?? '',
    macAddress: d.macAddress ?? '',
    roomId: d.roomId != null ? String(d.roomId) : '',
    connection: d.portId != null ? 'port' : d.outletId != null ? 'outlet' : 'none',
    wiredConnectionExpected: d.wiredConnectionExpected ?? true,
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
  creation?: CreationFlow;
  creationType?: EquipmentType;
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
      text: `Uplink zu ${p.linkedPort.switch?.hostname ?? 'Netzwerkgeräte'} ${p.linkedPort.name}`,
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
export function DeviceFormDialog(props: DeviceFormDialogProps) {
  if (!props.device && props.open && !props.creation)
    return (
      <EquipmentCreateDialog
        target="device"
        onClose={props.onClose}
        deviceProps={props}
        initial={{ roomId: props.initial?.roomId ? Number(props.initial.roomId) : undefined }}
      />
    );
  return <DeviceEditorDialog {...props} />;
}

export function DeviceEditorDialog({
  open,
  onClose,
  device,
  initial,
  reservationId,
  purpose,
  onSaved,
  creation,
  creationType,
}: DeviceFormDialogProps) {
  const qc = useQueryClient();
  const isEdit = !!device;
  const types = useEquipmentTypes(),
    refs = useEquipmentReferences(),
    racks = useRacks();
  const [step, setStep] = useState(0);
  const [form, setForm] = useState<DeviceFormValues>(EMPTY_DEVICE_FORM);
  const [error, setError] = useState<string>();
  const [portError, setPortError] = useState<string>();
  const [outletCreateOpen, setOutletCreateOpen] = useState(false);
  const [version, setVersion] = useState<string>();
  const [profileVersion, setProfileVersion] = useState<string>();
  const [baseline, setBaseline] = useState<DeviceFormValues>(EMPTY_DEVICE_FORM);
  const [conflict, setConflict] = useState<Device>();
  const [moveConfirmed, setMoveConfirmed] = useState(false);
  const [showOtherRoomOutlets, setShowOtherRoomOutlets] = useState(false);
  const patch = (fields: Partial<DeviceFormValues>) => {
    setForm((f) => ({ ...f, ...fields }));
    setMoveConfirmed(false);
  };

  // Bei jedem Öffnen aus Gerät bzw. Vorbelegung neu befüllen.
  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Formular beim Öffnen zurücksetzen; der Dialog bleibt gemountet
    setError(undefined);
    setPortError(undefined);
    const defaults = defaultsFor(creationType?.fields ?? []);
    const initialForm = device
      ? deviceToForm(device)
      : {
          ...EMPTY_DEVICE_FORM,
          type: creationType ? legacyDeviceType(creationType.key) : EMPTY_DEVICE_FORM.type,
          equipmentValues: defaults,
          equipmentTypeId: creationType ? String(creationType.id) : '',
          rackUnits: String(defaults.rackUnits ?? 1),
          mountMode: initial?.rackId
            ? creationType?.fields.find((field) => field.key === 'mountMode')?.options?.includes('HE-belegend') ===
              false
              ? 'Seitlich / 0U'
              : 'HE-belegend'
            : String(defaults.mountMode ?? 'Freistehend'),
          ...(initial ?? {}),
        };
    if (!device && initialForm.mountMode === 'Virtuell')
      Object.assign(initialForm, { connection: 'none', outletId: '', portId: '', switchId: '' });
    setForm(initialForm);
    setBaseline(initialForm);
    setVersion(device?.updatedAt);
    setProfileVersion(device?.equipmentProfile?.updatedAt);
    setConflict(undefined);
    setMoveConfirmed(false);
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

  const selectedType =
    types.data?.find((type) => String(type.id) === form.equipmentTypeId) ??
    creationType ??
    device?.equipmentProfile?.type ??
    types.data?.find((type) => type.key === endpointTypeKeys[form.type]);
  const profileValues = {
    ...defaultsFor(selectedType?.fields ?? []),
    ...form.equipmentValues,
    name: form.name,
    managementIp: form.ipAddress,
    macAddress: form.macAddress,
    serialNumber: form.serialNumber,
    status: {
      ACTIVE: 'Aktiv',
      PLANNED: 'Geplant',
      SPARE: 'Reserve',
      MAINTENANCE: 'In Wartung',
      DEFECTIVE: 'Defekt',
      REPLACED: 'Ersetzt',
      RETIRED: 'Außer Betrieb',
    }[form.status],
    mountMode: form.mountMode,
    rackUnits: Number(form.rackUnits),
    commissionedAt: form.commissionedAt,
    warrantyUntil: form.warrantyUntil,
  };
  const rackMode = ['HE-belegend', 'Seitlich / 0U'].includes(form.mountMode);
  const selectedRack = racks.data?.find((rack) => String(rack.id) === form.rackId);
  const currentOutlet = outlets?.find((o) => String(o.id) === form.outletId);

  const outletOutsideRoom = !!currentOutlet && form.roomId !== '' && String(currentOutlet.roomId ?? '') !== form.roomId;

  // Außerhalb des Geräteraums nur freie, intakte Dosen ergänzen. Die aktuelle
  // Zuordnung bleibt auch beim Ausschalten des reinen Anzeigefilters sichtbar.
  const outletOptions = useMemo<EntityOption[]>(
    () =>
      (outlets ?? [])
        .filter(
          (o) =>
            form.roomId === '' ||
            String(o.roomId) === form.roomId ||
            String(o.id) === form.outletId ||
            (showOtherRoomOutlets && !o.defective && !(o.devices ?? []).some((d) => d.id !== device?.id)),
        )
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
            group:
              form.roomId === '' || showOtherRoomOutlets || outletOutsideRoom
                ? o.room
                  ? roomLabel(o.room)
                  : 'Ohne Raum'
                : undefined,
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
          sub: [labelDeviceType(o), o.ipAddress].filter(Boolean).join(' · ') || undefined,
        })),
    [devices, device?.id],
  );

  const save = useMutation({
    mutationFn: async () => {
      const base: Record<string, unknown> = {
        name: form.name,
        equipmentTypeId: selectedType?.id,
        equipmentValues: selectedType
          ? Object.fromEntries(
              selectedType.fields.map((field) => [field.key, profileValues[field.key as keyof typeof profileValues]]),
            )
          : undefined,
        expectedProfileUpdatedAt: profileVersion,
        rackId: rackMode && form.rackId ? Number(form.rackId) : null,
        rackPosition: form.mountMode === 'HE-belegend' && form.rackPosition ? Number(form.rackPosition) : null,
        rackUnits: form.mountMode === 'HE-belegend' ? Number(form.rackUnits) : 0,
        mountMode: form.mountMode,
        type: selectedType ? legacyDeviceType(selectedType.key) : form.type,
        status: form.status,
        wiredConnectionExpected: form.wiredConnectionExpected,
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
      toast.success(
        reservationId ? 'Gerät angelegt und Reservierung übernommen.' : `Gerät ${isEdit ? 'gespeichert' : 'angelegt'}.`,
      );
      await qc.invalidateQueries({ queryKey: ['equipment'] });
      await qc.invalidateQueries({ queryKey: ['equipment-types'] });
      await qc.invalidateQueries({ queryKey: ['racks'] });
      onSaved?.(result, { mode: isEdit ? 'edit' : 'create' });
      onClose();
    },
    onError: async (e) => {
      const msg = errorMessage(e);
      setError(msg);
      // Belegter Port (409) zusätzlich direkt am Port-Feld anzeigen.
      if (form.connection === 'port' && errorStatus(e) === 409) setPortError(msg);
      if (device && errorStatus(e) === 409) {
        try {
          const latest = (await api.get<Device>(`/devices/${device.id}`)).data;
          if (latest.updatedAt !== version || latest.equipmentProfile?.updatedAt !== profileVersion)
            setConflict(latest);
        } catch {
          /* ursprünglichen Konflikt anzeigen */
        }
      }
    },
  });

  const submit = async () => {
    setError(undefined);
    setPortError(undefined);
    if (creation && step === 0) {
      setStep(1);
      return;
    }
    if (!form.name.trim()) {
      setError('Name ist erforderlich.');
      return;
    }
    if (selectedType) {
      const message = requiredFieldError(
        selectedType,
        profileValues,
        device?.equipmentProfile?.typeId === selectedType.id ? device.equipmentProfile.values : undefined,
      );
      if (message) {
        setError(message);
        return;
      }
    }
    if (creation && step === 1) {
      setStep(2);
      return;
    }
    if (
      rackMode &&
      form.mountMode === 'HE-belegend' &&
      (!Number.isInteger(Number(form.rackUnits)) || Number(form.rackUnits) < 1)
    ) {
      setError('Bitte eine gültige Bauhöhe eingeben.');
      return;
    }
    if (purpose === 'move' && !moveConfirmed) {
      setError('Die Umzugsvorschau bitte prüfen und bewusst bestätigen.');
      return;
    }
    if (form.connection === 'outlet' && form.outletId === '') {
      setError('Bitte eine Datendose wählen oder den Anschluss auf „keiner" stellen.');
      return;
    }
    if (form.connection === 'port' && form.portId === '') {
      setError('Bitte einen Switch-Port wählen oder den Anschluss auf „keiner" stellen.');
      return;
    }
    if (creation && step === 2) {
      setStep(3);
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
        hosted={!!creation}
        open={open}
        dirty={JSON.stringify(form) !== JSON.stringify(baseline)}
        title={purpose === 'move' ? 'Gerät umziehen' : isEdit ? 'Gerät bearbeiten' : 'Gerät hinzufügen'}
        maxWidth={creation ? 'md' : 'sm'}
        submitLabel={creation && step < 3 ? 'Weiter' : purpose === 'move' ? 'Umzug bestätigen' : 'Speichern'}
        secondaryActions={
          creation &&
          step > 0 && (
            <Button
              onClick={() => {
                setError(undefined);
                setStep(step - 1);
              }}
            >
              Zurück
            </Button>
          )
        }
        onSubmit={submit}
        onCancel={onClose}
        loading={save.isPending}
        error={error}
      >
        {creation && <CreationSteps step={step} context={creation.context} />}
        <Stack spacing={2} sx={{ mt: 1 }}>
          {creation && step === 0 && creation.catalog}
          <Box sx={{ display: creation && step !== 1 ? 'none' : 'contents' }}>
            {purpose === 'move' && (
              <Alert severity="info">
                <Typography>
                  1. Zielraum und Anschluss wählen. Mit „Freie Datendosen außerhalb des Raums anzeigen“ bleibt der
                  gewählte Geräteraum erhalten; „keiner“ trennt den bisherigen Anschluss.
                </Typography>
                <Typography>
                  2. Vorschau: {device?.room?.name ?? 'ohne Raum'} →{' '}
                  {rooms?.find((r) => String(r.id) === form.roomId)?.name ?? 'ohne Raum'} ·{' '}
                  {device?.outlet?.label ?? device?.port?.name ?? 'kein Anschluss'} →{' '}
                  {form.connection === 'outlet'
                    ? (currentOutlet?.label ?? 'Dose wählen')
                    : form.connection === 'port'
                      ? (ports?.find((p) => String(p.id) === form.portId)?.name ?? 'Port wählen')
                      : 'kein Anschluss'}{' '}
                  · IP {device?.ipAddress ?? 'keine'} → {form.ipAddress || 'keine'}
                </Typography>
                <FormControlLabel
                  label="3. Zielanschluss und IP geprüft"
                  control={<Checkbox checked={moveConfirmed} onChange={(e) => setMoveConfirmed(e.target.checked)} />}
                />
              </Alert>
            )}
            {conflict && (
              <Alert severity="warning">
                <Typography>
                  Aktueller Serverstand: {conflict.name} · {conflict.room?.name ?? 'ohne Raum'} ·{' '}
                  {conflict.ipAddress ?? 'keine IP'}
                </Typography>
                {(Object.keys(form) as (keyof DeviceFormValues)[])
                  .filter((key) => deviceToForm(conflict)[key] !== baseline[key])
                  .map((key) => (
                    <Typography key={key} variant="body2">
                      {key}: Server {String(deviceToForm(conflict)[key]) || 'leer'} · Entwurf{' '}
                      {String(form[key]) || 'leer'}
                    </Typography>
                  ))}
                <Button
                  onClick={() => {
                    const latest = deviceToForm(conflict);
                    const next = { ...latest };
                    for (const key of Object.keys(form) as (keyof DeviceFormValues)[])
                      if (key === 'equipmentValues') {
                        for (const [field, value] of Object.entries(form.equipmentValues))
                          if (JSON.stringify(value) !== JSON.stringify(baseline.equipmentValues[field]))
                            next.equipmentValues = { ...next.equipmentValues, [field]: value };
                      } else if (form[key] !== baseline[key]) Object.assign(next, { [key]: form[key] });
                    setForm(next);
                    setBaseline(latest);
                    setVersion(conflict.updatedAt);
                    setProfileVersion(conflict.equipmentProfile?.updatedAt);
                    setConflict(undefined);
                    setError(undefined);
                    setPortError(undefined);
                    setMoveConfirmed(false);
                  }}
                >
                  Meine geänderten Felder nach Vergleich übernehmen
                </Button>
                <Button
                  onClick={() => {
                    const latest = deviceToForm(conflict);
                    setForm(latest);
                    setBaseline(latest);
                    setVersion(conflict.updatedAt);
                    setProfileVersion(conflict.equipmentProfile?.updatedAt);
                    setConflict(undefined);
                    setError(undefined);
                    setPortError(undefined);
                  }}
                >
                  Serverstand laden und Entwurf verwerfen
                </Button>
              </Alert>
            )}
            <TextField
              label="Name"
              value={form.name}
              onChange={(e) => patch({ name: e.target.value })}
              required
              fullWidth
              // eslint-disable-next-line jsx-a11y/no-autofocus -- gewollt: Fokus ins erste Feld des gerade geöffneten Dialogs
              autoFocus={!creation}
            />
            <Stack direction="row" spacing={2}>
              <TextField
                select
                label="Typ"
                value={selectedType ? String(selectedType.id) : ''}
                fullWidth
                disabled={!!creation}
                onChange={(e) => {
                  const next = types.data?.find((type) => String(type.id) === e.target.value);
                  if (!next) return;
                  const defaults = defaultsFor(next.fields);
                  const options = next.fields.find((field) => field.key === 'mountMode')?.options;
                  const mode =
                    options && !options.includes(form.mountMode)
                      ? String(defaults.mountMode ?? options[0])
                      : form.mountMode;
                  patch({
                    equipmentTypeId: String(next.id),
                    type: legacyDeviceType(next.key),
                    equipmentValues: { ...defaults, ...form.equipmentValues },
                    mountMode: mode,
                    ...(!['HE-belegend', 'Seitlich / 0U'].includes(mode) ? { rackId: '', rackPosition: '' } : {}),
                    ...(mode === 'Virtuell' ? { connection: 'none', outletId: '', portId: '' } : {}),
                  });
                }}
              >
                {(types.data ?? [])
                  .filter((type) => type.target === 'device' && (!type.archived || type.id === selectedType?.id))
                  .map((type) => (
                    <MenuItem key={type.id} value={String(type.id)}>
                      {type.name}
                    </MenuItem>
                  ))}
              </TextField>
              <TextField
                select
                label="Betriebsstatus"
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

            {selectedType && (
              <Accordion
                disableGutters
                defaultExpanded={selectedType.fields.some(
                  (field) => field.required && !nativeEndpointFields.has(field.key),
                )}
              >
                <AccordionSummary expandIcon={<ExpandMoreIcon />}>Weitere Angaben · Gerätetyp</AccordionSummary>
                <AccordionDetails>
                  <DynamicFields
                    fields={selectedType.fields.filter((field) => !nativeEndpointFields.has(field.key))}
                    values={profileValues}
                    onChange={(values) => patch({ equipmentValues: values })}
                    references={refs.data}
                    enforceRequired={!device}
                  />
                </AccordionDetails>
              </Accordion>
            )}
          </Box>
          <Box sx={{ display: creation && step !== 2 ? 'none' : 'contents' }}>
            <TextField
              select
              label="Aufstellung"
              value={form.mountMode}
              onChange={(e) => {
                const mountMode = e.target.value;
                patch({
                  mountMode,
                  rackPosition: '',
                  ...(mountMode === 'Virtuell' ? { connection: 'none', outletId: '', portId: '' } : {}),
                  ...(!['HE-belegend', 'Seitlich / 0U'].includes(mountMode) ? { rackId: '' } : {}),
                });
              }}
            >
              {(
                selectedType?.fields.find((field) => field.key === 'mountMode')?.options ?? [
                  'Freistehend',
                  'Wandmontage',
                  'HE-belegend',
                  'Seitlich / 0U',
                  'Virtuell',
                ]
              ).map((mode) => (
                <MenuItem key={mode} value={mode}>
                  {mode}
                </MenuItem>
              ))}
            </TextField>
            {rackMode && (
              <>
                <RackSelect
                  racks={racks.data ?? []}
                  value={form.rackId}
                  onChange={(rackId) => {
                    const rack = racks.data?.find((rack) => String(rack.id) === rackId);
                    patch({
                      rackId,
                      rackPosition: '',
                      ...(rack ? { roomId: rack.roomId == null ? '' : String(rack.roomId) } : {}),
                    });
                  }}
                />
                {form.mountMode === 'HE-belegend' && (
                  <>
                    <TextField
                      label="Höhe (HE)"
                      type="number"
                      value={form.rackUnits}
                      onChange={(e) => patch({ rackUnits: e.target.value, rackPosition: '' })}
                    />
                    <RackPositionField
                      suggest={!!creation && step === 2}
                      rackId={form.rackId ? Number(form.rackId) : null}
                      units={Number(form.rackUnits)}
                      value={form.rackPosition}
                      onChange={(rackPosition) => patch({ rackPosition })}
                      currentPosition={
                        device?.equipmentProfile?.rackId === Number(form.rackId) &&
                        device.equipmentProfile.rackUnits === Number(form.rackUnits)
                          ? device.equipmentProfile.rackPosition
                          : undefined
                      }
                    />
                  </>
                )}
              </>
            )}
            {rackMode && selectedRack ? (
              <Alert severity="info">Raum aus Rack: {selectedRack.room?.name ?? 'ohne Raum'}</Alert>
            ) : (
              <>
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
              </>
            )}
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
            <FormControlLabel control={<Switch checked={form.mountMode !== 'Virtuell' && form.wiredConnectionExpected} onChange={(_, checked) => patch({ wiredConnectionExpected: checked })} disabled={form.mountMode === 'Virtuell'} />}
              label="Kabelanschluss vorgesehen" />
            <Typography variant="caption" color="text.secondary">Bei WLAN-Geräten ohne Kabelanschluss ausschalten. Vorhandene Zuordnungen bleiben erhalten; virtuelle Geräte benötigen keinen Kabelanschluss.</Typography>
            <ToggleButtonGroup
              disabled={form.mountMode === 'Virtuell'}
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
            {form.mountMode === 'Virtuell' && (
              <Typography variant="body2" color="text.secondary">
                Virtuelle Geräte haben keinen physischen Anschluss. Den Host können Sie unter „Weitere Angaben ·
                Gerätetyp“ zuordnen.
              </Typography>
            )}

            {form.connection === 'outlet' && (
              <>
                <FormControlLabel
                  control={
                    <Switch
                      size="small"
                      checked={showOtherRoomOutlets}
                      disabled={form.roomId === ''}
                      onChange={(e) => setShowOtherRoomOutlets(e.target.checked)}
                    />
                  }
                  label={<Typography variant="body2">Freie Datendosen außerhalb des Raums anzeigen</Typography>}
                />
                <Typography variant="caption" color="text.secondary">
                  {form.roomId === ''
                    ? 'Ohne gewählten Geräteraum werden bereits alle Räume angezeigt.'
                    : showOtherRoomOutlets
                      ? 'Zusätzlich werden freie, intakte Datendosen aller Räume dieses Mandanten angezeigt. Der Geräteraum bleibt erhalten.'
                      : 'Die Auswahl ist auf den Geräteraum beschränkt. Eine bestehende Zuordnung bleibt sichtbar.'}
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
                      ...(o && !(form.roomId !== '' && (showOtherRoomOutlets || outletOutsideRoom))
                        ? { roomId: o.roomId != null ? String(o.roomId) : '' }
                        : {}),
                    });
                  }}
                  placeholder={
                    form.roomId === '' || showOtherRoomOutlets ? 'alle Räume durchsuchen…' : 'Datendose im Raum suchen…'
                  }
                  options={outletOptions}
                  onCreateNew={() => setOutletCreateOpen(true)}
                  createLabel="Datendose anlegen"
                />
                {outletOutsideRoom && (
                  <Alert severity="info" variant="outlined">
                    Datendose in {currentOutlet.room ? roomLabel(currentOutlet.room) : 'einem nicht zugeordneten Raum'}.{' '}
                    Das Gerät bleibt im gewählten Raum.
                  </Alert>
                )}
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
                  label="Netzwerkgeräte"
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
          </Box>
          <Box sx={{ display: creation && step !== 1 ? 'none' : 'contents' }}>
            <Accordion disableGutters>
              <AccordionSummary expandIcon={<ExpandMoreIcon />}>Lebenszyklus / Inventar</AccordionSummary>
              <AccordionDetails>
                <Stack spacing={2}>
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
              </AccordionDetails>
            </Accordion>
          </Box>
          {creation && step === 3 && (
            <Stack spacing={1}>
              <Typography sx={{ fontWeight: 600 }}>
                {form.name} · {selectedType?.name}
              </Typography>
              <Typography>
                {rooms?.find((room) => String(room.id) === form.roomId)
                  ? roomLabel(rooms.find((room) => String(room.id) === form.roomId)!)
                  : 'Ohne Raum'}
              </Typography>
              <Typography>
                {rackMode
                  ? `${selectedRack?.name ?? 'Ohne Rack'} · ${form.mountMode} · ${form.rackUnits} HE · ${form.rackPosition ? `unterste HE ${form.rackPosition}` : 'nicht montiert'}`
                  : form.mountMode}
              </Typography>
              <Typography>
                IP: {form.ipAddress || 'keine'} · MAC: {form.macAddress || 'keine'}
              </Typography>
              <Typography>
                Anschluss:{' '}
                {form.connection === 'outlet'
                  ? (currentOutlet?.label ?? 'Datendose wählen')
                  : form.connection === 'port'
                    ? `${switches?.find((sw) => String(sw.id) === form.switchId)?.hostname ?? ''} / ${ports?.find((port) => String(port.id) === form.portId)?.name ?? ''}`
                    : 'keiner'}
              </Typography>
              {outletOutsideRoom && (
                <Alert severity="info">
                  Die Datendose liegt in einem anderen Raum. Der Geräteraum bleibt erhalten.
                </Alert>
              )}
              {selectedType && (
                <Accordion
                  disableGutters
                  defaultExpanded={selectedType.fields.some(
                    (field) => field.required && !nativeEndpointFields.has(field.key),
                  )}
                >
                  <AccordionSummary expandIcon={<ExpandMoreIcon />}>Weitere Angaben prüfen</AccordionSummary>
                  <AccordionDetails>
                    <FieldSummary
                      fields={selectedType.fields.filter(
                        (field) =>
                          !['name', 'managementIp', 'macAddress', 'mountMode', 'rackUnits'].includes(field.key),
                      )}
                      values={profileValues}
                    />
                  </AccordionDetails>
                </Accordion>
              )}
            </Stack>
          )}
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

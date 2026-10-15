import { useState } from 'react';
import { flushSync } from 'react-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Autocomplete,
  Box,
  Button,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { api } from '../../api/client';
import { useRacks } from '../../api/queries';
import { errorMessage } from '../../lib/format';
import { FormDialog } from '../FormDialog';
import { RackSelect } from '../RackSelect';
import { RackPositionField } from '../patchpanel/RackPositionField';
import { DynamicFields } from './DynamicFields';
import { useEquipmentTypes, useEquipmentReferences } from './queries';
import { defaultsFor, TARGET_LABELS, type Equipment, type Values } from './types';
import { EquipmentCreateDialog } from './EquipmentCreateDialog';
import { CreationSteps, type CreationFlow } from './CreationSteps';
import { requiredFieldError } from './catalog';

interface EquipmentFormProps {
  value: Equipment | null;
  onClose: () => void;
  onSaved: (e: Equipment) => void;
  initial?: { typeId?: number; roomId?: number; rackId?: number; rackPosition?: number };
  target?: 'switch' | 'rackdevice' | 'device';
  convert?: boolean;
  creation?: CreationFlow;
}
export function EquipmentForm(props: EquipmentFormProps) {
  if (!props.value && !props.creation)
    return (
      <EquipmentCreateDialog
        initial={props.initial}
        target={props.target}
        onClose={props.onClose}
        onSaved={props.onSaved}
      />
    );
  return <EquipmentEditor {...props} />;
}
function EquipmentEditor({
  value,
  onClose,
  onSaved,
  initial = {},
  target,
  convert = false,
  creation,
}: EquipmentFormProps) {
  const types = useEquipmentTypes(),
    refs = useEquipmentReferences(),
    racks = useRacks(),
    qc = useQueryClient();
  const [step, setStep] = useState(0);
  const [typeId, setTypeId] = useState(value?.typeId ?? initial.typeId ?? 0);
  const [values, setValues] = useState<Values>(() => {
    const defaults = defaultsFor(types.data?.find((type) => type.id === initial.typeId)?.fields ?? []);
    return (
      value?.values ??
      (initial.rackId
        ? {
            mountMode: ['HE-belegend', 'Seitlich / 0U'].includes(String(defaults.mountMode))
              ? defaults.mountMode
              : 'HE-belegend',
          }
        : {})
    );
  });
  const [roomId, setRoomId] = useState<number | null>(value?.roomId ?? initial.roomId ?? null);
  const [rackId, setRackId] = useState<number | null>(value?.rackId ?? initial.rackId ?? null);
  const [position, setPosition] = useState(String(value?.rackPosition ?? initial.rackPosition ?? ''));
  const [error, setError] = useState<string>();
  const snapshot = JSON.stringify({ typeId, values, roomId, rackId, position });
  const [baseline, setBaseline] = useState(snapshot);
  const type = types.data?.find((t) => t.id === typeId) ?? value?.type;
  const effective = { ...defaultsFor(type?.fields ?? []), ...values };
  const rackMode = ['HE-belegend', 'Seitlich / 0U'].includes(String(effective.mountMode));
  const changeValues = (next: Values) => {
    setValues(next);
    setError(undefined);
    if (!['HE-belegend', 'Seitlich / 0U'].includes(String(next.mountMode))) setRackId(null);
    if (next.mountMode !== 'HE-belegend') setPosition('');
  };
  const save = useMutation({
    mutationFn: async () => {
      if (!type) throw new Error('Bitte einen Gerätetyp wählen.');
      const message = requiredFieldError(type, effective, value?.typeId === type.id ? value.values : undefined);
      if (message) throw new Error(message);
      const selectedRack = racks.data?.find((rack) => rack.id === rackId);
      const payload = {
        typeId,
        values: effective,
        roomId: rackMode && selectedRack ? (selectedRack.roomId ?? null) : roomId,
        rackId: rackMode ? rackId : null,
        rackPosition: effective.mountMode === 'HE-belegend' && position ? Number(position) : null,
        expectedUpdatedAt: value?.updatedAt,
        expectedObjectUpdatedAt: value?.objectUpdatedAt,
      };
      return (
        await (value && convert
          ? api.post<Equipment>(`/equipment/${value.id}/convert`, payload)
          : value
            ? api.patch<Equipment>(`/equipment/${value.id}`, payload)
            : api.post<Equipment>('/equipment', payload))
      ).data;
    },
    onSuccess: async (saved) => {
      flushSync(() => setBaseline(snapshot));
      await qc.invalidateQueries();
      onSaved(saved);
      onClose();
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const submit = async () => {
    setError(undefined);
    if (creation && step === 0) {
      setStep(1);
      return;
    }
    if (type) {
      const message = requiredFieldError(type, effective, value?.typeId === type.id ? value.values : undefined);
      if (message) {
        setError(message);
        return;
      }
    }
    if (creation && step < 3) {
      setStep(step + 1);
      return;
    }
    await save.mutateAsync();
  };
  const roomOptions = (refs.data ?? []).filter((ref) => ref.kind === 'room');
  const priority = new Set([
    'name',
    'hostname',
    'vendor',
    'model',
    'managementIp',
    'portCount',
    'sfpPortCount',
    'wanPortCount',
    'portNamePattern',
    'ratedVA',
    'ratedW',
    'kvmChannels',
    'consolePorts',
    'poeEnabled',
    'poeBudget',
  ]);
  const generalFields = (type?.fields ?? []).filter(
    (field) => !['mountMode', 'rackUnits', ...(value ? ['sfpPortCount', 'wanPortCount'] : [])].includes(field.key),
  );
  const primaryFields = generalFields.filter((field) => field.required || priority.has(field.key));
  const optionalFields = generalFields.filter((field) => !field.required && !priority.has(field.key));
  return (
    <FormDialog
      hosted={!!creation}
      open
      title={
        convert ? 'Gerät in anderen Erfassungsbereich umwandeln' : creation ? 'Gerät hinzufügen' : 'Gerät bearbeiten'
      }
      maxWidth="md"
      loading={save.isPending}
      dirty={snapshot !== baseline}
      error={error}
      onCancel={onClose}
      onSubmit={submit}
      submitLabel={creation && step < 3 ? 'Weiter' : 'Speichern'}
      secondaryActions={
        creation &&
        step > 0 && (
          <Button
            disabled={save.isPending}
            onClick={() => {
              setError(undefined);
              setStep(step - 1);
            }}
          >
            Zurück
          </Button>
        )
      }
    >
      {creation && <CreationSteps step={step} context={creation.context} />}
      <Stack spacing={2} sx={{ mt: 1 }}>
        {(types.isError || refs.isError || racks.isError) && (
          <Alert severity="error">
            Typen oder Standortdaten konnten nicht geladen werden.
            <Button
              onClick={() => {
                void types.refetch();
                void refs.refetch();
                void racks.refetch();
              }}
            >
              Erneut versuchen
            </Button>
          </Alert>
        )}
        {convert && (
          <Alert severity="warning">
            Die ausdrückliche Umwandlung ändert den Erfassungsbereich des vorhandenen Objekts. Verbundene Netzwerkports
            oder bestehende Endgeräteanschlüsse müssen vorher getrennt werden.
          </Alert>
        )}
        {creation && step === 0 && creation.catalog}
        {!creation && (
          <TextField
            select
            label="Gerätetyp"
            required
            value={typeId || ''}
            disabled={save.isPending}
            onChange={(e) => {
              const next = types.data?.find((type) => type.id === Number(e.target.value));
              if (!next) return;
              const defaults = defaultsFor(next.fields);
              const options = next.fields.find((field) => field.key === 'mountMode')?.options;
              const mode =
                options && !options.includes(String(effective.mountMode))
                  ? (defaults.mountMode ?? options[0])
                  : effective.mountMode;
              setTypeId(next.id);
              changeValues({ ...defaults, ...effective, mountMode: mode });
            }}
          >
            {(types.data ?? [])
              .filter(
                (t) =>
                  (!t.archived || t.id === value?.typeId) &&
                  (!value || convert || t.target === value.type.target) &&
                  (!target || t.target === target),
              )
              .map((t) => (
                <MenuItem key={t.id} value={t.id}>
                  {t.name} · {TARGET_LABELS[t.target]}
                </MenuItem>
              ))}
          </TextField>
        )}
        {type && (
          <>
            <Box sx={{ display: creation && step !== 1 ? 'none' : 'contents' }}>
              {creation && <Typography variant="subtitle1">{type.name}</Typography>}
              <DynamicFields
                fields={primaryFields}
                values={effective}
                onChange={changeValues}
                references={refs.data}
                disabled={save.isPending}
                enforceRequired={!value}
              />
              {type.target === 'switch' && (
                <Typography variant="caption" color="text.secondary">
                  {Number(effective.portCount ?? 0) - Number(effective.sfpPortCount ?? 0)} Kupfer-Ports ·{' '}
                  {Number(effective.sfpPortCount ?? 0)} SFP-Ports
                  {type.key === 'sd-red' ? ` · zusätzlich ${Number(effective.wanPortCount ?? 1)} WAN-Ports` : ''}. Das
                  Namensschema gilt für neue Ports.
                  {value && ' Bestehende Portmedien und WAN-Ports direkt am Netzwerkgerät bearbeiten.'}
                </Typography>
              )}
              {!!optionalFields.length && (
                <Accordion disableGutters>
                  <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                    Weitere Angaben · Technik, Inventar & Lebenszyklus
                  </AccordionSummary>
                  <AccordionDetails>
                    <DynamicFields
                      fields={optionalFields}
                      values={effective}
                      onChange={changeValues}
                      references={refs.data}
                      disabled={save.isPending}
                      enforceRequired={!value}
                    />
                  </AccordionDetails>
                </Accordion>
              )}
            </Box>
            <Box sx={{ display: creation && step !== 2 ? 'none' : 'contents' }}>
              <DynamicFields
                fields={type.fields.filter((field) => ['mountMode', 'rackUnits'].includes(field.key))}
                values={effective}
                onChange={changeValues}
                disabled={save.isPending}
              />
              <Autocomplete
                options={roomOptions}
                value={roomOptions.find((room) => room.id === roomId) ?? null}
                disabled={save.isPending || (rackMode && !!rackId)}
                getOptionLabel={(room) => room.label}
                onChange={(_, room) => setRoomId(room?.id ?? null)}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label="Raum / Standort"
                    helperText={
                      rackMode && rackId
                        ? 'Der Raum wird aus dem Rack übernommen.'
                        : 'Auch ohne Rack kann ein Raum zugeordnet werden.'
                    }
                  />
                )}
              />
              {rackMode && (
                <>
                  <RackSelect
                    racks={racks.data ?? []}
                    value={rackId ? String(rackId) : ''}
                    disabled={save.isPending}
                    onChange={(id) => {
                      const selected = racks.data?.find((rack) => String(rack.id) === id);
                      setRackId(selected?.id ?? null);
                      if (selected) setRoomId(selected.roomId ?? null);
                      setPosition('');
                    }}
                  />
                  {effective.mountMode === 'HE-belegend' && (
                    <RackPositionField
                      suggest={!!creation && step === 2}
                      rackId={rackId}
                      units={Number(effective.rackUnits ?? 1)}
                      value={position}
                      onChange={setPosition}
                      currentPosition={
                        value?.rackId === rackId && Number(value.values.rackUnits) === Number(effective.rackUnits)
                          ? value.rackPosition
                          : undefined
                      }
                    />
                  )}
                </>
              )}
            </Box>
            {creation && step === 3 && (
              <Stack spacing={1}>
                <Typography sx={{ fontWeight: 600 }}>
                  {String(effective.name)} · {type.name}
                </Typography>
                <Typography>{roomOptions.find((room) => room.id === roomId)?.label ?? 'Ohne Raumzuordnung'}</Typography>
                <Typography>
                  {rackMode && rackId ? racks.data?.find((rack) => rack.id === rackId)?.name : 'Ohne Rackzuordnung'} ·{' '}
                  {String(effective.mountMode)}
                  {effective.mountMode === 'HE-belegend'
                    ? ` · ${effective.rackUnits} HE · ${position ? `unterste HE ${position}` : 'nicht montiert'}`
                    : ''}
                </Typography>
                {primaryFields
                  .filter(
                    (field) => field.key !== 'name' && effective[field.key] != null && effective[field.key] !== '',
                  )
                  .map((field) => (
                    <Typography key={field.key} variant="body2">
                      {field.label}:{' '}
                      {typeof effective[field.key] === 'object'
                        ? JSON.stringify(effective[field.key])
                        : String(effective[field.key])}
                    </Typography>
                  ))}
              </Stack>
            )}
          </>
        )}
      </Stack>
    </FormDialog>
  );
}

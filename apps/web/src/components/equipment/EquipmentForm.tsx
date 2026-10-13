import { useState } from 'react';
import { flushSync } from 'react-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, Autocomplete, Button, MenuItem, Stack, TextField } from '@mui/material';
import { api } from '../../api/client';
import { useRacks } from '../../api/queries';
import { errorMessage } from '../../lib/format';
import { FormDialog } from '../FormDialog';
import { RackSelect } from '../RackSelect';
import { DynamicFields } from './DynamicFields';
import { useEquipmentTypes, useEquipmentReferences } from './queries';
import { defaultsFor, TARGET_LABELS, type Equipment, type Values } from './types';
export function EquipmentForm({
  value,
  onClose,
  onSaved,
  initial = {},
  target,
  convert = false,
}: {
  value: Equipment | null;
  onClose: () => void;
  onSaved: (e: Equipment) => void;
  initial?: { typeId?: number; roomId?: number; rackId?: number };
  target?: 'switch' | 'rackdevice' | 'device';
  convert?: boolean;
}) {
  const types = useEquipmentTypes(),
    refs = useEquipmentReferences(),
    racks = useRacks(),
    qc = useQueryClient();
  const [typeId, setTypeId] = useState(value?.typeId ?? initial.typeId ?? 0);
  const [values, setValues] = useState<Values>(value?.values ?? {});
  const [roomId, setRoomId] = useState<number | null>(value?.roomId ?? initial.roomId ?? null),
    [rackId, setRackId] = useState<number | null>(value?.rackId ?? initial.rackId ?? null),
    [position, setPosition] = useState<string>(value?.rackPosition ? String(value.rackPosition) : '');
  const snapshot = JSON.stringify({ typeId, values, roomId, rackId, position });
  const [baseline, setBaseline] = useState(snapshot);
  const type = types.data?.find((t) => t.id === typeId) ?? value?.type;
  const effectiveValues = { ...defaultsFor(type?.fields ?? []), ...values };
  const changeValues = (next: Values) => {
    setValues(next);
    if (next.mountMode === 'Virtuell') {
      setRackId(null);
      setPosition('');
    }
    if (next.mountMode !== 'HE-belegend') setPosition('');
  };
  const save = useMutation({
    mutationFn: async () => {
      if (!type) throw new Error('Bitte einen Gerätetyp wählen.');
      const effective = { ...defaultsFor(type.fields), ...values };
      const payload = {
        typeId: type.id,
        values: { ...defaultsFor(type.fields), ...values },
        roomId,
        rackId: type.target === 'device' || effective.mountMode === 'Virtuell' ? null : rackId,
        rackPosition: effective.mountMode === 'HE-belegend' && position !== '' ? Number(position) : null,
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
      onClose();
      onSaved(saved);
      await qc.invalidateQueries({ queryKey: ['equipment'] });
      await qc.invalidateQueries({ queryKey: ['equipment-types'] });
      await qc.invalidateQueries({ queryKey: ['equipment-references'] });
    },
  });
  const chooseType = (id: number) => {
    const next = types.data!.find((t) => t.id === id)!;
    setTypeId(id);
    setValues({
      ...defaultsFor(next.fields),
      ...Object.fromEntries(Object.entries(values).filter(([key]) => next.fields.some((f) => f.key === key))),
    });
    if (next.target === 'device') {
      setRackId(null);
      setPosition('');
    }
  };
  const roomOptions = (refs.data ?? []).filter((r) => r.kind === 'room');
  return (
    <FormDialog
      open
      title={
        convert
          ? 'Gerät in anderen Erfassungsbereich umwandeln'
          : value
            ? 'Gerät nach Vorlage bearbeiten'
            : 'Gerät nach Vorlage anlegen'
      }
      maxWidth="md"
      loading={save.isPending}
      dirty={snapshot !== baseline}
      error={save.isError ? errorMessage(save.error) : undefined}
      onCancel={onClose}
      onSubmit={() => save.mutateAsync().then(() => undefined)}
    >
      <Stack spacing={2} sx={{ mt: 1 }}>
        {(types.isError || refs.isError || racks.isError) && (
          <Alert severity="error">
            Vorlagen oder Standortdaten konnten nicht geladen werden.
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
            Die Umwandlung überführt das vorhandene Gerät in den gewählten Erfassungsbereich. Es entsteht kein zweiter
            Inventareintrag. Zusatzdaten, Raum, Anhänge und nicht betroffene Anschlüsse bleiben erhalten. Verbundene
            Netzwerkports müssen zuerst getrennt werden.
          </Alert>
        )}
        <TextField
          select
          label="Gerätetyp"
          required
          disabled={save.isPending}
          value={typeId || ''}
          onChange={(e) => chooseType(Number(e.target.value))}
        >
          <MenuItem value="">Gerätetyp auswählen</MenuItem>
          {types.data
            ?.filter(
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
        {type && (
          <>
            <Autocomplete
              options={roomOptions}
              value={roomOptions.find((r) => r.id === roomId) ?? null}
              disabled={save.isPending || !!rackId}
              getOptionLabel={(r) => r.label}
              onChange={(_, r) => setRoomId(r?.id ?? null)}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Raum / Standort"
                  helperText={
                    rackId
                      ? 'Der Raum wird aus dem Rack übernommen.'
                      : 'Auch ohne Rack kann ein Raum zugeordnet werden.'
                  }
                />
              )}
            />
            {type.target !== 'device' && effectiveValues.mountMode !== 'Virtuell' && (
              <>
                <RackSelect
                  racks={racks.data ?? []}
                  value={rackId ? String(rackId) : ''}
                  onChange={(id) => {
                    const selected = racks.data?.find((r) => String(r.id) === id);
                    setRackId(selected?.id ?? null);
                    if (selected?.roomId) setRoomId(selected.roomId);
                    setPosition('');
                  }}
                  disabled={save.isPending}
                />
                {effectiveValues.mountMode === 'HE-belegend' && rackId && (
                  <TextField
                    label="Position (unterste HE)"
                    type="number"
                    value={position}
                    onChange={(e) => setPosition(e.target.value)}
                    slotProps={{ htmlInput: { min: 1 } }}
                    helperText="Ohne Position bleibt das Gerät nicht montiert. Belegte Höheneinheiten werden beim Speichern geprüft."
                  />
                )}
              </>
            )}
            <DynamicFields
              fields={type.fields}
              values={effectiveValues}
              onChange={changeValues}
              references={refs.data}
              disabled={save.isPending}
              enforceRequired={!value}
            />
          </>
        )}
      </Stack>
    </FormDialog>
  );
}

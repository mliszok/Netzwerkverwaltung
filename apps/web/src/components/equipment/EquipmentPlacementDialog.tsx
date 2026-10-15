import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { api } from '../../api/client';
import { useRacks, useRooms } from '../../api/queries';
import { errorMessage } from '../../lib/format';
import { FormDialog } from '../FormDialog';
import { RoomPicker } from '../RoomPicker';
import { RackSelect } from '../RackSelect';
import { RackPositionField } from '../patchpanel/RackPositionField';
import type { Equipment } from './types';

export function EquipmentPlacementDialog({
  value,
  initial,
  onClose,
  onSaved,
  hosted,
}: {
  hosted?: boolean;
  value: Equipment;
  initial?: { rackId?: number; roomId?: number };
  onClose: () => void;
  onSaved?: () => void;
}) {
  const racks = useRacks(),
    rooms = useRooms(),
    qc = useQueryClient();
  const modes = value.type.fields.find((field) => field.key === 'mountMode' && !field.archived)?.options ?? [
    'HE-belegend',
    'Seitlich / 0U',
    'Freistehend',
    'Wandmontage',
    'Virtuell',
  ];
  const [rackId, setRack] = useState(String(initial?.rackId ?? value.rackId ?? ''));
  const [roomId, setRoom] = useState(String(initial?.roomId ?? value.roomId ?? ''));
  const [mode, setMode] = useState(
    initial?.rackId && !['HE-belegend', 'Seitlich / 0U'].includes(String(value.values.mountMode))
      ? modes.includes('HE-belegend')
        ? 'HE-belegend'
        : 'Seitlich / 0U'
      : String(value.values.mountMode ?? modes[0]),
  );
  const [units, setUnits] = useState(
    String(value.values.rackUnits || value.type.fields.find((field) => field.key === 'rackUnits')?.defaultValue || 1),
  );
  const [position, setPosition] = useState(
    initial?.rackId && initial.rackId !== value.rackId ? '' : String(value.rackPosition ?? ''),
  );
  const [error, setError] = useState<string>();
  const rackMode = mode === 'HE-belegend' || mode === 'Seitlich / 0U';
  const selectedRack = racks.data?.find((rack) => String(rack.id) === rackId);
  const snapshot = JSON.stringify({ rackId, roomId, mode, units, position });
  const [baseline] = useState(snapshot);
  const save = useMutation({
    mutationFn: async () => {
      if (mode === 'HE-belegend' && (!Number.isInteger(Number(units)) || Number(units) < 1))
        throw new Error('Bitte eine gültige Bauhöhe eingeben.');
      return api.patch(`/equipment/${value.id}/placement`, {
        rackId: rackMode && rackId ? Number(rackId) : null,
        roomId: rackMode && selectedRack ? (selectedRack.roomId ?? null) : roomId ? Number(roomId) : null,
        rackPosition: rackMode && mode === 'HE-belegend' && position ? Number(position) : null,
        rackUnits: mode === 'HE-belegend' ? Number(units) : 0,
        mountMode: mode,
        expectedUpdatedAt: value.updatedAt,
        expectedObjectUpdatedAt: value.objectUpdatedAt,
      });
    },
    onSuccess: async () => {
      await qc.invalidateQueries();
      onSaved?.();
      onClose();
    },
    onError: (e) => setError(errorMessage(e)),
  });
  return (
    <FormDialog
      hosted={hosted}
      open
      title="Vorhandenes Gerät zuordnen"
      onCancel={onClose}
      onSubmit={() => save.mutateAsync().then(() => undefined)}
      dirty={snapshot !== baseline}
      loading={save.isPending}
      error={error}
      submitLabel="Zuordnung speichern"
    >
      <Stack spacing={2} sx={{ mt: 1 }}>
        <Typography sx={{ fontWeight: 600 }}>
          {value.name} · {value.type.name}
        </Typography>
        <Alert severity="info">
          Das vorhandene Objekt bleibt erhalten. Anschlüsse, Zusatzdaten und Historie werden beibehalten. Der Geräteraum
          wird beim Einbau aus dem Rack übernommen.
        </Alert>
        {value.rackId && initial?.rackId && value.rackId !== initial.rackId && (
          <Alert severity="warning">
            Dieses Gerät ist bereits einem anderen Rack zugeordnet. Speichern verschiebt das vorhandene Gerät.
          </Alert>
        )}
        <TextField
          select
          label="Aufstellung"
          value={mode}
          onChange={(event) => {
            setMode(event.target.value);
            setPosition('');
          }}
        >
          {[...new Set([...modes, mode])].map((option) => (
            <MenuItem key={option} value={option}>
              {option}
            </MenuItem>
          ))}
        </TextField>
        {rackMode ? (
          <>
            <RackSelect
              racks={racks.data ?? []}
              value={rackId}
              onChange={(id) => {
                setRack(id);
                setPosition('');
              }}
            />
            <Typography variant="body2" color="text.secondary">
              {selectedRack?.room?.name ?? 'Ohne Raumzuordnung'}
            </Typography>
            {mode === 'HE-belegend' && (
              <>
                <TextField
                  label="Höhe (HE)"
                  type="number"
                  value={units}
                  onChange={(e) => {
                    setUnits(e.target.value);
                    setPosition('');
                  }}
                />
                <RackPositionField
                  rackId={rackId ? Number(rackId) : null}
                  units={Number(units)}
                  value={position}
                  onChange={setPosition}
                  currentPosition={
                    value.rackId === Number(rackId) && Number(units) === Number(value.values.rackUnits)
                      ? value.rackPosition
                      : undefined
                  }
                />
              </>
            )}
          </>
        ) : (
          <RoomPicker rooms={rooms.data ?? []} value={roomId} onChange={setRoom} />
        )}
      </Stack>
    </FormDialog>
  );
}

import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert, Stack, TextField } from '@mui/material';
import { api } from '../../api/client';
import { queryKeys } from '../../api/queries';
import { errorMessage, roomLabel } from '../../lib/format';
import { toast } from '../../lib/toast';
import { FormDialog } from '../FormDialog';
import { RoomPicker } from '../RoomPicker';
import type { Outlet, Room } from '../../types';

export interface OutletQuickCreateDialogProps {
  open: boolean;
  onClose: () => void;
  /** Vorbelegter Raum (z. B. der im Geräteformular gewählte); '' = keiner. */
  roomId: string;
  rooms: Room[];
  /** Nach erfolgreicher Anlage mit der neuen Dose (inkl. Raum). */
  onCreated: (outlet: Outlet) => void;
}

/**
 * Dosen-Schnellanlage aus dem Geräteformular („+ Neu anlegen" im Dosen-Feld):
 * nur Bezeichnung + Raum → POST /outlets. Der Raum ist mit dem aktuellen Raum des
 * Formulars vorbelegt und lässt sich hier noch ändern.
 */
export function OutletQuickCreateDialog({ open, onClose, roomId, rooms, onCreated }: OutletQuickCreateDialogProps) {
  const qc = useQueryClient();
  const [label, setLabel] = useState('');
  const [room, setRoom] = useState(roomId);
  const [error, setError] = useState<string>();

  // Bei jedem Öffnen frisch vorbelegen.
  useEffect(() => {
    if (open) {
      /* eslint-disable react-hooks/set-state-in-effect -- Formular beim Öffnen zurücksetzen; der Dialog bleibt gemountet */
      setLabel('');
      setRoom(roomId);
      setError(undefined);
      /* eslint-enable react-hooks/set-state-in-effect */
    }
  }, [open, roomId]);

  const create = useMutation({
    mutationFn: async () =>
      (
        await api.post<Outlet>('/outlets', {
          label: label.trim(),
          roomId: room === '' ? undefined : Number(room),
        })
      ).data,
    onSuccess: async (outlet) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.outlets.all }),
        qc.invalidateQueries({ queryKey: queryKeys.rooms.details }),
      ]);
      const withRoom: Outlet = { ...outlet, room: outlet.room ?? rooms.find((r) => String(r.id) === room) };
      toast.success(`Datendose „${outlet.label}" angelegt.`);
      onCreated(withRoom);
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const submit = async () => {
    setError(undefined);
    if (!label.trim()) {
      setError('Bezeichnung ist erforderlich.');
      return;
    }
    try {
      await create.mutateAsync();
    } catch {
      /* Meldung steht in `error` */
    }
  };

  const presetRoom = rooms.find((r) => String(r.id) === roomId);

  return (
    <FormDialog
      open={open}
      title="Datendose anlegen"
      onSubmit={submit}
      onCancel={onClose}
      loading={create.isPending}
      error={error}
      submitLabel="Anlegen"
    >
      <Stack spacing={2} sx={{ mt: 1 }}>
        <TextField
          label="Bezeichnung"
          value={label}
          required
          fullWidth
          // eslint-disable-next-line jsx-a11y/no-autofocus -- gewollt: Fokus ins erste Feld des gerade geöffneten Dialogs
          autoFocus
          placeholder="z. B. D-214-02"
          onChange={(e) => setLabel(e.target.value)}
        />
        {presetRoom && room === roomId ? (
          <Alert severity="info" variant="outlined" sx={{ py: 0 }}>
            Raum: <strong>{roomLabel(presetRoom)}</strong> (aus dem Geräteformular übernommen)
          </Alert>
        ) : null}
        <RoomPicker rooms={rooms} value={room} onChange={setRoom} />
      </Stack>
    </FormDialog>
  );
}

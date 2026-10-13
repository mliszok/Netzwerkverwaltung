import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Box, Button, MenuItem, Stack, TextField } from '@mui/material';
import CategoryIcon from '@mui/icons-material/Category';
import DeleteIcon from '@mui/icons-material/Delete';
import { api } from '../api/client';
import { queryKeys, useRackDeviceCategories } from '../api/queries';
import { FormDialog } from './FormDialog';
import { ConfirmDialog } from './ConfirmDialog';
import { RackCategoryDialog } from './RackCategoryDialog';
import { errorMessage } from '../lib/format';
import { toast } from '../lib/toast';
import { normalizePayload, numberOrUndefined } from '../lib/useCrudDialog';
import type { RackDevice } from '../types';
import { EquipmentEditBridge } from './equipment/EquipmentEditBridge';

interface DeviceForm {
  name: string;
  categoryId: string;
  rackUnits: string;
  managementIp: string;
  serialNumber: string;
  description: string;
}
const EMPTY: DeviceForm = {
  name: '',
  categoryId: '',
  rackUnits: '1',
  managementIp: '',
  serialNumber: '',
  description: '',
};

function toForm(d: RackDevice): DeviceForm {
  return {
    name: d.name,
    categoryId: String(d.categoryId),
    rackUnits: String(d.rackUnits ?? 1),
    managementIp: d.managementIp ?? '',
    serialNumber: d.serialNumber ?? '',
    description: d.description ?? '',
  };
}

/** Anlegen/Bearbeiten eines Rack-Geräts. Beim Anlegen landet es im Rack-„Tray". */
export function RackDeviceDialog({
  open,
  onClose,
  rackId,
  device,
}: {
  open: boolean;
  onClose: () => void;
  rackId: number;
  device: RackDevice | null;
}) {
  const qc = useQueryClient();
  const [form, setForm] = useState<DeviceForm>(EMPTY);
  const [error, setError] = useState<string>();
  const [manageCats, setManageCats] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string>();

  const { data: categories } = useRackDeviceCategories({ enabled: open });

  // Formular bei jedem Öffnen aus dem Gerät (oder leer) befüllen.
  useEffect(() => {
    if (open) {
      /* eslint-disable react-hooks/set-state-in-effect -- Formular beim Öffnen zurücksetzen; der Dialog bleibt gemountet */
      setForm(device ? toForm(device) : EMPTY);
      setError(undefined);
      /* eslint-enable react-hooks/set-state-in-effect */
    }
  }, [open, device]);

  const refresh = () => qc.invalidateQueries({ queryKey: queryKeys.racks.detail(rackId) });

  const save = useMutation({
    mutationFn: async () => {
      // '' → null: Management-IP, Seriennummer und Beschreibung lassen sich leeren.
      const payload = normalizePayload({
        name: form.name,
        categoryId: Number(form.categoryId),
        rackUnits: numberOrUndefined(form.rackUnits),
        managementIp: form.managementIp,
        serialNumber: form.serialNumber,
        description: form.description,
      });
      if (device) {
        await api.patch(`/rack-devices/${device.id}`, payload);
      } else {
        // Neu: dem aktuellen Rack zuordnen, zunächst ohne Position (im Tray).
        await api.post('/rack-devices', { ...payload, rackId, rackPosition: null });
      }
    },
    onSuccess: () => {
      refresh();
      toast.success(device ? 'Rack-Gerät gespeichert.' : 'Rack-Gerät hinzugefügt – es liegt unter „Nicht montiert".');
      onClose();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const del = useMutation({
    mutationFn: async () => {
      if (device) await api.delete(`/rack-devices/${device.id}`);
    },
    onSuccess: () => {
      refresh();
      toast.success('Rack-Gerät gelöscht.');
      setConfirmDelete(false);
      onClose();
    },
    onError: (e) => setDeleteError(errorMessage(e)),
  });

  const submit = async () => {
    setError(undefined);
    if (!form.name.trim()) {
      setError('Name ist erforderlich.');
      return;
    }
    if (!form.categoryId) {
      setError('Bitte eine Kategorie wählen.');
      return;
    }
    if (form.rackUnits.trim() !== '' && (!Number.isInteger(Number(form.rackUnits)) || Number(form.rackUnits) < 1)) {
      setError('Höhe muss eine positive ganze Zahl (HE) sein.');
      return;
    }
    try {
      await save.mutateAsync();
    } catch {
      /* Meldung steht in error */
    }
  };

  if (open && device?.equipmentProfile) return <EquipmentEditBridge id={device.equipmentProfile.id} onClose={onClose} />;
  return (
    <>
      <FormDialog
        open={open}
        title={device ? 'Rack-Gerät bearbeiten' : 'Rack-Gerät hinzufügen'}
        onSubmit={submit}
        onCancel={onClose}
        loading={save.isPending || del.isPending}
        error={error}
        secondaryActions={
          device && (
            <Button
              color="error"
              startIcon={<DeleteIcon />}
              disabled={del.isPending}
              onClick={() => {
                setDeleteError(undefined);
                setConfirmDelete(true);
              }}
            >
              Löschen
            </Button>
          )
        }
      >
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField
            label="Name"
            value={form.name}
            required
            fullWidth
            // eslint-disable-next-line jsx-a11y/no-autofocus -- gewollt: Fokus ins erste Feld des gerade geöffneten Dialogs
            autoFocus
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          />
          <Stack
            direction="row"
            spacing={1}
            sx={{
              alignItems: 'center',
            }}
          >
            <TextField
              select
              label="Kategorie"
              value={form.categoryId}
              fullWidth
              required
              onChange={(e) => setForm((f) => ({ ...f, categoryId: e.target.value }))}
            >
              {categories?.map((c) => (
                <MenuItem key={c.id} value={String(c.id)}>
                  <Box
                    component="span"
                    aria-hidden
                    sx={{
                      display: 'inline-block',
                      width: 12,
                      height: 12,
                      borderRadius: '3px',
                      bgcolor: c.color,
                      mr: 1,
                      verticalAlign: 'middle',
                    }}
                  />
                  {c.name}
                </MenuItem>
              ))}
            </TextField>
            <Button
              startIcon={<CategoryIcon />}
              size="small"
              sx={{ whiteSpace: 'nowrap' }}
              onClick={() => setManageCats(true)}
            >
              Verwalten
            </Button>
          </Stack>
          <Stack direction="row" spacing={2}>
            <TextField
              label="Höhe (HE)"
              type="number"
              value={form.rackUnits}
              sx={{ maxWidth: 120 }}
              onChange={(e) => setForm((f) => ({ ...f, rackUnits: e.target.value }))}
              slotProps={{
                htmlInput: { min: 1 },
              }}
            />
            <TextField
              label="Management-IP"
              value={form.managementIp}
              fullWidth
              onChange={(e) => setForm((f) => ({ ...f, managementIp: e.target.value }))}
            />
          </Stack>
          <TextField
            label="Seriennummer"
            value={form.serialNumber}
            fullWidth
            onChange={(e) => setForm((f) => ({ ...f, serialNumber: e.target.value }))}
          />
          <TextField
            label="Beschreibung"
            value={form.description}
            multiline
            minRows={2}
            fullWidth
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
          />
        </Stack>
      </FormDialog>

      <ConfirmDialog
        open={confirmDelete}
        title="Rack-Gerät löschen"
        message={device ? `Rack-Gerät „${device.name}" wirklich löschen?` : ''}
        destructive
        confirmLabel="Löschen"
        loading={del.isPending}
        error={deleteError}
        onConfirm={async () => {
          try {
            await del.mutateAsync();
          } catch {
            /* Meldung in deleteError */
          }
        }}
        onCancel={() => setConfirmDelete(false)}
      />

      <RackCategoryDialog open={manageCats} onClose={() => setManageCats(false)} />
    </>
  );
}

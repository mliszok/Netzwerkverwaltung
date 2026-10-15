import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Alert, Box, Button, Chip, LinearProgress, Stack, TextField, Typography } from '@mui/material';
import { api } from '../../api/client';
import { useOutlets, useRacks, useRooms } from '../../api/queries';
import { useRole } from '../../lib/useRole';
import { requestLeave } from '../../lib/unsavedChanges';
import { errorMessage, roomLabel } from '../../lib/format';
import { toast } from '../../lib/toast';
import { FormDialog, FormDialogHost } from '../FormDialog';
import { DeviceEditorDialog, type DeviceFormDialogProps } from '../device/DeviceFormDialog';
import { EquipmentForm } from './EquipmentForm';
import { EquipmentPlacementDialog } from './EquipmentPlacementDialog';
import { TypeBuilder } from './TypeBuilder';
import { EquipmentIcon } from './EquipmentIcon';
import { useEquipment, useEquipmentTypes } from './queries';
import { endpointTypeKeys, equipmentGroup, isRackCapable } from './catalog';
import { CreationSteps } from './CreationSteps';
import {
  EMPTY_PANEL_FORM,
  PatchPanelFormFields,
  panelToPayload,
  validatePanelForm,
  type PanelForm,
} from '../patchpanel/PatchPanelFormFields';
import type { PanelOutletInput } from '../PanelOutletFields';
import type { Equipment } from './types';

export interface EquipmentCreateDialogProps {
  onClose: () => void;
  initial?: { typeId?: number; rackId?: number; roomId?: number; rackPosition?: number };
  target?: 'switch' | 'rackdevice' | 'device' | 'patchpanel';
  deviceProps?: Omit<DeviceFormDialogProps, 'open' | 'onClose' | 'device'>;
  onSaved?: (value: Equipment) => void;
}

export function EquipmentCreateDialog({
  onClose,
  initial = {},
  target,
  deviceProps,
  onSaved,
}: EquipmentCreateDialogProps) {
  const types = useEquipmentTypes(),
    inventory = useEquipment(),
    racks = useRacks(),
    { isAdmin } = useRole(),
    qc = useQueryClient();
  const [selection, setSelection] = useState<string>();
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState(initial.rackId ? 'Rackfähig' : 'Alle');
  const [existing, setExisting] = useState(false);
  const [existingId, setExistingId] = useState<number>();
  const [builder, setBuilder] = useState(false);
  const [panelStep, setPanelStep] = useState(0);
  const [panelForm, setPanelForm] = useState<PanelForm>({
    ...EMPTY_PANEL_FORM,
    rackId: String(initial.rackId ?? ''),
    rackPosition: String(initial.rackPosition ?? ''),
  });
  const [panelOutlets, setPanelOutlets] = useState<PanelOutletInput[]>([]);
  const [panelSaving, setPanelSaving] = useState(false),
    [panelError, setPanelError] = useState<string>();
  const rooms = useRooms(),
    outlets = useOutlets();
  const available = useMemo(
    () =>
      (types.data ?? []).filter(
        (type) =>
          !type.archived &&
          (!initial.rackId || isRackCapable(type)) &&
          (!target || (target !== 'patchpanel' && type.target === target)),
      ),
    [types.data, target, initial.rackId],
  );
  const selected =
    available.find((type) => String(type.id) === selection) ??
    available.find((type) => type.id === initial.typeId) ??
    available.find(
      (type) =>
        type.key ===
        (deviceProps?.initial?.type
          ? endpointTypeKeys[deviceProps.initial.type]
          : target === 'device'
            ? 'pc'
            : target === 'switch'
              ? 'switch'
              : initial.rackId
                ? 'server'
                : 'pc'),
    ) ??
    available[0];
  const patchPanel = selection === 'patchpanel' || target === 'patchpanel';
  const rack = racks.data?.find((rack) => rack.id === initial.rackId);
  const context = rack
    ? `${rack.name}${rack.room?.name ? ` · ${roomLabel(rack.room)}` : ''}`
    : initial.roomId
      ? rooms.data?.find((room) => room.id === initial.roomId)?.name
      : undefined;
  const groups = [
    'Alle',
    ...(initial.rackId ? ['Rackfähig'] : []),
    ...new Set(available.map(equipmentGroup)),
    ...(!target || target === 'patchpanel' ? ['Verkabelung'] : []),
  ];
  const select = (id: string) => {
    if (id !== (patchPanel ? 'patchpanel' : String(selected?.id)))
      requestLeave(() => {
        setSelection(id);
        setPanelStep(0);
      });
  };
  const catalog = (
    <Stack spacing={2}>
      {(types.isPending || (existing && inventory.isPending)) && (
        <LinearProgress aria-label="Gerätetypen und Bestand werden geladen" />
      )}
      {(types.isError || inventory.isError) && (
        <Alert severity="error">
          Typen oder Bestand konnten nicht geladen werden.
          <Button
            onClick={() => {
              void types.refetch();
              void inventory.refetch();
            }}
          >
            Erneut versuchen
          </Button>
        </Alert>
      )}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
        <TextField
          fullWidth
          size="small"
          label={existing ? 'Bestand durchsuchen' : 'Gerätetyp suchen'}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            if (e.target.value) setGroup('Alle');
          }}
        />
        {isAdmin && (
          <Button sx={{ flexShrink: 0 }} onClick={() => setBuilder(true)}>
            Eigenen Typ anlegen
          </Button>
        )}
      </Stack>
      {!existing && (
        <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
          {groups.map((label) => (
            <Chip
              key={label}
              label={label}
              clickable
              variant={group === label ? 'filled' : 'outlined'}
              color={group === label ? 'primary' : 'default'}
              onClick={() => setGroup(label)}
            />
          ))}
        </Stack>
      )}
      {existing ? (
        <Stack spacing={1}>
          {(inventory.data ?? [])
            .filter(
              (item) =>
                (!target || item.kind === target) &&
                (isRackCapable(item.type) || !initial.rackId) &&
                `${item.name} ${item.type.name}`.toLowerCase().includes(search.toLowerCase()),
            )
            .map((item) => (
              <Button
                key={item.id}
                variant="outlined"
                sx={{ justifyContent: 'flex-start', textTransform: 'none', p: 1.5 }}
                onClick={() => setExistingId(item.id)}
              >
                <Stack sx={{ textAlign: 'left' }}>
                  <Typography sx={{ color: 'text.primary' }}>{item.name}</Typography>
                  <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    {item.type.name} · {item.room?.name ?? 'Ohne Raum'}
                    {item.rackId ? ' · bereits einem Rack zugeordnet' : ''}
                  </Typography>
                </Stack>
              </Button>
            ))}
          {inventory.isSuccess && !inventory.data?.length && (
            <Typography>Es sind noch keine Geräte erfasst.</Typography>
          )}
        </Stack>
      ) : (
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: {
              xs: 'minmax(0, 1fr)',
              sm: 'repeat(2, minmax(0, 1fr))',
              md: 'repeat(3, minmax(0, 1fr))',
            },
            gap: 1,
          }}
        >
          {available
            .filter(
              (type) =>
                (group === 'Alle' ||
                  group === equipmentGroup(type) ||
                  (group === 'Rackfähig' && isRackCapable(type))) &&
                type.name.toLowerCase().includes(search.toLowerCase()),
            )
            .map((type) => (
              <Button
                key={type.id}
                variant={selected?.id === type.id && !patchPanel ? 'contained' : 'outlined'}
                onClick={() => select(String(type.id))}
                sx={{
                  textTransform: 'none',
                  justifyContent: 'flex-start',
                  gap: 1,
                  p: 1.5,
                  textAlign: 'left',
                  minWidth: 0,
                }}
              >
                <EquipmentIcon icon={type.icon} />
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="body2">{type.name}</Typography>
                  <Typography variant="caption" sx={{ opacity: 0.8 }}>
                    {equipmentGroup(type)}
                  </Typography>
                </Box>
              </Button>
            ))}
          {(!target || target === 'patchpanel') &&
            ['Alle', 'Rackfähig', 'Verkabelung'].includes(group) &&
            'patchfeld'.includes(search.toLowerCase()) && (
              <Button
                variant={patchPanel ? 'contained' : 'outlined'}
                sx={{ justifyContent: 'flex-start', textTransform: 'none', p: 1.5 }}
                onClick={() => select('patchpanel')}
              >
                Patchfeld · Kupfer / Glasfaser
              </Button>
            )}
        </Box>
      )}
      {!existing &&
        types.isSuccess &&
        !available.some(
          (type) =>
            (group === 'Alle' || group === equipmentGroup(type) || (group === 'Rackfähig' && isRackCapable(type))) &&
            type.name.toLowerCase().includes(search.toLowerCase()),
        ) &&
        !(!target || target === 'patchpanel') && (
          <Alert severity="info">
            Keine passenden aktiven Typen. Suche anpassen oder als Administrator einen Gerätetyp anlegen.
          </Alert>
        )}
      {target !== 'patchpanel' && (
        <Button
          onClick={() => {
            setExisting(!existing);
            setSearch('');
          }}
        >
          {existing ? 'Neues Objekt erfassen' : 'Vorhandenes Gerät aus Bestand wählen'}
        </Button>
      )}
    </Stack>
  );
  const savedEquipment = (value: Equipment) => {
    onSaved?.(value);
  };
  const activeExisting = inventory.data?.find((item) => item.id === existingId);
  const submitPanel = async () => {
    if (panelStep === 0) {
      setPanelStep(1);
      return;
    }
    const error = validatePanelForm(panelForm);
    if (error) {
      setPanelError(error);
      return;
    }
    if (panelStep < 3) {
      setPanelStep((step) => step + 1);
      return;
    }
    setPanelSaving(true);
    setPanelError(undefined);
    try {
      await api.post('/patchpanels', panelToPayload(panelForm, null, panelOutlets));
      await qc.invalidateQueries();
      onClose();
    } catch (error) {
      setPanelError(errorMessage(error));
    } finally {
      setPanelSaving(false);
    }
  };
  return (
    <>
      <FormDialogHost>
        {activeExisting ? (
          <EquipmentPlacementDialog
            hosted
            key={activeExisting.id}
            value={activeExisting}
            initial={initial}
            onClose={onClose}
          />
        ) : existing || (!selected && !patchPanel) ? (
          <FormDialog
            key="catalog"
            hosted
            open
            title="Gerät hinzufügen"
            onCancel={onClose}
            onSubmit={() => undefined}
            hideSubmit
            maxWidth="md"
          >
            <CreationSteps step={0} context={context} />
            {catalog}
          </FormDialog>
        ) : patchPanel ? (
          <FormDialog
            key="patchpanel"
            hosted
            open
            title="Patchfeld hinzufügen"
            onCancel={onClose}
            onSubmit={submitPanel}
            loading={panelSaving}
            error={panelError}
            maxWidth="md"
            submitLabel={panelStep === 3 ? 'Speichern' : 'Weiter'}
            secondaryActions={panelStep > 0 && <Button onClick={() => setPanelStep((step) => step - 1)}>Zurück</Button>}
          >
            <CreationSteps step={panelStep} context={context} />
            {panelStep === 0 && catalog}
            <Box sx={{ display: panelStep === 1 || panelStep === 2 ? 'block' : 'none' }}>
              <PatchPanelFormFields
                form={panelForm}
                patch={(patch) => setPanelForm((form) => ({ ...form, ...patch }))}
                editing={null}
                racks={racks.data ?? []}
                rooms={rooms.data ?? []}
                outlets={outlets.data ?? []}
                canWrite
                onOutletsChange={setPanelOutlets}
                section={panelStep === 1 ? 'details' : 'placement'}
              />
            </Box>
            {panelStep === 3 && (
              <Stack spacing={1}>
                <Typography>
                  {panelForm.name} · {panelForm.portCount} Ports
                </Typography>
                <Typography>
                  {racks.data?.find((rack) => String(rack.id) === panelForm.rackId)?.name ?? 'Ohne Rack'} ·{' '}
                  {panelForm.rackUnits} HE ·{' '}
                  {panelForm.rackPosition ? `unterste HE ${panelForm.rackPosition}` : 'nicht montiert'}
                </Typography>
                <Typography>{panelOutlets.length} Datendosenzuordnungen</Typography>
              </Stack>
            )}
          </FormDialog>
        ) : selected?.target === 'device' ? (
          <DeviceEditorDialog
            key={selected.id}
            {...deviceProps}
            open
            onClose={onClose}
            creation={{ catalog, context }}
            creationType={selected}
            initial={{
              ...deviceProps?.initial,
              roomId: String(initial.roomId ?? deviceProps?.initial?.roomId ?? ''),
              rackId: String(initial.rackId ?? ''),
              rackPosition: String(initial.rackPosition ?? ''),
              equipmentTypeId: String(selected.id),
            }}
            onSaved={(device, info) => {
              deviceProps?.onSaved?.(device, info);
              if (onSaved && device.equipmentProfile)
                void api
                  .get<Equipment>(`/equipment/${device.equipmentProfile.id}`)
                  .then((result) => savedEquipment(result.data))
                  .catch((error) =>
                    toast.error(
                      `Gerät wurde angelegt; die Detailansicht konnte nicht geladen werden: ${errorMessage(error)}`,
                    ),
                  );
            }}
          />
        ) : (
          <EquipmentForm
            key={selected?.id}
            value={null}
            onClose={onClose}
            onSaved={savedEquipment}
            initial={{ ...initial, typeId: selected?.id }}
            creation={{ catalog, context }}
          />
        )}
      </FormDialogHost>
      {builder && (
        <TypeBuilder
          value={null}
          initialTarget={target === 'device' ? 'device' : undefined}
          onClose={() => setBuilder(false)}
        />
      )}
    </>
  );
}

import { useMemo, useState } from 'react';
import { Button, Stack } from '@mui/material';
import { useOutlets, useRacks, useRooms, queryKeys } from '../api/queries';
import { useCrudDialog } from '../lib/useCrudDialog';
import { FormDialog } from './FormDialog';
import { SwitchFormDialog } from './SwitchFormDialog';
import { RackDeviceDialog } from './RackDeviceDialog';
import { EquipmentForm } from './equipment/EquipmentForm';
import { EMPTY_PANEL_FORM, panelToForm, panelToPayload, PatchPanelFormFields, validatePanelForm, type PanelForm } from './patchpanel/PatchPanelFormFields';
import type { PanelOutletInput } from './PanelOutletFields';
import type { PatchPanel, Rack } from '../types';

export function RackAddDialog({ rack, onClose }: { rack: Rack; onClose: () => void }) {
  const [kind, setKind] = useState<string>();
  const [outletRows, setOutletRows] = useState<PanelOutletInput[]>([]);
  const initial = useMemo(() => {
    const occupied = new Set<number>();
    for (const item of [...(rack.switches ?? []), ...(rack.patchPanels ?? []), ...(rack.rackDevices ?? [])]) {
      if (item.rackPosition == null) continue;
      for (let unit = item.rackPosition; unit < item.rackPosition + item.rackUnits; unit++) occupied.add(unit);
    }
    let position = rack.heightUnits;
    while (position > 0 && occupied.has(position)) position--;
    return { rackId: String(rack.id), siteId: rack.room?.floor?.building?.site?.id ? String(rack.room.floor.building.site.id) : '', rackPosition: position > 0 ? String(position) : '' };
  }, [rack]);
  const racks = useRacks({ enabled: kind === 'panel' }); const rooms = useRooms({ enabled: kind === 'panel' }); const outlets = useOutlets({ enabled: kind === 'panel' });
  const crud = useCrudDialog<PatchPanel, PanelForm>({ endpoint: '/patchpanels', empty: EMPTY_PANEL_FORM, toForm: panelToForm, toPayload: f => panelToPayload(f, null, outletRows), validate: validatePanelForm, invalidate: [queryKeys.racks.detail(rack.id), queryKeys.patchpanels.all], entityLabel: 'Patchfeld', onSaved: onClose });
  return <>
    <FormDialog open={!kind} title="Einbau hinzufügen" onCancel={onClose} onSubmit={() => undefined} hideSubmit><Stack spacing={2} sx={{ mt: 1 }}><Button variant="contained" onClick={() => setKind('switch')}>Netzwerkknoten / SD-RED</Button><Button onClick={() => setKind('template')}>Gerät nach Vorlage (USV, KVM, Firewall …)</Button><Button onClick={() => { setKind('panel'); crud.open(initial); }}>Patchfeld</Button><Button onClick={() => setKind('device')}>Rack-Gerät</Button></Stack></FormDialog>
    <SwitchFormDialog open={kind === 'switch'} value={null} initial={initial} onClose={onClose} />
    <RackDeviceDialog open={kind === 'device'} rackId={rack.id} device={null} onClose={onClose} />
    {kind === 'template' && <EquipmentForm value={null} initial={{ rackId: rack.id, roomId: rack.roomId ?? undefined }} onClose={onClose} onSaved={onClose} />}
    <FormDialog {...crud.dialogProps} onCancel={onClose} title="Patchfeld im Rack anlegen" maxWidth="md"><PatchPanelFormFields form={crud.form} patch={crud.patch} editing={null} racks={racks.data ?? []} rooms={rooms.data ?? []} outlets={outlets.data ?? []} canWrite onOutletsChange={setOutletRows} /></FormDialog>
  </>;
}

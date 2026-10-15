import { EquipmentCreateDialog } from './equipment/EquipmentCreateDialog';
import type { Rack } from '../types';
export function RackAddDialog({ rack, onClose }: { rack: Rack; onClose: () => void }) {
  return <EquipmentCreateDialog onClose={onClose} initial={{ rackId: rack.id, roomId: rack.roomId ?? undefined }} />;
}

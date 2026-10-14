import type { Rack, RackPhotoChange } from '../types';

export function rackPhotoStatus(rack: Rack): 'none' | 'unverified' | 'stale' | 'current' {
  if (!rack.photo) return 'none';
  const baseline = rack.photo.checkedRevision ?? rack.photo.baselineRevision;
  if (baseline != null && baseline < (rack.photoRevision ?? 0)) return 'stale';
  return rack.photo.checkedRevision == null ? 'unverified' : 'current';
}

const fields: Record<string, string> = {
  rackId: 'Rack', rackPosition: 'Position (HE)', rackUnits: 'Bauhöhe (HE)', heightUnits: 'Rackhöhe (HE)',
  roomId: 'Raum', vendor: 'Hersteller', model: 'Modell', serialNumber: 'Seriennummer', portCount: 'Port-Anzahl',
  kind: 'Typ', categoryId: 'Kategorie', medium: 'Medium', patchPanelPortId: 'Patchfeld-Port', linkedPortId: 'Gegenport',
  outletId: 'Datendose', linkedPanelPortId: 'Gegenport am Patchfeld', portId: 'Direkter Switch-Port', aId: 'Anschluss A', bId: 'Anschluss B',
};
export function rackPhotoChangeText(change: RackPhotoChange): string {
  const kind = ({ Switch: 'Netzwerkknoten', PatchPanel: 'Patchfeld', RackDevice: 'Rack-Gerät', Rack: 'Rack', Port: 'Switch-Port', PatchPanelPort: 'Patchfeld-Port', Device: 'Geräteanschluss', EquipmentConnection: 'Geräteverbindung' } as Record<string, string>)[change.objectType] ?? change.objectType;
  if (change.action === 'INSERT') return `${kind} „${change.objectName}“ hinzugefügt`;
  if (change.action === 'DELETE') return `${kind} „${change.objectName}“ entfernt`;
  return `${kind} „${change.objectName}“ geändert`;
}
export function rackPhotoChangedFields(change: RackPhotoChange): string[] {
  if (change.action !== 'UPDATE') return [];
  const before = change.oldValue ?? {}, after = change.newValue ?? {};
  const display = (value: unknown) => value == null ? 'nicht zugeordnet' : String(value);
  return Object.keys(after).filter(key => !key.endsWith('Label') && JSON.stringify(before[key]) !== JSON.stringify(after[key])).map(key =>
    `${fields[key] ?? key}: ${display(before[key + 'Label'] ?? before[key])} → ${display(after[key + 'Label'] ?? after[key])}`);
}

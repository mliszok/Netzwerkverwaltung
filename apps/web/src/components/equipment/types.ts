export type Values = Record<string, unknown>;
export type FieldKind =
  'text' | 'number' | 'boolean' | 'date' | 'choice' | 'url' | 'ip' | 'reference' | 'list' | 'measurement';
export interface EquipmentField {
  key: string;
  label: string;
  kind: FieldKind;
  section: string;
  required?: boolean;
  archived?: boolean;
  unit?: string;
  help?: string;
  defaultValue?: unknown;
  min?: number;
  max?: number;
  integer?: boolean;
  options?: string[];
  columns?: EquipmentField[];
  condition?: { field: string; equals: string | number | boolean };
  binding?: string;
}
export type Capability = 'networkPorts' | 'vlans' | 'snmp' | 'lldp' | 'power' | 'kvm' | 'console' | 'telephony';
export interface EquipmentType {
  id: number;
  key: string;
  name: string;
  target: 'switch' | 'rackdevice' | 'device';
  icon: string;
  color: string;
  fields: EquipmentField[];
  capabilities: Record<Capability, boolean>;
  builtin: boolean;
  archived: boolean;
  updatedAt: string;
  _count?: { profiles: number };
}
export interface Reference {
  kind: string;
  id: number;
  label: string;
  profileId?: number;
}
export interface Equipment {
  id: number;
  name: string;
  kind: string;
  objectId: number;
  objectUrl: string | null;
  objectUpdatedAt: string;
  updatedAt: string;
  typeId: number;
  type: EquipmentType;
  values: Values;
  roomId: number | null;
  rackId: number | null;
  rackPosition: number | null;
  room?: {
    id: number;
    name: string;
    floor?: { name: string; building: { name: string; site: { name: string } } };
  } | null;
  endpoints?: Endpoint[];
  switch?: { id: number; hostname: string; displayName?: string | null };
  rackDevice?: { id: number; name: string };
  device?: { id: number; name: string };
}
export interface Endpoint {
  sourceField?: string | null;
  sourceIndex?: number | null;
  id: number;
  profileId: number;
  name: string;
  category: string;
  connector: string;
  role: string;
  direction: string;
  attributes: Values;
  portId: number | null;
  updatedAt: string;
  profile?: Equipment;
  port?: {
    status?: string;
    patchPanelPortId?: number | null;
    linkedPortId?: number | null;
    device?: { name: string } | null;
  };
  connectionsA?: Connection[];
  connectionsB?: Connection[];
}
export interface Connection {
  id: number;
  cableId: string | null;
  note: string | null;
  a?: Endpoint;
  b?: Endpoint;
}
export interface Catalog {
  fields: EquipmentField[];
  presets: EquipmentType[];
  capabilities: Capability[];
  connectors: Record<string, string[]>;
}
export const CAPABILITY_LABELS: Record<Capability, string> = {
  networkPorts: 'Netzwerkports',
  vlans: 'VLAN-Zuordnung',
  snmp: 'SNMP-Portstatus',
  lldp: 'LLDP-/CDP-Erkennung',
  power: 'Stromversorgung',
  kvm: 'KVM',
  console: 'Serielle Konsole',
  telephony: 'Telefonie',
};
export const CATEGORY_LABELS: Record<string, string> = {
  NETWORK: 'Netzwerk',
  POWER: 'Strom',
  KVM: 'KVM',
  CONSOLE: 'Serielle Konsole',
  TELEPHONY: 'Telefonie',
};
export const TARGET_LABELS = { switch: 'Netzwerkgerät', rackdevice: 'Infrastruktur-/Rack-Gerät', device: 'Endgerät' };
export const defaultsFor = (fields: EquipmentField[]): Values =>
  Object.fromEntries(
    fields.filter((f) => !f.archived && f.defaultValue !== undefined).map((f) => [f.key, f.defaultValue]),
  );
export const fieldVisible = (f: EquipmentField, values: Values) =>
  !f.archived && (!f.condition || values[f.condition.field] === f.condition.equals);
export const objectValues = (value: unknown): Values =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Values) : {};
export const peerName = (p?: Equipment) =>
  p?.name ?? p?.switch?.displayName ?? p?.switch?.hostname ?? p?.rackDevice?.name ?? p?.device?.name ?? 'Gerät';

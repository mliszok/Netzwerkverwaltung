import type { Device, DeviceType } from '../../types';
import type { EquipmentType, Values } from './types';

export const endpointTypeKeys: Record<DeviceType, string> = {
  PC: 'pc',
  NOTEBOOK: 'notebook',
  PRINTER: 'printer',
  PHONE: 'phone',
  ACCESS_POINT: 'access-point',
  CAMERA: 'camera',
  SERVER: 'server',
  NAS: 'storage',
  IOT: 'iot',
  OTHER: 'endpoint',
};
export const legacyDeviceType = (key: string): DeviceType =>
  (Object.entries(endpointTypeKeys).find(([, value]) => value === key)?.[0] as DeviceType | undefined) ?? 'OTHER';
export const deviceTypeName = (device: Pick<Device, 'type' | 'equipmentProfile'>, fallback: (type: string) => string) =>
  device.equipmentProfile?.type.name ?? fallback(device.type);
export const accessoryKeys = new Set(['shelf', 'blank-panel', 'cable-management', 'lacing-panel']);
export const equipmentGroup = (type: EquipmentType) =>
  accessoryKeys.has(type.key)
    ? 'Rackzubehör'
    : type.target === 'switch'
      ? 'Netzwerkgeräte'
      : type.target === 'device'
        ? 'Endgeräte'
        : 'Strom, KVM & Infrastruktur';
export function isRackCapable(type: EquipmentType) {
  const mount = type.fields.find((field) => field.key === 'mountMode' && !field.archived);
  return (mount?.options ?? []).some((option) => option === 'HE-belegend' || option === 'Seitlich / 0U');
}
export const nativeEndpointFields = new Set([
  'name',
  'status',
  'managementIp',
  'macAddress',
  'serialNumber',
  'commissionedAt',
  'warrantyUntil',
  'mountMode',
  'rackUnits',
]);
export function requiredFieldError(type: EquipmentType, values: Values, previous?: Values): string | undefined {
  for (const field of type.fields) {
    if (field.archived || (field.condition && values[field.condition.field] !== field.condition.equals)) continue;
    const value = values[field.key];
    if (
      field.required &&
      (!previous || field.key === 'name' || previous[field.key] !== undefined) &&
      (value == null || (typeof value === 'string' && !value.trim()) || (Array.isArray(value) && !value.length))
    )
      return `${field.label} ist erforderlich.`;
    if (field.kind === 'number' && value !== undefined && value !== null && value !== '') {
      const number = Number(value);
      if (
        !Number.isFinite(number) ||
        (field.integer && !Number.isInteger(number)) ||
        (field.min !== undefined && number < field.min) ||
        (field.max !== undefined && number > field.max)
      )
        return `${field.label}: Bitte einen gültigen Wert${field.min !== undefined ? ` ab ${field.min}` : ''}${field.max !== undefined ? ` bis ${field.max}` : ''} eingeben.`;
    }
  }
}

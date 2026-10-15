import { BadRequestException, ConflictException } from '@nestjs/common';
import { DeviceStatus, DeviceType, type Device, type EquipmentTypeDefinition, type Prisma } from '@prisma/client';
import { EQUIPMENT_PRESETS, type EquipmentField } from './catalog';
import { defaultsFor, isRecord, referenceValues, valueErrors, type Values } from './validation';
import { assertRackPositionFree } from '../racks/rack-layout';
import { syncEndpointGroups } from './endpoint-groups';

export const DEVICE_TYPE_KEYS: Record<DeviceType, string> = {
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
export const deviceTypeForKey = (key: string): DeviceType =>
  (Object.entries(DEVICE_TYPE_KEYS).find(([, value]) => value === key)?.[0] as DeviceType | undefined) ??
  DeviceType.OTHER;

export interface DeviceProfileInput {
  equipmentTypeId?: number;
  equipmentValues?: Values;
  expectedProfileUpdatedAt?: string;
  type?: DeviceType;
  roomId?: number | null;
  rackId?: number | null;
  rackPosition?: number | null;
  rackUnits?: number;
  mountMode?: string;
  keepRoom?: boolean;
}

/** Im normalen Geräte-Endpunkt dieselben Typen verwenden wie im Vorlagenkatalog. */
export async function endpointType(
  tx: Prisma.TransactionClient,
  tenantId: number,
  legacy: DeviceType,
  typeId?: number,
  currentTypeId?: number,
): Promise<EquipmentTypeDefinition> {
  let definition: EquipmentTypeDefinition | null;
  if (typeId !== undefined)
    definition = await tx.equipmentTypeDefinition.findFirst({ where: { id: typeId, tenantId, target: 'device' } });
  else {
    const key = DEVICE_TYPE_KEYS[legacy];
    const preset = EQUIPMENT_PRESETS.find((p) => p.key === key)!;
    definition = await tx.equipmentTypeDefinition.upsert({
      where: { tenantId_key: { tenantId, key } },
      create: {
        ...preset,
        tenantId,
        builtin: true,
        fields: preset.fields as unknown as Prisma.InputJsonValue,
        capabilities: preset.capabilities as unknown as Prisma.InputJsonValue,
      },
      update: {},
    });
  }
  if (!definition || (definition.archived && definition.id !== currentTypeId))
    throw new BadRequestException('Endgerätetyp ist nicht verfügbar.');
  return definition;
}

const statuses: Record<DeviceStatus, string> = {
  ACTIVE: 'Aktiv',
  PLANNED: 'Geplant',
  SPARE: 'Reserve',
  MAINTENANCE: 'In Wartung',
  DEFECTIVE: 'Defekt',
  REPLACED: 'Ersetzt',
  RETIRED: 'Außer Betrieb',
};

export async function writeDeviceProfile(
  tx: Prisma.TransactionClient,
  device: Device,
  input: DeviceProfileInput,
  creating = false,
  previousDeviceType?: DeviceType,
) {
  if (input.equipmentValues && JSON.stringify(input.equipmentValues).length > 100_000)
    throw new BadRequestException('Gerätedaten zu groß.');
  const previous = await tx.equipmentProfile.findUnique({ where: { deviceId: device.id }, include: { type: true } });
  if (input.expectedProfileUpdatedAt && previous?.updatedAt.toISOString() !== input.expectedProfileUpdatedAt)
    throw new ConflictException('Die Zusatzdaten wurden inzwischen geändert. Bitte neu laden.');
  const requestedType =
    input.equipmentTypeId ??
    (input.type === undefined || input.type === previousDeviceType ? previous?.typeId : undefined);
  const definition = await endpointType(tx, device.tenantId, device.type, requestedType, previous?.typeId);
  const fields = definition.fields as unknown as EquipmentField[];
  const stored = isRecord(previous?.values) ? previous.values : {};
  const values: Values = { ...defaultsFor(fields), ...stored, ...input.equipmentValues };
  const bound: Values = {
    name: device.name,
    managementIp: device.ipAddress ?? '',
    macAddress: device.macAddress ?? '',
    serialNumber: device.serialNumber ?? '',
    status: statuses[device.status],
    commissionedAt: device.commissionedAt?.toISOString().slice(0, 10) ?? '',
    warrantyUntil: device.warrantyUntil?.toISOString().slice(0, 10) ?? '',
  };
  for (const field of fields) if (field.key in bound) values[field.key] = bound[field.key];
  if (input.mountMode !== undefined && fields.some((field) => field.key === 'mountMode'))
    values.mountMode = input.mountMode;
  if (input.rackUnits !== undefined && fields.some((field) => field.key === 'rackUnits'))
    values.rackUnits = input.rackUnits;
  const errors = valueErrors(fields, values, stored, true, '', creating || definition.id !== previous?.typeId);
  if (errors.length) throw new BadRequestException(errors.join(' '));
  for (const ref of referenceValues(fields, values)) {
    const where = { id: Number(ref.id), tenantId: device.tenantId };
    const found =
      ref.kind === 'device'
        ? await tx.device.findFirst({ where })
        : ref.kind === 'switch'
          ? await tx.switch.findFirst({ where })
          : ref.kind === 'rackdevice'
            ? await tx.rackDevice.findFirst({ where })
            : ref.kind === 'room'
              ? await tx.room.findFirst({ where })
              : ref.kind === 'rack'
                ? await tx.rack.findFirst({ where })
                : null;
    if (!found) throw new BadRequestException('Eine Objektzuordnung ist nicht mehr verfügbar.');
  }
  const mode = String(input.mountMode ?? values.mountMode ?? 'Freistehend');
  if (!['HE-belegend', 'Seitlich / 0U', 'Wandmontage', 'Freistehend', 'Virtuell'].includes(mode))
    throw new BadRequestException('Ungültige Aufstellung.');
  if (mode === 'Virtuell' && (device.outletId || device.portId))
    throw new ConflictException('Virtuelle Geräte können keinen physischen Anschluss belegen. Zuerst trennen.');
  if (
    String(values.hostname ?? '').length > 100 ||
    ['vendor', 'model', 'firmware', 'serialNumber'].some((key) => String(values[key] ?? '').length > 200)
  )
    throw new BadRequestException(
      'Hostname maximal 100 Zeichen; Hersteller, Modell, Firmware und Seriennummer maximal 200 Zeichen.',
    );
  const rackMode = mode === 'HE-belegend' || mode === 'Seitlich / 0U';
  const rackId = rackMode ? (input.rackId !== undefined ? input.rackId : (previous?.rackId ?? null)) : null;
  const rack = rackId ? await tx.rack.findFirst({ where: { id: rackId, tenantId: device.tenantId } }) : null;
  if (rackId && !rack) throw new BadRequestException('Rack ist nicht verfügbar.');
  const units = mode === 'HE-belegend' ? Number(input.rackUnits ?? values.rackUnits ?? previous?.rackUnits ?? 1) : 0;
  const position =
    rack && mode === 'HE-belegend'
      ? input.rackPosition !== undefined
        ? input.rackPosition
        : (previous?.rackPosition ?? null)
      : null;
  if (
    !Number.isInteger(units) ||
    units < 0 ||
    units > 100 ||
    (mode === 'HE-belegend' && units < 1) ||
    (position !== null && (!Number.isInteger(position) || position < 1))
  )
    throw new BadRequestException('Ungültige Rackbelegung.');
  if (rack && position !== null)
    await assertRackPositionFree(tx, rack.id, { type: 'device', id: device.id, name: device.name, position, units });
  if (rack && input.rackId === undefined && device.roomId !== rack.roomId)
    throw new ConflictException(
      'Das Endgerät ist einem Rack zugeordnet. Zum Raumwechsel auch die Rackzuordnung anpassen.',
    );
  if (rack && device.outletId && !input.keepRoom) {
    const outlet = await tx.outlet.findUnique({ where: { id: device.outletId }, select: { roomId: true } });
    if (outlet?.roomId !== rack.roomId && (creating || input.rackId !== undefined))
      throw new ConflictException(
        'Die Datendose liegt außerhalb des Rackraums. Den externen Anschluss ausdrücklich bestätigen.',
      );
  }
  const roomId = rack ? rack.roomId : device.roomId;
  const native: Prisma.DeviceUncheckedUpdateInput = {};
  if (input.equipmentTypeId !== undefined) native.type = deviceTypeForKey(definition.key);
  if (roomId !== device.roomId) native.roomId = roomId;
  for (const key of ['hostname', 'vendor', 'model', 'firmware'] as const)
    if (input.equipmentValues && key in input.equipmentValues)
      native[key] = typeof values[key] === 'string' ? String(values[key]).trim() || null : null;
  if (Object.keys(native).length) await tx.device.update({ where: { id: device.id }, data: native });
  const data = {
    typeId: definition.id,
    roomId,
    rackId: rack?.id ?? null,
    rackPosition: position,
    rackUnits: units,
    values: values as Prisma.InputJsonValue,
  };
  values.mountMode = mode;
  values.rackUnits = units;
  const profile = await tx.equipmentProfile.upsert({
    where: { deviceId: device.id },
    create: { ...data, tenantId: device.tenantId, deviceId: device.id },
    update: data,
  });
  await syncEndpointGroups(tx, device.tenantId, profile.id, fields, values);
  return profile;
}

export function withoutProfileInput<T extends DeviceProfileInput>(input: T) {
  const {
    equipmentTypeId,
    equipmentValues,
    expectedProfileUpdatedAt,
    rackId,
    rackPosition,
    rackUnits,
    mountMode,
    ...native
  } = input;
  void equipmentTypeId;
  void equipmentValues;
  void expectedProfileUpdatedAt;
  void rackId;
  void rackPosition;
  void rackUnits;
  void mountMode;
  return native;
}

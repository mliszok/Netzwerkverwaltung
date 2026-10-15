import { Prisma } from '@prisma/client';

export const deviceTypeInclude = {
  equipmentProfile: { select: { type: { select: { name: true } } } },
} satisfies Prisma.DeviceInclude;

/** Zugeordnete Geräte für Belegungsanzeige und Suche, ohne weitere Beziehungen. */
export const outletDeviceSelect = {
  id: true,
  name: true,
  type: true,
  status: true,
  ipAddress: true,
  macAddress: true,
  equipmentProfile: deviceTypeInclude.equipmentProfile,
} satisfies Prisma.DeviceSelect;

import { Prisma } from '@prisma/client';

/** Zugeordnete Geräte für Belegungsanzeige und Suche, ohne weitere Beziehungen. */
export const outletDeviceSelect = {
  id: true,
  name: true,
  type: true,
  status: true,
  ipAddress: true,
  macAddress: true,
} satisfies Prisma.DeviceSelect;

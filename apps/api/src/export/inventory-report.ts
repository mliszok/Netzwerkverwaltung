import { isRecord } from '../equipment/validation';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { ExportReport } from './export.formatters';
const location = { room: { include: { floor: { include: { building: { include: { site: true } } } } } } } as const;
export async function inventoryReport(
  prisma: PrismaService,
  tenantId: number,
  kind: string,
  idsText?: string,
  siteText?: string,
): Promise<ExportReport> {
  const ids = idsText ? idsText.split(',').map(Number) : undefined;
  const siteId = siteText ? Number(siteText) : undefined;
  if (ids && (!ids.length || ids.length > 500 || ids.some((id) => !Number.isSafeInteger(id) || id <= 0)))
    throw new BadRequestException('1 bis 500 gültige IDs auswählen.');
  if (siteId !== undefined && (!Number.isSafeInteger(siteId) || siteId <= 0))
    throw new BadRequestException('Standort-ID ungültig.');
  const where = { tenantId, ...(ids ? { id: { in: [...new Set(ids)] } } : {}) };
  const roomWhere = siteId ? { room: { floor: { building: { siteId } } } } : {};
  const rackWhere = siteId ? { rack: { room: { floor: { building: { siteId } } } } } : {};
  const objects =
    kind === 'devices'
      ? await prisma.device.findMany({
          where: { ...where, ...roomWhere },
          include: { ...location, equipmentProfile: { include: { type: true } } },
          orderBy: { id: 'asc' },
          take: 10001,
        })
      : kind === 'outlets'
        ? await prisma.outlet.findMany({
            where: { ...where, ...roomWhere },
            include: location,
            orderBy: { id: 'asc' },
            take: 10001,
          })
        : kind === 'racks'
          ? await prisma.rack.findMany({
              where: { ...where, ...roomWhere },
              include: location,
              orderBy: { id: 'asc' },
              take: 10001,
            })
          : kind === 'switches'
            ? await prisma.switch.findMany({
                where: { ...where, ...rackWhere },
                include: { rack: { include: location } },
                orderBy: { id: 'asc' },
                take: 10001,
              })
            : kind === 'patchpanels'
              ? await prisma.patchPanel.findMany({
                  where: { ...where, ...rackWhere },
                  include: { rack: { include: location } },
                  orderBy: { id: 'asc' },
                  take: 10001,
                })
              : null;
  if (!objects) throw new BadRequestException('Unbekannte Exportart.');
  if (ids && !siteId && objects.length !== new Set(ids).size)
    throw new NotFoundException('Mindestens ein ausgewähltes Objekt fehlt oder liegt außerhalb des Mandanten.');
  if (objects.length > 10000)
    throw new BadRequestException('Bitte den Export nach Standort eingrenzen (maximal 10000 Objekte).');
  const rows = objects.map((object) => {
    const room = 'room' in object ? object.room : object.rack?.room;
    const floor = room?.floor;
    return {
      id: object.id,
      name: 'kind' in object ? object.displayName || object.hostname : 'label' in object ? object.label : object.name,
      typeKey: 'equipmentProfile' in object ? (object.equipmentProfile?.type.key ?? object.type) : '',
      equipmentValues:
        'equipmentProfile' in object && object.equipmentProfile
          ? JSON.stringify(
              Object.fromEntries(
                Object.entries(isRecord(object.equipmentProfile.values) ? object.equipmentProfile.values : {}).filter(
                  ([key]) =>
                    Array.isArray(object.equipmentProfile!.type.fields) &&
                    object.equipmentProfile!.type.fields.some((field) => isRecord(field) && field.key === key),
                ),
              ),
            )
          : '',
      type: String(
        'equipmentProfile' in object
          ? (object.equipmentProfile?.type.name ?? object.type)
          : 'type' in object
            ? object.type
            : 'kind' in object
              ? object.kind
              : kind,
      ),
      status: 'status' in object ? object.status : 'defective' in object ? (object.defective ? 'Defekt' : 'OK') : '',
      ipAddress:
        'ipAddress' in object ? (object.ipAddress ?? '') : 'managementIp' in object ? (object.managementIp ?? '') : '',
      macAddress: 'macAddress' in object ? (object.macAddress ?? '') : '',
      serialNumber: 'serialNumber' in object ? (object.serialNumber ?? '') : '',
      location: [floor?.building.site.name, floor?.building.name, floor?.name, room?.name].filter(Boolean).join(' / '),
      updatedAt: object.updatedAt.toISOString(),
    };
  });
  return {
    title: 'Inventarexport · ' + kind,
    columns: [
      { key: 'id', header: 'ID', width: 7 },
      { key: 'name', header: 'Bezeichnung', width: 22 },
      { key: 'type', header: 'Typ', width: 22 },
      ...(kind === 'devices'
        ? [
            { key: 'typeKey', header: 'typeKey', width: 20 },
            { key: 'equipmentValues', header: 'equipmentValues', width: 30 },
          ]
        : []),
      { key: 'status', header: 'Status', width: 14 },
      { key: 'ipAddress', header: 'IP-Adresse', width: 16 },
      { key: 'macAddress', header: 'MAC-Adresse', width: 18 },
      { key: 'serialNumber', header: 'Seriennummer', width: 18 },
      { key: 'location', header: 'Standort / Gebäude / Etage / Raum', width: 40 },
      { key: 'updatedAt', header: 'Änderungsstand (UTC)', width: 25 },
    ],
    rows,
  };
}

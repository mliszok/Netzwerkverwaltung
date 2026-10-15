import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { EquipmentField } from './catalog';
import type { Values } from './validation';

export async function syncEndpointGroups(
  tx: Prisma.TransactionClient,
  tenantId: number,
  profileId: number,
  fields: EquipmentField[],
  values: Values,
) {
  const groups = [
    {
      field: 'powerInputCount',
      category: 'POWER',
      connector: String(values.powerInputConnector || 'C14'),
      direction: 'INPUT',
      prefix: 'Stromeingang ',
      role: 'Einspeisung',
    },
    {
      field: 'powerOutputCount',
      category: 'POWER',
      connector: String(values.powerOutputConnector || 'C13'),
      direction: 'OUTPUT',
      prefix: 'Stromausgang ',
      role: 'Versorgung',
    },
    {
      field: 'kvmChannels',
      category: 'KVM',
      connector: 'Kombiniert',
      direction: 'OUTPUT',
      prefix: 'KVM-Kanal ',
      role: 'Computerkanal',
    },
    {
      field: 'consolePorts',
      category: 'CONSOLE',
      connector: 'RJ45 (seriell)',
      direction: 'OUTPUT',
      prefix: 'Konsole ',
      role: 'Serielle Konsole',
    },
  ];
  for (const group of groups) {
    if (!fields.some((f) => f.key === group.field && !f.archived) || values[group.field] == null) continue;
    const count = Number(values[group.field]);
    if (!Number.isInteger(count) || count < 0 || count > 512)
      throw new BadRequestException('Anschlussanzahl muss zwischen 0 und 512 liegen.');
    const existing = await tx.equipmentEndpoint.findMany({
      where: { profileId, sourceField: group.field },
      include: { connectionsA: true, connectionsB: true },
    });
    const removing = existing.filter((e) => (e.sourceIndex ?? 0) > count);
    if (removing.some((e) => e.connectionsA.length || e.connectionsB.length))
      throw new ConflictException(
        'Verbundene Anschlüsse können nicht über die Anzahl entfernt werden. Zuerst trennen.',
      );
    if (removing.length) await tx.equipmentEndpoint.deleteMany({ where: { id: { in: removing.map((e) => e.id) } } });
    const missing: Prisma.EquipmentEndpointCreateManyInput[] = [];
    for (let i = 1; i <= count; i++)
      if (!existing.some((e) => e.sourceIndex === i))
        missing.push({
          tenantId: tenantId,
          profileId,
          sourceField: group.field,
          sourceIndex: i,
          name: group.prefix + i,
          category: group.category,
          connector: group.connector,
          direction: group.direction,
          role: group.role,
          attributes: {},
        });
    if (missing.length) await tx.equipmentEndpoint.createMany({ data: missing });
  }
}

import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { capabilities } from './validation';
export async function assertVlanCapability(
  db: Pick<Prisma.TransactionClient, 'switch'>,
  switchIds: number[],
  changes: { vlanId?: number | null; taggedVlanIds?: number[] },
) {
  if (changes.vlanId == null && !changes.taggedVlanIds?.length) return;
  const nodes = await db.switch.findMany({
    where: { id: { in: switchIds } },
    include: { equipmentProfile: { include: { type: true } } },
  });
  if (
    nodes.some((n) =>
      n.equipmentProfile ? !capabilities(n.equipmentProfile.type.capabilities).vlans : n.kind === 'SD_RED',
    )
  )
    throw new BadRequestException('VLAN-Zuordnung ist für mindestens einen Gerätetyp nicht verfügbar.');
}

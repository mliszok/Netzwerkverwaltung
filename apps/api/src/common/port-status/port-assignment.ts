import { ConflictException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
export async function assertPortAssignment(db: Pick<Prisma.TransactionClient, 'port'>, portId: number | null | undefined, tenantId: number, kind: 'DEVICE' | 'PATCH' | 'UPLINK', ownerId?: number | null) {
  if (portId == null) return;
  const port = await db.port.findFirst({ where: { id: portId, switch: { tenantId } }, select: { name: true, patchPanelPortId: true, linkedPortId: true, linkedFrom: { select: { id: true } }, device: { select: { id: true } } } });
  if (!port) throw new NotFoundException('Switch-Port nicht gefunden');
  const conflict = port.patchPanelPortId != null && !(kind === 'PATCH' && port.patchPanelPortId === ownerId) || port.device != null && !(kind === 'DEVICE' && port.device.id === ownerId) || (port.linkedPortId != null || port.linkedFrom != null) && !(kind === 'UPLINK' && (port.linkedPortId === ownerId || port.linkedFrom?.id === ownerId));
  if (conflict) throw new ConflictException('Port ' + port.name + ' ist bereits durch Patchfeld, Endgerät oder Uplink belegt.');
}

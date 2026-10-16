import { Injectable } from '@nestjs/common';
import { PortMode, PortStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { portConnectionSelect } from './connection-status';

export const portStatusSelect = {
  id: true, status: true, ...portConnectionSelect,
} satisfies Prisma.PortSelect;

export function derivePortStatus(port: Prisma.PortGetPayload<{ select: typeof portStatusSelect }>): PortStatus {
  // Der bestehende DB-Wert ist ein Belegungscache für Statistiken/Alt-Exporte.
  // Warnungen werden beim Lesen mit assessPort berechnet: Eine Defektmarkierung
  // darf weder einen belegten Port freigeben noch einen veralteten ERROR speichern.
  if (port.mode === PortMode.TRUNK || port.linkedPortId != null || port.linkedFrom) return PortStatus.UPLINK;
  const panel = port.patchPanelPort;
  const hasDevice = !!port.device || [panel?.outlet, panel?.linkedPanelPort?.outlet, panel?.linkedFromPanelPort?.outlet].some(outlet => (outlet?._count.devices ?? 0) > 0) || !!port.equipmentEndpoint?.connectionsA.length || !!port.equipmentEndpoint?.connectionsB.length;
  return hasDevice ? PortStatus.ACTIVE : panel ? PortStatus.PATCHED : PortStatus.FREE;
}

/**
 * Leitet den Status eines Switch-Ports automatisch aus der Verkabelung ab:
 * - mode TRUNK  -> UPLINK (manuell gesetzt)
 * - sonst ein Gerät verbunden (direkt oder über Dose/Patchfeld) -> ACTIVE
 * - sonst Patchfeld verbunden -> PATCHED (ohne Endgerät)
 * - sonst FREE
 * Der Status wird dadurch nicht mehr von Hand gepflegt (ausser Trunk/Uplink).
 */
@Injectable()
export class PortStatusService {
  constructor(private prisma: PrismaService) {}

  async recompute(portId: number | null | undefined) {
    if (portId == null) return;
    const port = await this.prisma.port.findUnique({
      where: { id: portId },
      select: portStatusSelect,
    });
    if (!port) return;

    const status = derivePortStatus(port);
    if (status !== port.status) {
      await this.prisma.port.update({ where: { id: portId }, data: { status } });
    }
  }

  /** Recompute für den Switch-Port hinter einer Dose (Dose -> Patchfeld-Port -> Switch-Port). */
  async recomputeForOutlet(outletId: number | null | undefined) {
    if (outletId == null) return;
    const outlet = await this.prisma.outlet.findUnique({
      where: { id: outletId },
      select: { patchPanelPort: { select: { id: true } } },
    });
    await this.recomputeForPatchPanelPort(outlet?.patchPanelPort?.id);
  }

  /** Recompute für den Switch-Port hinter einem Patchfeld-Port. */
  async recomputeForPatchPanelPort(ppPortId: number | null | undefined) {
    if (ppPortId == null) return;
    const pp = await this.prisma.patchPanelPort.findUnique({
      where: { id: ppPortId },
      select: {
        switchPort: { select: { id: true } },
        linkedPanelPort: { select: { switchPort: { select: { id: true } } } },
        linkedFromPanelPort: { select: { switchPort: { select: { id: true } } } },
      },
    });
    for (const id of new Set([pp?.switchPort?.id, pp?.linkedPanelPort?.switchPort?.id, pp?.linkedFromPanelPort?.switchPort?.id])) await this.recompute(id);
  }
}

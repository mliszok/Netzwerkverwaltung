import { Injectable } from '@nestjs/common';
import { PortMode, PortStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Leitet den Status eines Switch-Ports automatisch aus der Verkabelung ab:
 * - mode TRUNK  -> UPLINK (manuell gesetzt)
 * - sonst ein Gerät verbunden (direkt oder über Dose/Patchfeld) -> ACTIVE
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
      select: {
        mode: true,
        status: true,
        device: { select: { id: true } },
        equipmentEndpoint: { select: { connectionsA: { select: { id: true } }, connectionsB: { select: { id: true } } } },
        patchPanelPort: { select: { outlet: { select: { _count: { select: { devices: true } } } } } },
      },
    });
    if (!port) return;

    let status: PortStatus;
    if (port.mode === PortMode.TRUNK) {
      status = PortStatus.UPLINK;
    } else {
      const hasDevice = !!port.device || (port.patchPanelPort?.outlet?._count.devices ?? 0) > 0 || !!port.equipmentEndpoint?.connectionsA.length || !!port.equipmentEndpoint?.connectionsB.length;
      status = hasDevice ? PortStatus.ACTIVE : PortStatus.FREE;
    }
    if (status !== port.status) {
      await this.prisma.port.update({ where: { id: portId }, data: { status } });
    }
  }

  /** Recompute für den Switch-Port hinter einer Dose (Dose -> Patchfeld-Port -> Switch-Port). */
  async recomputeForOutlet(outletId: number | null | undefined) {
    if (outletId == null) return;
    const outlet = await this.prisma.outlet.findUnique({
      where: { id: outletId },
      select: { patchPanelPort: { select: { switchPort: { select: { id: true } } } } },
    });
    await this.recompute(outlet?.patchPanelPort?.switchPort?.id);
  }

  /** Recompute für den Switch-Port hinter einem Patchfeld-Port. */
  async recomputeForPatchPanelPort(ppPortId: number | null | undefined) {
    if (ppPortId == null) return;
    const pp = await this.prisma.patchPanelPort.findUnique({
      where: { id: ppPortId },
      select: { switchPort: { select: { id: true } } },
    });
    await this.recompute(pp?.switchPort?.id);
  }
}

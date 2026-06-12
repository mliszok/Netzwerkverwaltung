import { Controller, Get, Injectable, Module } from '@nestjs/common';
import { PortStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
class DashboardService {
  constructor(private prisma: PrismaService) {}

  async stats() {
    const [
      sites,
      racks,
      switches,
      ports,
      usedPorts,
      vlans,
      outlets,
      patchPanels,
      devices,
      errors,
      recentChanges,
    ] = await Promise.all([
      this.prisma.site.count(),
      this.prisma.rack.count(),
      this.prisma.switch.count(),
      this.prisma.port.count(),
      this.prisma.port.count({ where: { status: { not: PortStatus.FREE } } }),
      this.prisma.vlan.count(),
      this.prisma.outlet.count(),
      this.prisma.patchPanel.count(),
      this.prisma.device.count(),
      this.prisma.port.count({ where: { status: PortStatus.ERROR } }),
      this.prisma.auditLog.findMany({
        take: 10,
        orderBy: { createdAt: 'desc' },
        include: { user: { select: { name: true } } },
      }),
    ]);

    return {
      sites,
      racks,
      switches,
      ports,
      usedPorts,
      freePorts: ports - usedPorts,
      vlans,
      outlets,
      patchPanels,
      devices,
      errors,
      recentChanges,
    };
  }

  /**
   * Konsistenzpruefung: erkennt typische Dokumentationsfehler.
   */
  async consistency() {
    const issues: { type: string; message: string; objectType: string; objectId: number }[] = [];

    // Aktive Ports ohne dokumentierte Gegenstelle (Patchfeld)
    const activeWithoutPatch = await this.prisma.port.findMany({
      where: { status: PortStatus.ACTIVE, patchPanelPortId: null },
      include: { switch: { select: { hostname: true } } },
    });
    for (const p of activeWithoutPatch) {
      issues.push({
        type: 'PORT_OHNE_GEGENSTELLE',
        message: `Aktiver Port ${p.switch.hostname} ${p.name} hat keine dokumentierte Patchfeld-Gegenstelle`,
        objectType: 'Port',
        objectId: p.id,
      });
    }

    // Ports ohne VLAN-Zuordnung, die aktiv sind
    const activeWithoutVlan = await this.prisma.port.findMany({
      where: { status: PortStatus.ACTIVE, vlanId: null },
      include: { switch: { select: { hostname: true } } },
    });
    for (const p of activeWithoutVlan) {
      issues.push({
        type: 'PORT_OHNE_VLAN',
        message: `Aktiver Port ${p.switch.hostname} ${p.name} hat kein VLAN zugeordnet`,
        objectType: 'Port',
        objectId: p.id,
      });
    }

    // Datendosen ohne Patchfeld-Anbindung
    const unlinkedOutlets = await this.prisma.outlet.findMany({
      where: { patchPanelPort: null },
    });
    for (const o of unlinkedOutlets) {
      issues.push({
        type: 'DOSE_OHNE_PATCHFELD',
        message: `Datendose ${o.label} ist keinem Patchfeld-Port zugeordnet`,
        objectType: 'Outlet',
        objectId: o.id,
      });
    }

    // Geraete ohne Datendose
    const devicesWithoutOutlet = await this.prisma.device.findMany({
      where: { outletId: null },
    });
    for (const d of devicesWithoutOutlet) {
      issues.push({
        type: 'GERAET_OHNE_DOSE',
        message: `Geraet ${d.name} ist keiner Datendose zugeordnet`,
        objectType: 'Device',
        objectId: d.id,
      });
    }

    return { count: issues.length, issues };
  }
}

@Controller('dashboard')
class DashboardController {
  constructor(private readonly svc: DashboardService) {}

  @Get() stats() { return this.svc.stats(); }
  @Get('consistency') consistency() { return this.svc.consistency(); }
}

@Module({
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}

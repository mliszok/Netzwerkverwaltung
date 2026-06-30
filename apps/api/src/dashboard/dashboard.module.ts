import { Controller, Get, Injectable, Module } from '@nestjs/common';
import { PortMedium, PortStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TenantContext } from '../common/tenant/tenant-context.service';

@Injectable()
class DashboardService {
  constructor(private prisma: PrismaService, private tenant: TenantContext) {}

  async stats() {
    const tenantId = this.tenant.requireTenantId();
    const portWhere = { switch: { tenantId } };
    const [
      sites,
      racks,
      switches,
      sdReds,
      ports,
      usedPorts,
      copperPorts,
      sfpPorts,
      linkUp,
      linkDown,
      vlans,
      outlets,
      patchPanels,
      devices,
      errors,
      defectiveOutlets,
      recentChanges,
    ] = await Promise.all([
      this.prisma.site.count({ where: { tenantId } }),
      this.prisma.rack.count({ where: { tenantId } }),
      // Nur echte Switche zählen; SD-RED-Appliances separat ausweisen.
      this.prisma.switch.count({ where: { tenantId, kind: 'SWITCH' } }),
      this.prisma.switch.count({ where: { tenantId, kind: 'SD_RED' } }),
      this.prisma.port.count({ where: portWhere }),
      this.prisma.port.count({ where: { ...portWhere, status: { not: PortStatus.FREE } } }),
      this.prisma.port.count({ where: { ...portWhere, medium: PortMedium.COPPER } }),
      this.prisma.port.count({ where: { ...portWhere, medium: PortMedium.SFP } }),
      this.prisma.port.count({ where: { ...portWhere, linkActive: true } }),
      this.prisma.port.count({ where: { ...portWhere, linkActive: false } }),
      this.prisma.vlan.count({ where: { tenantId } }),
      this.prisma.outlet.count({ where: { tenantId } }),
      this.prisma.patchPanel.count({ where: { tenantId } }),
      this.prisma.device.count({ where: { tenantId } }),
      this.prisma.port.count({ where: { ...portWhere, status: PortStatus.ERROR } }),
      this.prisma.outlet.count({ where: { tenantId, defective: true } }),
      this.prisma.auditLog.findMany({
        take: 5,
        orderBy: { createdAt: 'desc' },
        include: { user: { select: { name: true } } },
      }),
    ]);

    return {
      sites,
      racks,
      switches,
      sdReds,
      ports,
      usedPorts,
      freePorts: ports - usedPorts,
      copperPorts,
      sfpPorts,
      linkUp,
      linkDown,
      vlans,
      outlets,
      patchPanels,
      devices,
      errors,
      defectiveOutlets,
      recentChanges,
    };
  }

  /**
   * Konsistenzprüfung: erkennt typische Dokumentationsfehler.
   */
  async consistency() {
    const tenantId = this.tenant.requireTenantId();
    // `link` = relativer Pfad zur betroffenen Stelle (für Klick-Navigation).
    const issues: { type: string; message: string; objectType: string; objectId: number; link: string }[] = [];

    // Aktive Ports ohne dokumentierte Gegenstelle (Patchfeld)
    const activeWithoutPatch = await this.prisma.port.findMany({
      where: { status: PortStatus.ACTIVE, patchPanelPortId: null, switch: { tenantId } },
      include: { switch: { select: { hostname: true } } },
    });
    for (const p of activeWithoutPatch) {
      issues.push({
        type: 'PORT_OHNE_GEGENSTELLE',
        message: `Aktiver Port ${p.switch.hostname} ${p.name} hat keine dokumentierte Patchfeld-Gegenstelle`,
        objectType: 'Port',
        objectId: p.id,
        link: `/switches/${p.switchId}`,
      });
    }

    // Ports mit dokumentiertem Endgerät, die laut SNMP keinen Link haben (down).
    // Endgerät = direkt am Port ODER über die Kette Port -> Patchfeld -> Dose -> Gerät.
    const portsNoLink = await this.prisma.port.findMany({
      where: { linkActive: false, switch: { tenantId } },
      include: {
        switch: { select: { hostname: true } },
        device: { select: { name: true } },
        patchPanelPort: { include: { outlet: { include: { devices: { select: { name: true } } } } } },
      },
    });
    for (const p of portsNoLink) {
      const endpoint = p.device ?? p.patchPanelPort?.outlet?.devices?.[0];
      if (!endpoint) continue;
      issues.push({
        type: 'PORT_GERAET_OHNE_LINK',
        message: `Port ${p.switch.hostname} ${p.name}: Endgerät „${endpoint.name}" dokumentiert, aber SNMP meldet keinen Link (down)`,
        objectType: 'Port',
        objectId: p.id,
        link: `/switches/${p.switchId}`,
      });
    }

    // Ports ohne VLAN-Zuordnung, die aktiv sind
    const activeWithoutVlan = await this.prisma.port.findMany({
      where: { status: PortStatus.ACTIVE, vlanId: null, switch: { tenantId } },
      include: { switch: { select: { hostname: true } } },
    });
    for (const p of activeWithoutVlan) {
      issues.push({
        type: 'PORT_OHNE_VLAN',
        message: `Aktiver Port ${p.switch.hostname} ${p.name} hat kein VLAN zugeordnet`,
        objectType: 'Port',
        objectId: p.id,
        link: `/switches/${p.switchId}`,
      });
    }

    // Als defekt markierte Datendosen
    const defectiveOutlets = await this.prisma.outlet.findMany({
      where: { defective: true, tenantId },
    });
    for (const o of defectiveOutlets) {
      issues.push({
        type: 'DOSE_DEFEKT',
        message: `Datendose ${o.label} ist als defekt markiert`,
        objectType: 'Outlet',
        objectId: o.id,
        link: `/outlets/${o.id}`,
      });
    }

    // Datendosen ohne Patchfeld-Anbindung
    const unlinkedOutlets = await this.prisma.outlet.findMany({
      where: { patchPanelPort: null, tenantId },
    });
    for (const o of unlinkedOutlets) {
      issues.push({
        type: 'DOSE_OHNE_PATCHFELD',
        message: `Datendose ${o.label} ist keinem Patchfeld-Port zugeordnet`,
        objectType: 'Outlet',
        objectId: o.id,
        link: `/outlets/${o.id}`,
      });
    }

    // Geräte ohne Datendose
    const devicesWithoutOutlet = await this.prisma.device.findMany({
      where: { outletId: null, tenantId },
    });
    for (const d of devicesWithoutOutlet) {
      issues.push({
        type: 'GERAET_OHNE_DOSE',
        message: `Gerät ${d.name} ist keiner Datendose zugeordnet`,
        objectType: 'Device',
        objectId: d.id,
        link: `/devices/${d.id}`,
      });
    }

    // Doppelte MAC-Adressen (mandantenweit). Normalisiert (ohne Trenner, klein).
    const macDevices = await this.prisma.device.findMany({
      where: { tenantId, NOT: { macAddress: null } },
      select: { id: true, name: true, macAddress: true },
    });
    const byMac = new Map<string, { id: number; name: string }[]>();
    for (const d of macDevices) {
      const norm = (d.macAddress ?? '').toLowerCase().replace(/[:-]/g, '').trim();
      if (!norm) continue;
      (byMac.get(norm) ?? byMac.set(norm, []).get(norm)!).push({ id: d.id, name: d.name });
    }
    for (const [, owners] of byMac) {
      if (owners.length < 2) continue;
      for (const o of owners) {
        issues.push({
          type: 'MAC_DOPPELT',
          message: `MAC-Adresse mehrfach vergeben: „${o.name}" (auch ${owners.filter((x) => x.id !== o.id).map((x) => x.name).join(', ')})`,
          objectType: 'Device',
          objectId: o.id,
          link: `/devices/${o.id}`,
        });
      }
    }

    // Doppelte IP-Adressen (mandantenweit) über Geräte-IP + Switch-Management-IP.
    const [ipDevices, ipSwitches] = await Promise.all([
      this.prisma.device.findMany({ where: { tenantId, NOT: { ipAddress: null } }, select: { id: true, name: true, ipAddress: true } }),
      this.prisma.switch.findMany({ where: { tenantId, NOT: { managementIp: null } }, select: { id: true, hostname: true, managementIp: true } }),
    ]);
    const byIp = new Map<string, { kind: 'device' | 'switch'; id: number; label: string }[]>();
    const pushIp = (ip: string | null, e: { kind: 'device' | 'switch'; id: number; label: string }) => {
      const key = (ip ?? '').trim();
      if (!key) return;
      (byIp.get(key) ?? byIp.set(key, []).get(key)!).push(e);
    };
    for (const d of ipDevices) pushIp(d.ipAddress, { kind: 'device', id: d.id, label: d.name });
    for (const s of ipSwitches) pushIp(s.managementIp, { kind: 'switch', id: s.id, label: s.hostname });
    for (const [ip, owners] of byIp) {
      if (owners.length < 2) continue;
      for (const o of owners) {
        issues.push({
          type: 'IP_DOPPELT',
          message: `IP ${ip} mehrfach vergeben: „${o.label}" (auch ${owners.filter((x) => x !== o).map((x) => x.label).join(', ')})`,
          objectType: o.kind === 'switch' ? 'Switch' : 'Device',
          objectId: o.id,
          link: o.kind === 'switch' ? `/switches/${o.id}` : `/devices/${o.id}`,
        });
      }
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

import { Controller, Get, Injectable, Module } from '@nestjs/common';
import { PortMedium, PortStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { AuditObject } from '../common/decorators/audit-object.decorator';
// Nur der Typ der Scan-Zusammenfassung – reiner Typ-Import, damit das Dashboard
// zur Laufzeit nicht vom Topologiemodul (und dessen SNMP-Abhaengigkeit) abhaengt.
import type { TopologyScanSummary } from '../topology/topology.service';
import { DocumentationModule, DocumentationService } from '../documentation/documentation.module';
const roomLocation = { select: { floor: { select: { building: { select: { site: { select: { id: true, name: true } } } } } } } } as const;

@Injectable()
export class DashboardService {
  constructor(
    private prisma: PrismaService,
    private tenant: TenantContext,
  ) {}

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
      customNodes,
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
        where: { tenantId },
        take: 5,
        orderBy: { createdAt: 'desc' },
        include: { user: { select: { name: true } } },
      }),
      this.prisma.switch.count({ where: { tenantId, kind: 'CUSTOM' } }),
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
      customNodes,
    };
  }

  /**
   * Konsistenzprüfung: erkennt typische Dokumentationsfehler.
   *
   * Die Daten werden je Entität EINMAL geladen (schlankes select) und alle
   * Prüfungen darauf gerechnet – früher wurden Ports/Dosen/Geräte mehrfach als
   * Volllisten mit tiefen Includes abgefragt.
   */
  async consistency() {
    const tenantId = this.tenant.requireTenantId();
    // `link` = relativer Pfad zur betroffenen Stelle (für Klick-Navigation).
    const issues: { type: string; message: string; objectType: string; objectId: number; link: string }[] = [];

    const [ports, outlets, devices, switches, lastScan, rackDevices] = await Promise.all([
      // Nur Ports, die für eine der Port-Prüfungen relevant sind (aktiv oder Link down).
      this.prisma.port.findMany({
        where: { switch: { tenantId }, OR: [{ status: PortStatus.ACTIVE }, { linkActive: false }] },
        select: {
          id: true,
          name: true,
          switchId: true,
          status: true,
          vlanId: true,
          patchPanelPortId: true,
          linkedPortId: true,
          linkedFrom: { select: { id: true } },
          equipmentEndpoint: { select: { connectionsA: { select: { id: true } }, connectionsB: { select: { id: true } } } },
          linkActive: true,
          switch: { select: { hostname: true, kind: true, equipmentProfile: { select: { type: { select: { capabilities: true } } } }, rack: { select: { room: roomLocation } } } },
          device: { select: { name: true } },
          patchPanelPort: {
            select: { outlet: { select: { devices: { select: { name: true }, take: 1 } } } },
          },
        },
        orderBy: { id: 'asc' },
      }),
      // Nur auffällige Dosen: defekt oder ohne Patchfeld-Port.
      this.prisma.outlet.findMany({
        where: { tenantId, OR: [{ defective: true }, { patchPanelPort: null }] },
        select: { id: true, label: true, defective: true, patchPanelPort: { select: { id: true } }, room: roomLocation },
        orderBy: { id: 'asc' },
      }),
      this.prisma.device.findMany({
        where: { tenantId },
        select: { id: true, name: true, outletId: true, portId: true, macAddress: true, ipAddress: true, room: roomLocation, equipmentProfile: { select: { values: true } } },
        orderBy: { id: 'asc' },
      }),
      this.prisma.switch.findMany({
        where: { tenantId, NOT: { managementIp: null } },
        select: { id: true, hostname: true, managementIp: true, rack: { select: { room: roomLocation } } },
        orderBy: { id: 'asc' },
      }),
      // Juengster Topologie-Scan samt Soll/Ist-Kennzahlen (s. TopologyScanSummary).
      this.prisma.topologyScan.findFirst({
        where: { tenantId },
        orderBy: { startedAt: 'desc' },
        select: { id: true, summary: true },
      }),
      this.prisma.rackDevice.findMany({where:{tenantId,managementIp:{not:null}},select:{id:true,name:true,managementIp:true}}),
    ]);

    // Aktive Ports ohne dokumentierte Gegenstelle. Als Gegenstelle zählt jede
    // der drei Verkabelungsarten: Patchfeld-Port, direkt angeschlossenes
    // Endgerät (z. B. AP an einer SD-RED) oder direkte Port-Verbindung/Uplink
    // (in beide Richtungen, da die Relation nur auf einer Seite gespeichert ist).
    for (const p of ports) {
      if (p.status !== PortStatus.ACTIVE) continue;
      const documented =
        p.patchPanelPortId != null || p.device != null || p.linkedPortId != null || p.linkedFrom != null || !!p.equipmentEndpoint?.connectionsA.length || !!p.equipmentEndpoint?.connectionsB.length;
      if (documented) continue;
      issues.push({
        type: 'PORT_OHNE_GEGENSTELLE',
        message: `Aktiver Port ${p.switch.hostname} ${p.name} hat keine dokumentierte Gegenstelle (Patchfeld, Endgerät oder Uplink)`,
        objectType: 'Port',
        objectId: p.id,
        link: `/switches/${p.switchId}?port=${p.id}`,
      });
    }

    // Ports mit dokumentiertem Endgerät, die laut SNMP keinen Link haben (down).
    // Endgerät = direkt am Port ODER über die Kette Port -> Patchfeld -> Dose -> Gerät.
    for (const p of ports) {
      if (p.linkActive !== false) continue;
      const endpoint = p.device ?? p.patchPanelPort?.outlet?.devices?.[0];
      if (!endpoint) continue;
      issues.push({
        type: 'PORT_GERAET_OHNE_LINK',
        message: `Port ${p.switch.hostname} ${p.name}: Endgerät „${endpoint.name}" dokumentiert, aber SNMP meldet keinen Link (down)`,
        objectType: 'Port',
        objectId: p.id,
        link: `/switches/${p.switchId}?port=${p.id}`,
      });
    }

    // Ports ohne VLAN-Zuordnung, die aktiv sind
    for (const p of ports) {
      if (p.status !== PortStatus.ACTIVE || p.vlanId != null) continue;
      const templateCaps = p.switch.equipmentProfile?.type.capabilities;
      if (templateCaps && typeof templateCaps === 'object' && !Array.isArray(templateCaps) ? !templateCaps.vlans : p.switch.kind === 'SD_RED') continue;
      issues.push({
        type: 'PORT_OHNE_VLAN',
        message: `Aktiver Port ${p.switch.hostname} ${p.name} hat kein VLAN zugeordnet`,
        objectType: 'Port',
        objectId: p.id,
        link: `/switches/${p.switchId}?port=${p.id}`,
      });
    }

    // Als defekt markierte Datendosen
    for (const o of outlets) {
      if (!o.defective) continue;
      issues.push({
        type: 'DOSE_DEFEKT',
        message: `Datendose ${o.label} ist als defekt markiert`,
        objectType: 'Outlet',
        objectId: o.id,
        link: `/outlets/${o.id}`,
      });
    }

    // Datendosen ohne Patchfeld-Anbindung
    for (const o of outlets) {
      if (o.patchPanelPort) continue;
      issues.push({
        type: 'DOSE_OHNE_PATCHFELD',
        message: `Datendose ${o.label} ist keinem Patchfeld-Port zugeordnet`,
        objectType: 'Outlet',
        objectId: o.id,
        link: `/outlets/${o.id}`,
      });
    }

    // Geräte ohne Datendose und ohne direkten Switch-Port
    for (const d of devices) {
      if (d.outletId != null || d.portId != null) continue;
      const values = d.equipmentProfile?.values;
      if (values && typeof values === 'object' && !Array.isArray(values) && values.mountMode === 'Virtuell') continue;
      issues.push({
        type: 'GERAET_OHNE_DOSE',
        message: `Gerät ${d.name} ist weder einer Datendose noch einem Switch-Port zugeordnet`,
        objectType: 'Device',
        objectId: d.id,
        link: `/devices/${d.id}`,
      });
    }

    // Doppelte MAC-Adressen (mandantenweit). Normalisiert (ohne Trenner, klein).
    const byMac = new Map<string, { id: number; name: string }[]>();
    for (const d of devices) {
      const norm = (d.macAddress ?? '').toLowerCase().replace(/[:-]/g, '').trim();
      if (!norm) continue;
      (byMac.get(norm) ?? byMac.set(norm, []).get(norm)!).push({ id: d.id, name: d.name });
    }
    for (const [, owners] of byMac) {
      if (owners.length < 2) continue;
      for (const o of owners) {
        issues.push({
          type: 'MAC_DOPPELT',
          message: `MAC-Adresse mehrfach vergeben: „${o.name}" (auch ${owners
            .filter((x) => x.id !== o.id)
            .map((x) => x.name)
            .join(', ')})`,
          objectType: 'Device',
          objectId: o.id,
          link: `/devices/${o.id}`,
        });
      }
    }

    // Doppelte IP-Adressen (mandantenweit) über Geräte-IP + Switch-Management-IP.
    const byIp = new Map<string, { kind: 'device' | 'switch' | 'rackdevice'; id: number; label: string }[]>();
    const pushIp = (ip: string | null, e: { kind: 'device' | 'switch' | 'rackdevice'; id: number; label: string }) => {
      const key = (ip ?? '').trim();
      if (!key) return;
      (byIp.get(key) ?? byIp.set(key, []).get(key)!).push(e);
    };
    for (const d of devices) pushIp(d.ipAddress, { kind: 'device', id: d.id, label: d.name });
    for (const s of switches) pushIp(s.managementIp, { kind: 'switch', id: s.id, label: s.hostname });
    for (const d of rackDevices) pushIp(d.managementIp, { kind: 'rackdevice', id: d.id, label: d.name });
    for (const [ip, owners] of byIp) {
      if (owners.length < 2) continue;
      for (const o of owners) {
        issues.push({
          type: 'IP_DOPPELT',
          message: `IP ${ip} mehrfach vergeben: „${o.label}" (auch ${owners
            .filter((x) => x !== o)
            .map((x) => x.label)
            .join(', ')})`,
          objectType: o.kind === 'switch' ? 'Switch' : o.kind === 'rackdevice' ? 'RackDevice' : 'Device',
          objectId: o.id,
          link: o.kind === 'switch' ? `/switches/${o.id}` : o.kind === 'rackdevice' ? `/equipment/object/rackdevice/${o.id}` : `/devices/${o.id}`,
        });
      }
    }

    // Soll/Ist-Abweichungen des letzten Topologie-Scans. Zeitgesteuerte Laeufe
    // melden sich nirgends von selbst – ueber die Konsistenzpruefung fallen sie
    // beim naechsten Oeffnen der Anwendung auf. Die Kennzahlen stammen aus der
    // Zusammenfassung des Scans, es wird kein zweiter Abgleich gerechnet.
    const scanSummary = (lastScan?.summary ?? null) as TopologyScanSummary | null;
    const scanDrift = scanSummary?.drift;
    if (lastScan && scanDrift && (scanDrift.undocumented > 0 || scanDrift.missing > 0)) {
      const teile = [
        scanDrift.undocumented > 0 ? `${scanDrift.undocumented} nicht dokumentiert` : null,
        scanDrift.missing > 0 ? `${scanDrift.missing} im Scan nicht bestätigt` : null,
      ].filter((t): t is string => t !== null);
      issues.push({
        type: 'TOPOLOGIE_ABWEICHUNG',
        message:
          `${scanSummary?.automatic ? 'Zeitgesteuerter' : 'Letzter'} Topologie-Scan meldet Abweichungen ` +
          `zwischen Soll und Ist: ${teile.join(', ')}`,
        objectType: 'Topology',
        objectId: lastScan.id,
        link: '/topology?view=drift',
      });
    }

    const siteMap = new Map<string, { id: number; name: string } | undefined>();
    for (const p of ports) siteMap.set('Port:' + p.id, p.switch.rack?.room?.floor.building.site);
    for (const o of outlets) siteMap.set('Outlet:' + o.id, o.room?.floor.building.site);
    for (const d of devices) siteMap.set('Device:' + d.id, d.room?.floor.building.site);
    for (const s of switches) siteMap.set('Switch:' + s.id, s.rack?.room?.floor.building.site);
    return { count: issues.length, issues: issues.map(issue => ({ ...issue, siteId: siteMap.get(issue.objectType + ':' + issue.objectId)?.id ?? null, siteName: siteMap.get(issue.objectType + ':' + issue.objectId)?.name ?? null })) };
  }
}

// Audit-Objekttyp festgeschrieben (= bisher aus dem Klassennamen abgeleitet) – nicht umbenennen.
@AuditObject('Dashboard')
@Controller('dashboard')
class DashboardController {
  constructor(private readonly svc: DashboardService, private documentation: DocumentationService, private prisma: PrismaService, private tenant: TenantContext) {}

  @Get() stats() {
    return this.svc.stats();
  }
  @Get('consistency') consistency() {
    return this.svc.consistency();
  }
  @Get('notifications') async notifications() {
    const tenantId = this.tenant.requireTenantId();
    const [docs, issues, backup] = await Promise.all([this.documentation.worklist(), this.svc.consistency(), this.prisma.maintenanceRecord.findUnique({ where: { key: 'backup:tenant:' + tenantId } })]);
    return { checkedAt: new Date().toISOString(), changedChecks: docs.filter(d => d.changedSinceCheck).length, stalePdfs: docs.filter(d => d.changedSinceExport).length, conflicts: issues.issues.filter(i => ['IP_DOPPELT', 'MAC_DOPPELT', 'DOSE_DEFEKT', 'TOPOLOGIE_ABWEICHUNG'].includes(i.type)), backup: backup?.value ?? null };
  }
}

@Module({
  imports: [DocumentationModule],
  controllers: [DashboardController],
  providers: [DashboardService],
  exports: [DashboardService],
})
export class DashboardModule {}

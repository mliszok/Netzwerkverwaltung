import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { IsObject } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { Roles } from '../common/decorators/roles.decorator';
import { MetricsService } from '../common/metrics/metrics.service';

// Backup eines kompletten Mandanten als JSON (Export/Import). Benutzer und
// Audit-Log werden bewusst NICHT mit gesichert (Benutzer sind global, E-Mail
// ist eindeutig → würde beim Import kollidieren).
class ImportBackupDto {
  @IsObject() backup: Record<string, any>;
}

// Schema-Version des JSON-Backups. Beim Import wird sie geprueft, damit nur das
// bekannte Format eingelesen wird.
const SUPPORTED_BACKUP_VERSION = 1;

// Hilfstyp: Zuordnung alte ID -> neue ID je Entität beim Import.
type IdMap = Record<number, number>;

@Injectable()
class BackupService {
  constructor(private prisma: PrismaService) {}

  async export(tenantId: number) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException('Mandant nicht gefunden');

    const [
      sites, buildings, floors, rooms, racks, vlans, subnets, switches, ports,
      portTaggedVlans, patchPanels, patchPanelPorts, outlets, devices, patchPlans, patchPlanItems,
      rackDeviceCategories, rackDevices,
    ] = await Promise.all([
      this.prisma.site.findMany({ where: { tenantId } }),
      this.prisma.building.findMany({ where: { tenantId } }),
      this.prisma.floor.findMany({ where: { tenantId } }),
      this.prisma.room.findMany({ where: { tenantId } }),
      this.prisma.rack.findMany({ where: { tenantId } }),
      this.prisma.vlan.findMany({ where: { tenantId } }),
      this.prisma.subnet.findMany({ where: { tenantId } }),
      this.prisma.switch.findMany({ where: { tenantId } }),
      this.prisma.port.findMany({ where: { switch: { tenantId } } }),
      this.prisma.portTaggedVlan.findMany({ where: { port: { switch: { tenantId } } } }),
      this.prisma.patchPanel.findMany({ where: { tenantId } }),
      this.prisma.patchPanelPort.findMany({ where: { patchPanel: { tenantId } } }),
      this.prisma.outlet.findMany({ where: { tenantId } }),
      this.prisma.device.findMany({ where: { tenantId } }),
      this.prisma.patchPlan.findMany({ where: { tenantId } }),
      this.prisma.patchPlanItem.findMany({ where: { plan: { tenantId } } }),
      this.prisma.rackDeviceCategory.findMany({ where: { tenantId } }),
      this.prisma.rackDevice.findMany({ where: { tenantId } }),
    ]);

    // SNMP-Secrets (verschluesselt) NICHT mit ins JSON-Backup schreiben – sie
    // werden beim Import ohnehin nicht uebernommen und haetten im JSON nichts zu
    // suchen. SNMP ist nach einem Import neu zu konfigurieren.
    const switchesSafe = switches.map(
      ({ snmpCommunityEnc, snmpV3AuthKeyEnc, snmpV3PrivKeyEnc, ...rest }) => rest,
    );

    return {
      version: SUPPORTED_BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      tenant: { name: tenant.name, patchPlanningEnabled: tenant.patchPlanningEnabled },
      sites, buildings, floors, rooms, racks, vlans, subnets, switches: switchesSafe, ports,
      portTaggedVlans, patchPanels, patchPanelPorts, outlets, devices, patchPlans, patchPlanItems,
      rackDeviceCategories, rackDevices,
    };
  }

  /**
   * Vorschau eines Backups vor dem Import (geführter Workflow): prüft Struktur/
   * Version und zählt die Datensätze je Typ, ohne etwas anzulegen.
   */
  preview(doc: any) {
    const issues: string[] = [];
    if (!doc || typeof doc !== 'object' || !Array.isArray(doc.sites)) {
      return { valid: false, issues: ['Ungültige Backup-Datei (keine „sites"-Liste gefunden).'] };
    }
    if (doc.version !== undefined && doc.version !== SUPPORTED_BACKUP_VERSION) {
      issues.push(`Nicht unterstützte Backup-Version ${doc.version} (erwartet ${SUPPORTED_BACKUP_VERSION}).`);
    }
    const count = (k: string) => (Array.isArray(doc[k]) ? doc[k].length : 0);
    return {
      valid: issues.length === 0,
      version: doc.version ?? null,
      tenantName: doc.tenant?.name ?? null,
      exportedAt: doc.exportedAt ?? null,
      counts: {
        sites: count('sites'), racks: count('racks'), vlans: count('vlans'), subnets: count('subnets'),
        switches: count('switches'), ports: count('ports'), patchPanels: count('patchPanels'),
        outlets: count('outlets'), devices: count('devices'), rackDevices: count('rackDevices'),
      },
      issues,
    };
  }

  /** Importiert ein Backup als NEUEN Mandanten (konfliktfrei, mit ID-Remapping). */
  async import(doc: any) {
    if (!doc || typeof doc !== 'object' || !Array.isArray(doc.sites)) {
      throw new BadRequestException('Ungültige Backup-Datei.');
    }
    // Versionspruefung: nur das bekannte Schema (version 1) importieren, damit
    // ein aelteres/neueres oder fremdes Format nicht still falsch eingelesen wird.
    if (doc.version !== undefined && doc.version !== SUPPORTED_BACKUP_VERSION) {
      throw new BadRequestException(
        `Nicht unterstuetzte Backup-Version (${doc.version}). Erwartet: ${SUPPORTED_BACKUP_VERSION}.`,
      );
    }

    const baseName = `${doc.tenant?.name ?? 'Import'} (Import)`;
    let name = baseName;
    for (let i = 2; await this.prisma.tenant.findUnique({ where: { name } }); i++) {
      name = `${baseName} ${i}`;
    }

    return this.prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({
        data: { name, patchPlanningEnabled: !!doc.tenant?.patchPlanningEnabled },
      });
      const tid = tenant.id;

      const site: IdMap = {}, building: IdMap = {}, floor: IdMap = {}, room: IdMap = {};
      const rack: IdMap = {}, vlan: IdMap = {}, sw: IdMap = {}, panel: IdMap = {};
      const outlet: IdMap = {}, panelPort: IdMap = {}, port: IdMap = {}, plan: IdMap = {};
      const category: IdMap = {};

      // Reihenfolge entspricht den Fremdschlüssel-Abhängigkeiten (topologisch).
      for (const s of doc.sites ?? []) {
        const c = await tx.site.create({ data: { name: s.name, address: s.address ?? null, sortOrder: s.sortOrder ?? 0, tenantId: tid } });
        site[s.id] = c.id;
      }
      for (const b of doc.buildings ?? []) {
        const c = await tx.building.create({ data: { name: b.name, siteId: site[b.siteId], tenantId: tid } });
        building[b.id] = c.id;
      }
      for (const f of doc.floors ?? []) {
        const c = await tx.floor.create({ data: { name: f.name, level: f.level ?? null, buildingId: building[f.buildingId], tenantId: tid } });
        floor[f.id] = c.id;
      }
      for (const r of doc.rooms ?? []) {
        const c = await tx.room.create({ data: { name: r.name, description: r.description ?? null, floorId: floor[r.floorId], tenantId: tid } });
        room[r.id] = c.id;
      }
      for (const r of doc.racks ?? []) {
        const c = await tx.rack.create({ data: { name: r.name, heightUnits: r.heightUnits ?? 42, description: r.description ?? null, roomId: r.roomId != null ? room[r.roomId] : null, tenantId: tid } });
        rack[r.id] = c.id;
      }
      for (const c of doc.rackDeviceCategories ?? []) {
        const created = await tx.rackDeviceCategory.create({ data: { name: c.name, color: c.color ?? '#607d8b', isBuiltin: !!c.isBuiltin, tenantId: tid } });
        category[c.id] = created.id;
      }
      for (const d of doc.rackDevices ?? []) {
        await tx.rackDevice.create({ data: {
          name: d.name, categoryId: category[d.categoryId],
          rackId: d.rackId != null ? rack[d.rackId] : null, rackPosition: d.rackPosition ?? null,
          rackUnits: d.rackUnits ?? 1, managementIp: d.managementIp ?? null,
          serialNumber: d.serialNumber ?? null, description: d.description ?? null, tenantId: tid,
        } });
      }
      for (const v of doc.vlans ?? []) {
        const c = await tx.vlan.create({ data: { vlanId: v.vlanId, name: v.name, color: v.color ?? '#1976d2', description: v.description ?? null, tenantId: tid } });
        vlan[v.id] = c.id;
      }
      for (const s of doc.subnets ?? []) {
        await tx.subnet.create({ data: { name: s.name, cidr: s.cidr, gateway: s.gateway ?? null, description: s.description ?? null, vlanId: s.vlanId != null ? vlan[s.vlanId] : null, tenantId: tid } });
      }
      for (const s of doc.switches ?? []) {
        const c = await tx.switch.create({ data: {
          hostname: s.hostname, kind: s.kind ?? 'SWITCH',
          vendor: s.vendor ?? null, model: s.model ?? null, managementIp: s.managementIp ?? null,
          serialNumber: s.serialNumber ?? null, firmware: s.firmware ?? null,
          rackId: s.rackId != null ? rack[s.rackId] : null, rackPosition: s.rackPosition ?? null,
          rackUnits: s.rackUnits ?? 1, portCount: s.portCount ?? 0, description: s.description ?? null, tenantId: tid,
        } });
        sw[s.id] = c.id;
      }
      for (const p of doc.patchPanels ?? []) {
        const c = await tx.patchPanel.create({ data: {
          name: p.name, description: p.description ?? null, medium: p.medium ?? 'COPPER',
          rackId: p.rackId != null ? rack[p.rackId] : null, rackPosition: p.rackPosition ?? null,
          rackUnits: p.rackUnits ?? 1, portCount: p.portCount ?? 0, tenantId: tid,
        } });
        panel[p.id] = c.id;
      }
      for (const o of doc.outlets ?? []) {
        const c = await tx.outlet.create({ data: { label: o.label, description: o.description ?? null, defective: !!o.defective, roomId: o.roomId != null ? room[o.roomId] : null, tenantId: tid } });
        outlet[o.id] = c.id;
      }
      for (const pp of doc.patchPanelPorts ?? []) {
        const c = await tx.patchPanelPort.create({ data: {
          number: pp.number, patchPanelId: panel[pp.patchPanelId],
          outletId: pp.outletId != null ? outlet[pp.outletId] : null,
          note: pp.note ?? null, color: pp.color ?? null, foreignUse: !!pp.foreignUse,
        } });
        panelPort[pp.id] = c.id;
      }
      for (const p of doc.ports ?? []) {
        const c = await tx.port.create({ data: {
          name: p.name, description: p.description ?? null, mode: p.mode ?? 'ACCESS', status: p.status ?? 'FREE',
          medium: p.medium ?? 'COPPER', speed: p.speed ?? null, duplex: p.duplex ?? null, macAddresses: p.macAddresses ?? [],
          switchId: sw[p.switchId], vlanId: p.vlanId != null ? vlan[p.vlanId] : null,
          patchPanelPortId: p.patchPanelPortId != null ? panelPort[p.patchPanelPortId] : null,
        } });
        port[p.id] = c.id;
      }
      for (const p of doc.ports ?? []) {
        if (p.linkedPortId == null || port[p.id] == null || port[p.linkedPortId] == null) continue;
        await tx.port.update({ where: { id: port[p.id] }, data: {
          linkedPortId: port[p.linkedPortId],
          linkDiscoverySource: p.linkDiscoverySource ?? null,
          linkLastSeenAt: p.linkLastSeenAt ?? null,
        } });
      }
      for (const t of doc.portTaggedVlans ?? []) {
        await tx.portTaggedVlan.create({ data: { portId: port[t.portId], vlanId: vlan[t.vlanId] } });
      }
      for (const d of doc.devices ?? []) {
        await tx.device.create({ data: {
          name: d.name, type: d.type ?? 'OTHER', ipAddress: d.ipAddress ?? null, macAddress: d.macAddress ?? null,
          roomId: d.roomId != null ? room[d.roomId] : null, outletId: d.outletId != null ? outlet[d.outletId] : null,
          portId: d.portId != null ? port[d.portId] : null, tenantId: tid,
        } });
      }
      for (const pl of doc.patchPlans ?? []) {
        const c = await tx.patchPlan.create({ data: {
          title: pl.title, description: pl.description ?? null, status: pl.status ?? 'DRAFT',
          tenantId: tid, createdById: null, approvedAt: pl.approvedAt ?? null, implementedAt: pl.implementedAt ?? null,
        } });
        plan[pl.id] = c.id;
      }
      for (const it of doc.patchPlanItems ?? []) {
        await tx.patchPlanItem.create({ data: {
          planId: plan[it.planId], action: it.action ?? 'CONNECT', switchPortId: port[it.switchPortId],
          patchPanelPortId: it.patchPanelPortId != null ? panelPort[it.patchPanelPortId] : null, note: it.note ?? null,
        } });
      }

      return {
        tenantId: tid,
        name,
        counts: {
          sites: doc.sites?.length ?? 0,
          racks: doc.racks?.length ?? 0,
          vlans: doc.vlans?.length ?? 0,
          subnets: doc.subnets?.length ?? 0,
          switches: doc.switches?.length ?? 0,
          ports: doc.ports?.length ?? 0,
          patchPanels: doc.patchPanels?.length ?? 0,
          outlets: doc.outlets?.length ?? 0,
          devices: doc.devices?.length ?? 0,
          rackDevices: doc.rackDevices?.length ?? 0,
        },
      };
    }, { timeout: 120000, maxWait: 120000 });
  }
}

@Controller('backup')
class BackupController {
  constructor(
    private readonly svc: BackupService,
    private readonly metrics: MetricsService,
  ) {}

  @Roles(Role.ADMIN) @Get('tenant/:id/export')
  async export(@Param('id', ParseIntPipe) id: number) {
    const doc = await this.svc.export(id);
    this.metrics.inc('backup_export');
    return doc;
  }

  @Roles(Role.ADMIN) @Post('preview')
  @HttpCode(HttpStatus.OK)
  preview(@Body() dto: ImportBackupDto) { return this.svc.preview(dto.backup); }

  @Roles(Role.ADMIN) @Post('import')
  async import(@Body() dto: ImportBackupDto) {
    const res = await this.svc.import(dto.backup);
    this.metrics.inc('backup_import');
    return res;
  }
}

@Module({
  controllers: [BackupController],
  providers: [BackupService],
})
export class BackupModule {}

import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { NodeKind, PortMedium, PortMode, PortStatus, Role } from '@prisma/client';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { Roles } from '../common/decorators/roles.decorator';
import { NoAudit } from '../common/decorators/no-audit.decorator';
import { AuditAction } from '../common/decorators/audit-action.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { TenantFkService } from '../common/tenant/tenant-fk.service';
import { IsIpv4OrEmpty } from '../common/validators/network.validator';
import { buildSnmpData, snmpStatus, snmpTargetFrom, SNMP_CLEARED, type SnmpRecord } from '../common/snmp/snmp-credentials';
import { fetchIfStatus } from '../topology/snmp-lldp';

// Spalten mit verschluesselten SNMP-Secrets – werden nie an den Client gesendet.
const SNMP_SECRET_COLUMNS = ['snmpCommunityEnc', 'snmpV3AuthKeyEnc', 'snmpV3PrivKeyEnc'] as const;
function stripSnmpSecrets<T extends Record<string, unknown>>(sw: T): T {
  const copy = { ...sw };
  for (const col of SNMP_SECRET_COLUMNS) delete copy[col];
  return copy;
}

// SNMP-Zugangsdaten je Switch (Klartext im Request, serverseitig verschluesselt).
// inherit=true: Mandanten-Standard verwenden (Felder unten werden ignoriert/geleert).
class SnmpConfigDto {
  @IsOptional() @IsBoolean() inherit?: boolean;
  @IsOptional() @IsIn(['v2c', 'v3']) version?: 'v2c' | 'v3';
  @IsOptional() @IsInt() @Min(1) @Max(65535) port?: number;
  // v2c
  @IsOptional() @IsString() community?: string;
  // v3
  @IsOptional() @IsString() securityName?: string;
  @IsOptional() @IsIn(['MD5', 'SHA', 'SHA224', 'SHA256', 'SHA384', 'SHA512']) authProto?: string;
  @IsOptional() @IsString() authKey?: string;
  @IsOptional() @IsIn(['DES', 'AES', 'AES256', 'AES256B', 'AES256R']) privProto?: string;
  @IsOptional() @IsString() privKey?: string;
}

class CreateSwitchDto {
  @IsString() hostname: string;
  // Art des Knotens: klassischer Switch (Default) oder Sophos SD-RED.
  @IsOptional() @IsIn(['SWITCH', 'SD_RED']) kind?: NodeKind;
  // Nur SD-RED: Anzahl der WAN-/Uplink-Ports (z. B. RED 20 = 1, RED 60 = 2).
  @IsOptional() @IsInt() @Min(0) @Max(4) wanPortCount?: number;
  // Nur Switch: Anzahl der SFP-/Glasfaser-Ports (die letzten N Ports werden als SFP angelegt).
  @IsOptional() @IsInt() @Min(0) @Max(8) sfpPortCount?: number;
  @IsOptional() @IsString() vendor?: string;
  @IsOptional() @IsString() model?: string;
  @IsOptional() @IsString() @IsIpv4OrEmpty() managementIp?: string;
  @IsOptional() @IsString() serialNumber?: string;
  @IsOptional() @IsString() firmware?: string;
  @IsOptional() @IsInt() rackId?: number;
  @IsOptional() @IsInt() rackPosition?: number;
  @IsOptional() @IsInt() @Min(1) rackUnits?: number;
  @IsOptional() @IsInt() portCount?: number;
  @IsOptional() @IsString() description?: string;
}
class UpdateSwitchDto {
  @IsOptional() @IsString() hostname?: string;
  @IsOptional() @IsIn(['SWITCH', 'SD_RED']) kind?: NodeKind;
  @IsOptional() @IsString() vendor?: string;
  @IsOptional() @IsString() model?: string;
  @IsOptional() @IsString() @IsIpv4OrEmpty() managementIp?: string;
  @IsOptional() @IsString() serialNumber?: string;
  @IsOptional() @IsString() firmware?: string;
  // null = aus dem Rack lösen (siehe „verbaut"-Schutz in update()).
  @IsOptional() @IsInt() rackId?: number | null;
  @IsOptional() @IsInt() rackPosition?: number | null;
  @IsOptional() @IsInt() @Min(1) rackUnits?: number;
  @IsOptional() @IsInt() @Min(0) portCount?: number;
  // Nur Switch: setzt die letzten N Ports auf SFP, alle übrigen auf Kupfer (Massen-Markierung).
  @IsOptional() @IsInt() @Min(0) @Max(8) sfpPortCount?: number;
  @IsOptional() @IsString() description?: string;
}

// Standard-Portanzahl je Knotenart, falls im Anlegen-Dialog nichts gesetzt wird.
const DEFAULT_PORT_COUNT: Record<NodeKind, number> = { SWITCH: 48, SD_RED: 4 };

// Portnamen fuer den Abgleich SNMP<->Datenbank normalisieren (Gross/Klein, Leerzeichen).
function normPortName(name: string | null | undefined): string {
  return (name ?? '').trim().toLowerCase();
}

// Name eines LAN-/Daten-Ports nach Knotenart: Switch -> Cisco-Stil, SD-RED -> LANx.
function lanPortName(kind: NodeKind, index: number): string {
  return kind === NodeKind.SD_RED ? `LAN${index}` : `Gi1/0/${index}`;
}

// SD-RED WAN-/Uplink-Ports werden als freie ACCESS-Ports angelegt. Als Uplink
// (TRUNK -> Status UPLINK) markiert man sie erst manuell, wenn dort tatsächlich
// etwas angeschlossen ist (siehe port-status.service.ts).
const WAN_PORT_PREFIX = 'WAN';
function wanPortName(index: number, total: number): string {
  return total <= 1 ? WAN_PORT_PREFIX : `${WAN_PORT_PREFIX}${index}`;
}

// Vollständige Verbindungskette eines Ports für die Detailansicht.
const portChainInclude = {
  vlan: true,
  taggedVlans: { include: { vlan: true } },
  device: true,
  // Switch<->Switch-Uplink (Topologie): Gegen-Port inkl. dessen Switch.
  linkedPort: { include: { switch: { select: { id: true, hostname: true } } } },
  patchPanelPort: {
    include: {
      patchPanel: true,
      outlet: {
        include: {
          room: { include: { floor: { include: { building: { include: { site: true } } } } } },
          devices: true,
        },
      },
    },
  },
};

@Injectable()
class SwitchesService {
  constructor(private prisma: PrismaService, private tenant: TenantContext, private fk: TenantFkService) {}

  /** Hostname muss je Mandant eindeutig sein (Datenqualitaet). */
  private async assertUniqueHostname(hostname: string, exceptId?: number) {
    const name = hostname.trim();
    if (!name) return;
    const dupe = await this.prisma.switch.findFirst({
      where: { tenantId: this.tenant.requireTenantId(), hostname: name, ...(exceptId ? { id: { not: exceptId } } : {}) },
      select: { id: true },
    });
    if (dupe) throw new BadRequestException(`Hostname „${name}" ist bereits vergeben.`);
  }

  async findAll(rackId?: number) {
    const switches = await this.prisma.switch.findMany({
      where: { tenantId: this.tenant.requireTenantId(), rackId: rackId ?? undefined },
      orderBy: { hostname: 'asc' },
      include: {
        rack: { include: { room: { include: { floor: { include: { building: { include: { site: true } } } } } } } },
        _count: { select: { ports: true } },
        // Nur die SFP-Port-IDs (für die Vorbelegung des SFP-Felds im Bearbeiten-Dialog).
        ports: { where: { medium: PortMedium.SFP }, select: { id: true } },
      },
    });
    // ports-Array nicht mit ausliefern – nur die abgeleitete Anzahl.
    return switches.map(({ ports, ...sw }) => stripSnmpSecrets({ ...sw, sfpPortCount: ports.length }));
  }

  async findOne(id: number) {
    const sw = await this.prisma.switch.findFirst({
      where: { id, tenantId: this.tenant.requireTenantId() },
      include: {
        rack: { include: { room: { include: { floor: { include: { building: { include: { site: true } } } } } } } },
        ports: { include: portChainInclude, orderBy: { id: 'asc' } },
      },
    });
    if (!sw) throw new NotFoundException('Switch nicht gefunden');
    return stripSnmpSecrets(sw);
  }

  async create(dto: CreateSwitchDto) {
    await this.fk.assertRack(dto.rackId);
    await this.assertUniqueHostname(dto.hostname);
    // wanPortCount/sfpPortCount sind keine Switch-Felder, sondern steuern nur die Port-Anlage.
    const { wanPortCount, sfpPortCount, ...rest } = dto;
    const kind = dto.kind ?? NodeKind.SWITCH;
    const portCount = dto.portCount ?? DEFAULT_PORT_COUNT[kind];
    // WAN-Ports nur bei SD-RED (Default 1); bei Switch immer 0.
    const wanCount = kind === NodeKind.SD_RED ? wanPortCount ?? 1 : 0;
    // SFP-Ports nur beim klassischen Switch; die letzten N LAN-Ports werden als SFP markiert.
    const sfpCount = kind === NodeKind.SWITCH ? Math.min(sfpPortCount ?? 0, portCount) : 0;

    const sw = await this.prisma.switch.create({
      data: { ...rest, kind, portCount, tenantId: this.tenant.requireTenantId() },
    });

    // LAN-/Daten-Ports automatisch erzeugen (standardmäßig frei); die letzten
    // sfpCount Ports sind SFP-Slots statt Kupfer-RJ45.
    const ports: {
      name: string;
      switchId: number;
      mode: PortMode;
      status: PortStatus;
      medium?: PortMedium;
      description?: string;
    }[] = Array.from({ length: portCount }, (_, i) => ({
      name: lanPortName(kind, i + 1),
      switchId: sw.id,
      mode: PortMode.ACCESS,
      status: PortStatus.FREE,
      medium: i >= portCount - sfpCount ? PortMedium.SFP : PortMedium.COPPER,
    }));
    // ... plus WAN-/Uplink-Ports bei der SD-RED. Diese werden NICHT automatisch
    // als Uplink markiert – das geschieht manuell, sobald dort etwas hängt.
    for (let i = 1; i <= wanCount; i++) {
      ports.push({
        name: wanPortName(i, wanCount),
        switchId: sw.id,
        mode: PortMode.ACCESS,
        status: PortStatus.FREE,
        description: 'WAN/Uplink – Tunnel zur zentralen Firewall',
      });
    }
    await this.prisma.port.createMany({ data: ports });
    return this.findOne(sw.id);
  }

  async update(id: number, dto: UpdateSwitchDto) {
    const current = await this.findOne(id);
    await this.fk.assertRack(dto.rackId);
    if (dto.hostname !== undefined) await this.assertUniqueHostname(dto.hostname, id);
    // sfpPortCount ist kein Switch-Feld, sondern steuert die Port-Markierung.
    const { sfpPortCount, ...switchData } = dto;

    // Rack-„verbaut"-Schutz: Solange der Switch eine Rack-Position belegt, darf
    // das Rack nicht über das normale Update entfernt/gewechselt werden.
    const clearingRack = dto.rackId === null;
    const changingRack = dto.rackId !== undefined && dto.rackId !== current.rackId;
    if (current.rackPosition != null && (clearingRack || changingRack)) {
      throw new BadRequestException(
        `Switch ist im Rack auf Position ${current.rackPosition} verbaut. ` +
          'Bitte zuerst über „Aus Rack entfernen" entnehmen.',
      );
    }

    // Portanzahl angleichen (Ports anlegen bzw. nur freie End-Ports entfernen).
    // portCount zählt nur LAN-/Daten-Ports; WAN-Ports der SD-RED bleiben unberührt.
    if (dto.portCount !== undefined && dto.portCount !== current.portCount) {
      await this.adjustPorts(id, current.portCount, dto.portCount, current.kind);
    }

    await this.prisma.switch.update({ where: { id }, data: switchData });

    // Massen-Markierung der SFP-Ports (nur klassischer Switch): die letzten N
    // Ports werden SFP, alle übrigen Kupfer. Erst nach evtl. Portanzahl-Angleich.
    if (sfpPortCount !== undefined && current.kind === NodeKind.SWITCH) {
      await this.applySfpPorts(id, sfpPortCount);
    }

    return this.findOne(id);
  }

  /** Setzt die letzten `sfpCount` Ports (nach Port-Reihenfolge) auf SFP, den Rest auf Kupfer. */
  private async applySfpPorts(switchId: number, sfpCount: number) {
    const ports = await this.prisma.port.findMany({
      where: { switchId },
      orderBy: { id: 'asc' },
      select: { id: true },
    });
    const n = Math.max(0, Math.min(sfpCount, ports.length));
    const sfpIds = ports.slice(ports.length - n).map((p) => p.id);
    const copperIds = ports.slice(0, ports.length - n).map((p) => p.id);
    await this.prisma.$transaction([
      this.prisma.port.updateMany({ where: { id: { in: copperIds } }, data: { medium: PortMedium.COPPER } }),
      this.prisma.port.updateMany({ where: { id: { in: sfpIds } }, data: { medium: PortMedium.SFP } }),
    ]);
  }

  /**
   * Gleicht die Portanzahl an: bei Erhöhung neue (freie) Ports anlegen, bei
   * Verringerung die obersten LAN-Ports entfernen – aber nur, wenn sie unbenutzt
   * sind. WAN-/Uplink-Ports einer SD-RED werden dabei nie entfernt.
   */
  private async adjustPorts(switchId: number, currentCount: number, newCount: number, kind: NodeKind) {
    if (newCount > currentCount) {
      const existing = await this.prisma.port.findMany({ where: { switchId }, select: { name: true } });
      const names = new Set(existing.map((p) => p.name));
      const data: { name: string; switchId: number; mode: PortMode; status: PortStatus }[] = [];
      for (let i = currentCount + 1; i <= newCount; i++) {
        // Standardname; bei Kollision (umbenannte Ports) hochzählen.
        let n = i;
        let name = lanPortName(kind, n);
        while (names.has(name)) name = lanPortName(kind, ++n);
        names.add(name);
        data.push({ name, switchId, mode: PortMode.ACCESS, status: PortStatus.FREE });
      }
      await this.prisma.port.createMany({ data });
    } else {
      const removeCount = currentCount - newCount;
      // Zuletzt angelegte Ports zuerst entfernen (id desc ~ höchste Portnummer),
      // WAN-/Uplink-Ports aber ausnehmen (sonst würden bei der SD-RED zuerst die
      // höher-IDigen WAN-Ports getroffen).
      const ports = await this.prisma.port.findMany({
        where: { switchId, NOT: { name: { startsWith: WAN_PORT_PREFIX } } },
        orderBy: { id: 'desc' },
        take: removeCount,
        include: { taggedVlans: true, device: true, patchPlanItems: true },
      });
      for (const p of ports) {
        const inUse =
          p.patchPanelPortId != null ||
          p.device != null ||
          p.vlanId != null ||
          p.taggedVlans.length > 0 ||
          p.patchPlanItems.length > 0 ||
          p.macAddresses.length > 0 ||
          p.status !== PortStatus.FREE;
        if (inUse) {
          throw new BadRequestException(
            `Portanzahl kann nicht verringert werden: Port „${p.name}" ist belegt oder verkabelt. ` +
              'Bitte den Port zuerst freigeben.',
          );
        }
      }
      await this.prisma.port.deleteMany({ where: { id: { in: ports.map((p) => p.id) } } });
    }
  }

  /** Entnimmt den Switch vollständig aus dem Rack (Rack + Position freigeben). */
  async removeFromRack(id: number) {
    await this.findOne(id);
    return this.prisma.switch.update({ where: { id }, data: { rackId: null, rackPosition: null } });
  }

  async remove(id: number) {
    await this.findOne(id);
    return this.prisma.switch.delete({ where: { id } });
  }

  private readonly snmpSelect = {
    snmpInherit: true,
    snmpVersion: true,
    snmpPort: true,
    snmpCommunityEnc: true,
    snmpV3SecurityName: true,
    snmpV3AuthProto: true,
    snmpV3AuthKeyEnc: true,
    snmpV3PrivProto: true,
    snmpV3PrivKeyEnc: true,
  } as const;

  /** SNMP-Status eines Switches: Erben-Flag, eigene Daten, effektive Quelle. */
  async getSnmp(id: number) {
    const tenantId = this.tenant.requireTenantId();
    const sw = await this.prisma.switch.findFirst({ where: { id, tenantId }, select: this.snmpSelect });
    if (!sw) throw new NotFoundException('Switch nicht gefunden');
    const def = await this.prisma.snmpDefault.findUnique({ where: { tenantId } });

    const own = snmpStatus(sw);
    const tenantDefault = snmpStatus(def);
    const effective = sw.snmpInherit ? tenantDefault : own;
    const effectiveSource = effective.version
      ? (sw.snmpInherit ? 'tenant' : 'switch')
      : 'none';
    return { inherit: sw.snmpInherit, effectiveSource, effective, own, tenantDefault };
  }

  /** SNMP-Konfiguration setzen. inherit=true -> Mandanten-Standard erben (eigene
   *  Daten werden geleert); sonst eigene Zugangsdaten verschluesselt ablegen. */
  async setSnmp(id: number, dto: SnmpConfigDto) {
    await this.findOne(id);
    if (dto.inherit) {
      await this.prisma.switch.update({ where: { id }, data: { snmpInherit: true, ...SNMP_CLEARED } });
      return this.getSnmp(id);
    }
    if (!dto.version) throw new BadRequestException('Bitte SNMP-Version waehlen oder Mandanten-Standard erben.');
    await this.prisma.switch.update({
      where: { id },
      data: { snmpInherit: false, ...buildSnmpData({ ...dto, version: dto.version }) },
    });
    return this.getSnmp(id);
  }

  /** Zuruecksetzen auf „Mandanten-Standard erben" (eigene Daten entfernen). */
  async clearSnmp(id: number) {
    await this.findOne(id);
    await this.prisma.switch.update({ where: { id }, data: { snmpInherit: true, ...SNMP_CLEARED } });
    return { ok: true };
  }

  /**
   * Testet die SNMP-Erreichbarkeit eines Switches (geführter Workflow: vor dem
   * Speichern/Scannen prüfen), ohne etwas zu schreiben. Liefert ok + Meldung.
   */
  async testSnmp(id: number): Promise<{ ok: boolean; message: string; interfaces?: number }> {
    const tenantId = this.tenant.requireTenantId();
    const sw = await this.prisma.switch.findFirst({
      where: { id, tenantId },
      select: { id: true, kind: true, managementIp: true, ...this.snmpSelect },
    });
    if (!sw) throw new NotFoundException('Switch nicht gefunden');
    if (sw.kind === 'SD_RED') return { ok: false, message: 'SD-RED-Appliances haben kein lokales SNMP.' };

    const tenantDefault = await this.prisma.snmpDefault.findUnique({ where: { tenantId } });
    const record: SnmpRecord = sw.snmpInherit && tenantDefault ? tenantDefault : sw;
    const target = snmpTargetFrom(record, sw.managementIp);
    if (!target) {
      return { ok: false, message: 'Kein nutzbarer SNMP-Zugang oder keine Management-IP hinterlegt.' };
    }
    try {
      const st = await fetchIfStatus(target);
      return { ok: true, message: `Erreichbar – ${st.length} Interfaces erkannt.`, interfaces: st.length };
    } catch (e) {
      return { ok: false, message: `SNMP-Abruf fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}` };
    }
  }

  /**
   * Fragt per SNMP den Betriebsstatus (ifOperStatus) aller Ports ab und schreibt
   * je Port linkActive (up/down) + linkStatusAt. Abgleich Port<->ifEntry ueber den
   * Portnamen (ifName/ifDescr). Manueller Abruf (wie der Topologie-Scan).
   */
  async pollLinkStatus(id: number) {
    const tenantId = this.tenant.requireTenantId();
    const sw = await this.prisma.switch.findFirst({
      where: { id, tenantId },
      select: {
        id: true, kind: true, managementIp: true, ...this.snmpSelect,
        ports: { select: { id: true, name: true } },
      },
    });
    if (!sw) throw new NotFoundException('Switch nicht gefunden');
    if (sw.kind === 'SD_RED') throw new BadRequestException('SD-RED-Appliances haben kein lokales SNMP.');

    const tenantDefault = await this.prisma.snmpDefault.findUnique({ where: { tenantId } });
    const record: SnmpRecord = sw.snmpInherit && tenantDefault ? tenantDefault : sw;
    const target = snmpTargetFrom(record, sw.managementIp);
    if (!target) {
      throw new BadRequestException(
        'Kein nutzbarer SNMP-Zugang: Bitte Zugangsdaten (oder Mandanten-Standard) und eine Management-IP hinterlegen.',
      );
    }

    let statuses;
    try {
      statuses = await fetchIfStatus(target);
    } catch (e) {
      throw new BadRequestException(`SNMP-Abruf fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`);
    }

    const upByName = new Map(statuses.map((s) => [normPortName(s.name), s.up]));
    const now = new Date();
    const ops: Promise<unknown>[] = [];
    for (const p of sw.ports) {
      const up = upByName.get(normPortName(p.name));
      if (up === undefined) continue; // kein passendes ifEntry -> Status unveraendert lassen
      ops.push(this.prisma.port.update({ where: { id: p.id }, data: { linkActive: up, linkStatusAt: now } }));
    }
    if (ops.length) await this.prisma.$transaction(ops as any);

    return { polled: statuses.length, matched: ops.length, total: sw.ports.length, at: now };
  }
}

@Controller('switches')
class SwitchesController {
  constructor(private readonly svc: SwitchesService) {}

  @Get() findAll(@Query('rackId') rackId?: string) { return this.svc.findAll(rackId ? Number(rackId) : undefined); }
  @Get(':id') findOne(@Param('id', ParseIntPipe) id: number) { return this.svc.findOne(id); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post() create(@Body() dto: CreateSwitchDto) { return this.svc.create(dto); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id') update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateSwitchDto) { return this.svc.update(id, dto); }
  // Aus dem Rack nehmen = Stammdatenänderung (Rack/Position) → UPDATE, nicht CREATE.
  @Roles(Role.ADMIN, Role.TECHNICIAN) @AuditAction('UPDATE') @Post(':id/remove-from-rack') removeFromRack(@Param('id', ParseIntPipe) id: number) { return this.svc.removeFromRack(id); }
  @Get(':id/snmp') getSnmp(@Param('id', ParseIntPipe) id: number) { return this.svc.getSnmp(id); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id/snmp') setSnmp(@Param('id', ParseIntPipe) id: number, @Body() dto: SnmpConfigDto) { return this.svc.setSnmp(id, dto); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Delete(':id/snmp') clearSnmp(@Param('id', ParseIntPipe) id: number) { return this.svc.clearSnmp(id); }
  // Reiner SNMP-Status-Refresh – nicht ins Audit schreiben (Datenminimierung, keine Dokumentationsänderung).
  @Roles(Role.ADMIN, Role.TECHNICIAN) @NoAudit() @Post(':id/poll-status') pollStatus(@Param('id', ParseIntPipe) id: number) { return this.svc.pollLinkStatus(id); }
  // SNMP-Erreichbarkeit testen (kein Schreibvorgang) – nicht ins Audit.
  @Roles(Role.ADMIN, Role.TECHNICIAN) @NoAudit() @HttpCode(HttpStatus.OK) @Post(':id/snmp-test') snmpTest(@Param('id', ParseIntPipe) id: number) { return this.svc.testSnmp(id); }
  @Roles(Role.ADMIN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) { return this.svc.remove(id); }
}

@Module({
  controllers: [SwitchesController],
  providers: [SwitchesService],
})
export class SwitchesModule {}

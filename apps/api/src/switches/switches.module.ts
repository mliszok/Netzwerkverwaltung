import {
  BadRequestException,
  Body,
  ConflictException,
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
import { NodeKind, PortMedium, PortMode, PortStatus, Prisma, Role } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.module';
import { Roles } from '../common/decorators/roles.decorator';
import { NoAudit } from '../common/decorators/no-audit.decorator';
import { AuditAction } from '../common/decorators/audit-action.decorator';
import { AuditIdContext, AuditObject } from '../common/decorators/audit-object.decorator';
import { CurrentUser, JwtUser } from '../common/decorators/current-user.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { TenantFkService } from '../common/tenant/tenant-fk.service';
import { PortStatusService } from '../common/port-status/port-status.service';
import { IsIpv4OrEmpty } from '../common/validators/network.validator';
import { buildSnmpData, snmpStatus, snmpTargetFrom, SNMP_CLEARED } from '../common/snmp/snmp-credentials';
import { rackLocationInclude } from '../locations/location-chain.include';
import { fetchIfStatus } from '../topology/snmp-lldp';
import { SnmpConfigDto } from '../topology/snmp.dto';
import { effectiveSnmpRecord, normPortName } from '../topology/snmp-helpers';
import { portChainInclude } from '../ports/port-chain.include';
import { portConnectionSelect, summarizeConnections, withPortConnection } from '../common/port-status/connection-status';
import { assertRackPositionFree } from '../racks/rack-layout';
import {
  applyPortPattern,
  DEFAULT_PORT_PATTERN,
  derivePortPattern,
  isWanPortName,
  PORT_PATTERN_MAX_LENGTH,
  wanPortName,
} from './port-naming';
import { planPortRows, PORT_NAME_MAX_LENGTH, PORT_TEMP_NAME_PREFIX, PortRowResult } from './port-rows';
import { capabilities } from '../equipment/validation';
import { assertVlanCapability } from '../equipment/capability-guards';

// Namensschema fuer Ports: Platzhalter {n} ist Pflicht (siehe port-naming.ts).
const PORT_PATTERN_MESSAGE = 'Das Port-Namensschema muss den Platzhalter {n} enthalten (z.B. „Gi1/0/{n}").';

export class CreateSwitchDto {
  @IsString() @MaxLength(100) hostname!: string;
  // Art des Knotens: klassischer Switch (Default) oder Sophos SD-RED.
  @IsOptional() @IsIn(['SWITCH', 'SD_RED']) kind?: NodeKind;
  // Nur SD-RED: Anzahl der WAN-/Uplink-Ports (z. B. RED 20 = 1, RED 60 = 2).
  @IsOptional() @IsInt() @Min(0) @Max(4) wanPortCount?: number;
  // Nur Switch: Anzahl der SFP-/Glasfaser-Ports (die letzten N Ports werden als SFP angelegt).
  @IsOptional() @IsInt() @Min(0) @Max(8) sfpPortCount?: number;
  // Namensschema der Daten-Ports mit Platzhalter {n}; Default je Knotenart
  // (Switch „Gi1/0/{n}", SD-RED „LAN{n}").
  @IsOptional()
  @IsString()
  @MaxLength(PORT_PATTERN_MAX_LENGTH)
  @Matches(/\{n\}/, { message: PORT_PATTERN_MESSAGE })
  portNamePattern?: string;
  @IsOptional() @IsString() @MaxLength(200) vendor?: string;
  @IsOptional() @IsString() @MaxLength(200) model?: string;
  @IsOptional() @IsString() @MaxLength(200) @IsIpv4OrEmpty() managementIp?: string;
  @IsOptional() @IsString() @MaxLength(200) serialNumber?: string;
  @IsOptional() @IsString() @MaxLength(200) firmware?: string;
  @IsOptional() @IsInt() rackId?: number;
  @IsOptional() @IsInt() @Min(1) rackPosition?: number;
  @IsOptional() @IsInt() @Min(1) rackUnits?: number;
  @IsOptional() @IsInt() @Min(0) @Max(512) portCount?: number;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
}
export class UpdateSwitchDto {
  @IsOptional() @IsString() @MaxLength(100) hostname?: string;
  @IsOptional() @IsIn(['SWITCH', 'SD_RED']) kind?: NodeKind;
  @IsOptional() @IsString() @MaxLength(200) vendor?: string;
  @IsOptional() @IsString() @MaxLength(200) model?: string;
  @IsOptional() @IsString() @MaxLength(200) @IsIpv4OrEmpty() managementIp?: string;
  @IsOptional() @IsString() @MaxLength(200) serialNumber?: string;
  @IsOptional() @IsString() @MaxLength(200) firmware?: string;
  // null = aus dem Rack lösen (siehe „verbaut"-Schutz in update()).
  @IsOptional() @IsInt() rackId?: number | null;
  @IsOptional() @IsInt() @Min(1) rackPosition?: number | null;
  @IsOptional() @IsInt() @Min(1) rackUnits?: number;
  @IsOptional() @IsInt() @Min(0) @Max(512) portCount?: number;
  // Nur Switch: setzt die letzten N Ports auf SFP, alle übrigen auf Kupfer (Massen-Markierung).
  @IsOptional() @IsInt() @Min(0) @Max(8) sfpPortCount?: number;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
}
/** Alle Daten-/LAN-Ports nach Muster umbenennen (WAN-Ports der SD-RED bleiben). */
export class RenamePortsDto {
  @IsString()
  @MaxLength(PORT_PATTERN_MAX_LENGTH)
  @Matches(/\{n\}/, { message: PORT_PATTERN_MESSAGE })
  pattern!: string;
  // Erste Portnummer (Default 1); z.B. 0 fuer Hersteller, die bei 0 zaehlen.
  @IsOptional() @IsInt() @Min(0) startIndex?: number;
}

/** Eine Zeile der Portliste: nur uebergebene Felder werden geaendert (MaxLength wie UpdatePortDto). */
export class PortRowDto {
  @IsOptional() @IsDateString() expectedUpdatedAt?: string;
  @IsInt() id!: number;
  @IsOptional() @IsString() @MaxLength(PORT_NAME_MAX_LENGTH) name?: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string | null;
  @IsOptional() @IsString() @MaxLength(200) speed?: string | null;
  @IsOptional() @IsString() @MaxLength(200) duplex?: string | null;
  @IsOptional() @IsInt() vlanId?: number | null;
  @IsOptional() @IsEnum(PortMode) mode?: PortMode;
  @IsOptional() @IsEnum(PortMedium) medium?: PortMedium;
}
/** Tabellenmodus: viele Ports mit je eigenen Werten in einem Durchgang (optional als Probelauf). */
export class UpdatePortRowsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(512)
  @ValidateNested({ each: true })
  @Type(() => PortRowDto)
  items!: PortRowDto[];
  @IsOptional() @IsBoolean() dryRun?: boolean;
}
export interface UpdatePortRowsResult {
  applied: number;
  items: PortRowResult[];
}

/** Audit fuer PATCH /switches/:id/ports: ein Eintrag je tatsaechlich geschriebenem Port, keiner beim Probelauf. */
function appliedPortIds(ctx: AuditIdContext): number[] | undefined {
  const result = ctx.result as UpdatePortRowsResult | undefined;
  if (!result?.applied) return undefined;
  return result.items.filter((i) => i.status === 'ok').map((i) => i.id);
}
/** Audit-Wert: nur die geschriebenen Zeilen des Requests (statt des gesamten Bodys). */
function appliedPortRows(ctx: AuditIdContext) {
  const ids = new Set(appliedPortIds(ctx) ?? []);
  const body = ctx.req.body as UpdatePortRowsDto | undefined;
  return { viaSwitchId: Number(ctx.req.params?.id), items: (body?.items ?? []).filter((i) => ids.has(i.id)) };
}

// Standard-Portanzahl je Knotenart, falls im Anlegen-Dialog nichts gesetzt wird.
const DEFAULT_PORT_COUNT: Record<NodeKind, number> = { SWITCH: 48, SD_RED: 4, CUSTOM: 0 };

// Datensatz eines neuen Ports (createMany).
type NewPort = {
  name: string;
  switchId: number;
  mode: PortMode;
  status: PortStatus;
  medium?: PortMedium;
  description?: string;
};

@Injectable()
export class SwitchesService {
  constructor(
    private prisma: PrismaService,
    private tenant: TenantContext,
    private fk: TenantFkService,
    private audit: AuditService,
    private portStatus: PortStatusService,
  ) {}

  /** Hostname muss je Mandant eindeutig sein (Datenqualitaet). */
  private async assertUniqueHostname(hostname: string, exceptId?: number) {
    const name = hostname.trim();
    if (!name) throw new BadRequestException('Hostname darf nicht leer sein.');
    const dupe = await this.prisma.switch.findFirst({
      where: {
        tenantId: this.tenant.requireTenantId(),
        hostname: name,
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { id: true },
    });
    if (dupe) throw new ConflictException(`Hostname „${name}" ist bereits vergeben.`);
  }

  /** Schlanker Stammdatensatz (ohne Ports) mit Mandantenpruefung. */
  private async own(id: number) {
    const sw = await this.prisma.switch.findFirst({ where: { id, tenantId: this.tenant.requireTenantId() } });
    if (!sw) throw new NotFoundException('Switch nicht gefunden');
    return sw;
  }

  async findAll(rackId?: number) {
    const switches = await this.prisma.switch.findMany({
      where: { tenantId: this.tenant.requireTenantId(), rackId: rackId ?? undefined },
      orderBy: { hostname: 'asc' },
      include: {
        equipmentProfile: { select: { id: true, type: { select: { name: true, icon: true, color: true, capabilities: true } } } },
        ...rackLocationInclude,
        _count: { select: { ports: true } },
        // Nur die SFP-Port-IDs (für die Vorbelegung des SFP-Felds im Bearbeiten-Dialog).
        ports: { select: { ...portConnectionSelect, medium: true } },
      },
    });
    // ports-Array nicht mit ausliefern – nur die abgeleitete Anzahl.
    return switches.map(({ ports, ...sw }) => ({ ...sw, sfpPortCount: ports.filter(port => port.medium === PortMedium.SFP).length, connectionSummary: summarizeConnections(ports) }));
  }

  async findOne(id: number) {
    const sw = await this.prisma.switch.findFirst({
      where: { id, tenantId: this.tenant.requireTenantId() },
      include: {
        equipmentProfile: { select: { id: true, type: { select: { name: true, icon: true, color: true, capabilities: true } } } },
        ...rackLocationInclude,
        ports: { include: portChainInclude, orderBy: { id: 'asc' } },
      },
    });
    if (!sw) throw new NotFoundException('Switch nicht gefunden');
    return { ...sw, ports: sw.ports.map(withPortConnection), connectionSummary: summarizeConnections(sw.ports) };
  }

  async create(dto: CreateSwitchDto) {
    const tenantId = this.tenant.requireTenantId();
    await this.fk.assertRack(dto.rackId);
    await this.assertUniqueHostname(dto.hostname);
    // wanPortCount/sfpPortCount/portNamePattern sind keine Switch-Felder, sondern steuern nur die Port-Anlage.
    const { wanPortCount, sfpPortCount, portNamePattern, ...rest } = dto;
    const kind = dto.kind ?? NodeKind.SWITCH;
    if (await this.prisma.equipmentTypeDefinition.count({ where: { tenantId, key: kind === NodeKind.SD_RED ? 'sd-red' : 'switch', archived: true } }))
      throw new BadRequestException('Dieser Gerätetyp wurde deaktiviert. Bitte einen verfügbaren Gerätetyp verwenden.');
    const portCount = dto.portCount ?? DEFAULT_PORT_COUNT[kind];
    const rackUnits = dto.rackUnits ?? 1;
    // Rack-Position ohne Rack ist bedeutungslos -> verwerfen.
    const rackPosition = dto.rackId != null ? (dto.rackPosition ?? null) : null;
    // WAN-Ports nur bei SD-RED (Default 1); bei Switch immer 0.
    const wanCount = kind === NodeKind.SD_RED ? (wanPortCount ?? 1) : 0;
    // SFP-Ports nur beim klassischen Switch; die letzten N LAN-Ports werden als SFP markiert.
    const sfpCount = kind === NodeKind.SWITCH ? Math.min(sfpPortCount ?? 0, portCount) : 0;
    const pattern = portNamePattern?.trim() || DEFAULT_PORT_PATTERN[kind];

    // HE-Kollision im Rack (Switches, Patchfelder, Rack-Geraete) vor dem Anlegen pruefen.
    if (dto.rackId != null && rackPosition != null) {
      await assertRackPositionFree(this.prisma, dto.rackId, {
        type: 'switch',
        id: 0,
        name: dto.hostname.trim(),
        position: rackPosition,
        units: rackUnits,
      });
    }

    // Portnamen vorab bilden und auf Eindeutigkeit pruefen (Muster + WAN-Namen).
    const names = new Set<string>();
    const lanNames: string[] = [];
    for (let i = 1; i <= portCount; i++) lanNames.push(applyPortPattern(pattern, i));
    const wanNames: string[] = [];
    for (let i = 1; i <= wanCount; i++) wanNames.push(wanPortName(i, wanCount));
    for (const n of [...lanNames, ...wanNames]) {
      if (names.has(n)) throw new BadRequestException(`Das Namensschema erzeugt doppelte Portnamen („${n}").`);
      names.add(n);
    }

    // Switch + Ports atomar anlegen (kein verwaister Switch ohne Ports).
    const created = await this.prisma.$transaction(async (tx) => {
      const sw = await tx.switch.create({
        data: { ...rest, hostname: dto.hostname.trim(), kind, portCount, rackPosition, rackUnits, tenantId },
      });
      // LAN-/Daten-Ports (standardmäßig frei); die letzten sfpCount Ports sind SFP-Slots.
      const ports: NewPort[] = lanNames.map((name, i) => ({
        name,
        switchId: sw.id,
        mode: PortMode.ACCESS,
        status: PortStatus.FREE,
        medium: i >= portCount - sfpCount ? PortMedium.SFP : PortMedium.COPPER,
      }));
      // ... plus WAN-/Uplink-Ports bei der SD-RED. Diese werden NICHT automatisch
      // als Uplink markiert – das geschieht manuell, sobald dort etwas hängt.
      for (const name of wanNames) {
        ports.push({
          name,
          switchId: sw.id,
          mode: PortMode.ACCESS,
          status: PortStatus.FREE,
          description: 'WAN/Uplink – Tunnel zur zentralen Firewall',
        });
      }
      if (ports.length) await tx.port.createMany({ data: ports });
      return sw;
    });
    return this.findOne(created.id);
  }

  async update(id: number, dto: UpdateSwitchDto) {
    const current = await this.own(id);
    await this.fk.assertRack(dto.rackId);
    if (dto.hostname !== undefined) await this.assertUniqueHostname(dto.hostname, id);
    // sfpPortCount ist kein Switch-Feld, sondern steuert die Port-Markierung.
    const { sfpPortCount, ...switchData } = dto;
    if (switchData.hostname !== undefined) switchData.hostname = switchData.hostname.trim();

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

    // Ziel-Belegung ermitteln und HE-Kollision pruefen (nur bei Aenderung).
    const nextRackId = dto.rackId !== undefined ? dto.rackId : current.rackId;
    const nextUnits = dto.rackUnits ?? current.rackUnits;
    const nextPosition =
      nextRackId == null ? null : dto.rackPosition !== undefined ? dto.rackPosition : current.rackPosition;
    const placementChanged =
      nextRackId !== current.rackId || nextPosition !== current.rackPosition || nextUnits !== current.rackUnits;
    if (nextRackId != null && nextPosition != null && placementChanged) {
      await assertRackPositionFree(this.prisma, nextRackId, {
        type: 'switch',
        id,
        name: switchData.hostname ?? current.hostname,
        position: nextPosition,
        units: nextUnits,
      });
    }

    await this.prisma.$transaction(async (tx) => {
      // Portanzahl angleichen (Ports anlegen bzw. nur freie End-Ports entfernen).
      // portCount zählt nur LAN-/Daten-Ports; WAN-Ports der SD-RED bleiben unberührt.
      if (dto.portCount !== undefined && dto.portCount !== current.portCount) {
        await this.adjustPorts(tx, id, current.portCount, dto.portCount, current.kind);
      }
      await tx.switch.update({ where: { id }, data: { ...switchData, rackPosition: nextPosition } });
      // Massen-Markierung der SFP-Ports (nur klassischer Switch): die letzten N
      // Ports werden SFP, alle übrigen Kupfer. Erst nach evtl. Portanzahl-Angleich.
      if (sfpPortCount !== undefined && current.kind === NodeKind.SWITCH) {
        await this.applySfpPorts(tx, id, sfpPortCount);
      }
    });

    return this.findOne(id);
  }

  /** Setzt die letzten `sfpCount` Ports (nach Port-Reihenfolge) auf SFP, den Rest auf Kupfer. */
  private async applySfpPorts(tx: Prisma.TransactionClient, switchId: number, sfpCount: number) {
    const ports = await tx.port.findMany({ where: { switchId }, orderBy: { id: 'asc' }, select: { id: true } });
    const n = Math.max(0, Math.min(sfpCount, ports.length));
    const sfpIds = ports.slice(ports.length - n).map((p) => p.id);
    const copperIds = ports.slice(0, ports.length - n).map((p) => p.id);
    await tx.port.updateMany({ where: { id: { in: copperIds } }, data: { medium: PortMedium.COPPER } });
    await tx.port.updateMany({ where: { id: { in: sfpIds } }, data: { medium: PortMedium.SFP } });
  }

  /**
   * Gleicht die Portanzahl an: bei Erhöhung neue (freie) Ports anlegen, bei
   * Verringerung die obersten LAN-Ports entfernen – aber nur, wenn sie unbenutzt
   * sind. WAN-/Uplink-Ports einer SD-RED werden dabei nie entfernt.
   */
  private async adjustPorts(
    tx: Prisma.TransactionClient,
    switchId: number,
    currentCount: number,
    newCount: number,
    kind: NodeKind,
  ) {
    if (newCount > currentCount) {
      const existing = await tx.port.findMany({ where: { switchId }, orderBy: { id: 'asc' }, select: { name: true } });
      const names = new Set(existing.map((p) => p.name));
      // Namensschema aus dem hoechsten vorhandenen Daten-Port ableiten
      // („1/1/24" -> „1/1/{n}", weiter ab 25); ohne ableitbares Muster Default je Knotenart.
      const lastLan = [...existing].reverse().find((p) => !isWanPortName(kind, p.name));
      const derived = lastLan ? derivePortPattern(lastLan.name) : null;
      const pattern = derived?.pattern ?? DEFAULT_PORT_PATTERN[kind];
      let n = derived?.number ?? currentCount;
      const data: NewPort[] = [];
      for (let i = currentCount + 1; i <= newCount; i++) {
        // Naechste Nummer; bei Kollision (umbenannte Ports) weiter hochzählen.
        let name = applyPortPattern(pattern, ++n);
        while (names.has(name)) name = applyPortPattern(pattern, ++n);
        names.add(name);
        data.push({ name, switchId, mode: PortMode.ACCESS, status: PortStatus.FREE });
      }
      await tx.port.createMany({ data });
    } else {
      const removeCount = currentCount - newCount;
      // Zuletzt angelegte Ports zuerst entfernen (id desc ~ höchste Portnummer),
      // WAN-/Uplink-Ports aber ausnehmen (sonst würden bei der SD-RED zuerst die
      // höher-IDigen WAN-Ports getroffen).
      const all = await tx.port.findMany({
        where: { switchId },
        orderBy: { id: 'desc' },
        include: { taggedVlans: true, device: true, patchPlanItems: true },
      });
      const ports = all.filter((p) => !isWanPortName(kind, p.name)).slice(0, removeCount);
      for (const p of ports) {
        const inUse =
          p.patchPanelPortId != null ||
          p.linkedPortId != null ||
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
      await tx.port.deleteMany({ where: { id: { in: ports.map((p) => p.id) } } });
    }
  }

  /**
   * Benennt alle Daten-/LAN-Ports nach einem Muster mit {n} in Portreihenfolge um
   * (WAN-Ports einer SD-RED bleiben unveraendert). Atomar; Namenskollisionen -> 409.
   */
  async renamePorts(id: number, dto: RenamePortsDto, userId?: number) {
    const sw = await this.own(id);
    const ports = await this.prisma.port.findMany({
      where: { switchId: id },
      orderBy: { id: 'asc' },
      select: { id: true, name: true },
    });
    const pattern = dto.pattern.trim();
    const start = dto.startIndex ?? 1;
    const reserved = new Set(ports.filter((p) => isWanPortName(sw.kind, p.name)).map((p) => p.name));
    const renames = ports
      .filter((p) => !isWanPortName(sw.kind, p.name))
      .map((p, i) => ({ id: p.id, oldName: p.name, name: applyPortPattern(pattern, start + i) }));

    // Neue Namen muessen untereinander und gegenueber den WAN-Ports eindeutig sein.
    const seen = new Set<string>();
    for (const r of renames) {
      if (seen.has(r.name) || reserved.has(r.name)) {
        throw new ConflictException(`Das Namensschema erzeugt doppelte Portnamen („${r.name}").`);
      }
      seen.add(r.name);
    }

    const changed = renames.filter((r) => r.oldName !== r.name);
    if (changed.length) {
      await this.prisma.$transaction(async (tx) => {
        // Zwei Phasen, weil der Unique-Index (switchId, name) je Statement greift
        // und sich Namen beim Verschieben ueberlappen koennen (z.B. Start bei 0 -> 1).
        for (const r of changed) await tx.port.update({ where: { id: r.id }, data: { name: `~umbenennung~${r.id}` } });
        for (const r of changed) await tx.port.update({ where: { id: r.id }, data: { name: r.name } });
      });
      for (const r of changed) {
        await this.audit.log({
          userId,
          objectType: 'Port',
          objectId: r.id,
          action: 'UPDATE',
          oldValue: { name: r.oldName },
          newValue: { name: r.name },
        });
      }
    }
    return { renamed: changed.length, ports: renames };
  }

  /**
   * Tabellenmodus: aendert viele Ports mit JE EIGENEN Werten. Je Zeile ok/conflict/
   * skipped; bei mindestens einem Konflikt wird NICHTS geschrieben (alles oder nichts),
   * beim Probelauf (dryRun) ohnehin nicht. Namen werden gegen die Zielmenge geprueft,
   * ein Namenstausch (Port 1 <-> 2) ist dank Zweiphasen-Update moeglich.
   * Audit: je geschriebenem Port ein Eintrag ueber @AuditObject am Handler.
   */
  async updatePortRows(id: number, dto: UpdatePortRowsDto): Promise<UpdatePortRowsResult> {
    const tenantId = this.tenant.requireTenantId();
    await this.own(id);
    for (const item of dto.items) await assertVlanCapability(this.prisma, [id], item);
    const ports = await this.prisma.port.findMany({
      where: { switchId: id },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        updatedAt: true,
        name: true,
        description: true,
        speed: true,
        duplex: true,
        vlanId: true,
        mode: true,
        medium: true,
      },
    });
    // Alle Ports muessen zu diesem Knoten (und damit zum Mandanten) gehoeren.
    const known = new Set(ports.map((p) => p.id));
    if (dto.items.some((i) => !known.has(i.id))) {
      throw new NotFoundException('Mindestens ein Port gehört nicht zu diesem Netzwerkknoten.');
    }
    // VLANs muessen zum aktiven Mandanten gehoeren.
    const vlanIds = [...new Set(dto.items.map((i) => i.vlanId).filter((v): v is number => v != null))];
    if (vlanIds.length) {
      const count = await this.prisma.vlan.count({ where: { id: { in: vlanIds }, tenantId } });
      if (count !== vlanIds.length) throw new NotFoundException('VLAN nicht gefunden');
    }

    const { rows, changes } = planPortRows(ports, dto.items);
    const hasConflict = rows.some((r) => r.status === 'conflict');
    if (dto.dryRun || hasConflict || !changes.length) return { applied: 0, items: rows };

    await this.prisma.$transaction(async (tx) => {
      const current = await tx.port.findMany({ where: { switchId: id } });
      if (current.length !== ports.length || current.some(p => !ports.some(before => before.id === p.id && before.updatedAt.getTime() === p.updatedAt.getTime()))) throw new ConflictException('Die Portliste wurde inzwischen geändert. Bitte erneut prüfen.');
      // Zwei Phasen wie in renamePorts: der Unique-Index (switchId, name) greift je
      // Statement, beim Tauschen ueberlappen sich die Namen.
      const renamed = changes.filter((c) => c.data.name !== undefined);
      for (const c of renamed) {
        await tx.port.update({ where: { id: c.id }, data: { name: `${PORT_TEMP_NAME_PREFIX}${c.id}` } });
      }
      for (const c of changes) await tx.port.update({ where: { id: c.id }, data: c.data });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    // Status neu ableiten (z.B. Moduswechsel ACCESS <-> TRUNK).
    for (const c of changes) await this.portStatus.recompute(c.id);
    return { applied: changes.length, items: rows };
  }

  /** Entnimmt den Switch vollständig aus dem Rack (Rack + Position freigeben). */
  async removeFromRack(id: number) {
    await this.own(id);
    return this.prisma.switch.update({ where: { id }, data: { rackId: null, rackPosition: null } });
  }

  async remove(id: number) {
    await this.own(id);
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
    await this.assertSnmpEnabled(id);
    const tenantId = this.tenant.requireTenantId();
    const sw = await this.prisma.switch.findFirst({ where: { id, tenantId }, select: this.snmpSelect });
    if (!sw) throw new NotFoundException('Switch nicht gefunden');
    const def = await this.prisma.snmpDefault.findUnique({ where: { tenantId } });

    const own = snmpStatus(sw);
    const tenantDefault = snmpStatus(def);
    const effective = sw.snmpInherit ? tenantDefault : own;
    const effectiveSource = effective.version ? (sw.snmpInherit ? 'tenant' : 'switch') : 'none';
    return { inherit: sw.snmpInherit, effectiveSource, effective, own, tenantDefault };
  }

  /** SNMP-Konfiguration setzen. inherit=true -> Mandanten-Standard erben (eigene
   *  Daten werden geleert); sonst eigene Zugangsdaten verschluesselt ablegen. */
  async setSnmp(id: number, dto: SnmpConfigDto) {
    await this.assertSnmpEnabled(id);
    await this.own(id);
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
    await this.own(id);
    await this.prisma.switch.update({ where: { id }, data: { snmpInherit: true, ...SNMP_CLEARED } });
    return { ok: true };
  }

  /**
   * Testet die SNMP-Erreichbarkeit eines Switches (geführter Workflow: vor dem
   * Speichern/Scannen prüfen), ohne etwas zu schreiben. Liefert ok + Meldung.
   */
  async testSnmp(id: number): Promise<{ ok: boolean; message: string; interfaces?: number }> {
    await this.assertSnmpEnabled(id);
    const tenantId = this.tenant.requireTenantId();
    const sw = await this.prisma.switch.findFirst({
      where: { id, tenantId },
      select: { id: true, kind: true, managementIp: true, ...this.snmpSelect },
    });
    if (!sw) throw new NotFoundException('Switch nicht gefunden');
    if (sw.kind === 'SD_RED') return { ok: false, message: 'SD-RED-Appliances haben kein lokales SNMP.' };

    const tenantDefault = await this.prisma.snmpDefault.findUnique({ where: { tenantId } });
    const target = snmpTargetFrom(effectiveSnmpRecord(sw, tenantDefault), sw.managementIp);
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
    await this.assertSnmpEnabled(id);
    const tenantId = this.tenant.requireTenantId();
    const sw = await this.prisma.switch.findFirst({
      where: { id, tenantId },
      select: {
        id: true,
        kind: true,
        managementIp: true,
        ...this.snmpSelect,
        ports: { select: { id: true, name: true } },
      },
    });
    if (!sw) throw new NotFoundException('Switch nicht gefunden');
    if (sw.kind === 'SD_RED') throw new BadRequestException('SD-RED-Appliances haben kein lokales SNMP.');

    const tenantDefault = await this.prisma.snmpDefault.findUnique({ where: { tenantId } });
    const target = snmpTargetFrom(effectiveSnmpRecord(sw, tenantDefault), sw.managementIp);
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
    const ops: Prisma.PrismaPromise<unknown>[] = [];
    for (const p of sw.ports) {
      const up = upByName.get(normPortName(p.name));
      if (up === undefined) continue; // kein passendes ifEntry -> Status unveraendert lassen
      ops.push(this.prisma.port.update({ where: { id: p.id }, data: { linkActive: up, linkStatusAt: now } }));
    }
    if (ops.length) await this.prisma.$transaction(ops);

    return { polled: statuses.length, matched: ops.length, total: sw.ports.length, at: now };
  }
  private async assertSnmpEnabled(id: number) {
    const node = await this.prisma.switch.findFirst({ where: { id, tenantId: this.tenant.requireTenantId() }, include: { equipmentProfile: { include: { type: true } } } });
    if (!node) throw new NotFoundException('Netzwerkknoten nicht gefunden.');
    if (node.equipmentProfile ? !capabilities(node.equipmentProfile.type.capabilities).snmp : node.kind !== 'SWITCH') throw new BadRequestException('SNMP ist für diesen Gerätetyp nicht verfügbar.');
  }
}

// Audit-Objekttyp explizit festgeschrieben (nicht aus dem Klassennamen abgeleitet).
@AuditObject('Switches')
@Controller('switches')
class SwitchesController {
  constructor(private readonly svc: SwitchesService) {}

  @Get() findAll(@Query('rackId', new ParseIntPipe({ optional: true })) rackId?: number) {
    return this.svc.findAll(rackId);
  }
  @Get(':id') findOne(@Param('id', ParseIntPipe) id: number) {
    return this.svc.findOne(id);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post() create(@Body() dto: CreateSwitchDto) {
    return this.svc.create(dto);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id') update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateSwitchDto,
  ) {
    return this.svc.update(id, dto);
  }
  // Tabellenmodus: je Port eigene Werte, mit Probelauf und Konfliktliste. Audit je
  // geschriebenem Port (Objekttyp „Ports" wie PATCH /ports/bulk); Probelauf/Konflikt -> kein Eintrag.
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @Patch(':id/ports')
  @AuditObject('Ports', { idFrom: appliedPortIds, newValueFrom: appliedPortRows })
  updatePortRows(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdatePortRowsDto) {
    return this.svc.updatePortRows(id, dto);
  }
  // Alle Daten-Ports nach Namensschema umbenennen (Port-Verlauf wird je Port geschrieben).
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @Patch(':id/ports/rename')
  renamePorts(@Param('id', ParseIntPipe) id: number, @Body() dto: RenamePortsDto, @CurrentUser() user: JwtUser) {
    return this.svc.renamePorts(id, dto, user.id);
  }
  // Aus dem Rack nehmen = Stammdatenänderung (Rack/Position) → UPDATE, nicht CREATE.
  @Roles(Role.ADMIN, Role.TECHNICIAN) @AuditAction('UPDATE') @Post(':id/remove-from-rack') removeFromRack(
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.svc.removeFromRack(id);
  }
  @Get(':id/snmp') getSnmp(@Param('id', ParseIntPipe) id: number) {
    return this.svc.getSnmp(id);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id/snmp') setSnmp(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SnmpConfigDto,
  ) {
    return this.svc.setSnmp(id, dto);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Delete(':id/snmp') clearSnmp(@Param('id', ParseIntPipe) id: number) {
    return this.svc.clearSnmp(id);
  }
  // Reiner SNMP-Status-Refresh – nicht ins Audit schreiben (Datenminimierung, keine Dokumentationsänderung).
  @Roles(Role.ADMIN, Role.TECHNICIAN) @NoAudit() @Post(':id/poll-status') pollStatus(
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.svc.pollLinkStatus(id);
  }
  // SNMP-Erreichbarkeit testen (kein Schreibvorgang) – nicht ins Audit.
  @Roles(Role.ADMIN, Role.TECHNICIAN) @NoAudit() @HttpCode(HttpStatus.OK) @Post(':id/snmp-test') snmpTest(
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.svc.testSnmp(id);
  }
  @Roles(Role.ADMIN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.remove(id);
  }
}

@Module({
  controllers: [SwitchesController],
  providers: [SwitchesService],
  exports: [SwitchesService],
})
export class SwitchesModule {}

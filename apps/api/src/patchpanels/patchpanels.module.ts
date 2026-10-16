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
import { Prisma, Role } from '@prisma/client';
import { withPanelConnection } from '../common/port-status/connection-status';
import { BulkDescriptionDto } from '../common/bulk/metadata.dto';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { PrismaService } from '../prisma/prisma.service';
import { deviceTypeInclude, outletDeviceSelect } from '../outlets/outlet-device.select';
import { AuditService } from '../audit/audit.module';
import { Roles } from '../common/decorators/roles.decorator';
import { AuditAction } from '../common/decorators/audit-action.decorator';
import { NoAudit } from '../common/decorators/no-audit.decorator';
import { CurrentUser, JwtUser } from '../common/decorators/current-user.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { TenantFkService } from '../common/tenant/tenant-fk.service';
import { PortStatusService } from '../common/port-status/port-status.service';
import { rackLocationInclude } from '../locations/location-chain.include';
import { assertRackPositionFree } from '../racks/rack-layout';
import { isWanPortName } from '../switches/port-naming';
import { AuditObject } from '../common/decorators/audit-object.decorator';

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const HEX_COLOR_MESSAGE = 'Farbe muss als Hex-Wert angegeben werden (z.B. #ff9800).';

// Optionale Dose je Patchfeld-Port beim Anlegen: entweder eine bestehende Dose
// verknuepfen (outletId) oder eine neue mit Beschriftung anlegen (label [+ roomId]).
class PanelOutletDto {
  @IsInt() @Min(1) portNumber!: number;
  @IsOptional() @IsString() @MaxLength(100) label?: string;
  @IsOptional() @IsInt() outletId?: number;
  @IsOptional() @IsInt() roomId?: number;
}
export class CreatePatchPanelDto {
  @IsString() @MaxLength(100) name!: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsOptional() @IsIn(['COPPER', 'FIBER']) medium?: 'COPPER' | 'FIBER';
  @IsOptional() @IsInt() rackId?: number;
  @IsOptional() @IsInt() @Min(1) rackPosition?: number;
  @IsOptional() @IsInt() @Min(1) rackUnits?: number;
  @IsOptional() @IsInt() @Min(1) @Max(512) portCount?: number;
  // Optional: direkt Dosen mit anlegen/verknuepfen (Port-Nr -> Dose).
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(512)
  @ValidateNested({ each: true })
  @Type(() => PanelOutletDto)
  outlets?: PanelOutletDto[];
}
export class UpdatePatchPanelDto {
  @IsOptional() @IsString() @MaxLength(100) name?: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string | null;
  @IsOptional() @IsIn(['COPPER', 'FIBER']) medium?: 'COPPER' | 'FIBER';
  // null = aus dem Rack lösen (siehe „verbaut"-Schutz in update()).
  @IsOptional() @IsInt() rackId?: number | null;
  @IsOptional() @IsInt() @Min(1) rackPosition?: number | null;
  @IsOptional() @IsInt() @Min(1) rackUnits?: number;
  @IsOptional() @IsInt() @Min(1) @Max(512) portCount?: number;
}
export class LinkPortDto {
  @IsOptional() @IsInt() outletId?: number | null;
}
export class LinkPanelPortDto {
  // null loest die LWL-/Patchfeld-Strecke; sonst die Ziel-Patchfeld-Port-ID.
  @IsOptional() @IsInt() targetPortId?: number | null;
}
export class UpdatePanelPortDto {
  // null/Leerstring löscht die jeweilige Angabe.
  @IsOptional() @IsString() @MaxLength(1000) note?: string | null;
  @ValidateIf((o) => o.color != null && o.color !== '')
  @IsString()
  @Matches(HEX_COLOR, { message: HEX_COLOR_MESSAGE })
  color?: string | null;
  @IsOptional() @IsBoolean() foreignUse?: boolean;
}
/** Massen-Patchung: Panel-Ports from..to 1:1 auf die Switch-Ports ab switchPortStart. */
export class BulkPatchDto {
  @IsInt() switchId!: number;
  @IsInt() @Min(1) panelPortFrom!: number;
  @IsInt() @Min(1) panelPortTo!: number;
  // 1-basierter Index in der Portreihenfolge des Switches (nur Daten-/LAN-Ports).
  @IsInt() @Min(1) switchPortStart!: number;
  @IsOptional() @IsBoolean() dryRun?: boolean;
}
class AssignOutletNewDto {
  @IsString() @MaxLength(100) label!: string;
  @IsInt() roomId!: number;
}
class AssignOutletItemDto {
  @IsInt() @Min(1) number!: number;
  @IsOptional() @IsInt() outletId?: number;
  @IsOptional() @ValidateNested() @Type(() => AssignOutletNewDto) newOutlet?: AssignOutletNewDto;
}
/** Massen-Zuordnung von Dosen zu Panel-Ports (bestehende verknuepfen oder neue anlegen). */
export class AssignOutletsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => AssignOutletItemDto)
  items!: AssignOutletItemDto[];
  @IsOptional() @IsBoolean() dryRun?: boolean;
}

export type BulkRowStatus = 'ok' | 'conflict' | 'skipped';
export interface BulkPatchRow {
  panelPortNumber: number;
  switchPortId: number | null;
  switchPortName: string | null;
  status: BulkRowStatus;
  reason?: string;
}
export interface AssignOutletRow {
  panelPortNumber: number;
  outletId: number | null;
  outletLabel: string | null;
  status: BulkRowStatus;
  reason?: string;
}

const panelPortInclude = {
  switchPort: { include: { switch: { select: { id: true, hostname: true } }, vlan: true } },
  outlet: { include: { room: true, devices: { include: deviceTypeInclude } } },
  // Gegenstelle der physischen Patchfeld<->Patchfeld-Strecke (z.B. LWL).
  linkedPanelPort: {
    include: {
      patchPanel: { select: { id: true, name: true, medium: true } },
      outlet: { include: { room: true, devices: { select: outletDeviceSelect } } },
      switchPort: { include: { switch: { select: { id: true, hostname: true } }, vlan: true } },
    },
  },
  linkedFromPanelPort: { include: {
    patchPanel: { select: { id: true, name: true, medium: true } },
    outlet: { include: { room: true, devices: { select: outletDeviceSelect } } },
    switchPort: { include: { switch: { select: { id: true, hostname: true } }, vlan: true } },
  } },
};

@Injectable()
export class PatchPanelsService {
  constructor(
    private prisma: PrismaService,
    private tenant: TenantContext,
    private fk: TenantFkService,
    private portStatus: PortStatusService,
    private audit: AuditService,
  ) {}

  async bulkUpdate(dto: BulkDescriptionDto) {
    if (dto.data.description === undefined) throw new BadRequestException('Keine Änderung angegeben.');
    const tenantId = this.tenant.requireTenantId();
    return this.prisma.$transaction(async tx => {
      const result = await tx.patchPanel.updateMany({ where: { tenantId, id: { in: dto.ids } }, data: { description: dto.data.description?.trim() || null } });
      if (result.count !== dto.ids.length) throw new NotFoundException('Mindestens ein Patchfeld wurde nicht gefunden. Es wurde nichts geändert.');
      return { updated: result.count, ids: dto.ids };
    });
  }

  findAll(rackId?: number) {
    return this.prisma.patchPanel.findMany({
      where: { tenantId: this.tenant.requireTenantId(), rackId: rackId ?? undefined },
      orderBy: { name: 'asc' },
      include: {
        ...rackLocationInclude,
        _count: { select: { ports: true } },
      },
    });
  }

  async findOne(id: number) {
    const panel = await this.prisma.patchPanel.findFirst({
      where: { id, tenantId: this.tenant.requireTenantId() },
      include: { ...rackLocationInclude, ports: { include: panelPortInclude, orderBy: { number: 'asc' } } },
    });
    if (!panel) throw new NotFoundException('Patchfeld nicht gefunden');
    return { ...panel, ports: panel.ports.map(withPanelConnection) };
  }

  /** Schlanker Stammdatensatz (ohne Ports) mit Mandantenpruefung. */
  private async own(id: number) {
    const panel = await this.prisma.patchPanel.findFirst({ where: { id, tenantId: this.tenant.requireTenantId() } });
    if (!panel) throw new NotFoundException('Patchfeld nicht gefunden');
    return panel;
  }

  /** Patchfeld-Port mit Mandantenpruefung (inkl. Streckenverweis in beide Richtungen). */
  private async ownPort(portId: number) {
    const port = await this.prisma.patchPanelPort.findFirst({
      where: { id: portId, patchPanel: { tenantId: this.tenant.requireTenantId() } },
      include: { linkedFromPanelPort: { select: { id: true } } },
    });
    if (!port) throw new NotFoundException('Patchfeld-Port nicht gefunden');
    return port;
  }

  /** Hat der Panel-Port eine physische Strecke (eigener oder Gegen-Verweis)? */
  private hasPanelLink(port: { linkedPanelPortId: number | null; linkedFromPanelPort: { id: number } | null }) {
    return port.linkedPanelPortId != null || port.linkedFromPanelPort != null;
  }

  async create(dto: CreatePatchPanelDto) {
    const tenantId = this.tenant.requireTenantId();
    // Fremdschluessel aus dem Body gegen den aktiven Mandanten pruefen.
    await this.fk.assertRack(dto.rackId);
    for (const roomId of new Set((dto.outlets ?? []).map((o) => o.roomId).filter((r): r is number => r != null))) {
      await this.fk.assertRoom(roomId);
    }
    const portCount = dto.portCount ?? 48;
    const { outlets, description, ...panelData } = dto;
    const rackUnits = dto.rackUnits ?? 1;
    // Rack-Position ohne Rack ist bedeutungslos -> verwerfen.
    const rackPosition = dto.rackId != null ? (dto.rackPosition ?? null) : null;
    if (dto.rackId != null && rackPosition != null) {
      await assertRackPositionFree(this.prisma, dto.rackId, {
        type: 'patchpanel',
        id: 0,
        name: dto.name.trim(),
        position: rackPosition,
        units: rackUnits,
      });
    }

    const panelId = await this.prisma.$transaction(async (tx) => {
      const panel = await tx.patchPanel.create({
        data: {
          ...panelData,
          name: dto.name.trim(),
          description: description?.trim() || null,
          portCount,
          rackPosition,
          rackUnits,
          tenantId,
        },
      });
      await tx.patchPanelPort.createMany({
        data: Array.from({ length: portCount }, (_, i) => ({ number: i + 1, patchPanelId: panel.id })),
      });

      if (outlets?.length) {
        const ports = await tx.patchPanelPort.findMany({ where: { patchPanelId: panel.id } });
        const portIdByNumber = new Map(ports.map((p) => [p.number, p.id]));
        const usedOutletIds = new Set<number>();
        for (const o of outlets) {
          const portId = portIdByNumber.get(o.portNumber);
          if (!portId) continue; // Portnummer ausserhalb des Patchfelds -> ueberspringen
          let outletId = o.outletId ?? undefined;
          if (outletId != null) {
            // Bestehende Dose verknuepfen: Mandant pruefen und Doppelbelegung verhindern.
            const existing = await tx.outlet.findFirst({
              where: { id: outletId, tenantId },
              include: { patchPanelPort: { select: { id: true } } },
            });
            if (!existing) throw new NotFoundException(`Datendose #${outletId} nicht gefunden`);
            if (existing.patchPanelPort || usedOutletIds.has(outletId)) {
              throw new ConflictException(`Datendose „${existing.label}" ist bereits einem Patchfeld-Port zugeordnet.`);
            }
            usedOutletIds.add(outletId);
          } else if (o.label?.trim()) {
            const label = o.label.trim();
            const roomId = o.roomId ?? null;
            // Bezeichnung je Raum eindeutig (sprechende Meldung statt Unique-Fehler).
            const dupe = await tx.outlet.findFirst({ where: { tenantId, roomId, label }, select: { id: true } });
            if (dupe) throw new ConflictException(`Im selben Raum gibt es bereits eine Datendose „${label}".`);
            const created = await tx.outlet.create({ data: { label, roomId, tenantId } });
            outletId = created.id;
          } else {
            continue; // weder Bezeichnung noch Dose -> nichts zu tun
          }
          await tx.patchPanelPort.update({ where: { id: portId }, data: { outletId } });
        }
      }
      return panel.id;
    });

    return this.findOne(panelId);
  }

  async update(id: number, dto: UpdatePatchPanelDto) {
    const panel = await this.own(id);
    await this.fk.assertRack(dto.rackId);
    const { description, ...panelData } = dto;
    if (panelData.name !== undefined) panelData.name = panelData.name.trim();

    // Rack-„verbaut"-Schutz: Solange das Patchfeld eine Rack-Position belegt, darf
    // das Rack nicht über das normale Update entfernt/gewechselt werden.
    const clearingRack = dto.rackId === null;
    const changingRack = dto.rackId !== undefined && dto.rackId !== panel.rackId;
    if (panel.rackPosition != null && (clearingRack || changingRack)) {
      throw new BadRequestException(
        `Patchfeld ist im Rack auf Position ${panel.rackPosition} verbaut. ` +
          'Bitte zuerst über „Aus Rack entfernen" entnehmen.',
      );
    }

    // Ziel-Belegung ermitteln und HE-Kollision pruefen (nur bei Aenderung).
    const nextRackId = dto.rackId !== undefined ? dto.rackId : panel.rackId;
    const nextUnits = dto.rackUnits ?? panel.rackUnits;
    const nextPosition =
      nextRackId == null ? null : dto.rackPosition !== undefined ? dto.rackPosition : panel.rackPosition;
    const placementChanged =
      nextRackId !== panel.rackId || nextPosition !== panel.rackPosition || nextUnits !== panel.rackUnits;
    if (nextRackId != null && nextPosition != null && placementChanged) {
      await assertRackPositionFree(this.prisma, nextRackId, {
        type: 'patchpanel',
        id,
        name: panelData.name ?? panel.name,
        position: nextPosition,
        units: nextUnits,
      });
    }

    return this.prisma.$transaction(async (tx) => {
      // Portanzahl angleichen: bei Erhöhung neue Ports anlegen, bei Verringerung
      // die obersten Ports entfernen – aber nur, wenn sie unbelegt sind.
      if (dto.portCount !== undefined && dto.portCount !== panel.portCount) {
        await this.adjustPorts(tx, id, panel.portCount, dto.portCount);
      }
      return tx.patchPanel.update({
        where: { id },
        data: {
          ...panelData,
          rackPosition: nextPosition,
          ...(description !== undefined ? { description: description?.trim() || null } : {}),
        },
      });
    });
  }

  /**
   * Gleicht die Portanzahl eines Patchfelds an. Bei Verringerung werden die
   * höchstnummerierten Ports entfernt; verbundene Ports (Switch-Port, Dose oder
   * Strecke) blockieren die Änderung, bis die Verbindung gelöst wurde – dadurch
   * kann kein Switch-Port-Status veralten.
   */
  private async adjustPorts(tx: Prisma.TransactionClient, panelId: number, currentCount: number, newCount: number) {
    if (newCount > currentCount) {
      const existing = await tx.patchPanelPort.findMany({
        where: { patchPanelId: panelId },
        select: { number: true },
      });
      const numbers = new Set(existing.map((p) => p.number));
      const data: { number: number; patchPanelId: number }[] = [];
      for (let i = currentCount + 1; i <= newCount; i++) {
        // Bei Kollision (umnummerierte Ports) die nächste freie Nummer nehmen.
        let n = i;
        while (numbers.has(n)) n++;
        numbers.add(n);
        data.push({ number: n, patchPanelId: panelId });
      }
      await tx.patchPanelPort.createMany({ data });
    } else {
      const removeCount = currentCount - newCount;
      const ports = await tx.patchPanelPort.findMany({
        where: { patchPanelId: panelId },
        orderBy: { number: 'desc' },
        take: removeCount,
        include: {
          switchPort: { select: { name: true, switch: { select: { hostname: true } } } },
          outlet: { select: { label: true } },
          linkedFromPanelPort: { select: { id: true } },
        },
      });
      for (const p of ports) {
        if (p.switchPort || p.outletId != null || this.hasPanelLink(p)) {
          const target = p.switchPort
            ? `Switch ${p.switchPort.switch?.hostname ?? ''} ${p.switchPort.name}`.trim()
            : p.outletId != null
              ? `Dose ${p.outlet?.label ?? ''}`.trim()
              : 'Strecke zu einem anderen Patchfeld';
          throw new BadRequestException(
            `Portanzahl kann nicht verringert werden: Port ${p.number} ist verbunden (${target}). ` +
              'Bitte zuerst diese Verbindung lösen.',
          );
        }
      }
      await tx.patchPanelPort.deleteMany({ where: { id: { in: ports.map((p) => p.id) } } });
    }
  }

  /** Entnimmt das Patchfeld vollständig aus dem Rack (Rack + Position freigeben). */
  async removeFromRack(id: number) {
    await this.own(id);
    return this.prisma.patchPanel.update({ where: { id }, data: { rackId: null, rackPosition: null } });
  }

  async remove(id: number) {
    await this.own(id);
    // Switch-Ports hinter diesem Patchfeld merken: nach dem Löschen (SetNull auf
    // patchPanelPortId) muss ihr Status neu abgeleitet werden (sonst bleibt „Aktiv").
    const affected = await this.prisma.port.findMany({
      where: { patchPanelPort: { OR: [{ patchPanelId: id }, { linkedPanelPort: { patchPanelId: id } }, { linkedFromPanelPort: { patchPanelId: id } }] } },
      select: { id: true },
    });
    const removed = await this.prisma.patchPanel.delete({ where: { id } });
    for (const p of affected) await this.portStatus.recompute(p.id);
    return removed;
  }

  /** Verknüpft einen Patchfeld-Port mit einer Datendose (oder löst die Verbindung). */
  async linkPort(portId: number, dto: LinkPortDto) {
    // Sicherstellen, dass Patchfeld-Port (und ggf. Dose) zum aktiven Mandanten gehören.
    const tenantId = this.tenant.requireTenantId();
    const port = await this.ownPort(portId);
    if (dto.outletId != null) {
      // Exklusivität: ein Panel-Port führt entweder zu einer Dose ODER über eine
      // Strecke zu einem anderen Patchfeld – nie beides.
      if (this.hasPanelLink(port)) {
        throw new BadRequestException(
          `Patchfeld-Port ${port.number} hat eine Strecke zu einem anderen Patchfeld. ` +
            'Bitte zuerst die Strecke lösen, bevor eine Dose zugeordnet wird.',
        );
      }
      const outlet = await this.prisma.outlet.findFirst({
        where: { id: dto.outletId, tenantId },
        include: { patchPanelPort: { select: { id: true, number: true, patchPanel: { select: { name: true } } } } },
      });
      if (!outlet) throw new NotFoundException('Datendose nicht gefunden');
      // Doppelbelegung verhindern (sonst Unique-Verletzung -> generischer 409): jede Dose 1:1.
      if (outlet.patchPanelPort && outlet.patchPanelPort.id !== portId) {
        throw new ConflictException(
          `Datendose „${outlet.label}" ist bereits mit Patchfeld „${outlet.patchPanelPort.patchPanel.name}" ` +
            `Port ${outlet.patchPanelPort.number} verknüpft.`,
        );
      }
    }
    const result = await this.prisma.patchPanelPort.update({
      where: { id: portId },
      data: { outletId: dto.outletId ?? null },
      include: panelPortInclude,
    });
    // Status des dahinterliegenden Switch-Ports neu ableiten.
    await this.portStatus.recomputeForPatchPanelPort(portId);
    return result;
  }

  /** Notiz/Markierungsfarbe eines Patchfeld-Ports setzen (oder leeren). */
  async updatePort(portId: number, dto: UpdatePanelPortDto) {
    await this.ownPort(portId);
    const data: { note?: string | null; color?: string | null; foreignUse?: boolean } = {};
    if ('note' in dto) data.note = dto.note?.trim() ? dto.note.trim() : null;
    if ('color' in dto) data.color = dto.color || null;
    if ('foreignUse' in dto) data.foreignUse = !!dto.foreignUse;
    return this.prisma.patchPanelPort.update({ where: { id: portId }, data, include: panelPortInclude });
  }

  /**
   * Verknuepft einen Patchfeld-Port mit einem anderen Patchfeld-Port als physische
   * Strecke (z.B. LWL-Verbindung Patchfeld A <-> B) oder loest die Verbindung
   * (targetPortId = null). Die 1:1-Beziehung wird beidseitig gesetzt.
   */
  async linkPanelPort(portId: number, dto: LinkPanelPortDto) {
    const port = await this.ownPort(portId);

    const targetId = dto.targetPortId ?? null;
    const affected = await this.prisma.patchPanelPort.findMany({
      where: { OR: [
        { id: { in: [portId, targetId, port.linkedPanelPortId].filter((id): id is number => id != null) } },
        { linkedPanelPortId: { in: [portId, targetId].filter((id): id is number => id != null) } },
      ] }, select: { id: true },
    });
    if (targetId == null) {
      // Strecke beidseitig loesen (eigener Verweis + evtl. Gegenverweis).
      await this.prisma.$transaction([
        this.prisma.patchPanelPort.updateMany({
          where: { linkedPanelPortId: portId },
          data: { linkedPanelPortId: null },
        }),
        this.prisma.patchPanelPort.update({ where: { id: portId }, data: { linkedPanelPortId: null } }),
      ]);
      for (const p of affected) await this.portStatus.recomputeForPatchPanelPort(p.id);
      return this.prisma.patchPanelPort.findUnique({ where: { id: portId }, include: panelPortInclude });
    }

    if (targetId === portId) throw new BadRequestException('Ein Port kann nicht mit sich selbst verbunden werden.');
    const target = await this.prisma.patchPanelPort.findFirst({
      where: { id: targetId, patchPanel: { tenantId: this.tenant.requireTenantId() } },
    });
    if (!target) throw new NotFoundException('Ziel-Patchfeld-Port nicht gefunden');
    if (target.linkedPanelPortId != null && !affected.some(p => p.id === target.linkedPanelPortId)) affected.push({ id: target.linkedPanelPortId });

    // Exklusivität: Dose und Strecke schließen sich aus (auf beiden Seiten).
    if (port.outletId != null) {
      throw new BadRequestException(
        `Patchfeld-Port ${port.number} ist mit einer Dose verknüpft. Bitte zuerst die Dose lösen, bevor eine Strecke gesetzt wird.`,
      );
    }
    if (target.outletId != null) {
      throw new BadRequestException(
        `Ziel-Patchfeld-Port ${target.number} ist mit einer Dose verknüpft. Bitte zuerst die Dose lösen, bevor eine Strecke gesetzt wird.`,
      );
    }

    // 1:1 beidseitig setzen; bestehende Strecken beider Ports vorher loesen
    // (Eindeutigkeit von linkedPanelPortId), dann gegenseitig verknuepfen.
    await this.prisma.$transaction(async (tx) => {
      await tx.patchPanelPort.updateMany({
        where: { linkedPanelPortId: { in: [portId, targetId] } },
        data: { linkedPanelPortId: null },
      });
      await tx.patchPanelPort.update({ where: { id: portId }, data: { linkedPanelPortId: null } });
      await tx.patchPanelPort.update({ where: { id: targetId }, data: { linkedPanelPortId: null } });
      await tx.patchPanelPort.update({ where: { id: portId }, data: { linkedPanelPortId: targetId } });
      await tx.patchPanelPort.update({ where: { id: targetId }, data: { linkedPanelPortId: portId } });
    });
    for (const p of affected) await this.portStatus.recomputeForPatchPanelPort(p.id);
    return this.prisma.patchPanelPort.findUnique({ where: { id: portId }, include: panelPortInclude });
  }

  /**
   * Massen-Patchung 1:1: Panel-Ports panelPortFrom..panelPortTo werden der Reihe
   * nach mit den Daten-Ports des Switches ab Index switchPortStart verbunden.
   * Liefert je Zeile ok/conflict/skipped; ohne dryRun werden nur die ok-Zeilen
   * in einer Transaktion geschrieben.
   */
  async bulkPatch(id: number, dto: BulkPatchDto, userId?: number) {
    const tenantId = this.tenant.requireTenantId();
    await this.own(id);
    if (dto.panelPortTo < dto.panelPortFrom) {
      throw new BadRequestException('„bis"-Port muss größer oder gleich dem „von"-Port sein.');
    }
    const sw = await this.prisma.switch.findFirst({
      where: { id: dto.switchId, tenantId },
      select: {
        id: true,
        hostname: true,
        kind: true,
        ports: {
          orderBy: { id: 'asc' },
          select: {
            id: true,
            name: true,
            patchPanelPortId: true,
            linkedPortId: true,
            device: { select: { id: true, name: true } },
            patchPanelPort: { select: { number: true, patchPanel: { select: { name: true } } } },
          },
        },
      },
    });
    if (!sw) throw new NotFoundException('Switch nicht gefunden');
    // Nur Daten-/LAN-Ports zählen (WAN-Ports der SD-RED ausnehmen).
    const dataPorts = sw.ports.filter((p) => !isWanPortName(sw.kind, p.name));

    const panelPorts = await this.prisma.patchPanelPort.findMany({
      where: { patchPanelId: id, number: { gte: dto.panelPortFrom, lte: dto.panelPortTo } },
      include: { switchPort: { select: { id: true, name: true, switch: { select: { hostname: true } } } } },
    });
    const byNumber = new Map(panelPorts.map((p) => [p.number, p]));

    const rows: BulkPatchRow[] = [];
    const todo: { switchPortId: number; oldPanelPortId: number | null; panelPortId: number }[] = [];
    for (let n = dto.panelPortFrom, k = 0; n <= dto.panelPortTo; n++, k++) {
      const pp = byNumber.get(n);
      const sp = dataPorts[dto.switchPortStart - 1 + k];
      const base = { panelPortNumber: n, switchPortId: sp?.id ?? null, switchPortName: sp?.name ?? null };
      if (!pp) {
        rows.push({ ...base, status: 'conflict', reason: `Patchfeld-Port ${n} existiert nicht.` });
        continue;
      }
      if (!sp) {
        rows.push({ ...base, status: 'skipped', reason: 'Kein weiterer Switch-Port vorhanden.' });
        continue;
      }
      if (pp.switchPort && pp.switchPort.id === sp.id) {
        rows.push({ ...base, status: 'skipped', reason: 'Bereits so verbunden.' });
        continue;
      }
      if (pp.switchPort) {
        rows.push({
          ...base,
          status: 'conflict',
          reason: `Patchfeld-Port ${n} ist bereits mit ${pp.switchPort.switch.hostname} ${pp.switchPort.name} verbunden.`,
        });
        continue;
      }
      if (sp.patchPanelPortId != null) {
        const cur = sp.patchPanelPort;
        rows.push({
          ...base,
          status: 'conflict',
          reason: `Switch-Port ${sp.name} ist bereits mit Patchfeld „${cur?.patchPanel.name ?? '?'}" Port ${cur?.number ?? '?'} verbunden.`,
        });
        continue;
      }
      if (sp.device) {
        rows.push({
          ...base,
          status: 'conflict',
          reason: `Switch-Port ${sp.name} hat ein direkt angeschlossenes Gerät („${sp.device.name}").`,
        });
        continue;
      }
      if (sp.linkedPortId != null) {
        rows.push({
          ...base,
          status: 'conflict',
          reason: `Switch-Port ${sp.name} ist direkt mit einem anderen Netzwerkknoten verbunden.`,
        });
        continue;
      }
      rows.push({ ...base, status: 'ok' });
      todo.push({ switchPortId: sp.id, oldPanelPortId: sp.patchPanelPortId, panelPortId: pp.id });
    }

    let applied = 0;
    if (!dto.dryRun && todo.length) {
      await this.prisma.$transaction(async (tx) => {
        for (const t of todo) {
          await tx.port.update({ where: { id: t.switchPortId }, data: { patchPanelPortId: t.panelPortId } });
        }
      });
      applied = todo.length;
      for (const t of todo) {
        await this.portStatus.recompute(t.switchPortId);
        await this.audit.log({
          userId,
          objectType: 'Port',
          objectId: t.switchPortId,
          action: 'UPDATE',
          oldValue: { patchPanelPortId: t.oldPanelPortId },
          newValue: { patchPanelPortId: t.panelPortId },
        });
      }
      await this.audit.log({
        userId,
        objectType: 'PatchPanels',
        objectId: id,
        action: 'UPDATE',
        newValue: {
          bulkPatch: {
            switchId: sw.id,
            hostname: sw.hostname,
            panelPortFrom: dto.panelPortFrom,
            panelPortTo: dto.panelPortTo,
            switchPortStart: dto.switchPortStart,
            applied,
          },
        },
      });
    }
    return { items: rows, applied };
  }

  /**
   * Massen-Zuordnung von Dosen zu Panel-Ports: je Zeile bestehende Dose (outletId)
   * verknuepfen oder neue Dose (label + roomId) anlegen. Konflikte (Port belegt,
   * Dose schon verknuepft, Strecke vorhanden, Bezeichnung im Raum doppelt) werden
   * je Zeile gemeldet; ohne dryRun werden nur ok-Zeilen in einer Transaktion geschrieben.
   */
  async assignOutlets(id: number, dto: AssignOutletsDto, userId?: number) {
    const tenantId = this.tenant.requireTenantId();
    await this.own(id);

    const numbers = [...new Set(dto.items.map((i) => i.number))];
    const ports = await this.prisma.patchPanelPort.findMany({
      where: { patchPanelId: id, number: { in: numbers } },
      include: { outlet: { select: { id: true, label: true } }, linkedFromPanelPort: { select: { id: true } } },
    });
    const portByNumber = new Map(ports.map((p) => [p.number, p]));

    const outletIds = [...new Set(dto.items.map((i) => i.outletId).filter((v): v is number => v != null))];
    const outlets = outletIds.length
      ? await this.prisma.outlet.findMany({
          where: { id: { in: outletIds }, tenantId },
          include: { patchPanelPort: { select: { id: true, number: true, patchPanel: { select: { name: true } } } } },
        })
      : [];
    const outletById = new Map(outlets.map((o) => [o.id, o]));

    const roomIds = [...new Set(dto.items.map((i) => i.newOutlet?.roomId).filter((v): v is number => v != null))];
    const rooms = roomIds.length
      ? await this.prisma.room.findMany({ where: { id: { in: roomIds }, tenantId }, select: { id: true, name: true } })
      : [];
    const roomById = new Map(rooms.map((r) => [r.id, r]));

    const newLabels = dto.items
      .map((i) => i.newOutlet)
      .filter((n): n is AssignOutletNewDto => !!n && !!n.label.trim())
      .map((n) => ({ label: n.label.trim(), roomId: n.roomId }));
    const existingLabels = newLabels.length
      ? await this.prisma.outlet.findMany({
          where: { tenantId, OR: newLabels.map((n) => ({ label: n.label, roomId: n.roomId })) },
          select: { label: true, roomId: true },
        })
      : [];
    const labelKey = (roomId: number | null, label: string) => `${roomId ?? 'none'}:${label.toLowerCase()}`;
    const takenLabels = new Set(existingLabels.map((e) => labelKey(e.roomId, e.label)));

    type Todo = { portId: number; number: number; outletId?: number; create?: { label: string; roomId: number } };
    const rows: AssignOutletRow[] = [];
    const todo: Todo[] = [];
    const seenNumbers = new Set<number>();
    const usedOutletIds = new Set<number>();

    for (const item of dto.items) {
      const port = portByNumber.get(item.number);
      const row = (r: Omit<AssignOutletRow, 'panelPortNumber'>) => rows.push({ panelPortNumber: item.number, ...r });
      const none = { outletId: item.outletId ?? null, outletLabel: item.newOutlet?.label?.trim() ?? null };
      if (seenNumbers.has(item.number)) {
        row({ ...none, status: 'conflict', reason: `Port ${item.number} kommt in der Liste mehrfach vor.` });
        continue;
      }
      seenNumbers.add(item.number);
      if (!port) {
        row({ ...none, status: 'conflict', reason: `Patchfeld-Port ${item.number} existiert nicht.` });
        continue;
      }
      if (item.outletId == null && !item.newOutlet) {
        row({ ...none, status: 'skipped', reason: 'Keine Dose angegeben.' });
        continue;
      }
      if (item.outletId != null && item.newOutlet) {
        row({ ...none, status: 'conflict', reason: 'Entweder bestehende Dose oder neue Dose angeben, nicht beides.' });
        continue;
      }
      if (this.hasPanelLink(port)) {
        row({
          ...none,
          status: 'conflict',
          reason: `Port ${item.number} hat eine Strecke zu einem anderen Patchfeld (Dose und Strecke schließen sich aus).`,
        });
        continue;
      }

      if (item.outletId != null) {
        const outlet = outletById.get(item.outletId);
        if (!outlet) {
          row({ ...none, status: 'conflict', reason: `Datendose #${item.outletId} nicht gefunden.` });
          continue;
        }
        const withLabel = { outletId: outlet.id, outletLabel: outlet.label };
        if (port.outletId === outlet.id) {
          row({ ...withLabel, status: 'skipped', reason: 'Bereits verknüpft.' });
          continue;
        }
        if (port.outletId != null) {
          row({
            ...withLabel,
            status: 'conflict',
            reason: `Port ${item.number} ist bereits mit Dose „${port.outlet?.label ?? '?'}" verknüpft.`,
          });
          continue;
        }
        if (outlet.patchPanelPort && outlet.patchPanelPort.id !== port.id) {
          row({
            ...withLabel,
            status: 'conflict',
            reason: `Dose „${outlet.label}" ist bereits mit Patchfeld „${outlet.patchPanelPort.patchPanel.name}" Port ${outlet.patchPanelPort.number} verknüpft.`,
          });
          continue;
        }
        if (usedOutletIds.has(outlet.id)) {
          row({ ...withLabel, status: 'conflict', reason: `Dose „${outlet.label}" kommt in der Liste mehrfach vor.` });
          continue;
        }
        usedOutletIds.add(outlet.id);
        row({ ...withLabel, status: 'ok' });
        todo.push({ portId: port.id, number: item.number, outletId: outlet.id });
        continue;
      }

      // Neue Dose anlegen und verknuepfen.
      const label = item.newOutlet!.label.trim();
      const roomId = item.newOutlet!.roomId;
      const withLabel = { outletId: null, outletLabel: label };
      if (!label) {
        row({ ...withLabel, status: 'conflict', reason: 'Bezeichnung der neuen Dose fehlt.' });
        continue;
      }
      const room = roomById.get(roomId);
      if (!room) {
        row({ ...withLabel, status: 'conflict', reason: `Raum #${roomId} nicht gefunden.` });
        continue;
      }
      if (port.outletId != null) {
        row({
          ...withLabel,
          status: 'conflict',
          reason: `Port ${item.number} ist bereits mit Dose „${port.outlet?.label ?? '?'}" verknüpft.`,
        });
        continue;
      }
      const key = labelKey(roomId, label);
      if (takenLabels.has(key)) {
        row({
          ...withLabel,
          status: 'conflict',
          reason: `Im Raum „${room.name}" gibt es bereits eine Datendose „${label}".`,
        });
        continue;
      }
      takenLabels.add(key); // auch Doppelte innerhalb der Liste abfangen
      row({ ...withLabel, status: 'ok' });
      todo.push({ portId: port.id, number: item.number, create: { label, roomId } });
    }

    let applied = 0;
    if (!dto.dryRun && todo.length) {
      const createdOutlets: { id: number; label: string; roomId: number }[] = [];
      await this.prisma.$transaction(async (tx) => {
        for (const t of todo) {
          let outletId = t.outletId;
          if (t.create) {
            const created = await tx.outlet.create({
              data: { label: t.create.label, roomId: t.create.roomId, tenantId },
            });
            outletId = created.id;
            createdOutlets.push({ id: created.id, label: created.label, roomId: t.create.roomId });
            // Ergebniszeile mit der neuen Dosen-ID ergänzen.
            const r = rows.find((x) => x.panelPortNumber === t.number && x.status === 'ok');
            if (r) r.outletId = created.id;
          }
          await tx.patchPanelPort.update({ where: { id: t.portId }, data: { outletId } });
        }
      });
      applied = todo.length;
      for (const t of todo) await this.portStatus.recomputeForPatchPanelPort(t.portId);
      for (const o of createdOutlets) {
        await this.audit.log({
          userId,
          objectType: 'Outlets',
          objectId: o.id,
          action: 'CREATE',
          newValue: { label: o.label, roomId: o.roomId, viaPatchPanelId: id },
        });
      }
      await this.audit.log({
        userId,
        objectType: 'PatchPanels',
        objectId: id,
        action: 'UPDATE',
        newValue: {
          assignOutlets: todo.map((t) => ({
            number: t.number,
            outletId: rows.find((r) => r.panelPortNumber === t.number)?.outletId ?? null,
          })),
        },
      });
    }
    return { items: rows, applied };
  }
}

// Audit-Objekttyp festgeschrieben (= bisher aus dem Klassennamen abgeleitet) – nicht umbenennen.
@AuditObject('PatchPanels')
@Controller('patchpanels')
class PatchPanelsController {
  constructor(private readonly svc: PatchPanelsService) {}

  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @Patch('bulk')
  @AuditObject('PatchPanels', { idFrom: ctx => (ctx.result as { ids: number[] }).ids, newValueFrom: ctx => (ctx.req.body as BulkDescriptionDto).data })
  bulkUpdate(@Body() dto: BulkDescriptionDto) { return this.svc.bulkUpdate(dto); }

  @Get() findAll(@Query('rackId', new ParseIntPipe({ optional: true })) rackId?: number) {
    return this.svc.findAll(rackId);
  }
  @Get(':id') findOne(@Param('id', ParseIntPipe) id: number) {
    return this.svc.findOne(id);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post() create(@Body() dto: CreatePatchPanelDto) {
    return this.svc.create(dto);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id') update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdatePatchPanelDto,
  ) {
    return this.svc.update(id, dto);
  }
  // Aus dem Rack nehmen = Stammdatenänderung (Rack/Position) → UPDATE, nicht CREATE.
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @AuditAction('UPDATE')
  @Post(':id/remove-from-rack')
  removeFromRack(@Param('id', ParseIntPipe) id: number) {
    return this.svc.removeFromRack(id);
  }
  // Massen-Patchung / Dosen-Zuordnung: Audit schreibt der Service selbst (nur bei
  // echter Ausführung, je Port/Dose) – der Interceptor würde sonst auch Probeläufe loggen.
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @NoAudit()
  @HttpCode(HttpStatus.OK)
  @Post(':id/bulk-patch')
  bulkPatch(@Param('id', ParseIntPipe) id: number, @Body() dto: BulkPatchDto, @CurrentUser() user: JwtUser) {
    return this.svc.bulkPatch(id, dto, user.id);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @NoAudit()
  @HttpCode(HttpStatus.OK)
  @Post(':id/assign-outlets')
  assignOutlets(@Param('id', ParseIntPipe) id: number, @Body() dto: AssignOutletsDto, @CurrentUser() user: JwtUser) {
    return this.svc.assignOutlets(id, dto, user.id);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @Patch('ports/:portId/link')
  linkPort(@Param('portId', ParseIntPipe) portId: number, @Body() dto: LinkPortDto) {
    return this.svc.linkPort(portId, dto);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @Patch('ports/:portId/panel-link')
  linkPanelPort(@Param('portId', ParseIntPipe) portId: number, @Body() dto: LinkPanelPortDto) {
    return this.svc.linkPanelPort(portId, dto);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @Patch('ports/:portId')
  updatePort(@Param('portId', ParseIntPipe) portId: number, @Body() dto: UpdatePanelPortDto) {
    return this.svc.updatePort(portId, dto);
  }
  @Roles(Role.ADMIN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.remove(id);
  }
}

@Module({
  controllers: [PatchPanelsController],
  providers: [PatchPanelsService],
  exports: [PatchPanelsService],
})
export class PatchPanelsModule {}

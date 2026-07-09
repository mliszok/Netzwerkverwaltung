import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { PrismaService } from '../prisma/prisma.service';
import { Roles } from '../common/decorators/roles.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { TenantFkService } from '../common/tenant/tenant-fk.service';
import { PortStatusService } from '../common/port-status/port-status.service';

// Optionale Dose je Patchfeld-Port beim Anlegen: entweder eine bestehende Dose
// verknuepfen (outletId) oder eine neue mit Beschriftung anlegen (label [+ roomId]).
class PanelOutletDto {
  @IsInt() portNumber: number;
  @IsOptional() @IsString() label?: string;
  @IsOptional() @IsInt() outletId?: number;
  @IsOptional() @IsInt() roomId?: number;
}
class CreatePatchPanelDto {
  @IsString() name: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsIn(['COPPER', 'FIBER']) medium?: 'COPPER' | 'FIBER';
  @IsOptional() @IsInt() rackId?: number;
  @IsOptional() @IsInt() rackPosition?: number;
  @IsOptional() @IsInt() @Min(1) rackUnits?: number;
  @IsOptional() @IsInt() portCount?: number;
  // Optional: direkt Dosen mit anlegen/verknuepfen (Port-Nr -> Dose).
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => PanelOutletDto)
  outlets?: PanelOutletDto[];
}
class UpdatePatchPanelDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() description?: string | null;
  @IsOptional() @IsIn(['COPPER', 'FIBER']) medium?: 'COPPER' | 'FIBER';
  @IsOptional() @IsInt() rackId?: number;
  @IsOptional() @IsInt() rackPosition?: number;
  @IsOptional() @IsInt() @Min(1) rackUnits?: number;
  @IsOptional() @IsInt() @Min(1) portCount?: number;
}
class LinkPortDto {
  @IsOptional() @IsInt() outletId?: number | null;
}
class LinkPanelPortDto {
  // null loest die LWL-/Patchfeld-Strecke; sonst die Ziel-Patchfeld-Port-ID.
  @IsOptional() @IsInt() targetPortId?: number | null;
}
class UpdatePanelPortDto {
  // null/Leerstring löscht die jeweilige Angabe.
  @IsOptional() @IsString() note?: string | null;
  @IsOptional() @IsString() color?: string | null;
  @IsOptional() @IsBoolean() foreignUse?: boolean;
}

const panelPortInclude = {
  switchPort: { include: { switch: { select: { id: true, hostname: true } }, vlan: true } },
  outlet: { include: { room: true, devices: true } },
  // Gegenstelle der physischen Patchfeld<->Patchfeld-Strecke (z.B. LWL).
  linkedPanelPort: {
    include: { patchPanel: { select: { id: true, name: true, medium: true } } },
  },
};

@Injectable()
class PatchPanelsService {
  constructor(
    private prisma: PrismaService,
    private tenant: TenantContext,
    private fk: TenantFkService,
    private portStatus: PortStatusService,
  ) {}

  findAll(rackId?: number) {
    return this.prisma.patchPanel.findMany({
      where: { tenantId: this.tenant.requireTenantId(), rackId: rackId ?? undefined },
      orderBy: { name: 'asc' },
      include: {
        rack: { include: { room: { include: { floor: { include: { building: { include: { site: true } } } } } } } },
        _count: { select: { ports: true } },
      },
    });
  }

  async findOne(id: number) {
    const panel = await this.prisma.patchPanel.findFirst({
      where: { id, tenantId: this.tenant.requireTenantId() },
      include: { rack: true, ports: { include: panelPortInclude, orderBy: { number: 'asc' } } },
    });
    if (!panel) throw new NotFoundException('Patchfeld nicht gefunden');
    return panel;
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

    const panelId = await this.prisma.$transaction(async (tx) => {
      const panel = await tx.patchPanel.create({
        data: { ...panelData, description: description?.trim() || null, portCount, tenantId },
      });
      await tx.patchPanelPort.createMany({
        data: Array.from({ length: portCount }, (_, i) => ({ number: i + 1, patchPanelId: panel.id })),
      });

      if (outlets?.length) {
        const ports = await tx.patchPanelPort.findMany({ where: { patchPanelId: panel.id } });
        const portIdByNumber = new Map(ports.map((p) => [p.number, p.id]));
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
            if (existing.patchPanelPort) {
              throw new BadRequestException(`Datendose „${existing.label}" ist bereits einem Patchfeld-Port zugeordnet.`);
            }
          } else if (o.label?.trim()) {
            const created = await tx.outlet.create({
              data: { label: o.label.trim(), roomId: o.roomId ?? null, tenantId },
            });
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
    const panel = await this.findOne(id);
    await this.fk.assertRack(dto.rackId);
    const { description, ...panelData } = dto;
    // Portanzahl angleichen: bei Erhöhung neue Ports anlegen, bei Verringerung
    // die obersten Ports entfernen – aber nur, wenn sie unbelegt sind.
    if (dto.portCount !== undefined && dto.portCount !== panel.portCount) {
      await this.adjustPorts(id, panel.portCount, dto.portCount);
    }
    return this.prisma.patchPanel.update({
      where: { id },
      data: {
        ...panelData,
        ...(description !== undefined ? { description: description?.trim() || null } : {}),
      },
    });
  }

  /**
   * Gleicht die Portanzahl eines Patchfelds an. Bei Verringerung werden die
   * höchstnummerierten Ports entfernt; verbundene Ports (Switch-Port oder Dose)
   * blockieren die Änderung, bis die Verbindung gelöst wurde.
   */
  private async adjustPorts(panelId: number, currentCount: number, newCount: number) {
    if (newCount > currentCount) {
      const existing = await this.prisma.patchPanelPort.findMany({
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
      await this.prisma.patchPanelPort.createMany({ data });
    } else {
      const removeCount = currentCount - newCount;
      const ports = await this.prisma.patchPanelPort.findMany({
        where: { patchPanelId: panelId },
        orderBy: { number: 'desc' },
        take: removeCount,
        include: {
          switchPort: { select: { name: true, switch: { select: { hostname: true } } } },
          outlet: { select: { label: true } },
        },
      });
      for (const p of ports) {
        if (p.switchPort || p.outletId != null) {
          const target = p.switchPort
            ? `Switch ${p.switchPort.switch?.hostname ?? ''} ${p.switchPort.name}`.trim()
            : `Dose ${p.outlet?.label ?? ''}`.trim();
          throw new BadRequestException(
            `Portanzahl kann nicht verringert werden: Port ${p.number} ist verbunden (${target}). ` +
              'Bitte zuerst diese Verbindung lösen.',
          );
        }
      }
      await this.prisma.patchPanelPort.deleteMany({ where: { id: { in: ports.map((p) => p.id) } } });
    }
  }

  async remove(id: number) {
    await this.findOne(id);
    return this.prisma.patchPanel.delete({ where: { id } });
  }

  /** Verknüpft einen Patchfeld-Port mit einer Datendose (oder löst die Verbindung). */
  async linkPort(portId: number, dto: LinkPortDto) {
    // Sicherstellen, dass Patchfeld-Port (und ggf. Dose) zum aktiven Mandanten gehören.
    const tenantId = this.tenant.requireTenantId();
    const port = await this.prisma.patchPanelPort.findFirst({
      where: { id: portId, patchPanel: { tenantId } },
    });
    if (!port) throw new NotFoundException('Patchfeld-Port nicht gefunden');
    if (dto.outletId != null) {
      const outlet = await this.prisma.outlet.findFirst({
        where: { id: dto.outletId, tenantId },
        include: { patchPanelPort: { select: { id: true } } },
      });
      if (!outlet) throw new NotFoundException('Datendose nicht gefunden');
      // Doppelbelegung verhindern (sonst Unique-Verletzung -> 500): jede Dose 1:1.
      if (outlet.patchPanelPort && outlet.patchPanelPort.id !== portId) {
        throw new BadRequestException(
          `Datendose „${outlet.label}" ist bereits einem anderen Patchfeld-Port zugeordnet.`,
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
    const tenantId = this.tenant.requireTenantId();
    const port = await this.prisma.patchPanelPort.findFirst({
      where: { id: portId, patchPanel: { tenantId } },
    });
    if (!port) throw new NotFoundException('Patchfeld-Port nicht gefunden');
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
    const tenantId = this.tenant.requireTenantId();
    const port = await this.prisma.patchPanelPort.findFirst({
      where: { id: portId, patchPanel: { tenantId } },
    });
    if (!port) throw new NotFoundException('Patchfeld-Port nicht gefunden');

    const targetId = dto.targetPortId ?? null;
    if (targetId == null) {
      // Strecke beidseitig loesen (eigener Verweis + evtl. Gegenverweis).
      await this.prisma.$transaction([
        this.prisma.patchPanelPort.updateMany({
          where: { linkedPanelPortId: portId },
          data: { linkedPanelPortId: null },
        }),
        this.prisma.patchPanelPort.update({ where: { id: portId }, data: { linkedPanelPortId: null } }),
      ]);
      return this.prisma.patchPanelPort.findUnique({ where: { id: portId }, include: panelPortInclude });
    }

    if (targetId === portId) throw new BadRequestException('Ein Port kann nicht mit sich selbst verbunden werden.');
    const target = await this.prisma.patchPanelPort.findFirst({
      where: { id: targetId, patchPanel: { tenantId } },
    });
    if (!target) throw new NotFoundException('Ziel-Patchfeld-Port nicht gefunden');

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
    return this.prisma.patchPanelPort.findUnique({ where: { id: portId }, include: panelPortInclude });
  }
}

@Controller('patchpanels')
class PatchPanelsController {
  constructor(private readonly svc: PatchPanelsService) {}

  @Get() findAll(@Query('rackId') rackId?: string) { return this.svc.findAll(rackId ? Number(rackId) : undefined); }
  @Get(':id') findOne(@Param('id', ParseIntPipe) id: number) { return this.svc.findOne(id); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post() create(@Body() dto: CreatePatchPanelDto) { return this.svc.create(dto); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id') update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdatePatchPanelDto) { return this.svc.update(id, dto); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch('ports/:portId/link')
  linkPort(@Param('portId', ParseIntPipe) portId: number, @Body() dto: LinkPortDto) { return this.svc.linkPort(portId, dto); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch('ports/:portId/panel-link')
  linkPanelPort(@Param('portId', ParseIntPipe) portId: number, @Body() dto: LinkPanelPortDto) { return this.svc.linkPanelPort(portId, dto); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch('ports/:portId')
  updatePort(@Param('portId', ParseIntPipe) portId: number, @Body() dto: UpdatePanelPortDto) { return this.svc.updatePort(portId, dto); }
  @Roles(Role.ADMIN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) { return this.svc.remove(id); }
}

@Module({
  controllers: [PatchPanelsController],
  providers: [PatchPanelsService],
})
export class PatchPanelsModule {}

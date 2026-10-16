import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Query,
} from '@nestjs/common';
import { PortMedium, PortMode, PortStatus, Prisma, Role } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDefined,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { assertPortAssignment } from '../common/port-status/port-assignment';
import { AuditService } from '../audit/audit.module';
import { Roles } from '../common/decorators/roles.decorator';
import { AuditObject } from '../common/decorators/audit-object.decorator';
import { CurrentUser, JwtUser } from '../common/decorators/current-user.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { TenantFkService } from '../common/tenant/tenant-fk.service';
import { PortStatusService } from '../common/port-status/port-status.service';
import { IsMacOrEmpty } from '../common/validators/network.validator';
import { portChainInclude } from './port-chain.include';
import { withPortConnection } from '../common/port-status/connection-status';
import { assertVlanCapability } from '../equipment/capability-guards';

// Der Status (FREE/ACTIVE/UPLINK) wird automatisch abgeleitet und ist hier
// nicht setzbar. Manuell steuerbar ist nur mode (ACCESS bzw. TRUNK/Uplink).
export class UpdatePortDto {
  @IsOptional() @IsDateString() expectedUpdatedAt?: string;
  @IsOptional() @IsString() @MaxLength(100) name?: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string | null;
  @IsOptional() @IsEnum(PortMode) mode?: PortMode;
  @IsOptional() @IsEnum(PortMedium) medium?: PortMedium;
  @IsOptional() @IsString() @MaxLength(200) speed?: string | null;
  @IsOptional() @IsString() @MaxLength(200) duplex?: string | null;
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(64)
  @IsString({ each: true })
  @IsMacOrEmpty({ each: true })
  macAddresses?: string[];
  @IsOptional() @IsInt() vlanId?: number | null;
  @IsOptional() @IsArray() @ArrayMaxSize(64) @IsInt({ each: true }) taggedVlanIds?: number[];
  @IsOptional() @IsInt() patchPanelPortId?: number | null;
}
export class LinkDirectPortDto {
  @IsOptional() @IsInt() targetPortId?: number | null;
}
/** Felder, die fuer mehrere Ports gleichzeitig gesetzt werden koennen. */
export class BulkPortDataDto {
  @IsOptional() @IsInt() vlanId?: number | null;
  @IsOptional() @IsArray() @ArrayMaxSize(64) @IsInt({ each: true }) taggedVlanIds?: number[];
  @IsOptional() @IsEnum(PortMode) mode?: PortMode;
  @IsOptional() @IsString() @MaxLength(1000) description?: string | null;
  @IsOptional() @IsEnum(PortMedium) medium?: PortMedium;
}
export class BulkUpdatePortsDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @IsInt({ each: true }) ids!: number[];
  @IsDefined() @ValidateNested() @Type(() => BulkPortDataDto) data!: BulkPortDataDto;
}

/** MAC-Liste bereinigen: trimmen, Leereintraege entfernen, Doppelte verwerfen. */
function normalizeMacs(macs: string[]): string[] {
  return [...new Set(macs.map((m) => m.trim()).filter((m) => m.length > 0))];
}

@Injectable()
export class PortsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private tenant: TenantContext,
    private fk: TenantFkService,
    private portStatus: PortStatusService,
  ) {}

  async findAll(switchId?: number, vlanId?: number) {
    const ports = await this.prisma.port.findMany({
      where: {
        switchId: switchId ?? undefined,
        vlanId: vlanId ?? undefined,
        switch: { tenantId: this.tenant.requireTenantId() },
      },
      orderBy: { id: 'asc' },
      include: portChainInclude,
    });
    return ports.map(withPortConnection);
  }

  async findOne(id: number) {
    const port = await this.prisma.port.findFirst({
      where: { id, switch: { tenantId: this.tenant.requireTenantId() } },
      include: portChainInclude,
    });
    if (!port) throw new NotFoundException('Port nicht gefunden');
    return withPortConnection(port);
  }

  /** Getaggte VLAN-IDs muessen alle zum Mandanten gehoeren; liefert die deduplizierte Liste. */
  private async validTaggedIds(taggedVlanIds: number[] | undefined, tenantId: number) {
    const taggedIds = taggedVlanIds ? [...new Set(taggedVlanIds)] : undefined;
    if (taggedIds?.length) {
      const count = await this.prisma.vlan.count({ where: { id: { in: taggedIds }, tenantId } });
      if (count !== taggedIds.length) throw new NotFoundException('Getaggtes VLAN nicht gefunden');
    }
    return taggedIds;
  }

  async update(id: number, dto: UpdatePortDto, userId?: number) {
    const before = await this.findOne(id);
    await assertVlanCapability(this.prisma, [before.switchId], dto);
    const tenantId = this.tenant.requireTenantId();
    // taggedVlanIds ist kein Port-Skalarfeld – getrennt behandeln.
    const { taggedVlanIds, expectedUpdatedAt, ...portData } = dto;
    // Fremdschluessel aus dem Body muessen zum aktiven Mandanten gehoeren.
    await this.fk.assertPatchPanelPort(dto.patchPanelPortId);
    await this.fk.assertVlan(dto.vlanId);
    const taggedIds = await this.validTaggedIds(taggedVlanIds, tenantId);

    // Portname: nicht leer und je Switch eindeutig (Unique-Index (switchId, name)).
    if (portData.name !== undefined) {
      const name = portData.name.trim();
      if (!name) throw new BadRequestException('Der Portname darf nicht leer sein.');
      if (name !== before.name) {
        const dupe = await this.prisma.port.findFirst({
          where: { switchId: before.switchId, name, id: { not: id } },
          select: { id: true },
        });
        if (dupe) throw new ConflictException(`Portname „${name}" ist auf diesem Switch bereits vergeben.`);
      }
      portData.name = name;
    }
    if (portData.macAddresses) portData.macAddresses = normalizeMacs(portData.macAddresses);

    // Patchkette setzen: ein Port hat entweder ein direkt angeschlossenes Gerät,
    // eine direkte Switch-Verbindung ODER eine Patchkette – nie beides.
    if (dto.patchPanelPortId != null && dto.patchPanelPortId !== before.patchPanelPortId) {
      const label = `${before.switch.hostname} ${before.name}`;
      if (before.device) {
        throw new BadRequestException(
          `Am Port ${label} ist bereits das Gerät „${before.device.name}" direkt angeschlossen. ` +
            'Bitte zuerst das Gerät lösen, bevor eine Patchkette gesetzt wird.',
        );
      }
      if (before.linkedPortId != null) {
        throw new BadRequestException(
          `Port ${label} ist direkt mit einem anderen Netzwerkknoten verbunden. Bitte zuerst diese Verbindung lösen.`,
        );
      }
      // Belegung des Patchfeld-Ports pruefen (sonst Unique-Verletzung -> generischer 409).
      const occupant = await this.prisma.port.findFirst({
        where: { patchPanelPortId: dto.patchPanelPortId, id: { not: id } },
        select: { id: true, name: true, switch: { select: { hostname: true } } },
      });
      if (occupant) {
        throw new ConflictException(
          `Dieser Patchfeld-Port ist bereits mit ${occupant.switch.hostname} ${occupant.name} verbunden.`,
        );
      }
    }

    await this.prisma.$transaction(async (tx) => {
      if (dto.patchPanelPortId != null) await assertPortAssignment(tx, id, tenantId, 'PATCH', before.patchPanelPortId);
      const current = await tx.port.findUnique({ where: { id }, select: { updatedAt: true } });
      if (!current || current.updatedAt.toISOString() !== (expectedUpdatedAt ?? before.updatedAt.toISOString())) throw new ConflictException('Der Port wurde inzwischen geändert. Bitte neu laden und die Änderungen vergleichen.');
      await tx.port.update({ where: { id }, data: portData });
      // Getaggte VLANs nur ersetzen, wenn das Feld übergeben wurde.
      if (taggedIds) {
        await tx.portTaggedVlan.deleteMany({ where: { portId: id } });
        if (taggedIds.length) {
          await tx.portTaggedVlan.createMany({ data: taggedIds.map((vlanId) => ({ portId: id, vlanId })) });
        }
      }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    // Status automatisch ableiten (z.B. mode-Wechsel oder neue Verkabelung).
    await this.portStatus.recompute(id);
    const updated = await this.findOne(id);
    const taggedOf = (p: { taggedVlans: { vlanId: number }[] }) =>
      p.taggedVlans.map((t) => t.vlanId).sort((a, b) => a - b);
    const snapshot = (p: typeof updated) => ({
      name: p.name,
      vlanId: p.vlanId,
      taggedVlanIds: taggedOf(p),
      status: p.status,
      description: p.description,
      mode: p.mode,
      patchPanelPortId: p.patchPanelPortId,
    });
    await this.audit.log({
      userId,
      objectType: 'Port',
      objectId: id,
      action: 'UPDATE',
      oldValue: snapshot(before),
      newValue: snapshot(updated),
    });
    return updated;
  }

  /**
   * Massen-Aenderung (VLAN, getaggte VLANs, Modus, Beschreibung, Medium) fuer bis
   * zu 500 Ports in einer Transaktion; Status wird anschliessend je Port neu abgeleitet.
   */
  async bulkUpdate(dto: BulkUpdatePortsDto) {
    const tenantId = this.tenant.requireTenantId();
    const ids = [...new Set(dto.ids)];
    const owned = await this.prisma.port.count({ where: { id: { in: ids }, switch: { tenantId } } });
    if (owned !== ids.length) {
      throw new NotFoundException('Mindestens ein Port existiert nicht oder gehört nicht zum aktiven Mandanten.');
    }
    const data = dto.data;
    const nodes = await this.prisma.port.findMany({ where: { id: { in: ids } }, select: { switchId: true } });
    await assertVlanCapability(this.prisma, [...new Set(nodes.map(p => p.switchId))], data);
    await this.fk.assertVlan(data.vlanId);
    const taggedIds = await this.validTaggedIds(data.taggedVlanIds, tenantId);

    const scalar: Prisma.PortUncheckedUpdateManyInput = {};
    if (data.vlanId !== undefined) scalar.vlanId = data.vlanId;
    if (data.mode !== undefined) scalar.mode = data.mode;
    if (data.medium !== undefined) scalar.medium = data.medium;
    if (data.description !== undefined) scalar.description = data.description?.trim() || null;
    if (!Object.keys(scalar).length && !taggedIds) {
      throw new BadRequestException('Keine Änderung angegeben.');
    }

    await this.prisma.$transaction(async (tx) => {
      if (Object.keys(scalar).length) await tx.port.updateMany({ where: { id: { in: ids } }, data: scalar });
      if (taggedIds) {
        await tx.portTaggedVlan.deleteMany({ where: { portId: { in: ids } } });
        if (taggedIds.length) {
          await tx.portTaggedVlan.createMany({
            data: ids.flatMap((portId) => taggedIds.map((vlanId) => ({ portId, vlanId }))),
          });
        }
      }
    });
    for (const id of ids) await this.portStatus.recompute(id);
    return { updated: ids.length, ids };
  }

  private async directLinkPort(id: number) {
    const port = await this.prisma.port.findFirst({
      where: { id, switch: { tenantId: this.tenant.requireTenantId() } },
      select: {
        id: true,
        name: true,
        switchId: true,
        linkedPortId: true,
        patchPanelPortId: true,
        device: { select: { id: true } },
        linkedFrom: { select: { id: true } },
        switch: { select: { hostname: true } },
      },
    });
    if (!port) throw new NotFoundException('Port nicht gefunden');
    return port;
  }

  private assertDirectLinkable(
    port: Awaited<ReturnType<PortsService['directLinkPort']>>,
    role: 'Quell-Port' | 'Ziel-Port',
  ) {
    if (port.patchPanelPortId != null) {
      throw new BadRequestException(
        `${role} ${port.switch.hostname} ${port.name} ist bereits mit einem Patchfeld verbunden.`,
      );
    }
    if (port.device) {
      throw new BadRequestException(
        `${role} ${port.switch.hostname} ${port.name} hat bereits ein direkt angeschlossenes Endgerät.`,
      );
    }
  }

  /** Verbindet zwei Switch-/RED-Ports direkt miteinander oder trennt diese Verbindung. */
  async linkDirect(id: number, dto: LinkDirectPortDto, userId?: number) {
    const source = await this.directLinkPort(id);
    const targetId = dto.targetPortId ?? null;

    if (targetId == null) {
      const affected = [
        ...new Set([source.id, source.linkedPortId, source.linkedFrom?.id].filter((v): v is number => v != null)),
      ];
      if (affected.length === 1) return this.findOne(id);

      await this.prisma.$transaction(async (tx) => {
        const current = await tx.port.findFirst({ where: { id, switch: { tenantId: this.tenant.requireTenantId() } }, include: { linkedFrom: { select: { id: true } } } });
        if (!current || (current.linkedPortId ?? current.linkedFrom?.id ?? null) !== (source.linkedPortId ?? source.linkedFrom?.id ?? null)) throw new ConflictException('Die Verbindung wurde zwischenzeitlich geändert. Bitte neu laden.');
        await tx.equipmentConnection.deleteMany({ where: { tenantId: this.tenant.requireTenantId(), OR: [{ a: { portId: { in: affected } } }, { b: { portId: { in: affected } } }] } });
        await tx.port.updateMany({
          where: { switch: { tenantId: this.tenant.requireTenantId() }, OR: [{ id: { in: affected } }, { linkedPortId: { in: affected } }] },
          data: {
            linkedPortId: null,
            linkDiscoverySource: null,
            linkLastSeenAt: null,
            mode: PortMode.ACCESS,
          },
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      for (const portId of affected) await this.portStatus.recompute(portId);
      await this.audit.log({
        userId,
        objectType: 'Port',
        objectId: id,
        action: 'UPDATE',
        oldValue: { linkedPortId: source.linkedPortId ?? source.linkedFrom?.id ?? null },
        newValue: { linkedPortId: null },
      });
      return this.findOne(id);
    }

    if (targetId === id) throw new BadRequestException('Ein Port kann nicht mit sich selbst verbunden werden.');
    const target = await this.directLinkPort(targetId);
    if (source.switchId === target.switchId) {
      throw new BadRequestException(
        'Direkte Port-Verbindungen sind nur zwischen unterschiedlichen Netzwerkknoten möglich.',
      );
    }
    this.assertDirectLinkable(source, 'Quell-Port');
    this.assertDirectLinkable(target, 'Ziel-Port');

    const sourceExisting = source.linkedPortId ?? source.linkedFrom?.id ?? null;
    const targetExisting = target.linkedPortId ?? target.linkedFrom?.id ?? null;
    if (sourceExisting != null && sourceExisting !== target.id) {
      throw new ConflictException(`Quell-Port ${source.switch.hostname} ${source.name} ist bereits direkt verbunden.`);
    }
    if (targetExisting != null && targetExisting !== source.id) {
      throw new ConflictException(`Ziel-Port ${target.switch.hostname} ${target.name} ist bereits direkt verbunden.`);
    }

    await this.prisma.$transaction(async (tx) => {
      const tenantId = this.tenant.requireTenantId();
      await assertPortAssignment(tx, source.id, tenantId, 'UPLINK', target.id);
      await assertPortAssignment(tx, target.id, tenantId, 'UPLINK', source.id);
      await tx.port.updateMany({
        where: { linkedPortId: { in: [source.id, target.id] } },
        data: { linkedPortId: null, linkDiscoverySource: null, linkLastSeenAt: null },
      });
      await tx.port.update({
        where: { id: source.id },
        data: { linkedPortId: null, linkDiscoverySource: null, linkLastSeenAt: null },
      });
      await tx.port.update({
        where: { id: target.id },
        data: { linkedPortId: null, linkDiscoverySource: null, linkLastSeenAt: null },
      });
      await tx.port.update({
        where: { id: source.id },
        data: {
          linkedPortId: target.id,
          linkDiscoverySource: null,
          linkLastSeenAt: null,
          mode: PortMode.TRUNK,
          status: PortStatus.UPLINK,
        },
      });
      await tx.port.update({
        where: { id: target.id },
        data: {
          linkedPortId: source.id,
          linkDiscoverySource: null,
          linkLastSeenAt: null,
          mode: PortMode.TRUNK,
          status: PortStatus.UPLINK,
        },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    // Status beider Ports (und evtl. vorher verbundener Gegenstellen) neu ableiten.
    for (const portId of new Set([source.id, target.id, sourceExisting, targetExisting])) {
      await this.portStatus.recompute(portId);
    }
    await this.audit.log({
      userId,
      objectType: 'Port',
      objectId: id,
      action: 'UPDATE',
      oldValue: { linkedPortId: sourceExisting },
      newValue: { linkedPortId: target.id },
    });
    await this.audit.log({
      userId,
      objectType: 'Port',
      objectId: target.id,
      action: 'UPDATE',
      oldValue: { linkedPortId: targetExisting },
      newValue: { linkedPortId: source.id },
    });
    return this.findOne(id);
  }
}

@AuditObject('Ports')
@Controller('ports')
class PortsController {
  constructor(private readonly svc: PortsService) {}

  @Get() findAll(
    @Query('switchId', new ParseIntPipe({ optional: true })) switchId?: number,
    @Query('vlanId', new ParseIntPipe({ optional: true })) vlanId?: number,
  ) {
    return this.svc.findAll(switchId, vlanId);
  }
  // Massen-Aenderung – vor ':id' deklarieren, damit „bulk" nicht als ID geparst wird.
  // Audit: ein Eintrag je Port (IDs aus dem Body).
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @Patch('bulk')
  @AuditObject('Ports', { idFrom: (ctx) => (ctx.req.body as { ids?: number[] })?.ids })
  bulkUpdate(@Body() dto: BulkUpdatePortsDto) {
    return this.svc.bulkUpdate(dto);
  }
  @Get(':id') findOne(@Param('id', ParseIntPipe) id: number) {
    return this.svc.findOne(id);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @Patch(':id/direct-link')
  linkDirect(@Param('id', ParseIntPipe) id: number, @Body() dto: LinkDirectPortDto, @CurrentUser() user: JwtUser) {
    return this.svc.linkDirect(id, dto, user.id);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN)
  @Patch(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdatePortDto, @CurrentUser() user: JwtUser) {
    return this.svc.update(id, dto, user.id);
  }
}

@Module({
  controllers: [PortsController],
  providers: [PortsService],
  exports: [PortsService],
})
export class PortsModule {}

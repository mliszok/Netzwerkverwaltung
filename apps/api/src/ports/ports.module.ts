import {
  BadRequestException,
  Body,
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
import { PortMedium, PortMode, PortStatus, Role } from '@prisma/client';
import { IsArray, IsEnum, IsInt, IsOptional, IsString } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.module';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser, JwtUser } from '../common/decorators/current-user.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { TenantFkService } from '../common/tenant/tenant-fk.service';
import { PortStatusService } from '../common/port-status/port-status.service';

// Der Status (FREE/ACTIVE/UPLINK) wird automatisch abgeleitet und ist hier
// nicht setzbar. Manuell steuerbar ist nur mode (ACCESS bzw. TRUNK/Uplink).
class UpdatePortDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsEnum(PortMode) mode?: PortMode;
  @IsOptional() @IsEnum(PortMedium) medium?: PortMedium;
  @IsOptional() @IsString() speed?: string;
  @IsOptional() @IsString() duplex?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) macAddresses?: string[];
  @IsOptional() @IsInt() vlanId?: number | null;
  @IsOptional() @IsArray() @IsInt({ each: true }) taggedVlanIds?: number[];
  @IsOptional() @IsInt() patchPanelPortId?: number | null;
}
class LinkDirectPortDto {
  @IsOptional() @IsInt() targetPortId?: number | null;
}

const portChainInclude = {
  switch: { select: { id: true, hostname: true } },
  vlan: true,
  taggedVlans: { include: { vlan: true } },
  device: true,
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
class PortsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
    private tenant: TenantContext,
    private fk: TenantFkService,
    private portStatus: PortStatusService,
  ) {}

  findAll(switchId?: number, vlanId?: number) {
    return this.prisma.port.findMany({
      where: {
        switchId: switchId ?? undefined,
        vlanId: vlanId ?? undefined,
        switch: { tenantId: this.tenant.requireTenantId() },
      },
      orderBy: { id: 'asc' },
      include: portChainInclude,
    });
  }

  async findOne(id: number) {
    const port = await this.prisma.port.findFirst({
      where: { id, switch: { tenantId: this.tenant.requireTenantId() } },
      include: portChainInclude,
    });
    if (!port) throw new NotFoundException('Port nicht gefunden');
    return port;
  }

  async update(id: number, dto: UpdatePortDto, userId?: number) {
    const before = await this.findOne(id);
    const tenantId = this.tenant.requireTenantId();
    // taggedVlanIds ist kein Port-Skalarfeld – getrennt behandeln.
    const { taggedVlanIds, ...portData } = dto;
    // Fremdschluessel aus dem Body muessen zum aktiven Mandanten gehoeren.
    await this.fk.assertPatchPanelPort(dto.patchPanelPortId);
    await this.fk.assertVlan(dto.vlanId);
    // Getaggte VLANs validieren (müssen zum Mandanten gehören).
    const taggedIds = taggedVlanIds ? [...new Set(taggedVlanIds)] : undefined;
    if (taggedIds?.length) {
      const count = await this.prisma.vlan.count({ where: { id: { in: taggedIds }, tenantId } });
      if (count !== taggedIds.length) throw new NotFoundException('Getaggtes VLAN nicht gefunden');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.port.update({ where: { id }, data: portData });
      // Getaggte VLANs nur ersetzen, wenn das Feld übergeben wurde.
      if (taggedIds) {
        await tx.portTaggedVlan.deleteMany({ where: { portId: id } });
        if (taggedIds.length) {
          await tx.portTaggedVlan.createMany({ data: taggedIds.map((vlanId) => ({ portId: id, vlanId })) });
        }
      }
    });
    // Status automatisch ableiten (z.B. mode-Wechsel oder neue Verkabelung).
    await this.portStatus.recompute(id);
    const updated = await this.findOne(id);
    const taggedOf = (p: { taggedVlans: { vlanId: number }[] }) => p.taggedVlans.map((t) => t.vlanId).sort((a, b) => a - b);
    await this.audit.log({
      userId,
      objectType: 'Port',
      objectId: id,
      action: 'UPDATE',
      oldValue: { vlanId: before.vlanId, taggedVlanIds: taggedOf(before), status: before.status, description: before.description, mode: before.mode },
      newValue: { vlanId: updated.vlanId, taggedVlanIds: taggedOf(updated), status: updated.status, description: updated.description, mode: updated.mode },
    });
    return updated;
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
      throw new BadRequestException(`${role} ${port.switch.hostname} ${port.name} ist bereits mit einem Patchfeld verbunden.`);
    }
    if (port.device) {
      throw new BadRequestException(`${role} ${port.switch.hostname} ${port.name} hat bereits ein direkt angeschlossenes Endgerät.`);
    }
  }

  /** Verbindet zwei Switch-/RED-Ports direkt miteinander oder trennt diese Verbindung. */
  async linkDirect(id: number, dto: LinkDirectPortDto, userId?: number) {
    const source = await this.directLinkPort(id);
    const targetId = dto.targetPortId ?? null;

    if (targetId == null) {
      const affected = [...new Set([source.id, source.linkedPortId, source.linkedFrom?.id].filter((v): v is number => v != null))];
      if (affected.length === 1) return this.findOne(id);

      await this.prisma.$transaction(async (tx) => {
        await tx.port.updateMany({
          where: { OR: [{ id: { in: affected } }, { linkedPortId: { in: affected } }] },
          data: {
            linkedPortId: null,
            linkDiscoverySource: null,
            linkLastSeenAt: null,
            mode: PortMode.ACCESS,
          },
        });
      });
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
      throw new BadRequestException('Direkte Port-Verbindungen sind nur zwischen unterschiedlichen Netzwerkknoten möglich.');
    }
    this.assertDirectLinkable(source, 'Quell-Port');
    this.assertDirectLinkable(target, 'Ziel-Port');

    const sourceExisting = source.linkedPortId ?? source.linkedFrom?.id ?? null;
    const targetExisting = target.linkedPortId ?? target.linkedFrom?.id ?? null;
    if (sourceExisting != null && sourceExisting !== target.id) {
      throw new BadRequestException(`Quell-Port ${source.switch.hostname} ${source.name} ist bereits direkt verbunden.`);
    }
    if (targetExisting != null && targetExisting !== source.id) {
      throw new BadRequestException(`Ziel-Port ${target.switch.hostname} ${target.name} ist bereits direkt verbunden.`);
    }

    await this.prisma.$transaction(async (tx) => {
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
    });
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

@Controller('ports')
class PortsController {
  constructor(private readonly svc: PortsService) {}

  @Get() findAll(@Query('switchId') switchId?: string, @Query('vlanId') vlanId?: string) {
    return this.svc.findAll(switchId ? Number(switchId) : undefined, vlanId ? Number(vlanId) : undefined);
  }
  @Get(':id') findOne(@Param('id', ParseIntPipe) id: number) { return this.svc.findOne(id); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id/direct-link')
  linkDirect(@Param('id', ParseIntPipe) id: number, @Body() dto: LinkDirectPortDto, @CurrentUser() user: JwtUser) {
    return this.svc.linkDirect(id, dto, user.id);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdatePortDto, @CurrentUser() user: JwtUser) {
    return this.svc.update(id, dto, user.id);
  }
}

@Module({
  controllers: [PortsController],
  providers: [PortsService],
})
export class PortsModule {}

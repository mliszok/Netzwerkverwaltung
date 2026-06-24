import {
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
import { PortMedium, PortMode, Role } from '@prisma/client';
import { IsArray, IsEnum, IsInt, IsOptional, IsString } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.module';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser, JwtUser } from '../common/decorators/current-user.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';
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

const portChainInclude = {
  switch: { select: { id: true, hostname: true } },
  vlan: true,
  taggedVlans: { include: { vlan: true } },
  device: true,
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
    // Verkabelungsziel muss zum selben Mandanten gehören.
    if (dto.patchPanelPortId != null) {
      const target = await this.prisma.patchPanelPort.findFirst({
        where: { id: dto.patchPanelPortId, patchPanel: { tenantId } },
      });
      if (!target) throw new NotFoundException('Patchfeld-Port nicht gefunden');
    }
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
}

@Controller('ports')
class PortsController {
  constructor(private readonly svc: PortsService) {}

  @Get() findAll(@Query('switchId') switchId?: string, @Query('vlanId') vlanId?: string) {
    return this.svc.findAll(switchId ? Number(switchId) : undefined, vlanId ? Number(vlanId) : undefined);
  }
  @Get(':id') findOne(@Param('id', ParseIntPipe) id: number) { return this.svc.findOne(id); }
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

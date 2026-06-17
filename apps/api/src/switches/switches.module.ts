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
import { PortMode, PortStatus, Role } from '@prisma/client';
import { IsInt, IsOptional, IsString, Min } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { Roles } from '../common/decorators/roles.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';

class CreateSwitchDto {
  @IsString() hostname: string;
  @IsOptional() @IsString() vendor?: string;
  @IsOptional() @IsString() model?: string;
  @IsOptional() @IsString() managementIp?: string;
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
  @IsOptional() @IsString() vendor?: string;
  @IsOptional() @IsString() model?: string;
  @IsOptional() @IsString() managementIp?: string;
  @IsOptional() @IsString() serialNumber?: string;
  @IsOptional() @IsString() firmware?: string;
  // null = aus dem Rack lösen (siehe „verbaut"-Schutz in update()).
  @IsOptional() @IsInt() rackId?: number | null;
  @IsOptional() @IsInt() rackPosition?: number | null;
  @IsOptional() @IsInt() @Min(1) rackUnits?: number;
  @IsOptional() @IsInt() @Min(0) portCount?: number;
  @IsOptional() @IsString() description?: string;
}

// Vollständige Verbindungskette eines Ports für die Detailansicht.
const portChainInclude = {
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
class SwitchesService {
  constructor(private prisma: PrismaService, private tenant: TenantContext) {}

  findAll(rackId?: number) {
    return this.prisma.switch.findMany({
      where: { tenantId: this.tenant.requireTenantId(), rackId: rackId ?? undefined },
      orderBy: { hostname: 'asc' },
      include: {
        rack: { include: { room: { include: { floor: { include: { building: { include: { site: true } } } } } } } },
        _count: { select: { ports: true } },
      },
    });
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
    return sw;
  }

  async create(dto: CreateSwitchDto) {
    const portCount = dto.portCount ?? 48;
    const sw = await this.prisma.switch.create({
      data: { ...dto, portCount, tenantId: this.tenant.requireTenantId() },
    });
    // Ports automatisch erzeugen (standardmäßig frei).
    await this.prisma.port.createMany({
      data: Array.from({ length: portCount }, (_, i) => ({
        name: `Gi1/0/${i + 1}`,
        switchId: sw.id,
        mode: PortMode.ACCESS,
        status: PortStatus.FREE,
      })),
    });
    return this.findOne(sw.id);
  }

  async update(id: number, dto: UpdateSwitchDto) {
    const current = await this.findOne(id);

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
    if (dto.portCount !== undefined && dto.portCount !== current.portCount) {
      await this.adjustPorts(id, current.portCount, dto.portCount);
    }

    return this.prisma.switch.update({ where: { id }, data: dto });
  }

  /**
   * Gleicht die Portanzahl an: bei Erhöhung neue (freie) Ports anlegen, bei
   * Verringerung die obersten Ports entfernen – aber nur, wenn sie unbenutzt sind.
   */
  private async adjustPorts(switchId: number, currentCount: number, newCount: number) {
    if (newCount > currentCount) {
      const existing = await this.prisma.port.findMany({ where: { switchId }, select: { name: true } });
      const names = new Set(existing.map((p) => p.name));
      const data: { name: string; switchId: number; mode: PortMode; status: PortStatus }[] = [];
      for (let i = currentCount + 1; i <= newCount; i++) {
        // Standardname; bei Kollision (umbenannte Ports) hochzählen.
        let n = i;
        let name = `Gi1/0/${n}`;
        while (names.has(name)) name = `Gi1/0/${++n}`;
        names.add(name);
        data.push({ name, switchId, mode: PortMode.ACCESS, status: PortStatus.FREE });
      }
      await this.prisma.port.createMany({ data });
    } else {
      const removeCount = currentCount - newCount;
      // Zuletzt angelegte Ports zuerst entfernen (id desc ~ höchste Portnummer).
      const ports = await this.prisma.port.findMany({
        where: { switchId },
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
}

@Controller('switches')
class SwitchesController {
  constructor(private readonly svc: SwitchesService) {}

  @Get() findAll(@Query('rackId') rackId?: string) { return this.svc.findAll(rackId ? Number(rackId) : undefined); }
  @Get(':id') findOne(@Param('id', ParseIntPipe) id: number) { return this.svc.findOne(id); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post() create(@Body() dto: CreateSwitchDto) { return this.svc.create(dto); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id') update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateSwitchDto) { return this.svc.update(id, dto); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post(':id/remove-from-rack') removeFromRack(@Param('id', ParseIntPipe) id: number) { return this.svc.removeFromRack(id); }
  @Roles(Role.ADMIN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) { return this.svc.remove(id); }
}

@Module({
  controllers: [SwitchesController],
  providers: [SwitchesService],
})
export class SwitchesModule {}

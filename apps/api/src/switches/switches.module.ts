import {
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
  @IsOptional() @IsInt() rackId?: number;
  @IsOptional() @IsInt() rackPosition?: number;
  @IsOptional() @IsInt() @Min(1) rackUnits?: number;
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
    await this.findOne(id);
    return this.prisma.switch.update({ where: { id }, data: dto });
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
  @Roles(Role.ADMIN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) { return this.svc.remove(id); }
}

@Module({
  controllers: [SwitchesController],
  providers: [SwitchesService],
})
export class SwitchesModule {}

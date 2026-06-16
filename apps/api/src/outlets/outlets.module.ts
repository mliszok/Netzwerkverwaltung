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
import { Role } from '@prisma/client';
import { IsBoolean, IsInt, IsOptional, IsString } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { Roles } from '../common/decorators/roles.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';

class CreateOutletDto {
  @IsString() label: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsInt() roomId?: number;
  @IsOptional() @IsBoolean() defective?: boolean;
}
class UpdateOutletDto {
  @IsOptional() @IsString() label?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsInt() roomId?: number;
  @IsOptional() @IsBoolean() defective?: boolean;
}

const outletInclude = {
  room: { include: { floor: { include: { building: { include: { site: true } } } } } },
  devices: true,
  patchPanelPort: {
    include: {
      patchPanel: true,
      switchPort: {
        include: {
          switch: { select: { id: true, hostname: true } },
          vlan: true,
          taggedVlans: { include: { vlan: true } },
        },
      },
    },
  },
};

@Injectable()
class OutletsService {
  constructor(private prisma: PrismaService, private tenant: TenantContext) {}

  findAll(roomId?: number) {
    return this.prisma.outlet.findMany({
      where: { tenantId: this.tenant.requireTenantId(), roomId: roomId ?? undefined },
      orderBy: { label: 'asc' },
      include: {
        room: { include: { floor: { include: { building: { include: { site: true } } } } } },
        devices: true,
        patchPanelPort: { include: { patchPanel: true } },
      },
    });
  }

  async findOne(id: number) {
    const outlet = await this.prisma.outlet.findFirst({
      where: { id, tenantId: this.tenant.requireTenantId() },
      include: outletInclude,
    });
    if (!outlet) throw new NotFoundException('Datendose nicht gefunden');
    return outlet;
  }

  create(dto: CreateOutletDto) {
    return this.prisma.outlet.create({ data: { ...dto, tenantId: this.tenant.requireTenantId() } });
  }

  async update(id: number, dto: UpdateOutletDto) {
    await this.findOne(id);
    return this.prisma.outlet.update({ where: { id }, data: dto });
  }

  async remove(id: number) {
    await this.findOne(id);
    return this.prisma.outlet.delete({ where: { id } });
  }
}

@Controller('outlets')
class OutletsController {
  constructor(private readonly svc: OutletsService) {}

  @Get() findAll(@Query('roomId') roomId?: string) { return this.svc.findAll(roomId ? Number(roomId) : undefined); }
  @Get(':id') findOne(@Param('id', ParseIntPipe) id: number) { return this.svc.findOne(id); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post() create(@Body() dto: CreateOutletDto) { return this.svc.create(dto); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id') update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateOutletDto) { return this.svc.update(id, dto); }
  @Roles(Role.ADMIN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) { return this.svc.remove(id); }
}

@Module({
  controllers: [OutletsController],
  providers: [OutletsService],
})
export class OutletsModule {}

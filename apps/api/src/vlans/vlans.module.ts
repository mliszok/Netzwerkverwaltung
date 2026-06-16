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
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { Roles } from '../common/decorators/roles.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';

class CreateVlanDto {
  @IsInt() @Min(1) @Max(4094) vlanId: number;
  @IsString() name: string;
  @IsOptional() @IsString() color?: string;
  @IsOptional() @IsString() description?: string;
}
class UpdateVlanDto {
  @IsOptional() @IsInt() @Min(1) @Max(4094) vlanId?: number;
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() color?: string;
  @IsOptional() @IsString() description?: string;
}

@Injectable()
class VlansService {
  constructor(private prisma: PrismaService, private tenant: TenantContext) {}

  findAll() {
    return this.prisma.vlan.findMany({
      where: { tenantId: this.tenant.requireTenantId() },
      orderBy: { vlanId: 'asc' },
      // ports = untagged-Verwendung, taggedPorts = getaggte Verwendung.
      include: { _count: { select: { ports: true, taggedPorts: true } } },
    });
  }

  async findOne(id: number) {
    const vlan = await this.prisma.vlan.findFirst({
      where: { id, tenantId: this.tenant.requireTenantId() },
      include: {
        ports: { include: { switch: { select: { id: true, hostname: true } } }, orderBy: { id: 'asc' } },
      },
    });
    if (!vlan) throw new NotFoundException('VLAN nicht gefunden');
    return vlan;
  }

  create(dto: CreateVlanDto) {
    return this.prisma.vlan.create({ data: { ...dto, tenantId: this.tenant.requireTenantId() } });
  }

  async update(id: number, dto: UpdateVlanDto) {
    await this.findOne(id); // stellt Mandanten-Zugehörigkeit sicher
    return this.prisma.vlan.update({ where: { id }, data: dto });
  }

  async remove(id: number) {
    await this.findOne(id);
    return this.prisma.vlan.delete({ where: { id } });
  }
}

@Controller('vlans')
class VlansController {
  constructor(private readonly svc: VlansService) {}

  @Get() findAll() { return this.svc.findAll(); }
  @Get(':id') findOne(@Param('id', ParseIntPipe) id: number) { return this.svc.findOne(id); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post() create(@Body() dto: CreateVlanDto) { return this.svc.create(dto); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id') update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateVlanDto) { return this.svc.update(id, dto); }
  @Roles(Role.ADMIN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) { return this.svc.remove(id); }
}

@Module({
  controllers: [VlansController],
  providers: [VlansService],
})
export class VlansModule {}

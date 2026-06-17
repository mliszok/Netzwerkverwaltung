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
import { IsInt, IsOptional, IsString, Min } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { Roles } from '../common/decorators/roles.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';

class CreateCategoryDto {
  @IsString() name: string;
  @IsOptional() @IsString() color?: string;
}
class UpdateCategoryDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() color?: string;
}
class CreateRackDeviceDto {
  @IsString() name: string;
  @IsInt() categoryId: number;
  @IsOptional() @IsInt() rackId?: number | null;
  @IsOptional() @IsInt() rackPosition?: number | null;
  @IsOptional() @IsInt() @Min(1) rackUnits?: number;
  @IsOptional() @IsString() managementIp?: string;
  @IsOptional() @IsString() serialNumber?: string;
  @IsOptional() @IsString() description?: string;
}
class UpdateRackDeviceDto {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsInt() categoryId?: number;
  @IsOptional() @IsInt() rackId?: number | null;
  @IsOptional() @IsInt() rackPosition?: number | null;
  @IsOptional() @IsInt() @Min(1) rackUnits?: number;
  @IsOptional() @IsString() managementIp?: string;
  @IsOptional() @IsString() serialNumber?: string;
  @IsOptional() @IsString() description?: string;
}

@Injectable()
class RackDeviceCategoriesService {
  constructor(private prisma: PrismaService, private tenant: TenantContext) {}
  private get tid() { return this.tenant.requireTenantId(); }

  list() {
    return this.prisma.rackDeviceCategory.findMany({
      where: { tenantId: this.tid },
      orderBy: [{ isBuiltin: 'desc' }, { name: 'asc' }],
      include: { _count: { select: { devices: true } } },
    });
  }

  create(dto: CreateCategoryDto) {
    return this.prisma.rackDeviceCategory.create({
      data: { name: dto.name.trim(), color: dto.color || '#607d8b', tenantId: this.tid },
    });
  }

  private async own(id: number) {
    const c = await this.prisma.rackDeviceCategory.findFirst({ where: { id, tenantId: this.tid } });
    if (!c) throw new NotFoundException('Kategorie nicht gefunden');
    return c;
  }

  async update(id: number, dto: UpdateCategoryDto) {
    await this.own(id);
    const data: { name?: string; color?: string } = {};
    if (dto.name !== undefined) data.name = dto.name.trim();
    if (dto.color !== undefined) data.color = dto.color;
    return this.prisma.rackDeviceCategory.update({ where: { id }, data });
  }

  async remove(id: number) {
    const c = await this.own(id);
    if (c.isBuiltin) throw new BadRequestException('Vorgegebene Kategorien können nicht gelöscht werden.');
    const used = await this.prisma.rackDevice.count({ where: { categoryId: id } });
    if (used > 0) throw new BadRequestException(`Kategorie wird noch von ${used} Gerät(en) verwendet.`);
    return this.prisma.rackDeviceCategory.delete({ where: { id } });
  }
}

@Injectable()
class RackDevicesService {
  constructor(private prisma: PrismaService, private tenant: TenantContext) {}
  private get tid() { return this.tenant.requireTenantId(); }

  list(rackId?: number) {
    return this.prisma.rackDevice.findMany({
      where: { tenantId: this.tid, rackId: rackId ?? undefined },
      orderBy: { name: 'asc' },
      include: { category: true },
    });
  }

  private async assertCategory(categoryId: number | undefined) {
    if (categoryId == null) return;
    const c = await this.prisma.rackDeviceCategory.findFirst({ where: { id: categoryId, tenantId: this.tid } });
    if (!c) throw new NotFoundException('Kategorie nicht gefunden');
  }
  private async assertRack(rackId: number | null | undefined) {
    if (rackId == null) return;
    const r = await this.prisma.rack.findFirst({ where: { id: rackId, tenantId: this.tid } });
    if (!r) throw new NotFoundException('Rack nicht gefunden');
  }

  async create(dto: CreateRackDeviceDto) {
    await this.assertCategory(dto.categoryId);
    await this.assertRack(dto.rackId);
    return this.prisma.rackDevice.create({ data: { ...dto, tenantId: this.tid } });
  }

  async update(id: number, dto: UpdateRackDeviceDto) {
    const existing = await this.prisma.rackDevice.findFirst({ where: { id, tenantId: this.tid } });
    if (!existing) throw new NotFoundException('Rack-Gerät nicht gefunden');
    await this.assertCategory(dto.categoryId);
    await this.assertRack(dto.rackId);
    return this.prisma.rackDevice.update({ where: { id }, data: dto });
  }

  async remove(id: number) {
    const existing = await this.prisma.rackDevice.findFirst({ where: { id, tenantId: this.tid } });
    if (!existing) throw new NotFoundException('Rack-Gerät nicht gefunden');
    return this.prisma.rackDevice.delete({ where: { id } });
  }
}

@Controller('rack-device-categories')
class RackDeviceCategoriesController {
  constructor(private readonly svc: RackDeviceCategoriesService) {}
  @Get() list() { return this.svc.list(); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post() create(@Body() dto: CreateCategoryDto) { return this.svc.create(dto); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id') update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateCategoryDto) { return this.svc.update(id, dto); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) { return this.svc.remove(id); }
}

@Controller('rack-devices')
class RackDevicesController {
  constructor(private readonly svc: RackDevicesService) {}
  @Get() list(@Query('rackId') rackId?: string) { return this.svc.list(rackId ? Number(rackId) : undefined); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post() create(@Body() dto: CreateRackDeviceDto) { return this.svc.create(dto); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id') update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateRackDeviceDto) { return this.svc.update(id, dto); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) { return this.svc.remove(id); }
}

@Module({
  controllers: [RackDeviceCategoriesController, RackDevicesController],
  providers: [RackDeviceCategoriesService, RackDevicesService],
})
export class RackDevicesModule {}

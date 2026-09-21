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
import { IsInt, IsOptional, IsString, Matches, MaxLength, Min } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { Roles } from '../common/decorators/roles.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { TenantFkService } from '../common/tenant/tenant-fk.service';
import { assertRackPositionFree } from '../racks/rack-layout';
import { AuditObject } from '../common/decorators/audit-object.decorator';

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const HEX_COLOR_MESSAGE = 'Farbe muss als Hex-Wert angegeben werden (z.B. #607d8b).';

export class CreateCategoryDto {
  @IsString() @MaxLength(100) name!: string;
  @IsOptional() @IsString() @Matches(HEX_COLOR, { message: HEX_COLOR_MESSAGE }) color?: string;
}
export class UpdateCategoryDto {
  @IsOptional() @IsString() @MaxLength(100) name?: string;
  @IsOptional() @IsString() @Matches(HEX_COLOR, { message: HEX_COLOR_MESSAGE }) color?: string;
}
export class CreateRackDeviceDto {
  @IsString() @MaxLength(100) name!: string;
  @IsInt() categoryId!: number;
  @IsOptional() @IsInt() rackId?: number | null;
  @IsOptional() @IsInt() @Min(1) rackPosition?: number | null;
  @IsOptional() @IsInt() @Min(1) rackUnits?: number;
  @IsOptional() @IsString() @MaxLength(200) managementIp?: string;
  @IsOptional() @IsString() @MaxLength(200) serialNumber?: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
}
export class UpdateRackDeviceDto {
  @IsOptional() @IsString() @MaxLength(100) name?: string;
  @IsOptional() @IsInt() categoryId?: number;
  @IsOptional() @IsInt() rackId?: number | null;
  @IsOptional() @IsInt() @Min(1) rackPosition?: number | null;
  @IsOptional() @IsInt() @Min(1) rackUnits?: number;
  @IsOptional() @IsString() @MaxLength(200) managementIp?: string | null;
  @IsOptional() @IsString() @MaxLength(200) serialNumber?: string | null;
  @IsOptional() @IsString() @MaxLength(1000) description?: string | null;
}

@Injectable()
export class RackDeviceCategoriesService {
  constructor(
    private prisma: PrismaService,
    private tenant: TenantContext,
  ) {}
  private get tid() {
    return this.tenant.requireTenantId();
  }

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
export class RackDevicesService {
  constructor(
    private prisma: PrismaService,
    private tenant: TenantContext,
    private fk: TenantFkService,
  ) {}
  private get tid() {
    return this.tenant.requireTenantId();
  }

  list(rackId?: number) {
    return this.prisma.rackDevice.findMany({
      where: { tenantId: this.tid, rackId: rackId ?? undefined },
      orderBy: { name: 'asc' },
      include: { category: true },
    });
  }

  private async own(id: number) {
    const existing = await this.prisma.rackDevice.findFirst({ where: { id, tenantId: this.tid } });
    if (!existing) throw new NotFoundException('Rack-Gerät nicht gefunden');
    return existing;
  }

  async create(dto: CreateRackDeviceDto) {
    await this.fk.assertRackDeviceCategory(dto.categoryId);
    await this.fk.assertRack(dto.rackId);
    const rackUnits = dto.rackUnits ?? 1;
    // Rack-Position ohne Rack ist bedeutungslos -> verwerfen.
    const rackPosition = dto.rackId != null ? (dto.rackPosition ?? null) : null;
    if (dto.rackId != null && rackPosition != null) {
      await assertRackPositionFree(this.prisma, dto.rackId, {
        type: 'rackdevice',
        id: 0,
        name: dto.name.trim(),
        position: rackPosition,
        units: rackUnits,
      });
    }
    return this.prisma.rackDevice.create({
      data: { ...dto, name: dto.name.trim(), rackPosition, rackUnits, tenantId: this.tid },
      include: { category: true },
    });
  }

  async update(id: number, dto: UpdateRackDeviceDto) {
    const existing = await this.own(id);
    await this.fk.assertRackDeviceCategory(dto.categoryId);
    await this.fk.assertRack(dto.rackId);

    // Ziel-Belegung ermitteln; ohne Rack keine Position; Kollision nur bei Aenderung pruefen.
    const nextRackId = dto.rackId !== undefined ? dto.rackId : existing.rackId;
    const nextUnits = dto.rackUnits ?? existing.rackUnits;
    const nextPosition =
      nextRackId == null ? null : dto.rackPosition !== undefined ? dto.rackPosition : existing.rackPosition;
    const placementChanged =
      nextRackId !== existing.rackId || nextPosition !== existing.rackPosition || nextUnits !== existing.rackUnits;
    if (nextRackId != null && nextPosition != null && placementChanged) {
      await assertRackPositionFree(this.prisma, nextRackId, {
        type: 'rackdevice',
        id,
        name: dto.name?.trim() ?? existing.name,
        position: nextPosition,
        units: nextUnits,
      });
    }
    return this.prisma.rackDevice.update({
      where: { id },
      data: { ...dto, ...(dto.name !== undefined ? { name: dto.name.trim() } : {}), rackPosition: nextPosition },
      include: { category: true },
    });
  }

  async remove(id: number) {
    await this.own(id);
    return this.prisma.rackDevice.delete({ where: { id } });
  }
}

// Audit-Objekttyp festgeschrieben (= bisher aus dem Klassennamen abgeleitet) – nicht umbenennen.
@AuditObject('RackDeviceCategories')
@Controller('rack-device-categories')
class RackDeviceCategoriesController {
  constructor(private readonly svc: RackDeviceCategoriesService) {}
  @Get() list() {
    return this.svc.list();
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post() create(@Body() dto: CreateCategoryDto) {
    return this.svc.create(dto);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id') update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateCategoryDto,
  ) {
    return this.svc.update(id, dto);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.remove(id);
  }
}

// Audit-Objekttyp festgeschrieben (= bisher aus dem Klassennamen abgeleitet) – nicht umbenennen.
@AuditObject('RackDevices')
@Controller('rack-devices')
class RackDevicesController {
  constructor(private readonly svc: RackDevicesService) {}
  @Get() list(@Query('rackId', new ParseIntPipe({ optional: true })) rackId?: number) {
    return this.svc.list(rackId);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post() create(@Body() dto: CreateRackDeviceDto) {
    return this.svc.create(dto);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id') update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateRackDeviceDto,
  ) {
    return this.svc.update(id, dto);
  }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.remove(id);
  }
}

@Module({
  controllers: [RackDeviceCategoriesController, RackDevicesController],
  providers: [RackDeviceCategoriesService, RackDevicesService],
  exports: [RackDeviceCategoriesService, RackDevicesService],
})
export class RackDevicesModule {}

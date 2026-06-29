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
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsInt, IsOptional, IsString } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { Roles } from '../common/decorators/roles.decorator';
import { TenantContext } from '../common/tenant/tenant-context.service';
import { TenantFkService } from '../common/tenant/tenant-fk.service';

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
class BulkCreateOutletDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @IsString({ each: true }) labels: string[];
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsInt() roomId?: number;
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
  constructor(private prisma: PrismaService, private tenant: TenantContext, private fk: TenantFkService) {}

  findAll(roomId?: number) {
    return this.prisma.outlet.findMany({
      where: { tenantId: this.tenant.requireTenantId(), roomId: roomId ?? undefined },
      // Nach Raum sortieren (innerhalb eines Raums weiter nach Bezeichnung).
      orderBy: [{ room: { name: 'asc' } }, { label: 'asc' }],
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

  /** Verhindert doppelte Bezeichnungen im selben Raum (Doppelanlage). */
  private async assertUniqueLabel(label: string, roomId: number | null, excludeId?: number) {
    const dupe = await this.prisma.outlet.findFirst({
      where: {
        tenantId: this.tenant.requireTenantId(),
        label: label.trim(),
        roomId,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
    });
    if (dupe) {
      throw new BadRequestException(`Im selben Raum gibt es bereits eine Datendose „${label.trim()}".`);
    }
  }

  async create(dto: CreateOutletDto) {
    await this.fk.assertRoom(dto.roomId);
    await this.assertUniqueLabel(dto.label, dto.roomId ?? null);
    return this.prisma.outlet.create({ data: { ...dto, tenantId: this.tenant.requireTenantId() } });
  }

  /** Mehrere Datendosen auf einmal anlegen (gleicher Raum/Beschreibung, Liste von Bezeichnungen). */
  async createMany(dto: BulkCreateOutletDto) {
    const tenantId = this.tenant.requireTenantId();
    if (dto.roomId != null) {
      const room = await this.prisma.room.findFirst({ where: { id: dto.roomId, tenantId } });
      if (!room) throw new NotFoundException('Raum nicht gefunden');
    }
    const labels = dto.labels.map((l) => l.trim()).filter((l) => l.length > 0);
    if (labels.length === 0) throw new BadRequestException('Keine gültigen Bezeichnungen angegeben.');

    // Doppelte innerhalb der Liste erkennen.
    const seen = new Set<string>();
    for (const l of labels) {
      if (seen.has(l.toLowerCase())) throw new BadRequestException(`Bezeichnung „${l}" kommt in der Liste mehrfach vor.`);
      seen.add(l.toLowerCase());
    }
    // Bereits im Raum vorhandene Bezeichnungen erkennen.
    const existing = await this.prisma.outlet.findMany({
      where: { tenantId, roomId: dto.roomId ?? null, label: { in: labels } },
      select: { label: true },
    });
    if (existing.length > 0) {
      throw new BadRequestException(`Im Raum gibt es bereits: ${existing.map((e) => e.label).join(', ')}.`);
    }

    const description = dto.description?.trim() || null;
    const res = await this.prisma.outlet.createMany({
      data: labels.map((label) => ({ label, description, roomId: dto.roomId ?? null, tenantId })),
    });
    return { created: res.count };
  }

  async update(id: number, dto: UpdateOutletDto) {
    const current = await this.findOne(id);
    await this.fk.assertRoom(dto.roomId);
    // Bei Änderung von Bezeichnung oder Raum auf Doppelung im Zielraum prüfen.
    if (dto.label !== undefined || dto.roomId !== undefined) {
      const label = dto.label ?? current.label;
      const roomId = dto.roomId !== undefined ? (dto.roomId ?? null) : (current.roomId ?? null);
      await this.assertUniqueLabel(label, roomId, id);
    }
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
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Post('bulk') createMany(@Body() dto: BulkCreateOutletDto) { return this.svc.createMany(dto); }
  @Roles(Role.ADMIN, Role.TECHNICIAN) @Patch(':id') update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateOutletDto) { return this.svc.update(id, dto); }
  @Roles(Role.ADMIN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) { return this.svc.remove(id); }
}

@Module({
  controllers: [OutletsController],
  providers: [OutletsService],
})
export class OutletsModule {}

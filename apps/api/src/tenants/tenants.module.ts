import {
  Body,
  ConflictException,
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
import { IsBoolean, IsInt, IsOptional, IsString, Max, Min, MinLength } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { Roles } from '../common/decorators/roles.decorator';
import { CurrentUser, JwtUser } from '../common/decorators/current-user.decorator';
import { DEFAULT_RACK_DEVICE_CATEGORIES } from '../common/rack/default-categories';
import { AuditObject } from '../common/decorators/audit-object.decorator';

class CreateTenantDto {
  @IsString() @MinLength(1) name!: string;
}
class UpdateTenantDto {
  @IsOptional() @IsString() @MinLength(1) name?: string;
  @IsOptional() @IsBoolean() patchPlanningEnabled?: boolean;
  // Zeitgesteuerter Topologie-Scan (SNMP/LLDP). Das Intervall ist in Stunden
  // angegeben; 1 bis 168 (eine Woche) – wie im Schema dokumentiert. Kleinere
  // Werte waeren Dauerlast auf den Switches, groessere machen den Bericht
  // wertlos. `topologyScanLastRun` schreibt ausschliesslich der Planer und ist
  // deshalb hier bewusst nicht setzbar.
  @IsOptional() @IsBoolean() topologyScanEnabled?: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(168) topologyScanInterval?: number;
}

// Entitäten, die einen Mandanten belegen – für die Loesch-Schutzprüfung.
const tenantCountSelect = {
  _count: {
    select: {
      sites: true,
      buildings: true,
      floors: true,
      rooms: true,
      racks: true,
      vlans: true,
      switches: true,
      patchPanels: true,
      outlets: true,
      devices: true,
      users: true,
      patchPlans: true,
      subnets: true,
      rackDevices: true,
      topologyScans: true,
      neighborLinks: true,
      ipReservations: true,
    },
  },
};

@Injectable()
export class TenantsService {
  constructor(private prisma: PrismaService) {}

  /**
   * Mandanten, auf die der Benutzer Zugriff hat (Admin: alle). Liefert alle
   * Skalarfelder – darunter die Einstellungen des zeitgesteuerten
   * Topologie-Scans, die die Oberflaeche daraus liest.
   */
  list(user: JwtUser) {
    const where = user.role === Role.ADMIN ? {} : { users: { some: { userId: user.id } } };
    return this.prisma.tenant.findMany({
      where,
      orderBy: { name: 'asc' },
      include: tenantCountSelect,
    });
  }

  async create(dto: CreateTenantDto) {
    const tenant = await this.prisma.tenant.create({ data: { name: dto.name.trim() } });
    // Standard-Rack-Geräte-Kategorien anlegen (wie der Backfill in der Migration).
    await this.prisma.rackDeviceCategory.createMany({
      data: DEFAULT_RACK_DEVICE_CATEGORIES.map((c) => ({ ...c, isBuiltin: true, tenantId: tenant.id })),
    });
    return tenant;
  }

  async update(id: number, dto: UpdateTenantDto) {
    await this.get(id);
    const data: {
      name?: string;
      patchPlanningEnabled?: boolean;
      topologyScanEnabled?: boolean;
      topologyScanInterval?: number;
    } = {};
    if (dto.name !== undefined) data.name = dto.name.trim();
    if (dto.patchPlanningEnabled !== undefined) data.patchPlanningEnabled = dto.patchPlanningEnabled;
    if (dto.topologyScanEnabled !== undefined) data.topologyScanEnabled = dto.topologyScanEnabled;
    if (dto.topologyScanInterval !== undefined) data.topologyScanInterval = dto.topologyScanInterval;
    return this.prisma.tenant.update({ where: { id }, data });
  }

  private async get(id: number) {
    const t = await this.prisma.tenant.findUnique({ where: { id }, include: tenantCountSelect });
    if (!t) throw new NotFoundException('Mandant nicht gefunden');
    return t;
  }

  async remove(id: number) {
    const t = await this.get(id);
    const c = t._count;
    const data =
      c.sites +
      c.buildings +
      c.floors +
      c.rooms +
      c.racks +
      c.vlans +
      c.switches +
      c.patchPanels +
      c.outlets +
      c.devices +
      c.patchPlans +
      c.subnets +
      c.rackDevices +
      c.topologyScans +
      c.neighborLinks +
      c.ipReservations;
    if (data > 0) {
      throw new ConflictException('Mandant enthält noch Daten und kann nicht gelöscht werden.');
    }
    const total = await this.prisma.tenant.count();
    if (total <= 1) {
      throw new ConflictException('Der letzte Mandant kann nicht gelöscht werden.');
    }
    // Jeder neue Mandant erhält automatisch eingebaute Rack-Kategorien. Diese
    // Systemvorgaben sind keine Nutzdaten und dürfen das Löschen eines ansonsten
    // leeren Mandanten nicht verhindern.
    await this.prisma.$transaction([
      this.prisma.rackDeviceCategory.deleteMany({ where: { tenantId: id } }),
      this.prisma.tenant.delete({ where: { id } }),
    ]);
    return { success: true };
  }
}

// Audit-Objekttyp festgeschrieben (= bisher aus dem Klassennamen abgeleitet) – nicht umbenennen.
@AuditObject('Tenants')
@Controller('tenants')
class TenantsController {
  constructor(private readonly svc: TenantsService) {}

  @Get() list(@CurrentUser() user: JwtUser) {
    return this.svc.list(user);
  }
  @Roles(Role.ADMIN) @Post() create(@Body() dto: CreateTenantDto) {
    return this.svc.create(dto);
  }
  @Roles(Role.ADMIN) @Patch(':id') update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateTenantDto) {
    return this.svc.update(id, dto);
  }
  @Roles(Role.ADMIN) @Delete(':id') remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.remove(id);
  }
}

@Module({
  controllers: [TenantsController],
  providers: [TenantsService],
  exports: [TenantsService],
})
export class TenantsModule {}
